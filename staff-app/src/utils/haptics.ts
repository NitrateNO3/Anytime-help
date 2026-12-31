// Small vibrations for taps. Loaded defensively: an installed binary built
// before expo-haptics was added simply has no vibration instead of crashing.
import { Platform } from 'react-native';

type HapticsModule = typeof import('expo-haptics');
let Haptics: HapticsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Haptics = require('expo-haptics');
} catch {
  Haptics = null;
}

// Android has its own crisp system ticks; the iOS style calls there fall back to a
// plain motor buzz, so each platform gets its native feel.
const play = (ios: (h: HapticsModule) => Promise<void>, android: (h: HapticsModule) => Promise<void>) => {
  if (!Haptics) return;
  (Platform.OS === 'android' ? android : ios)(Haptics).catch(() => {});
};

// Light tap: a tab opens, a switch flips
export const tapFeel = () => play(
  (h) => h.impactAsync(h.ImpactFeedbackStyle.Light),
  (h) => h.performAndroidHapticsAsync(h.AndroidHaptics.Virtual_Key),
);
// Small tick: a choice changes, or the tab lens crosses onto another tab
export const tickFeel = () => play(
  (h) => h.selectionAsync(),
  (h) => h.performAndroidHapticsAsync(h.AndroidHaptics.Clock_Tick),
);
// Something finished
export const successFeel = () => play(
  (h) => h.notificationAsync(h.NotificationFeedbackType.Success),
  (h) => h.performAndroidHapticsAsync(h.AndroidHaptics.Confirm),
);
// Something was rejected
export const errorFeel = () => play(
  (h) => h.notificationAsync(h.NotificationFeedbackType.Error),
  (h) => h.performAndroidHapticsAsync(h.AndroidHaptics.Reject),
);
