// The code is valid: match the customer's details, then apply the discount
import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { PartnerIconName } from '../../components/partner/PartnerIcon';
import { timeText } from '../../components/partner/api';
import { inr, savedOn, usePartner } from '../../components/partner/store';
import { ActionBar, Button, C, IconTile, SubHeader, useGutter } from '../../components/partner/ui';

export default function PartnerCustomer() {
  const router = useRouter();
  const gutter = useGutter();
  const { match, rejectMatch, applyDiscount, showError } = usePartner();
  const [verifiedAt] = useState(() => timeText(new Date()));
  const [serviceIndex, setServiceIndex] = useState(0);
  const [bill, setBill] = useState(match?.services[0]?.amount ? String(match.services[0].amount) : '');
  const [busy, setBusy] = useState<'apply' | 'reject' | null>(null);

  // Only empty for a moment, while leaving this screen
  if (!match) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const { code, customer, booking: linkedBooking, services } = match;
  const service = services[serviceIndex];
  const amount = parseInt(bill, 10) || 0;
  const saved = savedOn(amount, service.pct);
  const details: { k: string; v: string; icon: PartnerIconName }[] = [
    { k: 'ADDRESS', v: customer.addr, icon: 'mapPin' },
    ...(customer.society ? [{ k: 'SOCIETY', v: customer.society, icon: 'home' as const }] : []),
    { k: 'MOBILE', v: customer.phone, icon: 'phone' },
  ];

  const mismatch = async () => {
    setBusy('reject');
    await rejectMatch();
    router.back();
  };
  const apply = async () => {
    if (!amount) { showError({ message: 'Enter the bill amount' }); return; }
    if (amount < service.minBill) { showError({ message: `This offer is for bills of ${inr(service.minBill)} or more` }); return; }
    setBusy('apply');
    const record = await applyDiscount(service.id, amount);
    if (record) router.replace('/partner/applied' as any);
    else setBusy(null);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      <SubHeader title="Customer details" meta={`Code verified · ${verifiedAt}`} onBack={() => router.back()} />

      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 6, paddingBottom: 24, gap: 14 }}>
        <Animated.View entering={FadeInDown.duration(300)} style={s.valid}>
          <IconTile icon="check" size={30} radius={15} bg="#16A34A" iconSize={17} strokeWidth={3} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: C.green }}>Code {code.slice(0, 3)} {code.slice(3)} is valid</Text>
            <Text style={{ fontSize: 12, color: '#2F6A4F' }}>Match these details with the customer</Text>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(400)} style={[s.card, { gap: 14 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <LinearGradient colors={['#2F6FED', '#1E4FD8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
              <Text style={{ fontSize: 19, fontWeight: '800', color: C.white }}>{customer.init}</Text>
            </LinearGradient>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontSize: 19, fontWeight: '800', color: C.ink }}>{customer.name}</Text>
              <Text style={{ fontSize: 12.5, color: C.muted }}>{[customer.ahId, customer.since].filter(Boolean).join(' · ')}</Text>
            </View>
          </View>
          {details.map((d) => (
            <View key={d.k} style={{ flexDirection: 'row', gap: 12 }}>
              <IconTile icon={d.icon} size={34} radius={11} bg="#F1F4FA" color={C.blue} iconSize={17} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.9, color: C.faint }}>{d.k}</Text>
                <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: C.ink }}>{d.v}</Text>
              </View>
            </View>
          ))}
        </Animated.View>

        {linkedBooking && (
          <View style={s.appointment}>
            <IconTile icon="calendar" size={38} radius={12} bg={C.blue} iconSize={19} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: C.blueDark }}>Appointment {linkedBooking.no} · {linkedBooking.slot}</Text>
              <Text style={{ fontSize: 12, color: C.text }}>{linkedBooking.dept}</Text>
            </View>
          </View>
        )}

        <View style={[s.card, { gap: 12 }]}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>Apply discount</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {services.map((o, i) => {
              const on = i === serviceIndex;
              return (
                <TouchableOpacity
                  key={o.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => { setServiceIndex(i); setBill(o.amount ? String(o.amount) : ''); }}
                  style={[s.chip, on && { borderColor: C.blue, backgroundColor: C.blueTint }]}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: on ? C.blueDark : C.slate }}>{o.name} · {o.pct}%</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: C.slate }}>Bill amount</Text>
            <View style={s.bill}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>₹</Text>
              <TextInput
                value={bill}
                onChangeText={(v) => setBill(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                maxLength={7}
                accessibilityLabel="Bill amount"
                style={{ flex: 1, height: '100%', paddingVertical: 0, fontSize: 18, fontWeight: '800', color: C.ink }}
              />
            </View>
          </View>
          <View style={s.sum}>
            <View style={s.sumRow}><Text style={{ fontSize: 13.5, color: C.muted }}>Bill</Text><Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink }}>{inr(amount)}</Text></View>
            <View style={s.sumRow}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.green }}>AnytimeHelp discount ({service.pct}%)</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: C.green }}>−{inr(saved)}</Text>
            </View>
            <View style={{ height: 1, backgroundColor: '#E3E7EF' }} />
            <View style={s.sumRow}><Text style={s.pays}>Customer pays</Text><Text style={s.pays}>{inr(amount - saved)}</Text></View>
          </View>
        </View>
      </ScrollView>

      <ActionBar>
        <Button label="Details don’t match" kind="outline" height={56} width={120} busy={busy === 'reject'} disabled={!!busy} onPress={mismatch} textStyle={{ fontSize: 13, color: C.red }} />
        <Button label={`Confirm & apply ${inr(saved)} off`} height={56} busy={busy === 'apply'} disabled={!!busy} onPress={apply} />
      </ActionBar>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  valid: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: '#BDEBD3', backgroundColor: C.greenSoft },
  card: { padding: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  avatar: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  appointment: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: C.blueSoft },
  chip: { height: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.border, backgroundColor: C.white },
  bill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 52, paddingHorizontal: 14, borderRadius: 15, borderWidth: 1.5, borderColor: C.border, backgroundColor: '#F8F9FC' },
  sum: { gap: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 15, backgroundColor: C.soft },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  pays: { fontSize: 16, fontWeight: '800', color: C.ink },
});
