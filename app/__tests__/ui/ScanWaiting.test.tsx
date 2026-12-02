// T116 UX — while the receipt is being read, "Enter manually instead" is available the whole
// time (upload and extraction). Pressing it opens the manual form with the photo attached and
// stops waiting for the draft.
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import '@/i18n';
import ScanScreen from '../../app/scan/index';
import { ThemeProvider } from '@/ui/theme';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ vehicleId: 'v1' }), router: { replace: (p: string) => mockReplace(p), push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), selectionAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/services/analytics', () => ({ track: jest.fn() }));
jest.mock('@/data/queries', () => ({ useVehicles: () => ({ data: [{ id: 'v1', year: 2009, make: 'Toyota', model: 'Prius', nickname: 'Jabbar' }] }) }));
jest.mock('@/platform/documentScanner', () => ({
  scanReceipt: jest.fn(),
  pickReceiptPdf: jest.fn(),
  pickReceiptPhoto: jest.fn(async () => ({ ok: true, receipt: { uri: 'file:///r.jpg', mimeType: 'image/jpeg' } })),
}));

let resolveUpload: (id: string) => void = () => undefined;
const mockExtract = jest.fn(() => new Promise(() => undefined)); // never answers
jest.mock('@/services/receipts', () => ({
  ReceiptError: class extends Error {},
  prepareReceipt: jest.fn(async () => ({ uri: 'file:///r.jpg', mimeType: 'image/jpeg', bytes: new ArrayBuffer(1), sha256: 'ab' })),
  savedRecordWithImage: jest.fn(async () => null),
  uploadReceipt: jest.fn(() => new Promise<string>((res) => { resolveUpload = res; })),
  extractReceipt: () => mockExtract(),
}));
const mockPut = jest.fn((_s: unknown) => 'sess-1');
jest.mock('@/features/scan/session', () => ({ putScanSession: (s: unknown) => mockPut(s) }));

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;

beforeEach(() => {
  mockReplace.mockClear();
  mockPut.mockClear();
  mockExtract.mockClear();
});

test('while reading, "Enter manually instead" is shown and opens the manual form with the photo', async () => {
  await render(<ScanScreen />, { wrapper });
  await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));
  expect(screen.getByText('Reading your receipt…')).toBeTruthy();
  // available during the upload already
  expect(screen.getByRole('button', { name: 'Enter manually instead' })).toBeTruthy();
  await act(async () => resolveUpload('att-1'));
  expect(mockExtract).toHaveBeenCalledTimes(1);
  // still available while the draft is being read
  await fireEvent.press(screen.getByRole('button', { name: 'Enter manually instead' }));
  expect(mockPut).toHaveBeenCalledWith(expect.objectContaining({ vehicleId: 'v1', attachmentId: 'att-1', extraction: null, error: null }));
  expect(mockReplace).toHaveBeenCalledWith('/scan/review?session=sess-1');
});

test('pressed during the upload: waits for the photo, then skips reading it', async () => {
  await render(<ScanScreen />, { wrapper });
  await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Enter manually instead' }));
  expect(mockReplace).not.toHaveBeenCalled();
  await act(async () => resolveUpload('att-2'));
  expect(mockExtract).not.toHaveBeenCalled();
  expect(mockPut).toHaveBeenCalledWith(expect.objectContaining({ attachmentId: 'att-2', extraction: null, error: null }));
  expect(mockReplace).toHaveBeenCalledWith('/scan/review?session=sess-1');
});
