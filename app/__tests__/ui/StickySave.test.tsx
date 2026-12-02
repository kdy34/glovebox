// T113 — the primary Save action stays reachable without scrolling: it is rendered in a sticky
// footer outside the ScrollView, and found by its accessible label, on Add vehicle, Edit vehicle
// and the record form.
import { render, screen } from '@testing-library/react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import '@/i18n';
import NewVehicle from '../../app/vehicle/new';
import EditVehicle from '../../app/vehicle/[id]/edit';
import RecordForm from '../../app/record/_form';
import { ThemeProvider } from '@/ui/theme';

// T115: stand-in that exposes keyboardVerticalOffset (RNTL 14 has no type queries).
jest.mock('react-native/Libraries/Components/Keyboard/KeyboardAvoidingView', () => {
  const { View } = jest.requireActual('react-native');
  const Mock = ({ children, keyboardVerticalOffset }: { children: React.ReactNode; keyboardVerticalOffset?: number }) => (
    <View testID="keyboard-avoider" accessibilityValue={{ now: keyboardVerticalOffset ?? 0 }}>{children}</View>
  );
  return { __esModule: true, default: Mock };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), selectionAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: 'v1' }), router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('@/services/analytics', () => ({ track: jest.fn() }));
jest.mock('@/services/vinDecoder', () => ({ decodeVin: jest.fn(async () => null) }));
jest.mock('@/services/saveError', () => ({ reportSaveError: (_: string, __: unknown, msg: string) => msg }));
jest.mock('@/data/ids', () => ({ newId: () => 'id-1' }));
jest.mock('@/data/sync', () => ({ enqueue: jest.fn() }));
jest.mock('@/data/repositories/records', () => ({ RecordSaveError: class extends Error {} }));
jest.mock('@/data/queries', () => ({
  useVehicles: () => ({ data: [] }),
  useOdometerReadings: () => ({ data: [] }),
  useSaveVehicle: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useArchiveVehicle: () => ({ mutateAsync: jest.fn() }),
  useDeleteVehicle: () => ({ mutateAsync: jest.fn() }),
  useRules: () => ({ data: [] }),
  useVehicle: () => ({ data: { id: 'v1', year: 2009, make: 'Toyota', model: 'Prius', trim: null, nickname: null, vin: null, odometer_unit: 'mi', fuel_type: 'hybrid', status: 'active' } }),
  useSaveRecord: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useDeleteRecord: () => ({ mutateAsync: jest.fn() }),
  useRecord: () => ({ data: undefined }),
  useLineItems: () => ({ data: [] }),
  useRecords: () => ({ data: [] }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => <ThemeProvider>{children}</ThemeProvider>;

// Host tree: a ScrollView renders as the native 'RCTScrollView'.
function insideScrollView(node: { parent: unknown; type: unknown } | null): boolean {
  for (let n = node; n; n = n.parent as typeof node) {
    const name = typeof n.type === 'string' ? n.type : (n.type as { displayName?: string; name?: string })?.displayName ?? (n.type as { name?: string })?.name ?? '';
    if (/ScrollView/.test(name)) return true;
  }
  return false;
}

test.each([
  ['Add vehicle', () => <NewVehicle />],
  ['Edit vehicle', () => <EditVehicle />],
  ['Record form', () => <RecordForm vehicleId="v1" onSaved={jest.fn()} onCancel={jest.fn()} />],
])('%s: Save is accessible by label and pinned outside the scroll view', async (_name, ui) => {
  await render(ui(), { wrapper });
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeOnTheScreen();
  expect(insideScrollView(save as never)).toBe(false);
});

// T115 — with the number pad up, Save sat behind the keyboard on the scan review: the
// KeyboardAvoidingView measured its frame without the native header, so it padded too little by
// exactly the header height. Each form offsets by the header height of the screen it is in.
test.each([
  ['Add vehicle', () => <NewVehicle />],
  ['Edit vehicle', () => <EditVehicle />],
  ['Record form', () => <RecordForm vehicleId="v1" onSaved={jest.fn()} onCancel={jest.fn()} />],
])('%s: the keyboard avoider is offset by the header height', async (_name, ui) => {
  await render(<HeaderHeightContext.Provider value={97}>{ui()}</HeaderHeightContext.Provider>, { wrapper });
  const avoiders = screen.getAllByTestId('keyboard-avoider');
  expect(avoiders).toHaveLength(1);
  expect(avoiders[0]!.props.accessibilityValue).toEqual({ now: 97 });
});

test('outside a navigator (no header) the offset is 0', async () => {
  await render(<RecordForm vehicleId="v1" onSaved={jest.fn()} onCancel={jest.fn()} />, { wrapper });
  expect(screen.getByTestId('keyboard-avoider').props.accessibilityValue).toEqual({ now: 0 });
});
