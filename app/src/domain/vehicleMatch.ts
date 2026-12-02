// FR-035 (T122): does the vehicle printed on a receipt match the vehicle the scan belongs to?
// A VIN (full, or its last 6+ characters) decides first; otherwise make/model (and year, when
// both have one). Plates aren't stored on vehicles yet, so they aren't compared.
import type { ReceiptVehicleInfo } from './extraction';

export type ReceiptVehicle = ReceiptVehicleInfo;

export interface GarageVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  vin: string | null;
  status: string;
}

export type VehicleMatch<V extends GarageVehicle = GarageVehicle> =
  | { status: 'unknown' }
  | { status: 'match' }
  /** suggested: the one other active garage vehicle that matches, or null (none or several). */
  | { status: 'mismatch'; suggested: V | null };

const MIN_VIN_SUFFIX = 6;
const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const vinOf = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** true / false when the receipt's VIN can decide for this vehicle; null when it can't. */
function vinMatches(receiptVin: string, v: GarageVehicle): boolean | null {
  const own = vinOf(v.vin);
  if (!receiptVin || !own) return null;
  return receiptVin.length >= 17 ? own === receiptVin : own.endsWith(receiptVin);
}

/** true / false from make/model/year; null when the receipt has neither make nor model. */
function descriptionMatches(r: ReceiptVehicle, v: GarageVehicle): boolean | null {
  const make = norm(r.make);
  const model = norm(r.model);
  if (!make && !model) return null;
  if (make && make !== norm(v.make)) return false;
  // "Prius Hatchback" on the receipt still matches a "Prius"; so does "Prius" for "Prius c".
  const own = norm(v.model);
  if (model && !(model.startsWith(own) || own.startsWith(model))) return false;
  if (r.year !== null && r.year !== v.year) return false;
  return true;
}

function decides(r: ReceiptVehicle, v: GarageVehicle, receiptVin: string): boolean | null {
  return vinMatches(receiptVin, v) ?? descriptionMatches(r, v);
}

export function matchVehicle<V extends GarageVehicle>(r: ReceiptVehicle, current: V, garage: readonly V[]): VehicleMatch<V> {
  const vin = vinOf(r.vin);
  const receiptVin = vin.length >= MIN_VIN_SUFFIX ? vin : '';
  const others = garage.filter((v) => v.id !== current.id && v.status === 'active');
  const matchingOthers = (test: (v: V) => boolean | null) => others.filter((v) => test(v) === true);
  const suggest = (list: V[]) => (list.length === 1 ? list[0]! : null);

  if (receiptVin) {
    const own = vinMatches(receiptVin, current);
    if (own === true) return { status: 'match' };
    const byVin = matchingOthers((v) => vinMatches(receiptVin, v));
    if (own === false || byVin.length > 0) return { status: 'mismatch', suggested: suggest(byVin) };
    // The current vehicle has no VIN and nobody else has this one: fall back to the description.
  }

  const own = descriptionMatches(r, current);
  if (own === null) return { status: 'unknown' };
  if (own) return { status: 'match' };
  return { status: 'mismatch', suggested: suggest(matchingOthers((v) => decides(r, v, ''))) };
}
