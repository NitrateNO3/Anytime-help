import React, { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { errorFeel, successFeel, tickFeel } from '../../utils/haptics';
import { PartnerBusiness, PartnerRecord, PartnerService, formatInr, partnerRequest } from './api';
import { getCategoryPreset } from './presets';
import { Avatar, Button, CodeInput, Field, P, Sheet } from './ui';

type Props = {
  visible: boolean;
  business: PartnerBusiness | null;
  onClose: () => void;
  onCompleted: (record: PartnerRecord) => void;
};

type VerifyResponse = {
  code: string;
  customer: { name: string; resident_code?: string; address?: string; phone?: string };
  booking?: { id: string; booking_no: string; department: string } | null;
  services: PartnerService[];
};

export default function VerifyCodeModal({ visible, business, onClose, onCompleted }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [matched, setMatched] = useState<VerifyResponse | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [bill, setBill] = useState('');
  const [receipt, setReceipt] = useState<PartnerRecord | null>(null);

  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);

  const preset = getCategoryPreset(business?.category);

  const resetAndClose = () => {
    setCode('');
    setMatched(null);
    setSelectedServiceId('');
    setBill('');
    setReceipt(null);
    onClose();
  };

  const handleVerify = async () => {
    if (!business) return;
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) {
      Toast.show({ type: 'error', text1: 'Enter 6-digit code', text2: 'Ask the customer to show their in-app code.' });
      return;
    }
    setBusy(true);
    try {
      const res = await partnerRequest<VerifyResponse>('post', `/${business.id}/verify`, { code: clean });
      setMatched(res);
      successFeel();
      const bookSvc = res.booking
        ? res.services.find((sv) => sv.name === res.booking?.department)
        : res.services[0];
      const chosen = bookSvc || res.services[0];
      if (chosen) {
        setSelectedServiceId(chosen.id || '');
        setBill(chosen.amount ? String(chosen.amount) : '');
      }
    } catch (err: any) {
      errorFeel();
      Toast.show({ type: 'error', text1: 'Verification failed', text2: err.response?.data?.msg || 'Code not found or expired.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!business || !matched) return;
    const billNum = Number(bill);
    if (!selectedServiceId) {
      Toast.show({ type: 'error', text1: `Select a ${preset.service.toLowerCase()}` });
      return;
    }
    if (!(billNum > 0)) {
      Toast.show({ type: 'error', text1: 'Enter bill amount' });
      return;
    }
    setBusy(true);
    try {
      const rec = await partnerRequest<PartnerRecord>('post', `/${business.id}/discounts`, {
        code: matched.code,
        service_id: selectedServiceId,
        bill: billNum,
      });
      setReceipt(rec);
      successFeel();
      onCompleted(rec);
    } catch (err: any) {
      errorFeel();
      Toast.show({ type: 'error', text1: 'Could not complete', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const customer = preset.customer.toLowerCase();
  const title = receipt ? 'Completed' : matched ? `Confirm ${customer}` : 'Verify check-in code';
  const footer = receipt ? (
    <Button label="Done" onPress={resetAndClose} />
  ) : matched ? (
    <Button label="Complete and record" kind="success" busy={busy} onPress={handleApply} />
  ) : (
    <Button label="Verify code" busy={busy} disabled={code.length !== 6} onPress={handleVerify} />
  );

  return (
    <Sheet visible={visible} title={title} onClose={resetAndClose} onShow={() => codeRef.current?.focus()} footer={footer}>
      {receipt ? (
        <View>
          <View style={s.done}>
            <Ionicons name="checkmark-circle" size={52} color={P.success} />
            <Text style={s.doneAmount}>{formatInr(receipt.payable)}</Text>
            <Text style={s.doneSub}>Payable by {receipt.customer.name}</Text>
          </View>
          <View style={s.receipt}>
            <Row label="Record" value={receipt.record_no} />
            <Row label={preset.service} value={receipt.service} />
            <Row label="Total bill" value={formatInr(receipt.bill)} />
            <Row label={`Discount (${receipt.pct}%)`} value={`-${formatInr(receipt.saved)}`} color={P.success} />
          </View>
        </View>
      ) : matched ? (
        <View style={{ gap: 18 }}>
          <View style={s.person}>
            <Avatar name={matched.customer.name} />
            <View style={{ flex: 1 }}>
              <Text style={s.personName}>{matched.customer.name}</Text>
              {!!matched.customer.resident_code && <Text style={s.personMeta}>ID: {matched.customer.resident_code}</Text>}
              {!!matched.booking && <Text style={s.personMeta}>{matched.booking.booking_no} · {matched.booking.department}</Text>}
            </View>
            <Ionicons name="shield-checkmark" size={22} color={P.success} />
          </View>

          <View>
            <Text style={s.label}>Select {preset.service.toLowerCase()}</Text>
            <View style={{ gap: 8 }}>
              {matched.services.map((sv, i) => {
                const active = selectedServiceId === sv.id;
                return (
                  <Pressable
                    key={sv.id || i}
                    onPress={() => {
                      tickFeel();
                      setSelectedServiceId(sv.id || '');
                      if (sv.amount) setBill(String(sv.amount));
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    style={[s.service, active && s.serviceOn]}
                  >
                    <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? P.primary : P.faint} />
                    <Text style={s.serviceName}>{sv.name}</Text>
                    <Text style={s.serviceMeta}>{formatInr(sv.amount)} · {sv.pct || 0}% off</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Field label="Bill amount (₹)" icon="receipt-outline" value={bill} onChangeText={setBill} keyboardType="numeric" placeholder="Enter final bill" />
        </View>
      ) : (
        <View>
          <Text style={s.intro}>Ask the {customer} to open their AnytimeHelp app and show you the 6-digit code. No SMS is needed.</Text>
          <CodeInput value={code} onChange={setCode} inputRef={codeRef} accessibilityLabel="6-digit check-in code" />
        </View>
      )}
    </Sheet>
  );
}

function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowKey}>{label}</Text>
      <Text style={[s.rowVal, !!color && { color }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 14.5, lineHeight: 21, color: P.muted, marginBottom: 18 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: P.primarySoft, padding: 14, borderRadius: 16 },
  personName: { fontSize: 16, fontWeight: '700', color: P.ink },
  personMeta: { fontSize: 12.5, color: P.muted, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '600', color: P.ink2, marginBottom: 8 },
  service: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: P.fieldLine, backgroundColor: P.field },
  serviceOn: { borderColor: P.primary, backgroundColor: P.primarySoft },
  serviceName: { flex: 1, fontSize: 14.5, fontWeight: '600', color: P.ink },
  serviceMeta: { fontSize: 12.5, color: P.muted },
  done: { alignItems: 'center', marginBottom: 18 },
  doneAmount: { fontSize: 32, fontWeight: '800', color: P.ink, marginTop: 6, fontVariant: ['tabular-nums'] },
  doneSub: { fontSize: 13.5, color: P.muted, marginTop: 2, textAlign: 'center' },
  receipt: { backgroundColor: P.field, borderRadius: 16, borderWidth: 1, borderColor: P.line, paddingHorizontal: 16, paddingVertical: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 8 },
  rowKey: { fontSize: 14, color: P.muted },
  rowVal: { flexShrink: 1, fontSize: 14, fontWeight: '700', color: P.ink, textAlign: 'right' },
});
