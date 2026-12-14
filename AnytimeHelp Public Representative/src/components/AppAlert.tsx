// In-app toast and confirm dialog. The app never uses the system Alert.
//
//   const { toast, confirm } = useAppAlert();
//   toast('Posted');                        // success
//   toast('Could not post', 'error');
//   if (await confirm({ title: 'Delete?', message: '...', confirmText: 'Delete', danger: true })) ...
import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../lib/theme';

type ToastKind = 'success' | 'error' | 'info';
type ConfirmOptions = { title: string; message?: string; confirmText?: string; cancelText?: string; danger?: boolean };

type Ctx = {
  toast: (text: string, kind?: ToastKind) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
};

const AlertContext = createContext<Ctx>({ toast: () => {}, confirm: async () => false });
export const useAppAlert = () => useContext(AlertContext);

export function AppAlertProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toastState, setToastState] = useState<{ text: string; kind: ToastKind } | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [dialog, setDialog] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const toast = useCallback((text: string, kind: ToastKind = 'success') => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setToastState({ text, kind });
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    hideTimer.current = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setToastState(null));
    }, kind === 'error' ? 3600 : 2400);
  }, [opacity]);

  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolver.current = resolve;
    setDialog(opts);
  }), []);

  const close = (value: boolean) => {
    setDialog(null);
    resolver.current?.(value);
    resolver.current = null;
  };

  const icon = toastState?.kind === 'error' ? 'alert-circle' : toastState?.kind === 'info' ? 'information-circle' : 'checkmark-circle';
  const iconColor = toastState?.kind === 'error' ? '#FCA5A5' : toastState?.kind === 'info' ? '#BFDBFE' : '#86EFAC';

  return (
    <AlertContext.Provider value={{ toast, confirm }}>
      {children}

      {toastState && (
        <Animated.View pointerEvents="none" style={[styles.toast, { top: insets.top + 10, opacity }]}>
          <Ionicons name={icon} size={20} color={iconColor} />
          <Text style={styles.toastText}>{toastState.text}</Text>
        </Animated.View>
      )}

      <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => close(false)}>
        <Pressable style={styles.backdrop} onPress={() => close(false)}>
          <Pressable style={styles.dialog} onPress={() => {}}>
            <Text style={styles.dialogTitle}>{dialog?.title}</Text>
            {dialog?.message ? <Text style={styles.dialogMsg}>{dialog.message}</Text> : null}
            <View style={styles.dialogRow}>
              <Pressable style={[styles.btn, styles.btnGhost]} onPress={() => close(false)}>
                <Text style={styles.btnGhostText}>{dialog?.cancelText || 'Cancel'}</Text>
              </Pressable>
              <Pressable style={[styles.btn, { backgroundColor: dialog?.danger ? C.red : C.teal }]} onPress={() => close(true)}>
                <Text style={styles.btnText}>{dialog?.confirmText || 'OK'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </AlertContext.Provider>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 14,
    zIndex: 1000,
    elevation: 10,
  },
  toastText: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '600', lineHeight: 19 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  dialog: { width: '100%', maxWidth: 380, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 22 },
  dialogTitle: { fontSize: 18, fontWeight: '800', color: C.ink },
  dialogMsg: { fontSize: 14.5, color: C.muted, marginTop: 8, lineHeight: 21 },
  dialogRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  btn: { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { backgroundColor: '#F1F5F9' },
  btnGhostText: { color: C.ink2, fontSize: 15, fontWeight: '700' },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
