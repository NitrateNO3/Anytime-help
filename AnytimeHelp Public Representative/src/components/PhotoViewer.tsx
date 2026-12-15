// Full-screen viewer for the profile photo and the background (cover) picture.
// The picture grows out of the spot that was tapped (a circle for the profile
// photo, the header for the cover) and flies back into it when closed. Drag up
// or down, the back arrow or the Android back button closes it.
//
// Same approach as the main app's ProfilePhotoViewer: the picture is laid out
// once at its final size and only transforms are animated, so it stays smooth.
import React, { useEffect } from 'react';
import { Modal, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing, Extrapolation, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';

// Where the small picture sits on screen. round: a circle (profile photo).
export type ViewerOrigin = { x: number; y: number; width: number; height: number; round: boolean };

type Props = {
  visible: boolean;
  uri?: string | null;
  title?: string;
  origin?: ViewerOrigin | null;
  onClose: () => void;
  // Shows "Edit" in the header; runs after the close animation
  onEdit?: () => void;
};

const OPEN_MS = 300;
const CLOSE_MS = 240;
const DISMISS_DISTANCE = 110;
const DISMISS_VELOCITY = 900;

export default function PhotoViewer({ visible, uri, title, origin, onClose, onEdit }: Props) {
  const { width: W, height: H } = useWindowDimensions();
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);
  const closing = useSharedValue(false);

  // Fallback: a small circle in the middle of the screen
  const o: ViewerOrigin = origin && origin.width > 0 && origin.height > 0
    ? origin
    : { x: W / 2 - 30, y: H / 2 - 30, width: 60, height: 60, round: true };

  // Full width, same shape as the tapped spot (square for the photo, wide for
  // the cover), so the picture scales evenly without stretching or a jump.
  const targetH = Math.min(H * 0.8, W * (o.height / o.width));
  const targetW = targetH * (o.width / o.height);
  const target = { x: (W - targetW) / 2, y: (H - targetH) / 2, width: targetW, height: targetH };

  useEffect(() => {
    if (visible) {
      closing.value = false;
      dragY.value = 0;
      progress.value = 0;
      progress.value = withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const finishClose = () => onClose();

  const close = (afterClose?: () => void) => {
    if (closing.value) return;
    closing.value = true;
    dragY.value = withTiming(0, { duration: CLOSE_MS, easing: Easing.inOut(Easing.cubic) });
    progress.value = withTiming(0, { duration: CLOSE_MS, easing: Easing.inOut(Easing.cubic) }, (done) => {
      if (done) {
        runOnJS(finishClose)();
        if (afterClose) runOnJS(afterClose)();
      }
    });
  };

  const pan = usePanGesture({
    activeOffsetY: [-12, 12],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      if (closing.value) return;
      dragY.value = e.translationY;
    },
    onDeactivate: (e) => {
      'worklet';
      if (closing.value) return;
      if (Math.abs(e.translationY) > DISMISS_DISTANCE || Math.abs(e.velocityY) > DISMISS_VELOCITY) {
        runOnJS(close)();
      } else {
        dragY.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    },
    onFinalize: (e) => {
      'worklet';
      if (e.canceled && !closing.value) dragY.value = withSpring(0, { damping: 18, stiffness: 220 });
    },
  });

  const startScale = o.width / target.width;
  const startDx = o.x + o.width / 2 - (target.x + target.width / 2);
  const startDy = o.y + o.height / 2 - (target.y + target.height / 2);
  // Corner radius in the full-size view's units: a circle at the start for the
  // photo, the cover's square corners otherwise; slightly rounded when open.
  const startRadius = o.round ? target.width / 2 : 0;
  const endRadius = o.round ? 0 : 12;

  const backdropStyle = useAnimatedStyle(() => {
    const dragFade = interpolate(Math.abs(dragY.value), [0, 300], [1, 0.25], Extrapolation.CLAMP);
    return { opacity: progress.value * dragFade };
  });

  const photoStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const dragScale = interpolate(Math.abs(dragY.value), [0, 400], [1, 0.82], Extrapolation.CLAMP);
    return {
      borderRadius: interpolate(p, [0, 1], [startRadius, endRadius]),
      transform: [
        { translateX: startDx * (1 - p) },
        { translateY: startDy * (1 - p) + dragY.value },
        { scale: interpolate(p, [0, 1], [startScale, 1]) * dragScale },
      ],
    };
  });

  const chromeStyle = useAnimatedStyle(() => {
    const dragFade = interpolate(Math.abs(dragY.value), [0, 80], [1, 0], Extrapolation.CLAMP);
    return { opacity: interpolate(progress.value, [0.6, 1], [0, 1], Extrapolation.CLAMP) * dragFade };
  });

  if (!uri) return null;

  const topPad = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 50;

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent hardwareAccelerated onRequestClose={() => close()}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <StatusBar barStyle="light-content" />
        <GestureDetector gesture={pan}>
          <View style={StyleSheet.absoluteFill} collapsable={false}>
            <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
            <Animated.View
              style={[styles.photo, { left: target.x, top: target.y, width: target.width, height: target.height }, photoStyle]}
            >
              <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" priority="high" transition={0} />
            </Animated.View>
          </View>
        </GestureDetector>

        <Animated.View style={[styles.header, { paddingTop: topPad }, chromeStyle]}>
          <Pressable onPress={() => close()} style={styles.iconBtn} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{title || 'Photo'}</Text>
          {onEdit ? (
            <Pressable onPress={() => close(onEdit)} style={styles.editBtn} hitSlop={8} accessibilityLabel="Edit">
              <Ionicons name="pencil" size={16} color="#FFFFFF" />
              <Text style={styles.editText}>Edit</Text>
            </Pressable>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#000000' },
  photo: { position: 'absolute', overflow: 'hidden', backgroundColor: '#111827' },
  header: {
    position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 12, paddingBottom: 12, backgroundColor: 'rgba(0,0,0,0.35)',
  },
  iconBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  title: { flex: 1, color: '#FFFFFF', fontSize: 18, fontWeight: '600', marginLeft: 8 },
  editBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  editText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
});
