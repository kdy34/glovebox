// Server-side view of app_config (contracts/app-config.md), with safe defaults.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface AiConfig {
  enabled: boolean;
  provider: 'gemini';
  model: string;
  timeoutMs: number;
  lowConfidence: number;
  /** T116: Gemini generationConfig.mediaResolution; null leaves the model's default. */
  mediaResolution: MediaResolution | null;
}

export type MediaResolution = 'MEDIA_RESOLUTION_LOW' | 'MEDIA_RESOLUTION_MEDIUM' | 'MEDIA_RESOLUTION_HIGH';
const MEDIA_RESOLUTION: Record<string, MediaResolution> = {
  low: 'MEDIA_RESOLUTION_LOW', medium: 'MEDIA_RESOLUTION_MEDIUM', high: 'MEDIA_RESOLUTION_HIGH',
};

export interface ServerConfig {
  monetizationEnabled: boolean;
  freeScansPerMonth: number | null;
  proScansPerMonth: number | null;
  shareLinksFree: boolean;
  ai: AiConfig;
}

export const DEFAULTS: ServerConfig = {
  monetizationEnabled: true,
  freeScansPerMonth: 5,
  proScansPerMonth: 100,
  shareLinksFree: false,
  ai: { enabled: true, provider: 'gemini', model: 'gemini-3.6-flash', timeoutMs: 25_000, lowConfidence: 0.7, mediaResolution: null },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown, d: number | null) => (v === null || (Number.isInteger(v) && (v as number) >= 0) ? (v as number | null) : d);

export async function loadServerConfig(admin: SupabaseClient): Promise<ServerConfig> {
  const { data } = await admin.from('app_config').select('key, value');
  return parseServerConfig(data ?? []);
}

/** app_config rows → ServerConfig; unknown or invalid values keep the defaults. */
export function parseServerConfig(rows: readonly { key: string; value: unknown }[]): ServerConfig {
  const c: ServerConfig = structuredClone(DEFAULTS);
  for (const row of rows) {
    const v: unknown = row.value;
    if (row.key === 'monetization_enabled' && typeof v === 'boolean') c.monetizationEnabled = v;
    if (row.key === 'limits' && isObj(v) && isObj(v.free) && isObj(v.pro)) {
      c.freeScansPerMonth = count(v.free.scans_per_month, c.freeScansPerMonth);
      c.proScansPerMonth = count(v.pro.scans_per_month, c.proScansPerMonth);
      if (typeof v.free.share_links === 'boolean') c.shareLinksFree = v.free.share_links;
    }
    if (row.key === 'ai' && isObj(v)) {
      if (typeof v.enabled === 'boolean') c.ai.enabled = v.enabled;
      if (typeof v.model === 'string' && /^[a-z0-9.\-]+$/.test(v.model)) c.ai.model = v.model;
      if (Number.isInteger(v.timeout_ms) && (v.timeout_ms as number) >= 5000 && (v.timeout_ms as number) <= 60000) c.ai.timeoutMs = v.timeout_ms as number;
      if (typeof v.low_confidence === 'number' && v.low_confidence > 0 && v.low_confidence < 1) c.ai.lowConfidence = v.low_confidence;
      if (typeof v.media_resolution === 'string' && Object.hasOwn(MEDIA_RESOLUTION, v.media_resolution)) {
        c.ai.mediaResolution = MEDIA_RESOLUTION[v.media_resolution]!;
      }
    }
  }
  return c;
}

/** Pro if monetization is on and the server-side entitlement is active (FR-027). */
export async function isPro(admin: SupabaseClient, userId: string, cfg: ServerConfig): Promise<boolean> {
  if (!cfg.monetizationEnabled) return false;
  const { data } = await admin.from('entitlements').select('is_pro, expires_at').eq('user_id', userId).maybeSingle();
  if (!data?.is_pro) return false;
  return !data.expires_at || new Date(data.expires_at).getTime() > Date.now();
}
