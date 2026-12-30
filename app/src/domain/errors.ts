// T102 — turn any thrown value into readable text, for logs and the dev-only error detail.
// Pure TypeScript (constitution: no React Native imports in src/domain).

interface PostgrestLike {
  message: string;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
}

function isPostgrestLike(e: unknown): e is PostgrestLike {
  return typeof e === 'object' && e !== null && typeof (e as { message?: unknown }).message === 'string';
}

export function describeError(err: unknown): string {
  if (err === undefined || err === null) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err instanceof Error && !(err as { code?: unknown }).code) return err.message;
  if (isPostgrestLike(err)) {
    const head = err.code ? `${err.code}: ${err.message}` : err.message;
    const extra = [err.details, err.hint ? `hint: ${err.hint}` : null].filter(Boolean).join('; ');
    return extra ? `${head} (${extra})` : head;
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

const CHECK_KEYS: Record<string, string> = {
  line_items_description_check: 'saveError.itemDescription',
  line_items_quantity_check: 'saveError.itemQuantity',
  line_items_sign_rule: 'saveError.itemSign',
  line_items_amount_cents_check: 'saveError.amountTooLarge',
  line_items_unit_price_cents_check: 'saveError.amountTooLarge',
  records_total_matches: 'record.saveInvalid',
  records_category_matches_kind: 'saveError.category',
  service_records_subtotal_cents_check: 'saveError.amountTooLarge',
  service_records_total_cents_check: 'saveError.amountTooLarge',
  service_records_tax_cents_check: 'saveError.tax',
  service_records_performed_on_check: 'saveError.date',
  service_records_odometer_check: 'saveError.odometer',
  service_records_shop_name_check: 'saveError.shopName',
  service_records_shop_address_check: 'saveError.shopAddress',
  service_records_notes_check: 'saveError.notes',
  odometer_readings_read_on_check: 'saveError.date',
  odometer_readings_value_check: 'saveError.odometer',
  vehicles_make_check: 'saveError.make',
  vehicles_model_check: 'saveError.model',
  vehicles_nickname_check: 'saveError.nickname',
  vehicles_trim_check: 'saveError.trim',
  vehicles_vin_check: 'saveError.vin',
  vehicles_year_check: 'saveError.year',
};
// save_record's own exceptions (errcode 22023).
const RAISED_KEYS: Record<string, string> = {
  'line item amount mismatch': 'record.saveInvalid',
  'subtotal does not equal sum of line items': 'record.saveInvalid',
};

/**
 * FR-037 (T129): the i18n key of the plain message for a rejected save, or null when the caller's
 * own "could not save" text fits. Constraints the user can't act on (kind, currency, ...) and
 * unknown ones get a general message. Never return database text from here.
 */
export function saveErrorKey(err: unknown): string | null {
  const code = errorCode(err);
  if (code === '42501') return 'saveError.forbidden';
  if (code !== '23514' && code !== '22023') return null;
  const message = isPostgrestLike(err) ? err.message : '';
  const constraint = /constraint "([^"]+)"/.exec(message)?.[1] ?? '';
  return CHECK_KEYS[constraint] ?? RAISED_KEYS[message] ?? 'saveError.invalid';
}

export function errorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : '';
}
