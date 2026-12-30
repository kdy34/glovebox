// Shared record form (T037): kind, category, date, odometer, shop/DIY, line items, tax, total, notes.
// With `receipt` (T057) it starts from an AI draft (or a failed scan): flagged fields, the
// mismatch banner, a duplicate prompt, and on save it links the image and records corrections.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Alert, Pressable, ScrollView, View, type TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatCents, lineAmountCents } from '@/domain/money';
import { prepareLineItems, withTypedAmount, type EditableItem } from '@/domain/lineItems';
import { recordAmounts } from '@/domain/recordAmounts';
import { SERVICE_CATEGORIES, EXPENSE_CATEGORIES, categoryLabelKey, kindOf, type Category, type RecordKind } from '@/domain/categories';
import { useSaveRecord, useRecord, useLineItems, useDeleteRecord, useVehicle, useVehicles, useRecords, useOdometerReadings } from '@/data/queries';
import { correctedFields, formTotalsMismatch, type DraftForm, type FormFlag } from '@/domain/extraction';
import { findLikelyDuplicate } from '@/domain/duplicates';
import { enqueue } from '@/data/sync';
import { attachmentLink, extractionCorrections } from '@/data/writes';
import { track } from '@/services/analytics';
import type { LineItemInput, RecordInput } from '@/data/repositories/records';
import { Button, Card, DateField, Divider, MoneyField, Screen, Text, TextField, FormKeyboardAvoider } from '@/ui/components';
import { useTheme } from '@/ui/theme';
import { reportSaveError } from '@/services/saveError';
import { newId } from '@/data/ids';
import { todayLocal } from '@/domain/dates';
import { matchVehicle, type ReceiptVehicle } from '@/domain/vehicleMatch';
import { checkRecordOdometer, type DistanceUnit, type Reading } from '@/domain/odometer';
import { formatDueDate, formatDistance, vehicleLabel } from '@/features/reminders/format';

/** A record that starts from a receipt scan (T057). */
export interface ReceiptContext {
  /** The uploaded image; linked to the record on save. null if the upload failed. */
  attachmentId: string | null;
  /** Set when the AI produced a draft. */
  extractionId: string | null;
  draft: DraftForm | null;
  /** Pick → draft time, for the scan_succeeded latency bucket. */
  latencyMs?: number;
}

interface Props {
  vehicleId?: string;
  recordId?: string;
  /** vehicleId: where it was saved (T122: a receipt draft can be moved to another vehicle). */
  onSaved: (id: string, vehicleId: string) => void;
  onDeleted?: () => void;
  onCancel: () => void;
  receipt?: ReceiptContext;
  /** Shown above the form (receipt preview, fallback message). */
  header?: ReactNode;
  /** T065 "Log it": start a new record in this category. */
  initialCategory?: string;
}

function LineItemRow({ item, onChange, onRemove, flagged, autoFocus, error, descriptionRef }: {
  item: EditableItem;
  onChange: (updated: EditableItem) => void;
  onRemove: () => void;
  flagged?: boolean;
  autoFocus?: boolean;
  /** Shown under the description (T126). */
  error?: string;
  descriptionRef?: Ref<TextInput>;
}) {
  const t = useTheme();
  const { t: tr } = useTranslation();

  const updateQtyOrPrice = (qty: number, price: number | null) => {
    const amount = price !== null ? lineAmountCents(qty, price) : null;
    onChange({ ...item, quantity: qty, unit_price_cents: price, amount_cents: amount });
  };

  return (
    <View style={{ gap: t.spacing.sm }}>
      <View style={{ flexDirection: 'row', gap: t.spacing.sm, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <TextField
            ref={descriptionRef}
            error={error}
            maxLength={200}
            label={tr('record.descriptionLabel')}
            value={item.description}
            onChangeText={(v) => onChange({ ...item, description: v })}
            accessibilityLabel={tr('record.descriptionLabel')}
            flagged={flagged}
            autoFocus={autoFocus}
          />
        </View>
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={tr('record.removeItem')}
          hitSlop={8}
          style={{ padding: t.spacing.xs, marginTop: t.spacing.lg }}
        >
          <Text variant="body" color="dangerText">×</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={tr('record.quantityLabel')}
            value={String(item.quantity)}
            onChangeText={(v) => {
              const q = parseFloat(v) || 1;
              updateQtyOrPrice(q, item.unit_price_cents);
            }}
            keyboardType="decimal-pad"
            accessibilityLabel={tr('record.quantityLabel')}
          />
        </View>
        <View style={{ flex: 2 }}>
          <MoneyField
            label={tr('record.unitPriceLabel')}
            cents={item.unit_price_cents}
            onChangeCents={(c) => updateQtyOrPrice(item.quantity, c)}
            accessibilityLabel={tr('record.unitPriceLabel')}
          />
        </View>
        <View style={{ flex: 2 }}>
          <MoneyField
            label={tr('record.amountLabel')}
            cents={item.amount_cents}
            onChangeCents={(c) => onChange(withTypedAmount(item, c))}
            allowNegative={item.item_type === 'discount'}
            accessibilityLabel={tr('record.amountLabel')}
            flagged={flagged}
          />
        </View>
      </View>
    </View>
  );
}

export default function RecordForm({ vehicleId: propVehicleId, recordId, onSaved, onDeleted, onCancel, receipt, header, initialCategory }: Props) {
  const { t: tr } = useTranslation();
  const t = useTheme();
  const { mutateAsync: save, isPending } = useSaveRecord();
  const { mutateAsync: deleteRecord } = useDeleteRecord();
  const { data: existing } = useRecord(recordId ?? '');
  const { data: existingItems = [] } = useLineItems(recordId ?? '');

  const draft = receipt?.draft ?? null;
  const startVehicleId = propVehicleId ?? existing?.vehicle_id ?? '';
  // T122 (FR-035): the receipt names another vehicle → the user may move the draft there.
  const [movedTo, setMovedTo] = useState<string | null>(null);
  const [vehicleKept, setVehicleKept] = useState(false);
  const vehicleId = movedTo ?? startVehicleId;
  const { data: startVehicle } = useVehicle(startVehicleId);
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: garage = [] } = useVehicles();
  const { data: vehicleRecords = [] } = useRecords(receipt ? vehicleId : '');
  const { data: odometerRows = [] } = useOdometerReadings(vehicleId);
  const vehicleCheck = useMemo(() => {
    if (!draft || !startVehicle || movedTo || vehicleKept) return null;
    const r = matchVehicle(draft.receiptVehicle as ReceiptVehicle, startVehicle, garage);
    return r.status === 'mismatch' ? r : null;
  }, [draft, startVehicle, garage, movedTo, vehicleKept]);

  const today = todayLocal();

  // Form state
  // A receipt draft seeds the initial state (it is known at mount).
  const startCategory = (SERVICE_CATEGORIES as readonly string[]).includes(initialCategory ?? '') || (EXPENSE_CATEGORIES as readonly string[]).includes(initialCategory ?? '')
    ? (initialCategory as Category) : null;
  const [kind, setKind] = useState<RecordKind>(draft?.kind ?? (startCategory ? kindOf(startCategory) : 'service'));
  const [category, setCategory] = useState<Category>(draft?.category ?? startCategory ?? 'oil_change');
  const [date, setDate] = useState(draft?.performedOn ?? today);
  const [odometer, setOdometer] = useState(draft?.odometer ?? '');
  const [shopName, setShopName] = useState(draft?.shopName ?? '');
  const [shopAddress, setShopAddress] = useState(draft?.shopAddress ?? '');
  const [isDiy, setIsDiy] = useState(draft?.isDiy ?? false);
  const [taxCents, setTaxCents] = useState<number | null>(draft?.taxCents ?? null);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<EditableItem[]>(draft?.items ?? []);
  // T108: without line items the user enters the total (e.g. fuel); a draft brings the printed one.
  const [enteredTotalCents, setEnteredTotalCents] = useState<number | null>(draft && draft.items.length === 0 ? draft.receiptTotalCents : null);
  // FR-013: fields to check; a flag clears once the user edits that field.
  const [flags, setFlags] = useState<ReadonlySet<FormFlag>>(new Set(draft?.flags ?? []));
  const unflag = (f: FormFlag) => setFlags((prev) => { if (!prev.has(f)) return prev; const n = new Set(prev); n.delete(f); return n; });
  const firstTextFlag = draft?.flags.find((f) => f === 'odometer' || f === 'shop_name' || f === 'shop_address' || f === 'tax_cents' || f.startsWith('item:'));

  // Prefill from existing record — multiple setState calls per effect is intentional here
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!existing) return;
    setKind(existing.kind as RecordKind);
    setCategory(existing.category as Category);
    setDate(existing.performed_on);
    setOdometer(existing.odometer ? String(existing.odometer) : '');
    setShopName(existing.shop_name ?? '');
    setShopAddress(existing.shop_address ?? '');
    setIsDiy(existing.is_diy);
    setTaxCents(existing.tax_cents);
    setEnteredTotalCents(existing.total_cents);
    setNotes(existing.notes ?? '');
  }, [existing]);

  useEffect(() => {
    if (!existingItems.length) return;
    setItems(existingItems.map((it) => ({
      id: it.id,
      item_type: it.item_type as EditableItem['item_type'],
      description: it.description,
      quantity: it.quantity,
      unit_price_cents: it.unit_price_cents,
      amount_cents: it.amount_cents,
    })));
  }, [existingItems]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const categories = kind === 'service' ? SERVICE_CATEGORIES : EXPENSE_CATEGORIES;

  const handleSetKind = (k: RecordKind) => {
    setKind(k);
    if (k === 'service' && !SERVICE_CATEGORIES.includes(category as typeof SERVICE_CATEGORIES[number])) {
      setCategory('oil_change');
    } else if (k === 'expense' && !EXPENSE_CATEGORIES.includes(category as typeof EXPENSE_CATEGORIES[number])) {
      setCategory('fuel');
    }
  };

  // T126/T127: blank rows don't count, so the Total stays editable until a row has content.
  const { items: filledItems, missingDescription } = useMemo(() => prepareLineItems(items), [items]);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const descriptionInputs = useRef(new Map<string, TextInput>());
  const amounts = useMemo(() => recordAmounts({ items: filledItems, taxCents, enteredTotalCents }), [filledItems, taxCents, enteredTotalCents]);
  const itemized = filledItems.length > 0;
  const subtotalCents = amounts.ok ? amounts.subtotalCents : 0;
  const totalCents = amounts.ok ? amounts.totalCents : itemized ? 0 : (enteredTotalCents ?? 0);

  const addItem = () => {
    setItems((prev) => [...prev, {
      id: newId(),
      item_type: 'labor',
      description: '',
      quantity: 1,
      unit_price_cents: null,
      amount_cents: null,
    }]);
  };

  const mismatch = draft && itemized ? formTotalsMismatch(subtotalCents, taxCents, draft.receiptTotalCents) : false;

  // T122 (FR-036): a warning under the odometer, never a block.
  const unit: DistanceUnit = vehicle?.odometer_unit === 'km' ? 'km' : 'mi';
  const odometerWarning = useMemo(() => {
    const value = parseInt(odometer.replace(/,/g, ''), 10);
    if (!(value > 0) || !vehicle) return null;
    const readings: Reading[] = odometerRows
      .filter((r) => !recordId || r.record_id !== recordId)
      .map((r) => ({ value: r.value, unit: r.unit === 'km' ? 'km' : 'mi', readOn: r.read_on, isExcluded: r.is_excluded }));
    const check = checkRecordOdometer(readings, { value, readOn: date }, { year: vehicle.year ?? null, unit }, today);
    if (check.ok) return null;
    if (check.warning === 'below_earlier') {
      return tr('record.odometerBelowEarlier', { previous: formatDistance(check.previous, unit), date: formatDueDate(check.previousOn) });
    }
    if (check.warning === 'above_later') {
      return tr('record.odometerAboveLater', { next: formatDistance(check.next, unit), date: formatDueDate(check.nextOn) });
    }
    return tr('record.odometerAboveModelYear', { year: vehicle.year, ceiling: formatDistance(check.ceiling, unit) });
  }, [odometer, vehicle, odometerRows, recordId, date, unit, today, tr]);

  const receiptVehicleText = (() => {
    const rv = draft?.receiptVehicle;
    if (!rv) return '';
    const described = [rv.year, rv.make, rv.model].filter((x) => x !== null && x !== '').join(' ');
    return described || (rv.vin ? tr('record.vehicleReceiptVin', { vin: rv.vin.slice(-6) }) : '');
  })();

  /** The form as a DraftForm, to compare with the AI draft (corrected_fields, SC-003). */
  const currentAsDraft = (): DraftForm | null => draft && ({
    ...draft, kind, category, performedOn: date, odometer, shopName, shopAddress, isDiy, taxCents,
    items: filledItems,
  });

  const doSave = useCallback(async () => {
    if (!vehicleId) return;
    const id = recordId ?? newId();
    const odomNum = odometer ? parseInt(odometer.replace(/,/g, ''), 10) : null;

    const record: RecordInput = {
      id,
      vehicle_id: vehicleId,
      kind,
      category,
      // The AI's title ("Oil change + rotation") while the user keeps its category.
      title: draft?.title && category === draft.category ? draft.title : tr(categoryLabelKey(category)),
      performed_on: date,
      odometer: odomNum ?? null,
      shop_name: isDiy ? null : (shopName.trim() || null),
      shop_address: isDiy ? null : (shopAddress.trim() || null),
      is_diy: isDiy,
      currency: 'USD',
      subtotal_cents: subtotalCents,
      tax_cents: taxCents ?? 0,
      total_cents: totalCents,
      notes: notes.trim() || null,
      source: receipt?.extractionId ? 'ai' : 'manual',
      extraction_id: receipt?.extractionId ?? null,
    };

    const lineItems: LineItemInput[] = filledItems.map((it, i) => ({ ...it, position: i }));

    try {
      await save({ record, items: lineItems });
      // Queued after the record, so the outbox sends them in order (also offline).
      if (receipt?.attachmentId) await enqueue(attachmentLink(receipt.attachmentId, id, movedTo ?? undefined));
      const now = currentAsDraft();
      if (receipt?.extractionId && draft && now) {
        const corrected = correctedFields(draft, now);
        await enqueue(extractionCorrections(receipt.extractionId, corrected));
        const ms = receipt.latencyMs ?? 0;
        track('scan_succeeded', { latency_bucket: ms < 5000 ? '<5s' : ms <= 15000 ? '5-15s' : '>15s', corrected_fields: corrected.length });
      }
      onSaved(id, vehicleId);
    } catch (err) {
      // Validation / DB errors are never queued (T097): tell the user so they can fix the record.
      Alert.alert(tr('common.error'), reportSaveError('record', err, tr('record.saveError')));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- currentAsDraft reads the same state
  }, [vehicleId, movedTo, recordId, kind, category, date, odometer, isDiy, shopName, shopAddress, subtotalCents, taxCents, totalCents, notes, filledItems, save, tr, onSaved, receipt, draft]);

  const handleSave = useCallback(async () => {
    if (!vehicleId) return;
    if (missingDescription.length > 0) {
      setSaveAttempted(true);
      descriptionInputs.current.get(missingDescription[0]!)?.focus();
      return;
    }
    if (!amounts.ok) {
      if (amounts.reason === 'tax_exceeds_total') Alert.alert(tr('record.taxExceedsTitle'), tr('record.taxExceedsBody'));
      else if (amounts.reason === 'zero_total') Alert.alert(tr('record.zeroTotalTitle'), tr('record.zeroTotalBody'));
      else Alert.alert(tr('record.noAmountTitle'), tr('record.noAmountBody'));
      return;
    }
    if (receipt) {
      const dup = findLikelyDuplicate(
        { vehicleId, performedOn: date, totalCents, shopName: isDiy ? null : shopName.trim() || null, sha256: null },
        vehicleRecords, [], recordId,
      );
      if (dup) {
        Alert.alert(tr('record.duplicateTitle'), tr('record.duplicateBody'), [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('record.saveAnyway'), onPress: () => void doSave() },
        ]);
        return;
      }
    }
    await doSave();
  }, [vehicleId, missingDescription, amounts, receipt, date, totalCents, isDiy, shopName, vehicleRecords, recordId, doSave, tr]);

  const handleDelete = () => {
    Alert.alert(
      tr('record.deleteTitle'),
      tr('record.deleteBody'),
      [
        { text: tr('common.cancel'), style: 'cancel' },
        {
          text: tr('record.deleteConfirm'),
          style: 'destructive',
          onPress: async () => {
            if (!recordId || !vehicleId) return;
            await deleteRecord({ id: recordId, vehicleId });
            onDeleted?.();
          },
        },
      ],
    );
  };

  return (
    <FormKeyboardAvoider>
      <Screen
        scroll
        footer={<Button title={tr('common.save')} onPress={() => void handleSave()} loading={isPending} />}
      >
        {header}
        {vehicleCheck && startVehicle ? (
          <Card accessibilityLiveRegion="polite" style={{ borderWidth: 2, borderColor: t.colors.accent }}>
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="callout">{tr('record.vehicleMismatch', { receipt: receiptVehicleText, current: vehicleLabel(startVehicle) })}</Text>
              {vehicleCheck.suggested ? null : <Text variant="footnote" color="textMuted">{tr('record.vehicleMismatchNoMatch')}</Text>}
              {vehicleCheck.suggested ? (
                <Button
                  title={tr('record.moveToVehicle', { name: vehicleLabel(vehicleCheck.suggested) })}
                  onPress={() => setMovedTo(vehicleCheck.suggested!.id)}
                />
              ) : null}
              <Button
                title={tr('record.keepVehicle', { name: vehicleLabel(startVehicle) })}
                variant="secondary"
                onPress={() => setVehicleKept(true)}
              />
            </View>
          </Card>
        ) : null}
        {movedTo && vehicle ? (
          <Text variant="footnote" color="textMuted" accessibilityLiveRegion="polite">{tr('record.savingToVehicle', { name: vehicleLabel(vehicle) })}</Text>
        ) : null}
        {draft ? (
          <Card>
            <View style={{ gap: t.spacing.xs }}>
              <Text variant="callout">{tr('record.aiDraftNote')}</Text>
              {flags.size > 0 ? <Text variant="callout" color="accentText">{tr('record.checkFields', { count: flags.size })}</Text> : null}
              {draft.warnings.filter((w) => w !== 'totals_mismatch' && w !== 'date_ambiguous').map((w) => (
                <Text key={w} variant="footnote" color="textMuted">{tr(`scan.warning.${w}`)}</Text>
              ))}
            </View>
          </Card>
        ) : null}

        {/* Kind toggle */}
        <View>
          <Text variant="footnote" color="textMuted" style={{ marginBottom: t.spacing.xs }}>{tr('record.kindLabel')}</Text>
          <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
            {(['service', 'expense'] as const).map((k) => (
              <Button
                key={k}
                title={k === 'service' ? tr('record.kindService') : tr('record.kindExpense')}
                variant={kind === k ? 'primary' : 'secondary'}
                onPress={() => handleSetKind(k)}
                style={{ flex: 1 }}
              />
            ))}
          </View>
        </View>

        {/* Category */}
        <View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: t.spacing.xs }}>
            <Text variant="footnote" color="textMuted">{tr('record.categoryLabel')}</Text>
            {flags.has('category') ? <Text variant="caption" color="accentText">{tr('common.pleaseCheck')}</Text> : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -t.spacing.lg }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.xs }}>
            {categories.map((c) => (
              <Pressable
                key={c}
                onPress={() => { setCategory(c as Category); unflag('category'); }}
                accessibilityRole="button"
                accessibilityState={{ selected: category === c }}
                style={{
                  paddingHorizontal: t.spacing.md,
                  paddingVertical: t.spacing.xs,
                  borderRadius: t.radius.pill,
                  backgroundColor: category === c ? t.colors.primary : t.colors.surfaceAlt,
                }}
              >
                <Text variant="caption" color={category === c ? 'onPrimary' : 'text'}>{tr(categoryLabelKey(c as Category))}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <DateField
          label={tr('record.dateLabel')}
          value={date}
          onChange={(d) => { setDate(d); unflag('performed_on'); }}
          maxDate={today}
          flagged={flags.has('performed_on')}
          accessibilityLabel={tr('record.dateLabel')}
        />

        <TextField
          label={tr('record.odometerOptional', { label: tr('record.odometerLabel'), unit: vehicle?.odometer_unit ?? 'mi' })}
          value={odometer}
          onChangeText={(v) => { setOdometer(v); unflag('odometer'); }}
          flagged={flags.has('odometer') || odometerWarning !== null}
          hint={odometerWarning ?? undefined}
          autoFocus={firstTextFlag === 'odometer'}
          keyboardType="number-pad"
          accessibilityLabel={tr('record.odometerLabel')}
        />

        {/* Shop / DIY */}
        <View style={{ gap: t.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <TextField
              label={tr('record.shopLabel')}
              hint={tr('record.shopHint')}
              value={isDiy ? '' : shopName}
              onChangeText={(v) => { setShopName(v); unflag('shop_name'); }}
              flagged={flags.has('shop_name') && !isDiy}
              autoFocus={firstTextFlag === 'shop_name' && !isDiy}
              editable={!isDiy}
              style={{ flex: 1, opacity: isDiy ? 0.5 : 1 }}
              accessibilityLabel={tr('record.shopLabel')}
            />
          </View>
          {receipt && !isDiy ? (
            <TextField
              label={tr('record.addressLabel')}
              value={shopAddress}
              onChangeText={(v) => { setShopAddress(v); unflag('shop_address'); }}
              flagged={flags.has('shop_address')}
              autoFocus={firstTextFlag === 'shop_address'}
              accessibilityLabel={tr('record.addressLabel')}
            />
          ) : null}
          <Pressable
            onPress={() => { setIsDiy(!isDiy); unflag('is_diy'); }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isDiy }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}
          >
            <View style={{
              width: 22, height: 22, borderRadius: 4,
              borderWidth: isDiy ? 0 : 1.5,
              borderColor: t.colors.border,
              backgroundColor: isDiy ? t.colors.primary : 'transparent',
              alignItems: 'center', justifyContent: 'center',
            }}>
              {isDiy && <Text variant="caption" color="onPrimary">✓</Text>}
            </View>
            <Text variant="body">{tr('record.diyToggle')}</Text>
            {flags.has('is_diy') ? <Text variant="caption" color="accentText">{tr('common.pleaseCheck')}</Text> : null}
          </Pressable>
        </View>

        {/* Line items */}
        <View style={{ gap: t.spacing.sm }}>
          <Text variant="footnote" color="textMuted">{tr('record.lineItemsLabel')}</Text>
          <Card padded>
            {items.map((item, i) => (
              <View key={item.id}>
                {i > 0 && <Divider />}
                <LineItemRow
                  item={item}
                  onChange={(updated) => { setItems((prev) => prev.map((it) => it.id === updated.id ? updated : it)); unflag(`item:${item.id}`); }}
                  onRemove={() => setItems((prev) => prev.filter((it) => it.id !== item.id))}
                  flagged={flags.has(`item:${item.id}`)}
                  autoFocus={firstTextFlag === `item:${item.id}`}
                  error={saveAttempted && missingDescription.includes(item.id) ? tr('record.itemNeedsDescription') : undefined}
                  descriptionRef={(el) => { if (el) descriptionInputs.current.set(item.id, el); else descriptionInputs.current.delete(item.id); }}
                />
              </View>
            ))}
            <Button title={tr('record.addLineItem')} variant="ghost" onPress={addItem} style={{ marginTop: t.spacing.sm }} />
          </Card>
        </View>

        {/* Totals */}
        <Card padded>
          <View style={{ gap: t.spacing.sm }}>
            <MoneyField
              label={tr('record.taxLabel')}
              cents={taxCents}
              onChangeCents={(c) => { setTaxCents(c); unflag('tax_cents'); }}
              accessibilityLabel={tr('record.taxLabel')}
              flagged={flags.has('tax_cents')}
              autoFocus={firstTextFlag === 'tax_cents'}
            />
            <Divider />
            {itemized ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text variant="headline">{tr('record.totalLabel')}</Text>
                <Text variant="headline" tabular>{formatCents(totalCents)}</Text>
              </View>
            ) : (
              <MoneyField
                label={tr('record.totalLabel')}
                hint={tr('record.totalHint')}
                cents={enteredTotalCents}
                onChangeCents={setEnteredTotalCents}
                accessibilityLabel={tr('record.totalLabel')}
              />
            )}
            {mismatch && draft?.receiptTotalCents != null ? (
              <Text variant="footnote" color="accentText" accessibilityLiveRegion="polite">
                {tr('record.mismatch', { receipt: formatCents(draft.receiptTotalCents), computed: formatCents(totalCents) })}
              </Text>
            ) : null}
          </View>
        </Card>

        <TextField
          label={tr('record.notesLabel')}
          value={notes}
          onChangeText={setNotes}
          multiline
          numberOfLines={3}
          style={{ minHeight: 72, textAlignVertical: 'top' }}
          accessibilityLabel={tr('record.notesLabel')}
        />

        {recordId && (
          <>
            <Divider />
            <Button title={tr('record.deleteConfirm')} variant="destructive" onPress={handleDelete} />
          </>
        )}

        <Button title={tr('common.cancel')} variant="ghost" onPress={onCancel} />
      </Screen>
    </FormKeyboardAvoider>
  );
}
