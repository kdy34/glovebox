// T126, T128, T129 — line item rows on save, and what the user sees when the server rejects a record.
// Uses the real reportSaveError; only Sentry is mocked.
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Alert } from 'react-native';
import '@/i18n';
import RecordForm from '../../app/record/_form';
import { ThemeProvider } from '@/ui/theme';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), selectionAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@/services/analytics', () => ({ track: jest.fn() }));
jest.mock('@/services/sentry', () => ({ captureError: jest.fn() }));
jest.mock('@/data/ids', () => ({ newId: () => `id-${Math.random().toString(36).slice(2)}` }));
const mockEnqueue = jest.fn(async (_entry: unknown) => undefined);
jest.mock('@/data/sync', () => ({ enqueue: (e: unknown) => mockEnqueue(e) }));
const mockSave = jest.fn(async (_args: unknown) => undefined);
jest.mock('@/data/repositories/records', () => ({ RecordSaveError: class extends Error {} }));
jest.mock('@/data/queries', () => ({
  useVehicles: () => ({ data: [] }),
  useOdometerReadings: () => ({ data: [] }),
  useSaveRecord: () => ({ mutateAsync: mockSave, isPending: false }),
  useDeleteRecord: () => ({ mutateAsync: jest.fn() }),
  useRecord: () => ({ data: undefined }),
  useLineItems: () => ({ data: [] }),
  useVehicle: () => ({ data: { odometer_unit: 'mi' } }),
  useRecords: () => ({ data: [] }),
}));

import { captureError } from '@/services/sentry';

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;
type Saved = { record: Record<string, unknown>; items: Record<string, unknown>[] };
const saved = () => mockSave.mock.calls[0]![0] as unknown as Saved;
const MISSING = 'Describe this item, or clear its amount.';

beforeEach(async () => {
  mockSave.mockReset();
  mockSave.mockResolvedValue(undefined);
  await render(<RecordForm vehicleId="v1" onSaved={jest.fn()} onCancel={jest.fn()} />, { wrapper });
  await fireEvent.press(screen.getByRole('button', { name: 'Add line item' }));
});

test('T126: an amount without a description shows an inline error and is not sent; describing it clears the error', async () => {
  await fireEvent.changeText(screen.getByLabelText('Amount'), '42.10');
  expect(screen.queryByText(MISSING)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockSave).not.toHaveBeenCalled();
  expect(screen.getByText(MISSING)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Description'), 'Oil');
  expect(screen.queryByText(MISSING)).toBeNull();
});

test('T126: a blank row next to a filled one is dropped, and positions have no gap', async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'Add line item' }));
  await fireEvent.changeText(screen.getAllByLabelText('Description')[1]!, 'Oil');
  await fireEvent.changeText(screen.getAllByLabelText('Unit price')[1]!, '10');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(saved().items).toHaveLength(1);
  expect(saved().items[0]).toMatchObject({ description: 'Oil', position: 0, amount_cents: 1000 });
});

test('T128: typing only the Amount sends 1 × amount', async () => {
  await fireEvent.changeText(screen.getByLabelText('Description'), 'Oil');
  await fireEvent.changeText(screen.getByLabelText('Qty'), '2');
  await fireEvent.changeText(screen.getByLabelText('Amount'), '42.10');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(saved().items[0]).toMatchObject({ quantity: 1, unit_price_cents: 4210, amount_cents: 4210 });
  expect(saved().record).toMatchObject({ subtotal_cents: 4210, total_cents: 4210 });
});

test('T129: a rejected save shows a plain message; the database error goes to the log and Sentry only', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const err = Object.assign(new Error('new row for relation "line_items" violates check constraint "line_items_description_check"'), { code: '23514' });
  mockSave.mockRejectedValue(err);
  await fireEvent.changeText(screen.getByLabelText('Description'), 'Oil');
  await fireEvent.changeText(screen.getByLabelText('Amount'), '5');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(alert).toHaveBeenCalledWith('Error', 'Each line item needs a description of up to 200 characters.');
  expect(captureError).toHaveBeenCalledWith(err);
  expect(log).toHaveBeenCalledWith('[save:record] 23514', err);
  alert.mockRestore();
  log.mockRestore();
});
