// Gemini implementation of AiProvider (T050): generateContent with JSON mode and a
// response schema. The API key comes from the GEMINI_API_KEY function secret and is sent
// in the x-goog-api-key header, never in the URL.
import { type AiProvider, type ExtractRequest, ProviderError } from './provider.ts';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

interface GoogleErrorBody {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: { reason?: string; retryDelay?: string; violations?: { quotaId?: string; quotaValue?: string }[] }[];
  };
}

interface GeminiResponse {
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
}

export function createGeminiProvider(opts: {
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  /** T116: app_config.ai.media_resolution, already mapped to Gemini's enum. */
  mediaResolution?: 'MEDIA_RESOLUTION_LOW' | 'MEDIA_RESOLUTION_MEDIUM' | 'MEDIA_RESOLUTION_HIGH' | null;
}): AiProvider {
  const doFetch = opts.fetch ?? fetch;
  return {
    name: 'gemini',
    model: opts.model,
    async extract(req: ExtractRequest) {
      let res: Response;
      try {
        res = await doFetch(`${BASE}/${encodeURIComponent(opts.model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': opts.apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: req.systemPrompt }] },
            contents: [{ role: 'user', parts: [{ inlineData: { mimeType: req.mimeType, data: base64(req.image) } }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: req.responseSchema,
              temperature: 0,
              maxOutputTokens: 8192,
              ...(opts.mediaResolution ? { mediaResolution: opts.mediaResolution } : {}),
            },
          }),
          signal: req.signal,
        });
      } catch (e) {
        if (req.signal.aborted || (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError'))) {
          throw new ProviderError('timeout');
        }
        throw new ProviderError('provider_error', 'network');
      }
      if (!res.ok) {
        // Google's error envelope: { error: { code, status, message, details: [{ reason }] } }.
        // Its message describes the request (model, schema, quota), never the image.
        const err = ((await res.json().catch(() => null)) as GoogleErrorBody | null)?.error;
        const googleStatus = typeof err?.status === 'string' ? err.status : undefined;
        const reason = err?.details?.find((d) => typeof d?.reason === 'string')?.reason;
        const violation = err?.details?.flatMap((d) => d?.violations ?? []).find((v) => typeof v?.quotaId === 'string');
        const retryDelay = err?.details?.find((d) => typeof d?.retryDelay === 'string')?.retryDelay;
        const message = typeof err?.message === 'string' ? err.message.replaceAll(opts.apiKey, '[key]').slice(0, 200) : '';
        throw new ProviderError(
          'provider_error',
          [`http ${res.status}`, googleStatus, reason, message].filter(Boolean).join(' '),
          {
            httpStatus: res.status, googleStatus, reason,
            quotaId: violation?.quotaId, quotaValue: typeof violation?.quotaValue === 'string' ? violation.quotaValue : undefined, retryDelay,
          },
        );
      }
      const body = (await res.json().catch(() => null)) as GeminiResponse | null;
      if (!body) throw new ProviderError('provider_error', 'bad response');
      if (body.promptFeedback?.blockReason) throw new ProviderError('provider_error', 'blocked');
      const candidate = body.candidates?.[0];
      if (!candidate) throw new ProviderError('provider_error', 'no candidates');
      if (candidate.finishReason && candidate.finishReason !== 'STOP') {
        throw new ProviderError('invalid_output', `finish ${candidate.finishReason}`);
      }
      const text = (candidate.content?.parts ?? []).map((p) => p.text ?? '').join('');
      try {
        const u = body.usageMetadata;
        const usage = u
          ? { promptTokens: u.promptTokenCount ?? 0, outputTokens: u.candidatesTokenCount ?? 0, thoughtTokens: u.thoughtsTokenCount ?? 0 }
          : undefined;
        return { json: JSON.parse(text), model: opts.model, usage };
      } catch {
        throw new ProviderError('invalid_output', 'not json');
      }
    },
  };
}
