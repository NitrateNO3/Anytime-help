import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type LiveCode = { code: string; expires_at?: string };

const validTill = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

// The 6-digit code a resident shows at a business. Rendered in place, not in a
// popup or toast, so nothing can cover it.
export default function CheckInCode({ value }: { value: LiveCode }) {
  return (
    <View style={s.box}>
      <Text style={s.label}>Show this code at the counter</Text>
      <Text style={s.code} selectable>{value.code.slice(0, 3)} {value.code.slice(3)}</Text>
      <Text style={s.hint}>
        {value.expires_at ? `Valid till ${validTill(value.expires_at)}` : 'Valid for 24 hours'}. Works once.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { alignItems: 'center', marginTop: 14, paddingVertical: 16, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: '#93C5FD', backgroundColor: '#EFF6FF' },
  label: { fontSize: 13, fontWeight: '600', color: '#334155' },
  code: { fontSize: 32, fontWeight: '900', color: '#1D4ED8', letterSpacing: 5, marginVertical: 6 },
  hint: { fontSize: 12.5, color: '#475569', textAlign: 'center' },
});
