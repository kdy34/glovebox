// T116 — app_config.ai.media_resolution: a latency knob, read only by extract-receipt.
import { assertEquals } from '@std/assert';
import { DEFAULTS, parseServerConfig } from './config.ts';

const ai = (v: Record<string, unknown>) => parseServerConfig([{ key: 'ai', value: { ...v } }]).ai;

Deno.test('config: no rows → defaults (media resolution left to the model)', () => {
  assertEquals(parseServerConfig([]), DEFAULTS);
  assertEquals(DEFAULTS.ai.mediaResolution, null);
});

Deno.test('config: ai.media_resolution low/medium/high maps to the Gemini enum', () => {
  assertEquals(ai({ media_resolution: 'low' }).mediaResolution, 'MEDIA_RESOLUTION_LOW');
  assertEquals(ai({ media_resolution: 'medium' }).mediaResolution, 'MEDIA_RESOLUTION_MEDIUM');
  assertEquals(ai({ media_resolution: 'high' }).mediaResolution, 'MEDIA_RESOLUTION_HIGH');
});

Deno.test('config: anything else keeps the default', () => {
  for (const bad of ['LOW', 'ultra', 3, null, true]) assertEquals(ai({ media_resolution: bad }).mediaResolution, null, String(bad));
});

Deno.test('config: model and timeout still parse alongside it', () => {
  const c = ai({ model: 'gemini-3.8-flash', timeout_ms: 20000, media_resolution: 'medium' });
  assertEquals([c.model, c.timeoutMs, c.mediaResolution], ['gemini-3.8-flash', 20000, 'MEDIA_RESOLUTION_MEDIUM']);
});

// T116: timeouts from the measured p99 (20.7 s on 56 calls, gemini-3.6-flash + medium media
// resolution) plus margin. The server gives up first, so the client always gets its answer.
import { CLIENT_TIMEOUT_MS } from '../../../app/src/domain/receipt.ts';

Deno.test('config: default server timeout is 25 s, 5 s under the client timeout', () => {
  assertEquals(DEFAULTS.ai.timeoutMs, 25_000);
  assertEquals(CLIENT_TIMEOUT_MS - DEFAULTS.ai.timeoutMs, 5_000);
});
