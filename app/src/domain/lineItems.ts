// Line item rows as typed in the record form → rows save_record accepts (T126, T128).
import { lineAmountCents } from './money';

export interface EditableItem {
  id: string;
  item_type: 'part' | 'labor' | 'fee' | 'discount';
  description: string;
  quantity: number;
  unit_price_cents: number | null;
  amount_cents: number | null;
}

export type PreparedItem = EditableItem & { unit_price_cents: number; amount_cents: number };

const isBlank = (it: EditableItem) => !it.description.trim() && !it.amount_cents && !it.unit_price_cents;

/** The typed amount wins: if it isn't quantity × unit price, the row becomes 1 × amount. */
export function withTypedAmount<T extends EditableItem>(item: T, amountCents: number | null): T {
  if (amountCents === null) return { ...item, unit_price_cents: null, amount_cents: null };
  if (item.unit_price_cents !== null && lineAmountCents(item.quantity, item.unit_price_cents) === amountCents) {
    return { ...item, amount_cents: amountCents };
  }
  return { ...item, quantity: 1, unit_price_cents: amountCents, amount_cents: amountCents };
}

function normalize(it: EditableItem): PreparedItem {
  const sign = (cents: number) => (it.item_type === 'discount' && cents !== 0 ? -Math.abs(cents) : cents);
  const unit = it.unit_price_cents === null ? null : sign(it.unit_price_cents);
  const amount = it.amount_cents === null ? lineAmountCents(it.quantity, unit ?? 0) : sign(it.amount_cents);
  const row = withTypedAmount({ ...it, description: it.description.trim(), unit_price_cents: unit }, amount);
  return { ...row, unit_price_cents: row.unit_price_cents ?? 0, amount_cents: amount };
}

/**
 * Drops blank rows (no description, no amount) and normalizes the rest. `missingDescription`
 * lists rows with an amount but no description: the form must ask for one before saving.
 */
export function prepareLineItems(rows: readonly EditableItem[]): { items: PreparedItem[]; missingDescription: string[] } {
  const items = rows.filter((it) => !isBlank(it)).map(normalize);
  return { items, missingDescription: items.filter((it) => !it.description).map((it) => it.id) };
}
