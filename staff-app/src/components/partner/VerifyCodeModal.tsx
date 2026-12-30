import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { PartnerBusiness, PartnerRecord, PartnerService, formatInr, partnerRequest } from './api';
import { getCategoryPreset } from './presets';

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
      const bookSvc = res.booking
        ? res.services.find((sv) => sv.name === res.booking?.department)
        : res.services[0];
      const chosen = bookSvc || res.services[0];
      if (chosen) {
        setSelectedServiceId(chosen.id || '');
        setBill(chosen.amount ? String(chosen.amount) : '');
      }
    } catch (err: any) {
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
      onCompleted(rec);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not complete', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={resetAndClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.header}>
            <Text style={s.title}>
              {receipt ? 'Completed Receipt' : matched ? `Confirm ${preset.customer}` : 'Verify Check-In Code'}
            </Text>
            <TouchableOpacity onPress={resetAndClose} style={s.closeBtn}>
              <Ionicons name="close" size={20} color="#475569" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
            {receipt ? (
              <View style={s.receiptCard}>
                <Ionicons name="checkmark-circle" size={48} color="#16A34A" style={{ alignSelf: 'center', marginBottom: 8 }} />
                <Text style={s.receiptTitle}>{receipt.record_no}</Text>
                <View style={s.rRow}><Text style={s.rKey}>{preset.customer}</Text><Text style={s.rVal}>{receipt.customer.name}</Text></View>
                <View style={s.rRow}><Text style={s.rKey}>{preset.service}</Text><Text style={s.rVal}>{receipt.service}</Text></View>
                <View style={s.rRow}><Text style={s.rKey}>Total Bill</Text><Text style={s.rVal}>{formatInr(receipt.bill)}</Text></View>
                <View style={s.rRow}><Text style={s.rKey}>Discount ({receipt.pct}%)</Text><Text style={[s.rVal, { color: '#16A34A' }]}>−{formatInr(receipt.saved)}</Text></View>
                <View style={s.divider} />
                <View style={s.rRow}><Text style={[s.rKey, { fontWeight: '800', color: '#0F172A' }]}>Payable</Text><Text style={[s.rVal, { fontSize: 18 }]}>{formatInr(receipt.payable)}</Text></View>
                <TouchableOpacity onPress={resetAndClose} style={s.primaryBtn}>
                  <Text style={s.primaryText}>Done</Text>
                </TouchableOpacity>
              </View>
            ) : matched ? (
              <View>
                <View style={s.custCard}>
                  <Text style={s.custName}>{matched.customer.name}</Text>
                  {!!matched.customer.resident_code && <Text style={s.custMeta}>ID: {matched.customer.resident_code}</Text>}
                  {!!matched.booking && (
                    <Text style={s.custMeta}>{matched.booking.booking_no} · {matched.booking.department}</Text>
                  )}
                </View>

                <Text style={s.label}>Select {preset.service}</Text>
                <View style={{ gap: 8 }}>
                  {matched.services.map((sv) => {
                    const active = selectedServiceId === sv.id;
                    return (
                      <TouchableOpacity
                        key={sv.id}
                        onPress={() => {
                          setSelectedServiceId(sv.id || '');
                          if (sv.amount) setBill(String(sv.amount));
                        }}
                        style={[s.svcRow, active && s.svcRowOn]}
                      >
                        <Text style={[s.svcName, active && { color: '#1D4ED8' }]}>{sv.name}</Text>
                        <Text style={s.svcMeta}>₹{sv.amount || 0} · {sv.pct || 0}% off</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={s.label}>Bill Amount (₹)</Text>
                <TextInput
                  value={bill}
                  onChangeText={setBill}
                  keyboardType="numeric"
                  placeholder="Enter final bill"
                  style={s.input}
                />

                <TouchableOpacity disabled={busy} onPress={handleApply} style={[s.primaryBtn, { backgroundColor: '#16A34A' }]}>
                  {busy ? <ActivityIndicator color="#FFF" /> : <Text style={s.primaryText}>Complete & Record</Text>}
                </TouchableOpacity>
              </View>
            ) : (
              <View>
                <Text style={s.sub}>
                  Ask the {preset.customer.toLowerCase()} to show the 6-digit code from their AnytimeHelp app screen (no SMS needed).
                </Text>
                <TextInput
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  maxLength={6}
                  placeholder="• • • • • •"
                  style={[s.input, s.codeInput]}
                />
                <TouchableOpacity disabled={busy} onPress={handleVerify} style={s.primaryBtn}>
                  {busy ? <ActivityIndicator color="#FFF" /> : <Text style={s.primaryText}>Verify Code</Text>}
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  closeBtn: { padding: 6, borderRadius: 18, backgroundColor: '#F1F5F9' },
  sub: { fontSize: 13.5, color: '#64748B', lineHeight: 20, marginBottom: 14 },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  codeInput: { textAlign: 'center', fontSize: 26, fontWeight: '800', letterSpacing: 10 },
  primaryBtn: { marginTop: 18, backgroundColor: '#1D4ED8', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  primaryText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  custCard: { backgroundColor: '#EFF6FF', padding: 14, borderRadius: 14, marginBottom: 14 },
  custName: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  custMeta: { fontSize: 12.5, color: '#475569', marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', color: '#1E293B', marginTop: 12, marginBottom: 8 },
  svcRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  svcRowOn: { borderColor: '#1D4ED8', backgroundColor: '#EFF6FF' },
  svcName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  svcMeta: { fontSize: 12.5, color: '#64748B' },
  receiptCard: { backgroundColor: '#F8FAFC', padding: 16, borderRadius: 16, gap: 8 },
  receiptTitle: { textAlign: 'center', fontSize: 15, fontWeight: '800', color: '#475569', marginBottom: 6 },
  rRow: { flexDirection: 'row', justifyContent: 'space-between' },
  rKey: { fontSize: 13.5, color: '#64748B' },
  rVal: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  divider: { height: 1, backgroundColor: '#CBD5E1', marginVertical: 6 },
});
