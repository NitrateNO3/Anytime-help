// Glass on/off switch, the same on iOS and Android: a capsule track with light on
// its top edge and a wide glass knob. While pressed, the knob swells past the track
// and turns clear, like a lens (real Liquid Glass on iOS 26+), then slides across.
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { tapFeel } from '../utils/haptics';
import { LiquidGlassView, LIQUID_GLASS } from './GlassSurface';

const WIDTH = 60;
const HEIGHT = 32;
const PAD = 3;
const KNOB_W = 35;
const KNOB_H = HEIGHT - PAD * 2;
const TRAVEL = WIDTH - KNOB_W - PAD * 2;
// How much of the knob's white goes away while pressed
const CLEAR = LIQUID_GLASS ? 0.85 : 0.5;

type Props = {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  onColor?: string;
  offColor?: string;
  accessibilityLabel: string;
};

export default function Toggle({ value, onValueChange, disabled, onColor = '#22B557', offColor = '#C3CCDA', accessibilityLabel }: Props) {
  const knob = useSharedValue(value ? 1 : 0);
  const track = useSharedValue(value ? 1 : 0);
  const press = useSharedValue(0);

  useEffect(() => {
    knob.value = withSpring(value ? 1 : 0, { damping: 20, stiffness: 260, mass: 0.6 });
    track.value = withTiming(value ? 1 : 0, { duration: 200 });
  }, [value, knob, track]);

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(track.value, [0, 1], [offColor, onColor]),
  }));
  const knobStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: knob.value * TRAVEL },
      { scaleX: 1 + press.value * 0.16 },
      { scaleY: 1 + press.value * 0.34 },
    ],
  }));
  const whiteStyle = useAnimatedStyle(() => ({ opacity: 1 - press.value * CLEAR }));

  return (
    <Pressable
      disabled={disabled}
      hitSlop={10}
      onPressIn={() => { press.value = withSpring(1, { damping: 16, stiffness: 320, mass: 0.5 }); }}
      onPressOut={() => { press.value = withTiming(0, { duration: 260 }); }}
      onPress={() => { tapFeel(); onValueChange(!value); }}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={styles.box}
    >
      <Animated.View style={[styles.track, trackStyle]}>
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(15,23,42,0.14)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.28)']}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.rim]} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.knob, knobStyle]}>
        {LiquidGlassView && (
          <LiquidGlassView glassEffectStyle="clear" colorScheme="light" style={[StyleSheet.absoluteFill, styles.round]} />
        )}
        <Animated.View style={[StyleSheet.absoluteFill, styles.round, styles.white, whiteStyle]}>
          <LinearGradient colors={['#FFFFFF', '#EEF2F8']} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={[StyleSheet.absoluteFill, styles.round, styles.knobRim]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { width: WIDTH, height: HEIGHT },
  track: { ...StyleSheet.absoluteFill, borderRadius: HEIGHT / 2, overflow: 'hidden' },
  rim: { borderRadius: HEIGHT / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.38)' },
  // boxShadow, not elevation: elevation draws a dark box through see-through views on Android
  knob: { position: 'absolute', left: PAD, top: PAD, width: KNOB_W, height: KNOB_H, borderRadius: KNOB_H / 2, boxShadow: '0px 2px 6px rgba(15,23,42,0.22)' },
  round: { borderRadius: KNOB_H / 2 },
  white: { overflow: 'hidden', backgroundColor: '#FFFFFF' },
  knobRim: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
});
