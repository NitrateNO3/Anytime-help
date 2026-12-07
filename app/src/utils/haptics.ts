// Light vibration feedback (haptics), like WhatsApp and Instagram:
//   tap()     - a soft tick for ordinary buttons (tabs, attach, follow)
//   select()  - a tiny tick while a selection changes (sliding along the tab bar)
//   press()   - a firmer bump for long-press menus and starting a recording
//   success() - a message / post / reaction went through
//   warning() - something was discarded or failed
//
// expo-haptics is loaded defensively: on an installed app binary without its
// native module (builds before it was added), requiring it throws. Then:
//   - Android uses React Native's built-in Vibration (in every build, so it
//     works by OTA) with very short pulses that feel like a tick;
//   - iOS does nothing: its Vibration API always gives a long, heavy buzz.
// Calls never throw.
import { Platform, Vibration, PermissionsAndroid, Permission } from 'react-native';

type HapticsModule = typeof import('expo-haptics');

let Haptics: HapticsModule | null = null;
if (Platform.OS === 'ios' || Platform.OS === 'android') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Haptics = require('expo-haptics');
  } catch {
    Haptics = null;
  }
}

// Android fallback only when the installed app declares the VIBRATE permission:
// without it the system rejects the call natively, which could crash the app.
// Checked once; until the answer arrives the fallback stays off.
let canVibrate = false;
if (!Haptics && Platform.OS === 'android') {
  PermissionsAndroid.check('android.permission.VIBRATE' as Permission)
    .then((ok) => { canVibrate = !!ok; })
    .catch(() => { canVibrate = false; });
}

// Android fallback: pulse length (ms) or pattern [wait, on, wait, on, ...]
const vibrateFallback = (pattern: number | number[]) => {
  if (Platform.OS !== 'android' || !canVibrate) return;
  try { Vibration.vibrate(pattern); } catch {}
};

const run = (fn: (h: HapticsModule) => Promise<void> | void, fallback: number | number[]) => {
  if (!Haptics) { vibrateFallback(fallback); return; }
  try {
    const out = fn(Haptics);
    if (out && typeof (out as Promise<void>).catch === 'function') (out as Promise<void>).catch(() => {});
  } catch {
    // never let feedback break a tap
  }
};

export const haptics = {
  tap: () => run((h) => h.impactAsync(h.ImpactFeedbackStyle.Light), 15),
  select: () => run((h) => h.selectionAsync(), 8),
  press: () => run((h) => h.impactAsync(h.ImpactFeedbackStyle.Medium), 30),
  success: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Success), [0, 20, 60, 20]),
  warning: () => run((h) => h.notificationAsync(h.NotificationFeedbackType.Warning), [0, 35, 70, 35]),
};
