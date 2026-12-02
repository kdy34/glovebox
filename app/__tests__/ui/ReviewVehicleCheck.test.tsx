// T122 — FR-035/036 on the review: a receipt naming another vehicle warns with Move/Keep, and an
// implausible odometer is flagged with its reason. Walkthrough 2026-12-01: "2009 Toyota Prius"
// with 150,123 mi saved to a 2026 Hyundai Sonata without any warning.
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@/i18n';
import RecordForm from '../../app/record/_form';
import { draftToForm } from '@/domain/extraction';
import { ThemeProvider } from '@/ui/theme';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), selectionAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@/services/analytics', () => ({ track: jest.fn() }));
jest.mock('@/services/saveError', () => ({ reportSaveError: (_: string, __: unknown, msg: string) => msg }));
jest.mock('@/data/ids', () => ({ newId: () => `id-${Math.random().toString(36).slice(2)}` }));
const mockEnqueue = jest.fn(async (_entry: unknown) => undefined);
jest.mock('@/data/sync', () => ({ enqueue: (e: unknown) => mockEnqueue(e) }));
const mockSave = jest.fn(async (_args: unknown) => undefined);
jest.mock('@/data/repositories/records', () => ({ RecordSaveError: class extends Error {} }));

const SONATA = { id: 'sonata', nickname: 'Pearl (white)', year: 2026, make: 'Hyundai', model: 'Sonata', vin: null, status: 'active', odometer_unit: 'mi' };
const PRIUS = { id: 'prius', nickname: 'Jabbar', year: 2009, make: 'Toyota', model: 'Prius', vin: null, status: 'active', odometer_unit: 'mi' };
jest.mock('@/data/queries', () => ({
  useSaveRecord: () => ({ mutateAsync: mockSave, isPending: false }),
  useDeleteRecord: () => ({ mutateAsync: jest.fn() }),
  useRecord: () => ({ data: undefined }),
  useLineItems: () => ({ data: [] }),
  useVehicle: (id: string) => ({ data: id === 'prius' ? PRIUS : SONATA }),
  useVehicles: () => ({ data: [PRIUS, SONATA] }),
  useRecords: () => ({ data: [] }),
  useOdometerReadings: () => ({ data: [] }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;
const f = <T,>(value: T, confidence = 0.95) => ({ value, confidence });
const draftFor = (vehicle: { year: number | null; make: string | null; model: string | null }, odometer = 150123) =>
  draftToForm({
    schema_version: 2,
    is_receipt: true,
    fields: {
      shop_name: f("JOE'S AUTO REPAIR"), shop_address: f(null, 0), performed_on: f('2026-06-01'), performed_on_text: f('Jun 1, 2026'),
      odometer: f(odometer), subtotal_cents: f(6495), tax_cents: f(312), total_cents: f(6807),
      suggested_category: f('oil_change' as const), suggested_title: f('Oil change'), is_diy_purchase: f(false),
    },
    vehicle: { vin: f(null, 0), plate: f(null, 0), year: f(vehicle.year), make: f(vehicle.make), model: f(vehicle.model) },
    line_items: [{ item_type: 'part', description: '0W-20', quantity: 1, unit_price_cents: 4495, amount_cents: 4495, confidence: 0.97 },
      { item_type: 'labor', description: 'Labor', quantity: 1, unit_price_cents: 2000, amount_cents: 2000, confidence: 0.9 }],
    warnings: [],
  }, [], { today: '2026-12-01', newId: () => `d-${Math.random().toString(36).slice(2)}` });

beforeEach(() => {
  mockSave.mockClear();
  mockEnqueue.mockClear();
});

test('a receipt for another garage vehicle warns and offers Move and Keep', async () => {
  const draft = draftFor({ year: 2009, make: 'Toyota', model: 'Prius' });
  await render(
    <RecordForm vehicleId="sonata" receipt={{ attachmentId: 'att-1', extractionId: 'ext-1', draft }} onSaved={jest.fn()} onCancel={jest.fn()} />,
    { wrapper },
  );
  expect(screen.getByText('This receipt names a 2009 Toyota Prius, not Pearl (white).')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Move to Jabbar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Keep Pearl (white)' })).toBeTruthy();
});

test('Move saves to the matching vehicle and takes the receipt image along', async () => {
  const onSaved = jest.fn();
  const draft = draftFor({ year: 2009, make: 'Toyota', model: 'Prius' });
  await render(
    <RecordForm vehicleId="sonata" receipt={{ attachmentId: 'att-1', extractionId: 'ext-1', draft }} onSaved={onSaved} onCancel={jest.fn()} />,
    { wrapper },
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Move to Jabbar' }));
  expect(screen.queryByText(/This receipt names/)).toBeNull();
  expect(screen.getByText('Saving to Jabbar.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  const args = mockSave.mock.calls[0]![0] as { record: Record<string, unknown> };
  expect(args.record).toMatchObject({ vehicle_id: 'prius' });
  expect(mockEnqueue).toHaveBeenNthCalledWith(1, {
    id: 'att-1', table: 'attachments', operation: 'update', payload: { record_id: args.record.id, vehicle_id: 'prius' },
  });
  expect(onSaved).toHaveBeenCalledWith(args.record.id, 'prius');
});

test('Keep dismisses the warning and saves to the current vehicle', async () => {
  const draft = draftFor({ year: 2009, make: 'Toyota', model: 'Prius' }, 20_000);
  await render(
    <RecordForm vehicleId="sonata" receipt={{ attachmentId: 'att-1', extractionId: 'ext-1', draft }} onSaved={jest.fn()} onCancel={jest.fn()} />,
    { wrapper },
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Keep Pearl (white)' }));
  expect(screen.queryByText(/This receipt names/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  const args = mockSave.mock.calls[0]![0] as { record: Record<string, unknown> };
  expect(args.record).toMatchObject({ vehicle_id: 'sonata' });
  expect(mockEnqueue).toHaveBeenNthCalledWith(1, { id: 'att-1', table: 'attachments', operation: 'update', payload: { record_id: args.record.id } });
});

test('a matching vehicle shows no warning', async () => {
  const draft = draftFor({ year: 2026, make: 'Hyundai', model: 'Sonata' }, 12_000);
  await render(
    <RecordForm vehicleId="sonata" receipt={{ attachmentId: 'att-1', extractionId: 'ext-1', draft }} onSaved={jest.fn()} onCancel={jest.fn()} />,
    { wrapper },
  );
  expect(screen.queryByText(/This receipt names/)).toBeNull();
  expect(screen.queryByText(/Unusually high/)).toBeNull();
});

test('150,123 mi on a 2026 car is flagged with the reason, and Save still works', async () => {
  const draft = draftFor({ year: null, make: null, model: null });
  await render(
    <RecordForm vehicleId="sonata" receipt={{ attachmentId: 'att-1', extractionId: 'ext-1', draft }} onSaved={jest.fn()} onCancel={jest.fn()} />,
    { wrapper },
  );
  expect(screen.getByText('Unusually high for a 2026 vehicle (over 30,000 mi). Check the reading.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockSave).toHaveBeenCalledTimes(1);
});
