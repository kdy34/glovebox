// T050 — provider interface + Gemini implementation, with a mocked fetch.
import { assert, assertEquals, assertRejects } from '@std/assert';
import { createGeminiProvider } from './gemini.ts';
import { ProviderError } from './provider.ts';

const IMAGE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

function mockFetch(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return Promise.resolve(handler(String(input), init ?? {}));
  }) as typeof fetch;
  return { fn, calls };
}

const ok = (text: string) =>
  Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });

Deno.test('gemini: sends system prompt, image, JSON mode + response schema; key in a header', async () => {
  const m = mockFetch(() => ok('{"a":1}'));
  const p = createGeminiProvider({ apiKey: 'k-123', model: 'gemini-test', fetch: m.fn });
  const out = await p.extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'SYS', responseSchema: { type: 'OBJECT' }, signal: AbortSignal.timeout(1000) });
  assertEquals(out.json, { a: 1 });
  const { url, init } = m.calls[0]!;
  assertEquals(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
  assertEquals((init.headers as Record<string, string>)['x-goog-api-key'], 'k-123');
  assert(!url.includes('k-123'), 'key is not in the URL');
  const body = JSON.parse(String(init.body));
  assertEquals(body.systemInstruction.parts[0].text, 'SYS');
  assertEquals(body.contents[0].parts[0].inlineData, { mimeType: 'image/jpeg', data: btoa(String.fromCharCode(...IMAGE)) });
  assertEquals(body.generationConfig.responseMimeType, 'application/json');
  assertEquals(body.generationConfig.responseSchema, { type: 'OBJECT' });
  assertEquals(body.generationConfig.temperature, 0);
  assertEquals(body.tools, undefined, 'no tools or function calling');
  assert(init.signal, 'the abort signal is passed through');
});

Deno.test('gemini: an aborted request becomes a timeout error', async () => {
  const m = mockFetch((_u, init) =>
    new Promise<Response>((_res, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))
  );
  const p = createGeminiProvider({ apiKey: 'k', model: 'm', fetch: m.fn });
  const err = await assertRejects(
    () => p.extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(20) }),
    ProviderError,
  );
  assertEquals(err.kind, 'timeout');
});

Deno.test('gemini: HTTP errors, blocked prompts, truncation and non-JSON are provider errors', async () => {
  const cases: [string, () => Response, string][] = [
    ['http 500', () => new Response('boom', { status: 500 }), 'provider_error'],
    ['blocked', () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }), 'provider_error'],
    ['truncated', () => Response.json({ candidates: [{ content: { parts: [{ text: '{"a":' }] }, finishReason: 'MAX_TOKENS' }] }), 'invalid_output'],
    ['not json', () => ok('Sure! Here is the receipt:'), 'invalid_output'],
  ];
  for (const [name, res, kind] of cases) {
    const p = createGeminiProvider({ apiKey: 'k', model: 'm', fetch: mockFetch(res).fn });
    const err = await assertRejects(
      () => p.extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(1000) }),
      ProviderError,
      undefined,
      name,
    );
    assertEquals(err.kind, kind, name);
    assert(!err.message.includes('Sure!'), 'raw model text is not carried in the error');
  }
});

// T114 — an HTTP error carries enough to diagnose it (status, Google status and reason), never the key.
Deno.test('gemini: an HTTP error carries the HTTP status and Google error status/reason, not the key', async () => {
  const googleError = {
    error: {
      code: 400, status: 'INVALID_ARGUMENT',
      message: 'The specified schema produces a constraint that has too many states for serving.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
    },
  };
  const p = createGeminiProvider({ apiKey: 'AQ.secret-key', model: 'm', fetch: mockFetch(() => Response.json(googleError, { status: 400 })).fn });
  const err = await assertRejects(
    () => p.extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(1000) }),
    ProviderError,
  );
  assertEquals(err.kind, 'provider_error');
  assertEquals(err.httpStatus, 400);
  assertEquals(err.googleStatus, 'INVALID_ARGUMENT');
  assertEquals(err.reason, 'API_KEY_INVALID');
  assert(err.message.includes('http 400') && err.message.includes('INVALID_ARGUMENT'), err.message);
  assert(err.message.includes('too many states'), 'Google\'s message (no receipt data) is kept, trimmed');
  assert(!err.message.includes('AQ.secret-key'));
});

// T119 — a 429 names which quota ran out (per day vs per minute) and when to retry.
Deno.test('gemini: a 429 carries the quota id and retry delay', async () => {
  const googleError = {
    error: {
      code: 429, status: 'RESOURCE_EXHAUSTED',
      message: 'You exceeded your current quota, please check your plan and billing details.',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
          violations: [{
            quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
            quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
            quotaDimensions: { model: 'gemini-3.6-flash', location: 'global' },
            quotaValue: '20',
          }],
        },
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '11090s' },
      ],
    },
  };
  const p = createGeminiProvider({ apiKey: 'k', model: 'gemini-3.6-flash', fetch: mockFetch(() => Response.json(googleError, { status: 429 })).fn });
  const err = await assertRejects(
    () => p.extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(1000) }),
    ProviderError,
  );
  assertEquals(err.httpStatus, 429);
  assertEquals(err.quotaId, 'GenerateRequestsPerDayPerProjectPerModel-FreeTier');
  assertEquals(err.quotaValue, '20');
  assertEquals(err.retryDelay, '11090s');
});

// T116 — media resolution is a latency knob from app_config; unset, the field isn't sent.
Deno.test('gemini: mediaResolution goes into generationConfig only when set', async () => {
  const m = mockFetch(() => ok('{"a":1}'));
  const req = { image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(1000) };
  await createGeminiProvider({ apiKey: 'k', model: 'm', fetch: m.fn }).extract(req);
  await createGeminiProvider({ apiKey: 'k', model: 'm', fetch: m.fn, mediaResolution: 'MEDIA_RESOLUTION_LOW' }).extract(req);
  assertEquals(JSON.parse(String(m.calls[0]!.init.body)).generationConfig.mediaResolution, undefined);
  assertEquals(JSON.parse(String(m.calls[1]!.init.body)).generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
});

// T116 — token usage comes back with the result, for the cost log line.
Deno.test('gemini: returns usageMetadata token counts', async () => {
  const m = mockFetch(() => Response.json({
    candidates: [{ content: { parts: [{ text: '{"a":1}' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1800, candidatesTokenCount: 420, thoughtsTokenCount: 900, totalTokenCount: 3120 },
  }));
  const out = await createGeminiProvider({ apiKey: 'k', model: 'm', fetch: m.fn })
    .extract({ image: IMAGE, mimeType: 'image/jpeg', systemPrompt: 'S', responseSchema: {}, signal: AbortSignal.timeout(1000) });
  assertEquals(out.usage, { promptTokens: 1800, outputTokens: 420, thoughtTokens: 900 });
});
