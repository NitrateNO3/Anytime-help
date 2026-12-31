// Floating frosted-glass bottom tab bar (same look as the main resident app's).
// The screen owns the tabs: it passes the list, the open tab and onChange.
//
// - iOS 26+: Apple's Liquid Glass (the lens-like glass of the iOS tab bar)
//   for the bar and the sliding pill. Everywhere else: the blur below.
// - The background blurs whatever scrolls behind it (iOS natively; Android 12+
//   through BlurTargetView, older Android falls back to a near-solid white).
// - A glass pill marks the active tab and springs from tab to tab. While touched it
//   swells past the capsule like a magnifying glass, and the tab under it grows.
// - Press and slide a finger along the bar: the pill follows the finger, the
//   tab under it lights up, and lifting the finger opens that tab. A plain tap
//   works too. The phone ticks as the pill crosses tabs and taps on opening one.
//
// Render it next to the BlurTargetView that holds the content (not inside it), so
// Android can blur the content without also blurring the bar itself.
import React, { useEffect, useMemo, useRef, useState, RefObject, ComponentRef } from 'react';
import { View, Text, StyleSheet, Platform, PanResponder, LayoutChangeEvent, GestureResponderEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { SharedValue, useSharedValue, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import { walkthroughable, CopilotStep } from 'react-native-copilot';
import { tapFeel, tickFeel } from '../utils/haptics';
import { useKeyboardOpen } from '../utils/useKeyboardOpen';
import { LiquidGlassView } from './GlassSurface';

const WalkthroughableView = walkthroughable(View);

export type GlassTab = {
  key: string;
  label: string;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  badge?: number;
  // App walkthrough step that highlights this tab
  step?: { order: number; name: string; text: string };
};

const BAR_HEIGHT = 64;
const BAR_PAD = 6;          // space between the bar edge and the pill
const SPRING = { damping: 18, stiffness: 220, mass: 0.7 };
const DRAG_SLOP = 6;
const LENS_X = 0.1;         // how much wider and taller the pill gets while touched
const LENS_Y = 0.36;
const CANCEL_ABOVE = 70;    // lifting the finger this far above the bar opens nothing

// Kept for the community and official screens shared with the main app, which ask
// their tab bar to hide. In this app the bar is hidden through its `hidden` prop.
export function setTabBarHidden(_key: string, _hide: boolean) {}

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

// The part of a tab the lens is over looks bigger, following the lens as it slides
function Magnified({ index, tabWidth, pillX, lens, children }: {
  index: number;
  tabWidth: number;
  pillX: SharedValue<number>;
  lens: SharedValue<number>;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const away = tabWidth > 0 ? Math.abs(pillX.value - (BAR_PAD + index * tabWidth)) / tabWidth : 1;
    const under = Math.max(0, 1 - away);
    return { transform: [{ scale: 1 + under * (0.03 + 0.19 * lens.value) }] };
  });
  return <Animated.View style={[styles.tab, style]} pointerEvents="none">{children}</Animated.View>;
}

export default function GlassTabBar({ tabs, activeKey, onChange, hidden, blurTarget }: {
  tabs: GlassTab[];
  activeKey: string;
  onChange: (key: string) => void;
  hidden?: boolean;
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const barBottom = useTabBarBottom();
  const keyboardOpen = useKeyboardOpen();
  const [barWidth, setBarWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const barRef = useRef<ComponentRef<typeof View>>(null);
  const barPageX = useRef(0);
  const draggingRef = useRef(false);
  const placedRef = useRef(false);

  const focusedIndex = tabs.findIndex((tab) => tab.key === activeKey);

  // ----- pill geometry -----
  const tabWidth = barWidth > 0 ? (barWidth - BAR_PAD * 2) / tabs.length : 0;
  const xForIndex = (i: number) => BAR_PAD + i * tabWidth;

  const pillX = useSharedValue(0);
  const lens = useSharedValue(0); // 0 at rest, 1 while touched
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
    transform: [{ translateX: pillX.value }, { scaleX: 1 + lens.value * LENS_X }, { scaleY: 1 + lens.value * LENS_Y }],
  }));
  // Without Liquid Glass: the blue pill turns into a bright, see-through lens
  const lensStyle = useAnimatedStyle(() => ({ opacity: lens.value }));

  // ----- touch: tap or slide along the bar -----
  const latest = useRef({ tabWidth, focusedIndex, tabs, onChange });
  latest.current = { tabWidth, focusedIndex, tabs, onChange };

  const responder = useMemo(() => {
    let startX = 0;
    let moved = false;
    let lastHover = -1;

    const localX = (e: GestureResponderEvent) => e.nativeEvent.pageX - barPageX.current;
    const indexAt = (x: number) => {
      const w = latest.current.tabWidth;
      if (!w) return -1;
      return Math.max(0, Math.min(latest.current.tabs.length - 1, Math.floor((x - BAR_PAD) / w)));
    };
    const hover = (i: number) => {
      if (i === lastHover) return;
      if (lastHover >= 0) tickFeel();
      lastHover = i;
      setHoverIndex(i);
    };
    const open = (i: number) => {
      const tab = latest.current.tabs[i];
      if (!tab) return;
      if (i !== latest.current.focusedIndex) tapFeel();
      latest.current.onChange(tab.key);
    };
    const settle = (i: number) => {
      const w = latest.current.tabWidth;
      draggingRef.current = false;
      lens.value = withTiming(0, { duration: 240 });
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
        lens.value = withSpring(1, SPRING);
        pillX.value = withSpring(BAR_PAD + i * latest.current.tabWidth, SPRING);
      },
      onPanResponderMove: (e) => {
        const w = latest.current.tabWidth;
        if (!w) return;
        if (!moved && Math.abs(e.nativeEvent.pageX - startX) > DRAG_SLOP) moved = true;
        if (!moved) return;
        const x = localX(e);
        // The pill sticks to the finger, kept inside the bar
        const left = Math.max(BAR_PAD, Math.min(BAR_PAD + (latest.current.tabs.length - 1) * w, x - w / 2));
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

  const onBarLayout = (e: LayoutChangeEvent) => {
    setBarWidth(e.nativeEvent.layout.width);
    barRef.current?.measureInWindow((x) => { barPageX.current = x; });
  };

  if (hidden || keyboardOpen) return null;

  const activeIndex = hoverIndex ?? focusedIndex;

  return (
    <View
      style={[styles.wrapper, { bottom: barBottom }]}
      pointerEvents="box-none"
    >
      <View style={styles.shadow}>
        <View ref={barRef} style={styles.bar} onLayout={onBarLayout} {...responder.panHandlers}>
          {LiquidGlassView ? (
            /* iOS 26+: real Liquid Glass */
            <LiquidGlassView
              pointerEvents="none"
              glassEffectStyle="regular"
              colorScheme="light"
              style={[StyleSheet.absoluteFill, { borderRadius: BAR_HEIGHT / 2 }]}
            />
          ) : (
          /* Clipped on its own, so the lens above it can swell past the edge */
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.frost]}>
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
          </View>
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
              <Animated.View pointerEvents="none" style={[styles.pill, { width: tabWidth }, pillStyle]}>
                <Animated.View style={[StyleSheet.absoluteFill, styles.lens, lensStyle]}>
                  <LinearGradient
                    colors={['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.35)', 'rgba(219,232,255,0.8)']}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
              </Animated.View>
            )
          )}

          {tabs.map((tab, i) => {
            const active = i === activeIndex;
            const badge = tab.badge || 0;
            // The bar handles touches itself, so each tab tells screen readers how to open it
            const a11y = {
              accessible: true,
              accessibilityRole: 'tab' as const,
              accessibilityLabel: badge > 0 ? `${tab.label}, ${badge} new` : tab.label,
              accessibilityState: { selected: i === focusedIndex },
              accessibilityActions: [{ name: 'activate' as const }],
              onAccessibilityAction: () => onChange(tab.key),
            };
            const content = (
              <Magnified index={i} tabWidth={tabWidth} pillX={pillX} lens={lens}>
                <View>
                  <Ionicons name={active ? tab.activeIcon : tab.inactiveIcon} size={22} color={active ? '#1D4ED8' : '#475569'} />
                  {badge > 0 && (
                    <View style={styles.unreadDot}>
                      <Text style={styles.unreadDotText}>{badge > 99 ? '99+' : badge}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{tab.label}</Text>
              </Magnified>
            );

            if (tab.step) {
              return (
                <CopilotStep key={tab.key} text={tab.step.text} order={tab.step.order} name={tab.step.name}>
                  <WalkthroughableView style={styles.tabSlot} pointerEvents="none" {...a11y}>{content}</WalkthroughableView>
                </CopilotStep>
              );
            }
            return <View key={tab.key} style={styles.tabSlot} pointerEvents="none" {...a11y}>{content}</View>;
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
      default: { boxShadow: '0px 8px 22px rgba(15,23,42,0.14)' },
    }),
  },
  bar: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: BAR_PAD,
  },
  // Liquid Glass draws its own edge and depth, so only the frosted look has this
  frost: {
    borderRadius: BAR_HEIGHT / 2,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.75)' : 'rgba(15,23,42,0.10)',
  },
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
  lens: { borderRadius: (BAR_HEIGHT - BAR_PAD * 2) / 2, overflow: 'hidden', boxShadow: '0px 4px 14px rgba(15,23,42,0.18)' },
  tabSlot: { flex: 1, height: '100%' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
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
