// AI provider interface (T050). The function never gives the model tools, function calling
// or URL fetching; it sends one image plus the system prompt and gets JSON back.
// Provider output is untrusted: extract-receipt validates it with ReceiptExtractionDraft.

export interface ExtractRequest {
  image: Uint8Array;
  mimeType: string;
  systemPrompt: string;
  responseSchema: Record<string, unknown>;
  /** Aborts the provider call (app_config.ai.timeout_ms, 25 s by default; set by the caller). */
  signal: AbortSignal;
}

export interface ExtractResult {
  /** Parsed JSON from the model. Not yet validated. */
  json: unknown;
  model: string;
  /** Token counts for cost tracking (T116), when the provider reports them. */
  usage?: { promptTokens: number; outputTokens: number; thoughtTokens: number };
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  extract(req: ExtractRequest): Promise<ExtractResult>;
}

/**
 * timeout: the call was aborted. provider_error: HTTP/network failure or a blocked prompt.
 * invalid_output: the model answered, but not with complete JSON.
 * Messages are generic: raw model text never leaves the provider.
 */
export type ProviderErrorKind = 'timeout' | 'provider_error' | 'invalid_output';

/** Diagnostics for logs (T114). Never the key, the image or model text. */
export interface ProviderErrorInfo {
  httpStatus?: number;
  /** Google's `error.status`, e.g. INVALID_ARGUMENT, PERMISSION_DENIED, RESOURCE_EXHAUSTED. */
  googleStatus?: string;
  /** Google's ErrorInfo `reason`, e.g. API_KEY_INVALID. */
  reason?: string;
  /** T119, on a 429: which quota ran out (QuotaFailure), its limit, and RetryInfo's delay. */
  quotaId?: string;
  quotaValue?: string;
  retryDelay?: string;
}

export class ProviderError extends Error {
  readonly httpStatus?: number;
  readonly googleStatus?: string;
  readonly reason?: string;
  readonly quotaId?: string;
  readonly quotaValue?: string;
  readonly retryDelay?: string;
  constructor(public readonly kind: ProviderErrorKind, detail = '', info: ProviderErrorInfo = {}) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'ProviderError';
    this.httpStatus = info.httpStatus;
    this.googleStatus = info.googleStatus;
    this.reason = info.reason;
    this.quotaId = info.quotaId;
    this.quotaValue = info.quotaValue;
    this.retryDelay = info.retryDelay;
  }
}
