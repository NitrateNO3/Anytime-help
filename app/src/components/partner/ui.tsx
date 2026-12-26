// Building blocks shared by the partner screens
import React, { useEffect } from 'react';
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextStyle, TouchableOpacity, useWindowDimensions, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown, FadeInUp } from 'react-native-reanimated';
import PartnerIcon, { PartnerIconName } from './PartnerIcon';
import type { BookingStatus, DiscountRecord } from './api';
import { inr, usePartner } from './store';

export const C = {
  ink: '#0B1020', text: '#263049', slate: '#475069', muted: '#6B7489', faint: '#8A93A6',
  bg: '#F4F6FA', white: '#FFFFFF', line: '#EEF1F6', divider: '#F0F2F6', border: '#DCE1EA', soft: '#F6F8FC',
  blue: '#1E4FD8', blueDark: '#1A3FB8', blueSoft: '#EEF3FF', blueTint: '#E5EDFF',
  green: '#067A52', greenSoft: '#E8F8F0', red: '#B4301B',
} as const;

export const GREEN_GRADIENT = ['#22C55E', '#0EA371'] as const;
export const HERO_GRADIENT = ['#0B2A8A', '#1E4FD8', '#2F6FED'] as const;

export const BOOKING_STATUS: Record<BookingStatus, { label: string; bg: string; fg: string; border: string }> = {
  req: { label: 'New request', bg: '#FFF1DB', fg: '#A15C00', border: '#FDE2B8' },
  up: { label: 'Confirmed', bg: C.blueTint, fg: C.blueDark, border: C.line },
  done: { label: 'Visited', bg: C.greenSoft, fg: C.green, border: C.line },
  declined: { label: 'Declined', bg: '#F1F3F7', fg: C.muted, border: C.line },
  cancelled: { label: 'Cancelled', bg: '#F1F3F7', fg: C.muted, border: C.line },
};

// Side space of a screen. Tablets get wider sides, so content stays about phone
// width instead of stretching across the screen.
export function useGutter(base = 16) {
  const { width } = useWindowDimensions();
  return Math.max(base, (width - 640) / 2);
}

export function Pill({ label, bg, fg }: { label: string; bg: string; fg: string }) {
  return <Text style={[s.pill, { backgroundColor: bg, color: fg }]}>{label}</Text>;
}

export function Avatar({ init, size = 44, bg = C.blueSoft, fg = C.blue }: { init: string; size?: number; bg?: string; fg?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: Math.round(size * 0.32), fontWeight: '800', color: fg }}>{init}</Text>
    </View>
  );
}

export function IconTile({ icon, size, radius, bg, color = C.white, iconSize, strokeWidth, style }: {
  icon: PartnerIconName; size: number; radius: number; bg: string; color?: string; iconSize: number; strokeWidth?: number; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }, style]}>
      <PartnerIcon name={icon} size={iconSize} color={color} width={strokeWidth} />
    </View>
  );
}

export function Logo({ size, radius }: { size: number; radius: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
      <Image source={require('../../../assets/images/logo-home.png')} style={{ width: size * 0.76, height: size * 0.76 }} resizeMode="contain" />
    </View>
  );
}

export function Button({ label, onPress, kind = 'primary', icon, height = 54, width, style, textStyle, busy, disabled }: {
  label: string; onPress: () => void; kind?: 'primary' | 'outline' | 'green'; icon?: PartnerIconName;
  height?: number; width?: number; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>;
  busy?: boolean; disabled?: boolean; // busy also shows a spinner
}) {
  const color = kind === 'outline' ? C.ink : C.white;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.8}
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityState={{ busy, disabled: busy || disabled }}
      style={[s.button, { height }, (busy || disabled) && { opacity: 0.6 }, width ? { width } : { flex: 1 }, kind === 'primary' && { backgroundColor: C.blue }, kind === 'outline' && s.buttonOutline, style]}
    >
      {kind === 'green' && <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
      {busy ? <ActivityIndicator color={color} /> : icon && <View><PartnerIcon name={icon} size={17} color={color} width={2.3} /></View>}
      <Text style={[{ fontSize: kind === 'outline' ? 14 : 15, fontWeight: kind === 'outline' ? '700' : '800', color, textAlign: 'center' }, textStyle]}>{label}</Text>
    </TouchableOpacity>
  );
}

// Round back button + title, on the screens above the tabs
export function SubHeader({ title, meta, onBack }: { title: string; meta: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter(12);
  return (
    <View style={[s.subHeader, { paddingTop: insets.top + 8, paddingHorizontal: gutter }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.backBtn}>
        <PartnerIcon name="chevL" size={20} width={2.2} />
      </TouchableOpacity>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>{title}</Text>
        <Text style={{ fontSize: 12, color: C.muted }}>{meta}</Text>
      </View>
    </View>
  );
}

// White bar with the main actions, fixed at the bottom
export function ActionBar({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter();
  return <View style={[s.actionBar, { paddingHorizontal: gutter, paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>{children}</View>;
}

export function KeyValueRow({ k, v, color = C.ink, last }: { k: string; v: string; color?: string; last?: boolean }) {
  return (
    <View style={[s.kv, last && { borderBottomWidth: 0 }]}>
      <Text style={{ fontSize: 13.5, color: C.muted }}>{k}</Text>
      <Text style={{ flex: 1, fontSize: 13.5, fontWeight: '700', textAlign: 'right', color }}>{v}</Text>
    </View>
  );
}

export function EmptyCard({ text }: { text: string }) {
  return <View style={s.empty}><Text style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>{text}</Text></View>;
}

// Loading, failed or empty: shown instead of a list
export function ListState({ loading, error, empty, emptyText = 'Nothing here right now.' }: { loading: boolean; error: string; empty: boolean; emptyText?: string }) {
  if (loading) return <ActivityIndicator color={C.blue} style={{ marginVertical: 22 }} />;
  if (error) return <EmptyCard text={error} />;
  return empty ? <EmptyCard text={emptyText} /> : null;
}

export function ShowMore({ list }: { list: { hasMore: boolean; loadMore: () => void; loadingMore: boolean } }) {
  if (!list.hasMore) return null;
  return <View style={{ flexDirection: 'row' }}><Button label="Show more" kind="outline" height={46} busy={list.loadingMore} onPress={list.loadMore} /></View>;
}

export function SectionHeader({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>{title}</Text>
      {onSeeAll && (
        <TouchableOpacity accessibilityRole="button" onPress={onSeeAll} hitSlop={12}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: C.blue }}>See all</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function RecordCard({ record, compact, onPress }: { record: DiscountRecord; compact?: boolean; onPress: () => void }) {
  const addr = record.addr;
  return (
    <TouchableOpacity accessibilityRole="button" activeOpacity={0.8} onPress={onPress} style={s.rowCard}>
      <Avatar init={record.init} size={42} bg={C.greenSoft} fg={C.green} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontSize: 14.5, fontWeight: '800', color: C.ink }}>{record.name}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12, color: C.muted }}>{compact ? `${addr} · ${record.when}` : addr}</Text>
        {!compact && <Text style={{ fontSize: 11.5, color: C.faint }}>{record.service} · {record.when}</Text>}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={{ fontSize: 14, fontWeight: '800', color: C.green }}>−{inr(record.saved)}</Text>
        <Text style={{ fontSize: 10.5, color: C.faint }}>on {inr(record.bill)}</Text>
      </View>
    </TouchableOpacity>
  );
}

// Bottom sheet. Drawn inside the screen (not a Modal) so the toast stays visible above it.
export function Sheet({ title, sub, cta, ctaColor = C.blue, busy, onSubmit, onClose, children }: {
  title: string; sub: string; cta: string; ctaColor?: string; busy?: boolean; onSubmit: () => void; onClose: () => void; children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 45 }]}>
      <Animated.View entering={FadeIn.duration(180)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(11,16,32,0.45)' }} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + 40 }}>
        <Animated.View entering={FadeInDown.duration(250)} style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 14 }]}>
          <View style={s.grabber} />
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>{title}</Text>
          <Text style={{ fontSize: 13, color: C.muted, marginTop: -6 }}>{sub}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
            {children}
          </ScrollView>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <Button label={cta} busy={busy} onPress={onSubmit} style={{ backgroundColor: ctaColor }} />
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

export function Choices({ options, pick, onPick }: { options: string[]; pick: string | null; onPick: (option: string) => void }) {
  return options.map((o) => {
    const on = o === pick;
    return (
      <TouchableOpacity
        key={o}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        onPress={() => onPick(o)}
        style={[s.option, on && { borderColor: C.blue, backgroundColor: '#F1F5FF' }]}
      >
        <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: C.ink }}>{o}</Text>
        {on && <PartnerIcon name="check" size={18} color={C.blue} width={2.6} />}
      </TouchableOpacity>
    );
  });
}

export function SheetInput(props: React.ComponentProps<typeof TextInput>) {
  return <TextInput placeholderTextColor={C.faint} accessibilityLabel={props.placeholder} {...props} style={s.input} />;
}

export function PartnerToast() {
  const insets = useSafeAreaInsets();
  const { toast } = usePartner();
  const gutter = useGutter();
  if (!toast) return null;
  return (
    <Animated.View key={toast.message} entering={FadeInUp.duration(250)} accessibilityRole="alert" pointerEvents="none" style={[s.toast, { top: insets.top + 8, left: gutter, right: gutter }]}>
      <View style={[s.toastCheck, toast.error && { backgroundColor: '#E5484D' }]}><PartnerIcon name={toast.error ? 'alert' : 'check'} size={14} color={C.white} width={toast.error ? 2.4 : 3} /></View>
      <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: C.white }}>{toast.message}</Text>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  pill: { fontSize: 11, fontWeight: '800', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' },
  button: { borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, overflow: 'hidden', paddingHorizontal: 8 },
  buttonOutline: { backgroundColor: C.white, borderWidth: 1, borderColor: C.border },
  subHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10, backgroundColor: C.bg },
  backBtn: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: '#E3E7EF', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  actionBar: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: '#E6E9F0' },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.divider },
  empty: { backgroundColor: C.white, borderWidth: 1, borderStyle: 'dashed', borderColor: C.border, borderRadius: 18, paddingVertical: 22, paddingHorizontal: 18 },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14 },
  sheet: { width: '100%', maxWidth: 640, alignSelf: 'center', flexShrink: 1, backgroundColor: C.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10, paddingHorizontal: 18, gap: 12 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: C.border, alignSelf: 'center' },
  option: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 15, borderWidth: 1.5, borderColor: '#E3E7EF', backgroundColor: C.white },
  input: { height: 50, borderRadius: 15, borderWidth: 1.5, borderColor: '#E3E7EF', backgroundColor: '#F8F9FC', paddingHorizontal: 14, fontSize: 14.5, fontWeight: '700', color: C.ink },
  toast: { position: 'absolute', left: 16, right: 16, zIndex: 60, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.ink, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, boxShadow: '0 12px 28px rgba(11,16,32,0.3)' },
  toastCheck: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center' },
});
