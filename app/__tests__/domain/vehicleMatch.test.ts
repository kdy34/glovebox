// T122 — FR-035: the vehicle a receipt names vs. the vehicle the scan belongs to.
// Walkthrough 2026-12-01: "Vehicle: 2009 Toyota Prius" saved to a 2026 Hyundai Sonata, no warning.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchVehicle, type ReceiptVehicle } from '../../src/domain/vehicleMatch.ts';

const prius = { id: 'prius', year: 2009, make: 'Toyota', model: 'Prius', vin: null, status: 'active' };
const sonata = { id: 'sonata', year: 2026, make: 'Hyundai', model: 'Sonata', vin: 'KMHL14JA5PA123456', status: 'active' };
const civic = { id: 'civic', year: 2018, make: 'Honda', model: 'Civic', vin: '2HGFC2F59JH512345', status: 'active' };
const garage = [prius, sonata, civic];
const none: ReceiptVehicle = { vin: null, plate: null, year: null, make: null, model: null };

describe('T122 matchVehicle', () => {
  it('no vehicle info on the receipt: unknown, no warning', () => {
    assert.deepEqual(matchVehicle(none, sonata, garage), { status: 'unknown' });
  });

  it('the walkthrough case: 2009 Toyota Prius scanned from the Sonata → mismatch, suggests the Prius', () => {
    const r = matchVehicle({ ...none, year: 2009, make: 'Toyota', model: 'Prius' }, sonata, garage);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested?.id, 'prius');
  });

  it('same year/make/model, any case and punctuation → match', () => {
    const r = matchVehicle({ ...none, year: 2026, make: 'HYUNDAI', model: 'sonata' }, sonata, garage);
    assert.deepEqual(r, { status: 'match' });
  });

  it('a trim word after the model still matches ("Prius Hatchback")', () => {
    assert.deepEqual(matchVehicle({ ...none, make: 'Toyota', model: 'Prius Hatchback' }, prius, garage), { status: 'match' });
  });

  it('make/model match but the year differs → mismatch', () => {
    const r = matchVehicle({ ...none, year: 2020, make: 'Hyundai', model: 'Sonata' }, sonata, garage);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested, null, 'nothing else in the garage matches');
  });

  it('a year alone decides nothing', () => {
    assert.deepEqual(matchVehicle({ ...none, year: 2020 }, sonata, garage), { status: 'unknown' });
  });

  it('a full VIN equal to the vehicle\'s → match, even if the model text differs', () => {
    assert.deepEqual(matchVehicle({ ...none, vin: 'KMHL14JA5PA123456', model: 'Sonta' }, sonata, garage), { status: 'match' });
  });

  it('the last 6 VIN characters match → match', () => {
    assert.deepEqual(matchVehicle({ ...none, vin: '123456' }, sonata, garage), { status: 'match' });
  });

  it('a VIN suffix of another garage vehicle → mismatch, suggests that vehicle', () => {
    const r = matchVehicle({ ...none, vin: '512345' }, sonata, garage);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested?.id, 'civic');
  });

  it('a VIN wins over year/make/model', () => {
    const r = matchVehicle({ ...none, vin: '2HGFC2F59JH512345', year: 2026, make: 'Hyundai', model: 'Sonata' }, sonata, garage);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested?.id, 'civic');
  });

  it('the current vehicle has no VIN: a receipt VIN alone is unknown unless another vehicle has it', () => {
    assert.deepEqual(matchVehicle({ ...none, vin: 'ZZZ999' }, prius, garage), { status: 'unknown' });
    const r = matchVehicle({ ...none, vin: '123456' }, prius, garage);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested?.id, 'sonata');
  });

  it('a VIN shorter than 6 characters is ignored', () => {
    assert.deepEqual(matchVehicle({ ...none, vin: '3456' }, sonata, garage), { status: 'unknown' });
  });

  it('two garage vehicles match → mismatch with no single suggestion', () => {
    const prius2 = { ...prius, id: 'prius2' };
    const r = matchVehicle({ ...none, make: 'Toyota', model: 'Prius' }, sonata, [...garage, prius2]);
    assert.equal(r.status, 'mismatch');
    assert.equal(r.status === 'mismatch' && r.suggested, null);
  });

  it('archived vehicles are never suggested', () => {
    const r = matchVehicle({ ...none, make: 'Toyota', model: 'Prius' }, sonata, [{ ...prius, status: 'archived' }, sonata]);
    assert.equal(r.status === 'mismatch' && r.suggested, null);
  });

  it('only a make that matches, no model → match; a different make → mismatch', () => {
    assert.deepEqual(matchVehicle({ ...none, make: 'Hyundai' }, sonata, garage), { status: 'match' });
    assert.equal(matchVehicle({ ...none, make: 'Toyota' }, sonata, garage).status, 'mismatch');
  });
});
