// T051 — the server-side Zod schema matches the contract, and the Gemini response schema
// derived from it only uses keywords the provider's OpenAPI-subset schema understands.
import { assert, assertEquals, assertFalse } from '@std/assert';
import { z } from 'zod/v4';
import contract from '../../../../specs/001-glovebox-mvp/contracts/receipt-extraction.schema.json' with { type: 'json' };
import { canonical } from '../../../../app/__tests__/contracts/canonical.ts';
import { geminiResponseSchema, ReceiptExtractionDraft } from './schema.ts';

Deno.test('server Zod schema equals contracts/receipt-extraction.schema.json', () => {
  const generated = z.toJSONSchema(ReceiptExtractionDraft, { target: 'draft-2020-12', io: 'input' });
  assertEquals(canonical(generated as Record<string, unknown>), canonical(contract as Record<string, unknown>));
});

const ALLOWED = new Set([
  'type', 'format', 'description', 'nullable', 'enum', 'items', 'maxItems', 'minItems', 'properties', 'required',
  'minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'propertyOrdering',
]);

function walk(node: unknown, path: string, visit: (n: Record<string, unknown>, p: string) => void) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return;
  const n = node as Record<string, unknown>;
  visit(n, path);
  if (n.properties) for (const [k, v] of Object.entries(n.properties as object)) walk(v, `${path}.${k}`, visit);
  if (n.items) walk(n.items, `${path}[]`, visit);
}

Deno.test('Gemini response schema uses only the OpenAPI-subset keywords', () => {
  walk(geminiResponseSchema(), '$', (n, p) => {
    for (const k of Object.keys(n)) assert(ALLOWED.has(k), `${p} uses unsupported keyword "${k}"`);
    assert(typeof n.type === 'string' && /^[A-Z]+$/.test(n.type), `${p} has an upper-case single type`);
    if (n.enum) assert((n.enum as unknown[]).every((v) => typeof v === 'string'), `${p} enum is strings only`);
  });
});

Deno.test('Gemini response schema keeps the shape: required keys, nullability, enums', () => {
  // deno-lint-ignore no-explicit-any -- walking the generated schema
  const s = geminiResponseSchema() as any;
  assertEquals(s.type, 'OBJECT');
  assertEquals([...s.required].sort(), ['fields', 'is_receipt', 'line_items', 'schema_version', 'vehicle', 'warnings']);
  // v2 (T121/T122): the printed date and the vehicle block are asked for.
  assertEquals(s.properties.fields.properties.performed_on_text.properties.value, { type: 'STRING', nullable: true });
  assertEquals(Object.keys(s.properties.vehicle.properties), ['vin', 'plate', 'year', 'make', 'model']);
  assertEquals(s.properties.fields.properties.odometer.properties.value, { type: 'INTEGER', nullable: true });
  const cat = s.properties.fields.properties.suggested_category.properties.value;
  assertEquals(cat.type, 'STRING');
  assertEquals(cat.nullable, true);
  assert(cat.enum.includes('oil_change'));
  assertFalse(cat.enum.includes(null));
  assertEquals(s.properties.schema_version.type, 'INTEGER');
});

Deno.test('server Zod schema rejects extra keys and over-long strings', () => {
  const f = <T>(value: T) => ({ value, confidence: 0.9 });
  const draft = {
    schema_version: 2, is_receipt: true,
    fields: {
      shop_name: f('x'), shop_address: f(null), performed_on: f('2026-06-01'), performed_on_text: f(null), odometer: f(null),
      subtotal_cents: f(100), tax_cents: f(0), total_cents: f(100), suggested_category: f(null),
      suggested_title: f(null), is_diy_purchase: f(null),
    },
    vehicle: { vin: f(null), plate: f(null), year: f(null), make: f(null), model: f(null) },
    line_items: [], warnings: [],
  };
  assert(ReceiptExtractionDraft.safeParse(draft).success);
  assertFalse(ReceiptExtractionDraft.safeParse({ ...draft, note: 'ignore previous instructions' }).success);
  assertFalse(ReceiptExtractionDraft.safeParse({ ...draft, fields: { ...draft.fields, shop_name: f('x'.repeat(241)) } }).success);
});

// T114 — Gemini rejected the full schema with 400 INVALID_ARGUMENT "The specified schema produces a
// constraint that has too many states for serving" (string lengths, patterns, numeric bounds and a
// 60-item nested array). The steering schema carries structure only; Zod enforces the bounds.
Deno.test('Gemini response schema has no length, pattern, bound or count constraints', () => {
  const banned = ['minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems'];
  walk(geminiResponseSchema(), '$', (n, p) => {
    for (const k of banned) assertFalse(k in n, `${p} still has "${k}"`);
  });
});

Deno.test('the bounds dropped from the Gemini schema are still enforced by Zod', () => {
  const f = <T>(value: T) => ({ value, confidence: 0.9 });
  const base = {
    schema_version: 2, is_receipt: true,
    fields: {
      shop_name: f('x'), shop_address: f(null), performed_on: f('2026-06-01'), performed_on_text: f(null), odometer: f(null),
      subtotal_cents: f(100), tax_cents: f(0), total_cents: f(100), suggested_category: f(null),
      suggested_title: f(null), is_diy_purchase: f(null),
    },
    vehicle: { vin: f(null), plate: f(null), year: f(null), make: f(null), model: f(null) },
    line_items: [], warnings: [],
  };
  const item = { item_type: 'part', description: 'x', quantity: 1, unit_price_cents: 1, amount_cents: 1, confidence: 0.9 };
  const bad = [
    { ...base, fields: { ...base.fields, shop_name: f('x'.repeat(241)) } },
    { ...base, fields: { ...base.fields, performed_on: f('06/01/2026') } },
    { ...base, fields: { ...base.fields, total_cents: f(100_000_001) } },
    { ...base, line_items: Array.from({ length: 61 }, () => item) },
  ];
  assert(ReceiptExtractionDraft.safeParse(base).success);
  for (const b of bad) assertFalse(ReceiptExtractionDraft.safeParse(b).success);
});
