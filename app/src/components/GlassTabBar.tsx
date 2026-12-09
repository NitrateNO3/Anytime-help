// Floating frosted-glass bottom tab bar for the member and resident apps.
//
// - iOS 26+: Apple's Liquid Glass (the lens-like glass of the iOS tab bar)
//   for the bar and the sliding pill. Everywhere else: the blur below.
// - The background blurs whatever scrolls behind it (iOS natively; Android 12+
//   through BlurTargetView, older Android falls back to a near-solid white).
// - A glass pill marks the active tab and springs from tab to tab.
// - Press and slide a finger along the bar: the pill follows the finger, the
//   tab under it lights up, and lifting the finger opens that tab. A plain tap
//   works as before.
//
// It is rendered by the layout next to <Tabs> (not inside it), so Android can
// blur the screens without also blurring the bar itself.
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore, RefObject, ComponentRef } from 'react';
import { View, Text, StyleSheet, Platform, PanResponder, Keyboard, AppState,LayoutChangeEvent, GestureResponderEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import { walkthroughable, CopilotStep } from 'react-native-copilot';
import { useChatUnread } from '../utils/chatUnread';
import { LiquidGlassView, LIQUID_GLASS } from './GlassSurface';

const WalkthroughableView = walkthroughable(View);

type TabDef = { name: string; label: string; activeIcon: keyof typeof Ionicons.glyphMap; inactiveIcon: keyof typeof Ionicons.glyphMap };

const TABS: TabDef[] = [
  { name: 'index', label: 'Home', activeIcon: 'home', inactiveIcon: 'home-outline' },
  { name: 'chats', label: 'Chat', activeIcon: 'chatbubble-ellipses', inactiveIcon: 'chatbubble-ellipses-outline' },
  { name: 'community', label: 'Community', activeIcon: 'people', inactiveIcon: 'people-outline' },
  { name: 'settings', label: 'Profile', activeIcon: 'person', inactiveIcon: 'person-outline' },
];

// Screens that are full screen, without the tab bar
const HIDDEN_ON = ['raise', 'edit-profile', 'complaint-details', 'chat-room'];

const BAR_HEIGHT = 64;
const BAR_PAD = 6;          // space between the bar edge and the pill
const SPRING = { damping: 18, stiffness: 220, mass: 0.7 };
const DRAG_SLOP = 6;
const CANCEL_ABOVE = 70;    // lifting the finger this far above the bar opens nothing

// A tab screen can hide the bar while it shows something full screen (for
// example an open community channel): setTabBarHidden('community#<id>', true),
// and false when leaving. The part before '#' is the tab name, so the hide
// applies only while that tab is open; the id keeps two copies of the same
// screen (tab and shortcut route) from clearing each other's request.
const hiddenBy = new Set<string>();
const hiddenListeners = new Set<() => void>();
export function setTabBarHidden(key: string, hide: boolean) {
  const had = hiddenBy.has(key);
  if (hide === had) return;
  if (hide) hiddenBy.add(key); else hiddenBy.delete(key);
  hiddenListeners.forEach((fn) => fn());
}
const subscribeHidden = (fn: () => void) => { hiddenListeners.add(fn); return () => { hiddenListeners.delete(fn); }; };
const getHidden = () => Array.from(hiddenBy).sort().join(',');

// Distance from the bottom of the screen to the bar. Follows the phone's own
// bottom inset (home indicator on iOS; 3-button or gesture navigation bar on
// Android, which the app draws behind edge to edge), so the bar always sits
// above the system bar on every device.
export function useTabBarBottom() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'ios' ? Math.max(insets.bottom, 16) : Math.max(insets.bottom + 8, 20);
}

// Bottom padding for screens shown under the bar, so their last item can
// scroll clear of it (bar + its gap + some breathing room).
export function useTabBarSpace() {
  return useTabBarBottom() + BAR_HEIGHT + 26;
}

// Android draws real blur only from Android 12 (API 31)
const ANDROID_BLUR = Platform.OS === 'android' && Number(Platform.Version) >= 31;

// Liquid Glass (iOS 26+), loaded defensively in GlassSurface: if the native
// module is missing, the bar keeps the blur look instead of crashing.

export default function GlassTabBar({ basePath, blurTarget }: {
  basePath: '/member' | '/resident';
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const router = useRouter();
  const pathname = usePathname() || '';
  const barBottom = useTabBarBottom();
  const chatUnread = useChatUnread();
  const hiddenKeys = useSyncExternalStore(subscribeHidden, getHidden, getHidden);

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const barRef = useRef<ComponentRef<typeof View>>(null);
  const barPageX = useRef(0);
  const draggingRef = useRef(false);
  const placedRef = useRef(false);

  // ----- which tab is open -----
  const focusedIndex = TABS.findIndex((tab) => (tab.name === 'index'
    ? pathname === basePath || pathname === `${basePath}/` || pathname === `${basePath}/index`
    : pathname === `${basePath}/${tab.name}` || pathname.startsWith(`${basePath}/${tab.name}/`)));
  const hidden = HIDDEN_ON.some((r) => pathname === `${basePath}/${r}` || pathname.startsWith(`${basePath}/${r}/`));

  // ----- hide while typing -----
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
    // iOS can skip "will hide" (keyboard closed inside a modal such as the story
    // composer, or while a screen was leaving), which left the bar hidden for good.
    // "Did hide" and a check on return to the app put it back.
    const h2 = Platform.OS === 'ios' ? Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false)) : null;
    const app = AppState.addEventListener('change', (st) => {
      if (st === 'active' && !Keyboard.isVisible()) setKeyboardOpen(false);
    });
    return () => { s.remove(); h.remove(); h2?.remove(); app.remove(); };
  }, []);

  // Moving to another screen: if no keyboard is actually up, show the bar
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
      // First layout: appear in place, no slide in from the left
      pillX.value = xForIndex(focusedIndex);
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
  const latest = useRef({ tabWidth, focusedIndex, basePath, router });
  latest.current = { tabWidth, focusedIndex, basePath, router };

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
      lastHover = i;
      setHoverIndex(i);
    };
    const open = (i: number) => {
      const { router: r, basePath: base } = latest.current;
      const tab = TABS[i];
      if (!tab) return;
      r.navigate((tab.name === 'index' ? base : `${base}/${tab.name}`) as any);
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
        // Re-measure in case the bar moved (rotation, keyboard)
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
        // Dragged well up and away from the bar: treat as cancelled
        if (g.dy < -CANCEL_ABOVE) {
          settle(latest.current.focusedIndex);
          return;
        }
        const i = indexAt(localX(e));
        settle(i);
        if (i >= 0) open(i);
      },
      onPanResponderTerminate: () => {
        settle(latest.current.focusedIndex);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openTab = (i: number) => {
    const tab = TABS[i];
    if (tab) router.navigate((tab.name === 'index' ? basePath : `${basePath}/${tab.name}`) as any);
  };

  const onBarLayout = (e: LayoutChangeEvent) => {
    setBarWidth(e.nativeEvent.layout.width);
    barRef.current?.measureInWindow((x) => { barPageX.current = x; });
  };

  const hiddenByScreen = focusedIndex >= 0
    && hiddenKeys.split(',').some((k) => k.split('#')[0] === TABS[focusedIndex].name);
  if (hidden || hiddenByScreen || keyboardOpen) return null;

  const activeIndex = hoverIndex ?? focusedIndex;

  return (
    <View
      style={[styles.wrapper, { bottom: barBottom }]}
      pointerEvents="box-none"
    >
      <View style={styles.shadow}>
        <View ref={barRef} style={[styles.bar, LIQUID_GLASS && styles.barLiquid]} onLayout={onBarLayout} {...responder.panHandlers}>
          {LiquidGlassView ? (
            /* iOS 26+: real Liquid Glass */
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
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0)']}
            style={styles.sheen}
          />
          </>
          )}

          {/* Sliding glass pill */}
          {tabWidth > 0 && (
            LiquidGlassView ? (
              // Lens-like clear glass pill, lightly tinted with the app blue
              <Animated.View pointerEvents="none" style={[styles.pillLiquid, { width: tabWidth }, pillStyle]}>
                <LiquidGlassView
                  pointerEvents="none"
                  glassEffectStyle="clear"
                  colorScheme="light"
                  tintColor="rgba(37,99,235,0.18)"
                  style={[StyleSheet.absoluteFill, { borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2 }]}
                />
              </Animated.View>
            ) : (
              <Animated.View pointerEvents="none" style={[styles.pill, { width: tabWidth }, pillStyle]} />
            )
          )}

          {TABS.map((tab, i) => {
            const active = i === activeIndex;
            const unreadLabel = tab.name === 'chats' && chatUnread.total > 0 ? `, ${chatUnread.total} unread` : '';
            // The bar handles touches itself, so each tab tells screen readers how to open it
            const a11y = {
              accessible: true,
              accessibilityRole: 'tab' as const,
              accessibilityLabel: `${tab.label}${unreadLabel}`,
              accessibilityState: { selected: i === focusedIndex },
              accessibilityActions: [{ name: 'activate' as const }],
              onAccessibilityAction: () => openTab(i),
            };
            const content = (
              <View style={styles.tab} pointerEvents="none">
                <View>
                  <Ionicons name={active ? tab.activeIcon : tab.inactiveIcon} size={22} color={active ? '#1D4ED8' : '#475569'} />
                  {tab.name === 'chats' && chatUnread.total > 0 && (
                    <View style={styles.unreadDot}>
                      <Text style={styles.unreadDotText}>{chatUnread.total > 99 ? '99+' : chatUnread.total}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1}>{tab.label}</Text>
              </View>
            );

            // App walkthrough highlights these two tabs
            if (tab.name === 'index' || tab.name === 'settings') {
              return (
                <CopilotStep
                  key={tab.name}
                  text={tab.name === 'index'
                    ? 'यह आपका होम टैब है। यहाँ से आप वापस अपने डैशबोर्ड पर जा सकते हैं।'
                    : 'यहाँ से आप अपनी प्रोफ़ाइल और सेटिंग्स मैनेज कर सकते हैं।'}
                  order={tab.name === 'index' ? 6 : 8}
                  name={tab.name === 'index' ? 'home_tab' : 'profile_tab'}
                >
                  <WalkthroughableView style={styles.tabSlot} pointerEvents="none" {...a11y}>{content}</WalkthroughableView>
                </CopilotStep>
              );
            }
            return <View key={tab.name} style={styles.tabSlot} pointerEvents="none" {...a11y}>{content}</View>;
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    zIndex: 999,
  },
  shadow: {
    borderRadius: BAR_HEIGHT / 2,
    // Android: no elevation, it draws a dark box through translucent views
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.14,
        shadowRadius: 18,
      },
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
  pillLiquid: {
    position: 'absolute',
    left: 0,
    top: BAR_PAD,
    bottom: BAR_PAD,
    borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2,
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: BAR_PAD,
    bottom: BAR_PAD,
    borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2,
    backgroundColor: 'rgba(37,99,235,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  tabSlot: { flex: 1, height: '100%' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '600', color: '#475569' },
  labelActive: { color: '#1D4ED8', fontWeight: '700' },
  unreadDot: {
    position: 'absolute',
    top: -6,
    right: -12,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDotText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800', includeFontPadding: false },
});
