// T102 — save forms show and log the real error instead of a bare "Could not save".
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeError, saveErrorKey } from '../../src/domain/errors.ts';

describe('describeError', () => {
  it('uses the message of an Error', () => {
    assert.equal(describeError(new Error('crypto.getRandomValues() not supported')), 'crypto.getRandomValues() not supported');
  });
  it('includes the code, details and hint of a PostgREST error', () => {
    const pg = { message: 'new row violates row-level security policy', code: '42501', details: null, hint: 'check user_id' };
    assert.equal(describeError(pg), '42501: new row violates row-level security policy (hint: check user_id)');
    assert.equal(describeError({ message: 'bad value', code: '22023', details: 'year out of range' }), '22023: bad value (year out of range)');
  });
  it('handles strings and unknown values', () => {
    assert.equal(describeError('offline'), 'offline');
    assert.equal(describeError(undefined), 'Unknown error');
    assert.equal(describeError({ foo: 1 }), '{"foo":1}');
  });
});

// T129 (FR-037): the CHECK constraints a save form can hit (pg_constraint, 2026-12-30).
const CONSTRAINTS = [
  'line_items_amount_cents_check', 'line_items_description_check', 'line_items_item_type_check', 'line_items_position_check',
  'line_items_quantity_check', 'line_items_sign_rule', 'line_items_unit_price_cents_check',
  'records_category_matches_kind', 'records_total_matches', 'service_records_currency_check', 'service_records_kind_check',
  'service_records_notes_check', 'service_records_odometer_check', 'service_records_performed_on_check',
  'service_records_shop_address_check', 'service_records_shop_name_check', 'service_records_source_check',
  'service_records_subtotal_cents_check', 'service_records_tax_cents_check', 'service_records_title_check', 'service_records_total_cents_check',
  'odometer_readings_read_on_check', 'odometer_readings_source_check', 'odometer_readings_unit_check', 'odometer_readings_value_check',
  'vehicles_archived_consistent', 'vehicles_fuel_type_check', 'vehicles_make_check', 'vehicles_model_check', 'vehicles_nickname_check',
  'vehicles_odometer_unit_check', 'vehicles_status_check', 'vehicles_trim_check', 'vehicles_vin_check', 'vehicles_year_check',
];
const RAISED = ['record id and vehicle_id are required', 'items must be an array', 'line item amount mismatch', 'subtotal does not equal sum of line items'];
const check = (name: string) => ({ code: '23514', message: `new row for relation "x" violates check constraint "${name}"` });

const strings: Record<string, string> = {};
const walk = (o: Record<string, unknown>, prefix = '') => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') strings[prefix + k] = v;
    else walk(v as Record<string, unknown>, `${prefix}${k}.`);
  }
};
walk(JSON.parse(readFileSync(new URL('../../src/i18n/en.json', import.meta.url), 'utf8')));
// SQLSTATE codes are 5 characters starting with two digits (23514, 22023, 42P01) or P0/XX/PGRST.
const DATABASE_TEXT = /\b(?:\d{2}[0-9A-Z]{3}|P0\d{3}|XX\d{3}|PGRST\d+)\b|\bviolates\b|\bconstraint\b|\brelation\b|row-level|\b[a-z]+_[a-z_]+_check\b|\bSQL|postgres/i;

describe('saveErrorKey', () => {
  it('an empty description is not reported as amounts that do not add up', () => {
    assert.equal(saveErrorKey(check('line_items_description_check')), 'saveError.itemDescription');
  });
  it('amount mismatches keep the amounts message', () => {
    for (const err of [check('records_total_matches'), { code: '22023', message: 'line item amount mismatch' }, { code: '22023', message: 'subtotal does not equal sum of line items' }]) {
      assert.equal(saveErrorKey(err), 'record.saveInvalid');
    }
  });
  it('a permission error, an unknown rejection, and anything else', () => {
    assert.equal(saveErrorKey({ code: '42501', message: 'new row violates row-level security policy' }), 'saveError.forbidden');
    assert.equal(saveErrorKey(check('some_new_check')), 'saveError.invalid');
    assert.equal(saveErrorKey(new Error('boom')), null);
    assert.equal(saveErrorKey(undefined), null);
  });
  it('every known constraint and exception has a message in en.json', () => {
    for (const err of [...CONSTRAINTS.map(check), ...RAISED.map((message) => ({ code: '22023', message }))]) {
      const key = saveErrorKey(err);
      assert.ok(key && strings[key], `${err.message} → ${key}`);
    }
  });
});

describe('user-facing strings (FR-037)', () => {
  it('the pattern catches the text from the walkthrough', () => {
    assert.match('23514: new row for relation "line_items"', DATABASE_TEXT);
    assert.match('Error 42P01', DATABASE_TEXT);
    assert.match('code PGRST116', DATABASE_TEXT);
  });
  it('no string contains a database code or database wording', () => {
    assert.deepEqual(Object.entries(strings).filter(([, v]) => DATABASE_TEXT.test(v)), []);
  });
});
