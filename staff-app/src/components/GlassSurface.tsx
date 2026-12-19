// Shared glass building block (tab bar, chat composer).
//
// - iOS 26+: Apple's Liquid Glass. With `interactive`, the glass reacts to the
//   finger the way iOS controls do (it swells and bends the light under it).
// - Older iOS: a frosted blur with a light sheen on the top edge.
// - Android: a near-solid white surface with a hairline edge (no blur here, so
//   it never needs a blur target and cannot draw a dark box).
//
// A `tint` makes a coloured button (for example the blue send button): tinted
// Liquid Glass on iOS 26+, a plain solid colour everywhere else.
import React from 'react';
import { View, StyleSheet, Platform, ViewProps, StyleProp, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import type { GlassViewProps } from 'expo-glass-effect';

// Loaded defensively: if the native module is missing from the installed app
// binary, requiring it throws, and the blur look is used instead of crashing.
type GlassViewType = React.ComponentType<GlassViewProps>;
let glassView: GlassViewType | null = null;
if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const glass = require('expo-glass-effect');
    if (glass.isLiquidGlassAvailable() && glass.isGlassEffectAPIAvailable()) {
      glassView = glass.GlassView;
    }
  } catch {
    glassView = null;
  }
}
export const LiquidGlassView = glassView;
export const LIQUID_GLASS = glassView !== null;

type Props = ViewProps & {
  radius: number;
  interactive?: boolean;
  tint?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export default function GlassSurface({ radius, interactive, tint, style, children, ...rest }: Props) {
  if (LiquidGlassView) {
    return (
      <LiquidGlassView
        glassEffectStyle="regular"
        colorScheme="light"
        isInteractive={interactive}
        tintColor={tint}
        style={[{ borderRadius: radius }, style]}
        {...rest}
      >
        {children}
      </LiquidGlassView>
    );
  }

  if (tint) {
    return (
      <View style={[{ borderRadius: radius, overflow: 'hidden', backgroundColor: tint }, style]} {...rest}>
        {children}
      </View>
    );
  }

  return (
    <View style={[styles.frame, { borderRadius: radius }, style]} {...rest}>
      {Platform.OS === 'ios' && (
        <BlurView pointerEvents="none" style={StyleSheet.absoluteFill} intensity={60} tint="systemChromeMaterialLight" />
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.wash]} />
      {Platform.OS === 'ios' && (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.7)', 'rgba(255,255,255,0)']}
          style={styles.sheen}
        />
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.8)' : 'rgba(15,23,42,0.08)',
  },
  wash: { backgroundColor: Platform.OS === 'ios' ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.96)' },
  sheen: { position: 'absolute', left: 0, right: 0, top: 0, height: '50%' },
});
