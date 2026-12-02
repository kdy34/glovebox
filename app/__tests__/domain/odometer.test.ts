// T028 — odometer validation (US1, edge cases: rollback, km).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkNewReading, latestIncluded, toMiles, type Reading } from '../../src/domain/odometer.ts';

const readings: Reading[] = [
  { value: 150000, unit: 'mi', readOn: '2026-06-01', isExcluded: false },
  { value: 151500, unit: 'mi', readOn: '2026-08-01', isExcluded: false },
  { value: 999999, unit: 'mi', readOn: '2026-09-01', isExcluded: true }, // typo the user excluded
];

describe('latestIncluded', () => {
  it('returns the newest reading that is not excluded', () => {
    assert.equal(latestIncluded(readings)?.value, 151500);
  });
  it('returns undefined when there are no readings', () => {
    assert.equal(latestIncluded([]), undefined);
  });
});

describe('checkNewReading', () => {
  it('is ok when the value increases', () => {
    assert.deepEqual(checkNewReading(readings, { value: 152000, unit: 'mi', readOn: '2026-10-01' }), { ok: true });
  });
  it('warns on rollback (lower than the latest reading on or before that date)', () => {
    assert.deepEqual(checkNewReading(readings, { value: 140000, unit: 'mi', readOn: '2026-10-01' }), {
      ok: false,
      warning: 'rollback',
      previous: 151500,
    });
  });
  it('allows back-dated readings that fit between existing ones', () => {
    assert.deepEqual(checkNewReading(readings, { value: 150700, unit: 'mi', readOn: '2026-07-01' }), { ok: true });
  });
  it('warns on an implausible jump (> 5,000 mi/day)', () => {
    const r = checkNewReading(readings, { value: 300000, unit: 'mi', readOn: '2026-08-02' });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.warning, 'implausible_jump');
  });
  it('compares across units', () => {
    // 245,000 km ≈ 152,236 mi → not a rollback
    assert.deepEqual(checkNewReading(readings, { value: 245000, unit: 'km', readOn: '2026-10-01' }), { ok: true });
  });
});

describe('toMiles', () => {
  it('converts km to miles', () => {
    assert.equal(Math.round(toMiles(100, 'km')), 62);
    assert.equal(toMiles(100, 'mi'), 100);
  });
});

// ═══ T122 — FR-036: implausible odometer on a record (review and record form) ═══
import { checkRecordOdometer, modelYearCeiling } from '../../src/domain/odometer.ts';

describe('T122 modelYearCeiling', () => {
  it('30,000 mi per year of age, the model year counting as one', () => {
    assert.equal(modelYearCeiling(2026, 'mi', '2026-12-01'), 30_000);
    assert.equal(modelYearCeiling(2027, 'mi', '2026-12-01'), 30_000, 'next model year sold early: still one year');
    assert.equal(modelYearCeiling(2009, 'mi', '2026-12-01'), 18 * 30_000);
  });
  it('48,000 km per year for km vehicles', () => {
    assert.equal(modelYearCeiling(2025, 'km', '2026-03-01'), 2 * 48_000);
  });
});

describe('T122 checkRecordOdometer', () => {
  const r = (value: number, readOn: string, isExcluded = false): Reading => ({ value, unit: 'mi', readOn, isExcluded });
  const sonata = { year: 2026, unit: 'mi' as const };
  const old = { year: 2009, unit: 'mi' as const };

  it('the walkthrough case: 150,123 mi on a 2026 car is above the model-year ceiling', () => {
    assert.deepEqual(checkRecordOdometer([], { value: 150_123, readOn: '2026-06-01' }, sonata, '2026-12-01'), {
      ok: false, warning: 'above_model_year', ceiling: 30_000,
    });
  });

  it('below a reading on an earlier date', () => {
    assert.deepEqual(checkRecordOdometer([r(152_000, '2026-05-01')], { value: 150_123, readOn: '2026-06-01' }, old, '2026-12-01'), {
      ok: false, warning: 'below_earlier', previous: 152_000, previousOn: '2026-05-01',
    });
  });

  it('above a reading on a later date', () => {
    assert.deepEqual(checkRecordOdometer([r(149_000, '2026-07-01')], { value: 150_123, readOn: '2026-06-01' }, old, '2026-12-01'), {
      ok: false, warning: 'above_later', next: 149_000, nextOn: '2026-07-01',
    });
  });

  it('fits the timeline and the model year: ok', () => {
    const history = [r(149_000, '2026-05-01'), r(151_000, '2026-07-01')];
    assert.deepEqual(checkRecordOdometer(history, { value: 150_123, readOn: '2026-06-01' }, old, '2026-12-01'), { ok: true });
  });

  it('excluded readings are ignored', () => {
    assert.deepEqual(checkRecordOdometer([r(160_000, '2026-05-01', true)], { value: 150_123, readOn: '2026-06-01' }, old, '2026-12-01'), { ok: true });
  });

  it('no model year known: only the timeline is checked', () => {
    assert.deepEqual(checkRecordOdometer([], { value: 150_123, readOn: '2026-06-01' }, { year: null, unit: 'mi' }, '2026-12-01'), { ok: true });
  });
});
