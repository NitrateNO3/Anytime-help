import { useEffect, useState } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';

// True while the on-screen keyboard is up.
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const subs = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true)),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false)),
      // iOS can skip "will hide" (keyboard closed inside a modal, or while a screen
      // was leaving). "Did hide" and a check on return to the app correct that.
      ...(ios ? [Keyboard.addListener('keyboardDidHide', () => setOpen(false))] : []),
      AppState.addEventListener('change', (st) => {
        if (st === 'active' && !Keyboard.isVisible()) setOpen(false);
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return open;
}
