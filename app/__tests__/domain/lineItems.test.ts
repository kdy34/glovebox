// T126/T128 — line item rows as typed in the form → rows that save_record accepts.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prepareLineItems, withTypedAmount, type EditableItem } from '../../src/domain/lineItems.ts';

const row = (over: Partial<EditableItem> = {}): EditableItem => ({
  id: 'a', item_type: 'labor', description: '', quantity: 1, unit_price_cents: null, amount_cents: null, ...over,
});

describe('prepareLineItems', () => {
  it('drops rows with no description and no amount', () => {
    const r = prepareLineItems([row(), row({ id: 'b', description: '   ', unit_price_cents: 0, amount_cents: 0 }), row({ id: 'c', description: 'Oil', unit_price_cents: 500, amount_cents: 500 })]);
    assert.deepEqual(r.items.map((i) => i.id), ['c']);
    assert.deepEqual(r.missingDescription, []);
  });

  it('keeps and reports a row with an amount but no description', () => {
    const r = prepareLineItems([row({ description: ' ', unit_price_cents: 4210, amount_cents: 4210 })]);
    assert.deepEqual(r.missingDescription, ['a']);
    assert.equal(r.items.length, 1);
  });

  it('keeps a described row without an amount, as $0.00', () => {
    const r = prepareLineItems([row({ description: ' Free inspection ' })]);
    assert.deepEqual(r.items, [row({ description: 'Free inspection', unit_price_cents: 0, amount_cents: 0 })]);
  });

  it('an amount without a unit price becomes 1 × amount', () => {
    const r = prepareLineItems([row({ description: 'Oil', quantity: 2, amount_cents: 4210 })]);
    assert.deepEqual(r.items, [row({ description: 'Oil', quantity: 1, unit_price_cents: 4210, amount_cents: 4210 })]);
  });

  it('keeps quantity × unit price when it matches the amount', () => {
    const it1 = row({ description: 'Tire', quantity: 4, unit_price_cents: 10050, amount_cents: 40200 });
    assert.deepEqual(prepareLineItems([it1]).items, [it1]);
  });

  it('a cleared amount is computed from quantity × unit price', () => {
    assert.equal(prepareLineItems([row({ description: 'Tire', quantity: 2, unit_price_cents: 500 })]).items[0]!.amount_cents, 1000);
  });

  it('a discount is never positive (line_items_sign_rule)', () => {
    const r = prepareLineItems([row({ item_type: 'discount', description: 'Coupon', unit_price_cents: 500, amount_cents: 500 })]);
    assert.deepEqual([r.items[0]!.unit_price_cents, r.items[0]!.amount_cents], [-500, -500]);
  });
});

describe('withTypedAmount', () => {
  it('sets 1 × amount when the amount differs from quantity × unit price', () => {
    assert.deepEqual(withTypedAmount(row({ quantity: 3, unit_price_cents: 100, amount_cents: 300 }), 250), row({ quantity: 1, unit_price_cents: 250, amount_cents: 250 }));
  });
  it('leaves quantity and unit price alone when the amount already matches', () => {
    const it1 = row({ quantity: 3, unit_price_cents: 100, amount_cents: 300 });
    assert.deepEqual(withTypedAmount(it1, 300), it1);
  });
  it('clearing the amount clears the unit price', () => {
    assert.deepEqual(withTypedAmount(row({ quantity: 1, unit_price_cents: 100, amount_cents: 100 }), null), row());
  });
});
