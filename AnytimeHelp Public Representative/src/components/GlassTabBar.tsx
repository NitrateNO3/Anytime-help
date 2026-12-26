// Floating frosted-glass bottom tab bar (same look and feel as the main
// AnytimeHelp app's GlassTabBar, in this app's teal).
//
// - iOS 26+: Apple's Liquid Glass for the bar and the sliding pill.
// - Older iOS: frosted blur with a light sheen on the top edge.
// - Android 12+: real blur of the screens behind it (through BlurTargetView in
//   the tabs layout). Older Android: a near-solid white bar.
// - A glass pill marks the open tab and springs from tab to tab. Press and slide
//   a finger along the bar: the pill follows, lifting the finger opens that tab.
//
// It is rendered by the tabs layout next to <Tabs> (not inside it), so Android
// can blur the screens without also blurring the bar itself.
import React, { ComponentRef, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, GestureResponderEvent, Keyboard, LayoutChangeEvent, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { GlassViewProps } from 'expo-glass-effect';
import { useOverdueBadge } from '../lib/badge';
import { C } from '../lib/theme';

type TabDef = { path: string; href: string; label: string; activeIcon: keyof typeof Ionicons.glyphMap; inactiveIcon: keyof typeof Ionicons.glyphMap };

const TABS: TabDef[] = [
  { path: '/', href: '/(tabs)', label: 'Home', activeIcon: 'home', inactiveIcon: 'home-outline' },
  { path: '/complaints', href: '/(tabs)/complaints', label: 'Complaints', activeIcon: 'list', inactiveIcon: 'list-outline' },
  { path: '/channel', href: '/(tabs)/channel', label: 'My channel', activeIcon: 'radio', inactiveIcon: 'radio-outline' },
  { path: '/profile', href: '/(tabs)/profile', label: 'Profile', activeIcon: 'person', inactiveIcon: 'person-outline' },
];

const BAR_HEIGHT = 64;
const BAR_PAD = 6;          // space between the bar edge and the pill
const SPRING = { damping: 18, stiffness: 220, mass: 0.7 };
const DRAG_SLOP = 6;
const CANCEL_ABOVE = 70;    // lifting the finger this far above the bar opens nothing
const PILL_TINT = 'rgba(15,91,82,0.14)';

// Vibration on tab change. Loaded defensively: an installed binary built before
// expo-haptics was added simply has no vibration instead of crashing.
type HapticsModule = typeof import('expo-haptics');
let Haptics: HapticsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Haptics = require('expo-haptics');
} catch {
  Haptics = null;
}
// Light tap when a tab opens
const tapFeel = () => { Haptics?.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
// Small tick each time the sliding pill crosses onto another tab
const tickFeel = () => { Haptics?.selectionAsync().catch(() => {}); };

// Android draws real blur only from Android 12 (API 31)
const ANDROID_BLUR = Platform.OS === 'android' && Number(Platform.Version) >= 31;

// Liquid Glass (iOS 26+). Loaded defensively: if the native module is missing
// from the installed binary, the blur look is used instead of crashing.
let LiquidGlassView: React.ComponentType<GlassViewProps> | null = null;
if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const glass = require('expo-glass-effect');
    if (glass.isLiquidGlassAvailable() && glass.isGlassEffectAPIAvailable()) LiquidGlassView = glass.GlassView;
  } catch {
    LiquidGlassView = null;
  }
}

// Distance from the bottom of the screen to the bar: above the home indicator
// on iOS and the navigation bar on Android.
export function useTabBarBottom() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'ios' ? Math.max(insets.bottom, 16) : Math.max(insets.bottom + 8, 20);
}

export default function GlassTabBar({ blurTarget }: { blurTarget?: RefObject<ComponentRef<typeof View> | null> }) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const barBottom = useTabBarBottom();
  const overdue = useOverdueBadge();

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const barRef = useRef<ComponentRef<typeof View>>(null);
  const barPageX = useRef(0);
  const draggingRef = useRef(false);
  const placedRef = useRef(false);

  const focusedIndex = TABS.findIndex(t => (t.path === '/' ? pathname === '/' : pathname === t.path || pathname.startsWith(`${t.path}/`)));

  // ----- hide while typing -----
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    // iOS can skip "will hide" (e.g. keyboard closed inside a modal); "did hide"
    // and a check on return to the app make sure the bar comes back.
    const h2 = Platform.OS === 'ios' ? Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false)) : null;
    const app = AppState.addEventListener('change', st => {
      if (st === 'active' && !Keyboard.isVisible()) setKeyboardOpen(false);
    });
    return () => { s.remove(); h.remove(); h2?.remove(); app.remove(); };
  }, []);

  useEffect(() => {
    if (!Keyboard.isVisible()) setKeyboardOpen(false);
  }, [pathname]);

  // ----- pill geometry -----
  const tabWidth = barWidth > 0 ? (barWidth - BAR_PAD * 2) / TABS.length : 0;
  const xForIndex = (i: number) => BAR_PAD + i * tabWidth;

  const pillX = useSharedValue(0);
  const pillScale = useSharedValue(1);
  const pillOpacity = useSharedValue(0);

  // Follow the open tab (unless the finger is dragging the pill)
  useEffect(() => {
    if (!tabWidth || draggingRef.current) return;
    if (focusedIndex < 0) {
      pillOpacity.value = withTiming(0, { duration: 150 });
      return;
    }
    if (!placedRef.current) {
      pillX.value = xForIndex(focusedIndex); // first layout: appear in place
      placedRef.current = true;
    } else {
      pillX.value = withSpring(xForIndex(focusedIndex), SPRING);
    }
    pillOpacity.value = withTiming(1, { duration: 150 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedIndex, tabWidth]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    transform: [{ translateX: pillX.value }, { scale: pillScale.value }],
  }));

  // ----- touch: tap or slide along the bar -----
  const latest = useRef({ tabWidth, focusedIndex, router });
  latest.current = { tabWidth, focusedIndex, router };

  const responder = useMemo(() => {
    let startX = 0;
    let moved = false;
    let lastHover = -1;

    const localX = (e: GestureResponderEvent) => e.nativeEvent.pageX - barPageX.current;
    const indexAt = (x: number) => {
      const w = latest.current.tabWidth;
      if (!w) return -1;
      return Math.max(0, Math.min(TABS.length - 1, Math.floor((x - BAR_PAD) / w)));
    };
    const hover = (i: number) => {
      if (i === lastHover) return;
      if (lastHover >= 0 && i >= 0) tickFeel();
      lastHover = i;
      setHoverIndex(i);
    };
    const open = (i: number) => {
      const tab = TABS[i];
      if (tab && i !== latest.current.focusedIndex) {
        tapFeel();
        latest.current.router.navigate(tab.href as any);
      }
    };
    const settle = (i: number) => {
      const w = latest.current.tabWidth;
      draggingRef.current = false;
      pillScale.value = withSpring(1, SPRING);
      if (i >= 0) pillX.value = withSpring(BAR_PAD + i * w, SPRING);
      else pillOpacity.value = withTiming(0, { duration: 150 });
      lastHover = -1;
      setHoverIndex(null);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        barRef.current?.measureInWindow((x) => { barPageX.current = x; });
        startX = e.nativeEvent.pageX;
        moved = false;
        draggingRef.current = true;
        const i = indexAt(localX(e));
        if (i < 0) return;
        hover(i);
        pillOpacity.value = withTiming(1, { duration: 120 });
        pillScale.value = withSpring(1.06, SPRING);
        pillX.value = withSpring(BAR_PAD + i * latest.current.tabWidth, SPRING);
      },
      onPanResponderMove: (e) => {
        const w = latest.current.tabWidth;
        if (!w) return;
        if (!moved && Math.abs(e.nativeEvent.pageX - startX) > DRAG_SLOP) moved = true;
        if (!moved) return;
        const x = localX(e);
        // The pill sticks to the finger, kept inside the bar
        const left = Math.max(BAR_PAD, Math.min(BAR_PAD + (TABS.length - 1) * w, x - w / 2));
        pillX.value = withSpring(left, { damping: 30, stiffness: 600, mass: 0.4 });
        hover(indexAt(x));
      },
      onPanResponderRelease: (e, g) => {
        if (g.dy < -CANCEL_ABOVE) {
          settle(latest.current.focusedIndex);
          return;
        }
        const i = indexAt(localX(e));
        settle(i);
        if (i >= 0) open(i);
      },
      onPanResponderTerminate: () => settle(latest.current.focusedIndex),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onBarLayout = (e: LayoutChangeEvent) => {
    setBarWidth(e.nativeEvent.layout.width);
    barRef.current?.measureInWindow((x) => { barPageX.current = x; });
  };

  if (keyboardOpen) return null;

  const activeIndex = hoverIndex ?? focusedIndex;

  return (
    <View style={[styles.wrapper, { bottom: barBottom }]} pointerEvents="box-none">
      <View style={styles.shadow}>
        <View ref={barRef} style={[styles.bar, LiquidGlassView && styles.barLiquid]} onLayout={onBarLayout} {...responder.panHandlers}>
          {LiquidGlassView ? (
            <LiquidGlassView
              pointerEvents="none"
              glassEffectStyle="regular"
              colorScheme="light"
              style={[StyleSheet.absoluteFill, { borderRadius: BAR_HEIGHT / 2 }]}
            />
          ) : (
            <>
              {/* Frosted glass */}
              <BlurView
                style={StyleSheet.absoluteFill}
                intensity={Platform.OS === 'ios' ? 70 : 60}
                tint={Platform.OS === 'ios' ? 'systemChromeMaterialLight' : 'light'}
                blurMethod="dimezisBlurViewSdk31Plus"
                blurTarget={blurTarget}
                pointerEvents="none"
              />
              <View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === 'ios' || ANDROID_BLUR ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.94)' }]}
              />
              {/* Light catching the top edge */}
              <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']} style={styles.sheen} />
            </>
          )}

          {/* Sliding glass pill */}
          {tabWidth > 0 && (
            LiquidGlassView ? (
              <Animated.View pointerEvents="none" style={[styles.pillShape, { width: tabWidth }, pillStyle]}>
                <LiquidGlassView
                  pointerEvents="none"
                  glassEffectStyle="clear"
                  colorScheme="light"
                  tintColor={PILL_TINT}
                  style={[StyleSheet.absoluteFill, { borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2 }]}
                />
              </Animated.View>
            ) : (
              <Animated.View pointerEvents="none" style={[styles.pillShape, styles.pill, { width: tabWidth }, pillStyle]} />
            )
          )}

          {TABS.map((tab, i) => {
            const active = i === activeIndex;
            const badge = tab.path === '/complaints' && overdue > 0 ? overdue : 0;
            return (
              <View
                key={tab.path}
                style={styles.tabSlot}
                pointerEvents="none"
                accessible
                accessibilityRole="tab"
                accessibilityLabel={`${tab.label}${badge ? `, ${badge} overdue` : ''}`}
                accessibilityState={{ selected: i === focusedIndex }}
                accessibilityActions={[{ name: 'activate' }]}
                onAccessibilityAction={() => router.navigate(tab.href as any)}
              >
                <View style={styles.tab}>
                  <View>
                    <Ionicons name={active ? tab.activeIcon : tab.inactiveIcon} size={22} color={active ? C.teal : '#475569'} />
                    {badge ? (
                      <View style={styles.badge}><Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text></View>
                    ) : null}
                  </View>
                  <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1}>{tab.label}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 20, zIndex: 999 },
  shadow: {
    borderRadius: BAR_HEIGHT / 2,
    // Android: no elevation, it draws a dark box through translucent views
    ...Platform.select({
      ios: { shadowColor: '#0F172A', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.14, shadowRadius: 18 },
      default: {},
    }),
  },
  bar: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: BAR_PAD,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.75)' : 'rgba(15,23,42,0.10)',
  },
  // Liquid Glass draws its own edge and depth, so no border or clipping
  barLiquid: { borderWidth: 0, overflow: 'visible' },
  sheen: { position: 'absolute', left: 0, right: 0, top: 0, height: BAR_HEIGHT / 2 },
  pillShape: { position: 'absolute', left: 0, top: BAR_PAD, bottom: BAR_PAD, borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2 },
  pill: { backgroundColor: PILL_TINT, borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)' },
  tabSlot: { flex: 1, height: '100%' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '600', color: '#475569' },
  labelActive: { color: C.teal, fontWeight: '700' },
  badge: {
    position: 'absolute', top: -6, right: -12, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: '#EF4444', borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800', includeFontPadding: false },
});
