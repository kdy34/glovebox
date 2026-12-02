// T115: a KeyboardAvoidingView for forms inside a navigator. The native stack header sits above
// the view's frame, so without an offset it pads too little by exactly the header height and the
// sticky Save (T113) ends up behind the number pad. Outside a navigator the offset is 0.
import { useContext, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';

export function FormKeyboardAvoider({ children }: { children: ReactNode }) {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={headerHeight}
    >
      {children}
    </KeyboardAvoidingView>
  );
}
