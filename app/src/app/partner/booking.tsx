import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import PartnerIcon from '../../components/partner/PartnerIcon';
import BookingSheet from '../../components/partner/BookingSheet';
import { toBooking } from '../../components/partner/api';
import { inr, usePartner, usePartnerItem } from '../../components/partner/store';
import { ActionBar, Avatar, BOOKING_STATUS, Button, C, IconTile, KeyValueRow, ListState, Pill, SubHeader, useGutter } from '../../components/partner/ui';

export default function PartnerBooking() {
  const router = useRouter();
  const gutter = useGutter();
  // businessId comes with a notification, which can be from another workspace
  const { id, businessId } = useLocalSearchParams<{ id: string; businessId?: string }>();
  const { biz, workspaces, openWorkspace, confirmBooking, setCode } = usePartner();
  const { item: b, setItem, loading, error } = usePartnerItem(`/bookings/${id}`, toBooking);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (businessId && workspaces.some((w) => w.id === businessId)) openWorkspace(businessId);
    // Only once per notification: afterwards the person can switch freely
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);
  const [sheet, setSheet] = useState<'decline' | 'reschedule' | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);

  if (!b) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SubHeader title="Appointment" meta={biz.name} onBack={() => router.dismissTo('/partner' as any)} />
        <View style={{ padding: 16 }}><ListState loading={loading} error={error} empty={false} /></View>
      </View>
    );
  }
  const confirm = async () => {
    setConfirming(true);
    const next = await confirmBooking(b);
    if (next) setItem(next);
    setConfirming(false);
  };
  const st = BOOKING_STATUS[b.status];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="dark" />
      <SubHeader title={b.no} meta={`Appointment · ${biz.name}`} onBack={() => router.dismissTo('/partner' as any)} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 6, paddingBottom: 24, gap: 14 }}>
        <View style={s.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar init={b.init} size={54} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>{b.name}</Text>
              <Text style={{ fontSize: 12.5, color: C.muted }}>{[b.about, b.phone].filter(Boolean).join(' · ')}</Text>
            </View>
            <Pill label={st.label} bg={st.bg} fg={st.fg} />
          </View>
          <View style={s.verified}>
            <PartnerIcon name="shield" size={13} color={C.green} width={2.4} />
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: C.green }}>Verified AnytimeHelp user · {b.ahId}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ marginTop: 2 }}><PartnerIcon name="mapPin" size={17} color={C.faint} /></View>
            <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 20, color: C.text }}>{b.addr}</Text>
          </View>
        </View>

        <View style={[s.card, { paddingVertical: 6, gap: 0 }]}>
          <KeyValueRow k="Booking ID" v={b.no} />
          <KeyValueRow k="Department" v={b.dept} />
          <KeyValueRow k={b.rescheduled ? 'New slot' : 'Requested slot'} v={b.slot} />
          <KeyValueRow k="Booked via" v={`AnytimeHelp app · ${b.requestedAt}`} last />
        </View>

        {!!b.note && (
          <View style={s.note}>
            <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 1.1, color: C.faint }}>NOTE FROM PATIENT</Text>
            <Text style={{ fontSize: 14, lineHeight: 21, color: C.ink }}>{b.note}</Text>
          </View>
        )}

        <View style={s.offer}>
          <IconTile icon="tag" size={38} radius={12} bg="#F59E0B" iconSize={19} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: C.ink }}>{biz.offer}</Text>
            <Text style={{ fontSize: 12, color: '#6B5320' }}>Applied at the desk after you verify the patient’s code</Text>
          </View>
        </View>

        {b.status === 'up' && (
          <View style={{ gap: 6, padding: 14, borderRadius: 18, backgroundColor: C.blueSoft }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: C.blueDark }}>When the patient arrives</Text>
            <Text style={{ fontSize: 13, lineHeight: 20, color: C.text }}>
              1. Ask for the 6-digit visit code in their AnytimeHelp app.{'\n'}
              2. Tap <Text style={{ fontWeight: '700' }}>Verify code</Text> and enter it.{'\n'}
              3. Match name and address, then apply the discount.
            </Text>
          </View>
        )}
      </ScrollView>

      <ActionBar>
        {b.status === 'req' && (
          <>
            <Button label="Decline" kind="outline" width={92} onPress={() => setSheet('decline')} textStyle={{ color: C.red }} />
            <Button label="Reschedule" kind="outline" width={110} onPress={() => setSheet('reschedule')} />
            <Button label="Confirm" busy={confirming} onPress={confirm} />
          </>
        )}
        {b.status === 'up' && (
          <>
            <Button label="Reschedule" kind="outline" width={120} onPress={() => setSheet('reschedule')} />
            <Button label="Verify code" kind="green" icon="ticket" onPress={() => { setCode(''); router.push('/partner/verify' as any); }} />
          </>
        )}
        {b.status === 'done' && (
          <View style={[s.result, { backgroundColor: C.greenSoft }]}>
            <PartnerIcon name="checkCircle" size={19} color={C.green} width={2.2} />
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: C.green }}>Visited · {inr(b.saved || 0)} discount applied</Text>
          </View>
        )}
        {(b.status === 'declined' || b.status === 'cancelled') && (
          <View style={[s.result, { backgroundColor: '#F1F3F7' }]}>
            <Text numberOfLines={2} style={{ flexShrink: 1, fontSize: 14.5, fontWeight: '800', color: C.slate, textAlign: 'center' }}>
              {b.status === 'cancelled' ? 'Cancelled by the patient' : `Declined · ${b.reason}`}
            </Text>
          </View>
        )}
      </ActionBar>

      {sheet && <BookingSheet kind={sheet} booking={b} onDone={setItem} onClose={closeSheet} />}
    </View>
  );
}

const s = StyleSheet.create({
  card: { gap: 14, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  verified: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: C.greenSoft },
  note: { gap: 6, padding: 14, borderRadius: 18, backgroundColor: C.soft },
  offer: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#FBDFA6', backgroundColor: '#FFF7E6' },
  result: { flex: 1, height: 54, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
