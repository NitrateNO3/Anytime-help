// Shared look for the partner (local business) screens: colours, cards, buttons,
// fields, and the two kinds of modal. Both modals keep the focused field and the
// main button above the keyboard.
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';
import { tickFeel } from '../../utils/haptics';
import { useKeyboardOpen } from '../../utils/useKeyboardOpen';

export type IconName = keyof typeof Ionicons.glyphMap;

export const P = {
  bg: '#F4F6FA',
  card: '#FFFFFF',
  ink: '#0F172A',
  ink2: '#334155',
  muted: '#64748B',
  faint: '#94A3B8',
  line: '#E6EAF1',
  field: '#F8FAFC',
  fieldLine: '#D5DCE6',
  primary: '#1D4ED8',
  primaryDeep: '#1E3A8A',
  primarySoft: '#EEF4FF',
  success: '#15803D',
  successSoft: '#E8F7EE',
  warn: '#B45309',
  warnSoft: '#FEF4E2',
  danger: '#DC2626',
  dangerSoft: '#FEF1F1',
};

export const cardShadow: ViewStyle = {
  shadowColor: '#0F172A',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.05,
  shadowRadius: 12,
  elevation: 1,
};

// ---------------------------------------------------------------- basics

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type ButtonKind = 'primary' | 'success' | 'danger' | 'soft';
const BUTTON: Record<ButtonKind, { bg: string; fg: string }> = {
  primary: { bg: P.primary, fg: '#FFFFFF' },
  success: { bg: P.success, fg: '#FFFFFF' },
  danger: { bg: P.danger, fg: '#FFFFFF' },
  soft: { bg: '#EEF1F6', fg: P.ink2 },
};

export function Button({ label, onPress, kind = 'primary', icon, busy, disabled, compact, style }: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { bg, fg } = BUTTON[kind];
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      disabled={busy || disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }}
      style={[s.btn, compact && s.btnCompact, { backgroundColor: bg }, disabled && { opacity: 0.45 }, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={compact ? 16 : 18} color={fg} />}
          <Text style={[s.btnText, compact && { fontSize: 14 }, { color: fg }]} numberOfLines={1}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function IconTile({ icon, color = P.primary, bg = P.primarySoft, size = 44 }: { icon: IconName; color?: string; bg?: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.48} color={color} />
    </View>
  );
}

export function Avatar({ name }: { name?: string }) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <View style={s.avatar}><Text style={s.avatarText}>{initials || '-'}</Text></View>;
}

export function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
  return <View style={[s.pill, { backgroundColor: bg }]}><Text style={[s.pillText, { color }]}>{label}</Text></View>;
}

export function MetaRow({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={s.metaRow}>
      <Ionicons name={icon} size={15} color={P.faint} />
      <Text style={s.metaText}>{text}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, sub }: { icon: IconName; title: string; sub?: string }) {
  return (
    <View style={s.empty}>
      <IconTile icon={icon} size={56} />
      <Text style={s.emptyTitle}>{title}</Text>
      {!!sub && <Text style={s.emptySub}>{sub}</Text>}
    </View>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange, style }: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.segRow, style]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={String(o.key)}
            onPress={() => { if (!on) { tickFeel(); onChange(o.key); } }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[s.seg, on && s.segOn]}
          >
            <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress, onColor = P.primary }: { label: string; on: boolean; onPress: () => void; onColor?: string }) {
  return (
    <Pressable
      onPress={() => { tickFeel(); onPress(); }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[s.chip, on && { backgroundColor: onColor, borderColor: onColor }]}
    >
      <Text style={[s.chipText, on && { color: '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- keyboard-safe form

type Input = ComponentRef<typeof TextInput>;
const FormContext = createContext<{ focus: (el: Input | null) => void; blur: (el: Input | null) => void } | null>(null);

// Scroll area that brings the focused field into view once the keyboard is up.
export function FormScroll({ children, contentStyle, style }: { children: ReactNode; contentStyle?: StyleProp<ViewStyle>; style?: StyleProp<ViewStyle> }) {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const focused = useRef<Input | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Waits a moment so the space for the keyboard is already laid out
  const reveal = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Fields report themselves; a plain TextInput is found through React Native
      const el = focused.current ?? TextInput.State.currentlyFocusedInput();
      if (!el) return;
      frame.current?.measureInWindow((_fx, fy, _fw, fh) => {
        el.measureInWindow((_x, y, _w, h) => {
          const over = y + h + 16 - (fy + fh);
          if (over > 0) scroll.current?.scrollTo({ y: offset.current + over, animated: true });
        });
      });
    }, 120);
  }, []);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', reveal);
    return () => { sub.remove(); clearTimeout(timer.current); };
  }, [reveal]);

  const ctx = useMemo(() => ({
    focus: (el: Input | null) => { focused.current = el; reveal(); },
    blur: (el: Input | null) => { if (focused.current === el) focused.current = null; },
  }), [reveal]);

  return (
    <FormContext.Provider value={ctx}>
      <View ref={frame} collapsable={false} style={style}>
        <ScrollView
          ref={scroll}
          onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={contentStyle}
        >
          {children}
        </ScrollView>
      </View>
    </FormContext.Provider>
  );
}

export function Field({ label, hint, icon, inputStyle, style, onFocus, onBlur, ...input }: Omit<TextInputProps, 'style'> & {
  label?: string;
  hint?: string;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  inputStyle?: TextInputProps['style'];
}) {
  const form = useContext(FormContext);
  const ref = useRef<Input>(null);
  const [active, setActive] = React.useState(false);
  return (
    <View style={style}>
      {!!label && <Text style={s.fieldLabel}>{label}</Text>}
      <View style={[s.fieldBox, input.multiline && s.fieldBoxMulti, active && s.fieldBoxOn]}>
        {icon && <Ionicons name={icon} size={18} color={active ? P.primary : P.faint} style={input.multiline && { marginTop: 12 }} />}
        <TextInput
          ref={ref}
          placeholderTextColor={P.faint}
          accessibilityLabel={label || input.placeholder}
          {...input}
          onFocus={(e) => { setActive(true); form?.focus(ref.current); onFocus?.(e); }}
          onBlur={(e) => { setActive(false); form?.blur(ref.current); onBlur?.(e); }}
          style={[s.fieldInput, inputStyle]}
        />
      </View>
      {!!hint && <Text style={s.fieldHint}>{hint}</Text>}
    </View>
  );
}

// Six boxes for a 6-digit code, with one invisible input on top of them.
export function CodeInput({ value, onChange, inputRef, accessibilityLabel }: {
  value: string;
  onChange: (v: string) => void;
  inputRef?: React.RefObject<Input | null>;
  accessibilityLabel: string;
}) {
  const form = useContext(FormContext);
  const own = useRef<Input>(null);
  const ref = inputRef || own;
  const [active, setActive] = React.useState(false);
  return (
    <View style={s.codeRow}>
      {Array.from({ length: 6 }, (_, i) => {
        const current = active && i === Math.min(value.length, 5);
        return (
          <View key={i} style={[s.codeBox, !!value[i] && s.codeBoxFilled, current && s.codeBoxOn]}>
            <Text style={s.codeDigit}>{value[i] || ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        // No maxLength: a pasted "123 456" must keep its last digit after cleaning
        caretHidden
        accessibilityLabel={accessibilityLabel}
        onFocus={() => { setActive(true); form?.focus(ref.current); }}
        onBlur={() => { setActive(false); form?.blur(ref.current); }}
        style={s.codeHidden}
      />
    </View>
  );
}

// ---------------------------------------------------------------- modals

function CloseButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={s.close}>
      <Ionicons name="close" size={20} color={P.ink2} />
    </TouchableOpacity>
  );
}

// Bottom sheet that sits on top of the keyboard. Taller content scrolls inside it.
export function Sheet({ visible, title, onClose, onShow, footer, children }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onShow?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose} onShow={onShow}>
      <KeyboardAvoidingView behavior="padding" style={s.sheetRoot}>
        <View style={[s.sheetArea, { paddingTop: insets.top + 12 }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View style={[s.sheet, { paddingBottom: keyboardOpen ? 14 : Math.max(insets.bottom, 12) + 8 }]}>
            <View pointerEvents="none" style={s.sheetUnder} />
            <View style={s.grabber} />
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle} numberOfLines={1}>{title}</Text>
              <CloseButton onPress={onClose} />
            </View>
            <FormScroll style={{ flexShrink: 1 }} contentStyle={{ paddingBottom: 4 }}>{children}</FormScroll>
            {footer && <View style={s.sheetFooter}>{footer}</View>}
          </View>
        </View>
      </KeyboardAvoidingView>
      {/* Messages must show above this modal, not behind it */}
      <Toast topOffset={insets.top + 8} />
    </Modal>
  );
}

// Full-screen form with a fixed title bar, and the main button pinned at the bottom.
export function FullScreenModal({ visible, title, subtitle, onClose, footer, children }: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const bottom = keyboardOpen ? 12 : Math.max(insets.bottom, 12);
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: P.bg }}>
        <View style={[s.screenHead, { paddingTop: insets.top + 10 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.screenTitle} numberOfLines={1}>{title}</Text>
            {!!subtitle && <Text style={s.screenSub} numberOfLines={1}>{subtitle}</Text>}
          </View>
          <CloseButton onPress={onClose} />
        </View>
        <FormScroll style={{ flex: 1 }} contentStyle={{ padding: 16, paddingBottom: footer ? 24 : bottom + 24, gap: 14 }}>
          {children}
        </FormScroll>
        {footer && <View style={[s.screenFooter, { paddingBottom: bottom }]}>{footer}</View>}
      </KeyboardAvoidingView>
      <Toast topOffset={insets.top + 8} />
    </Modal>
  );
}

// A titled white card that groups related fields
export function FormSection({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Card style={{ gap: 14 }}>
      <View>
        <Text style={s.sectionTitle}>{title}</Text>
        {!!sub && <Text style={s.sectionSub}>{sub}</Text>}
      </View>
      {children}
    </Card>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: P.card, borderRadius: 18, borderWidth: 1, borderColor: P.line, padding: 16, ...cardShadow },
  btn: { minHeight: 52, borderRadius: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnCompact: { minHeight: 44, borderRadius: 13, paddingHorizontal: 12, gap: 6 },
  btnText: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: P.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '800', color: P.primary },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  metaText: { flex: 1, fontSize: 13, lineHeight: 18, color: P.muted },
  empty: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 15.5, fontWeight: '700', color: P.ink, marginTop: 14, textAlign: 'center' },
  emptySub: { fontSize: 13, lineHeight: 19, color: P.muted, marginTop: 4, textAlign: 'center' },
  segRow: { flexDirection: 'row', backgroundColor: '#E8ECF3', padding: 4, borderRadius: 14 },
  seg: { flex: 1, minHeight: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOn: { backgroundColor: '#FFFFFF', shadowColor: '#0F172A', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 3, elevation: 1 },
  segText: { fontSize: 13, fontWeight: '600', color: P.muted },
  segTextOn: { color: P.primary, fontWeight: '700' },
  chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 19, backgroundColor: P.field, borderWidth: 1, borderColor: P.fieldLine },
  chipText: { fontSize: 13, fontWeight: '600', color: P.ink2 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: P.ink2, marginBottom: 6 },
  fieldBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: P.fieldLine, backgroundColor: P.field },
  fieldBoxMulti: { alignItems: 'flex-start', paddingTop: 2 },
  fieldBoxOn: { borderColor: P.primary, backgroundColor: '#FFFFFF' },
  fieldInput: { flex: 1, minWidth: 0, fontSize: 15, color: P.ink, paddingVertical: 11 },
  fieldHint: { fontSize: 12, color: P.muted, marginTop: 5 },
  codeRow: { flexDirection: 'row', gap: 8 },
  codeBox: { flex: 1, height: 58, borderRadius: 14, borderWidth: 1.5, borderColor: P.fieldLine, backgroundColor: P.field, alignItems: 'center', justifyContent: 'center' },
  codeBoxFilled: { borderColor: '#A9BFF3', backgroundColor: '#FFFFFF' },
  codeBoxOn: { borderColor: P.primary, backgroundColor: P.primarySoft },
  codeDigit: { fontSize: 24, fontWeight: '800', color: P.ink },
  codeHidden: { ...StyleSheet.absoluteFill, color: 'transparent', backgroundColor: 'transparent', opacity: 0.02 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EEF1F6', alignItems: 'center', justifyContent: 'center' },
  // No dark backdrop: it slid up with the sheet and looked like a black shadow.
  // A thin border and a soft shadow keep the sheet apart from the page.
  sheetRoot: { flex: 1 },
  sheetArea: { flex: 1, justifyContent: 'flex-end' },
  sheet: { flexShrink: 1, backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, borderWidth: 1, borderBottomWidth: 0, borderColor: P.line, boxShadow: '0px -6px 24px rgba(15,23,42,0.08)' },
  // White behind the keyboard's rounded corners, so the page does not show through
  sheetUnder: { position: 'absolute', left: 0, right: 0, top: '100%', height: 500, backgroundColor: '#FFFFFF' },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: '#D5DCE6', marginBottom: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  sheetTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: P.ink },
  sheetFooter: { paddingTop: 16 },
  screenHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: P.line },
  screenTitle: { fontSize: 20, fontWeight: '800', color: P.ink },
  screenSub: { fontSize: 13, color: P.muted, marginTop: 2 },
  screenFooter: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: P.line },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: P.ink },
  sectionSub: { fontSize: 12.5, lineHeight: 18, color: P.muted, marginTop: 2 },
});
