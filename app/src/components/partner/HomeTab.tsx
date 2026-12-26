import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PartnerIcon, { PartnerIconName } from './PartnerIcon';
import { Booking, timeText, toBooking, toRecord } from './api';
import { firstName, inr, usePartner, usePartnerList } from './store';
import { Avatar, BOOKING_STATUS, Button, C, GREEN_GRADIENT, HERO_GRADIENT, IconTile, ListState, Logo, Pill, RecordCard, SectionHeader, useGutter } from './ui';

type Stat = { label: string; value: string; icon: PartnerIconName; bg: string; fg: string; onPress: () => void };

export default function HomeTab({ onVerify, onOpenBooking, onOpenRecord, onDecline }: {
  onVerify: () => void; onOpenBooking: (id: string) => void; onOpenRecord: (id: string) => void; onDecline: (b: Booking) => void;
}) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter();
  const { biz, stats: numbers, isHospital, canBook, confirmBooking, setTab, setSegment, showToast } = usePartner();
  const [confirming, setConfirming] = useState<string | null>(null);

  const requests = usePartnerList(canBook ? '/bookings?status=requested' : null, toBooking);
  const today = usePartnerList(canBook ? '/bookings?day=today' : null, toBooking);
  const records = usePartnerList(canBook ? null : '/discounts', toRecord);
  // Requests for today are listed above
  const visits = today.items.filter((b) => b.status !== 'req');

  const newRequests = numbers?.bookings.requested || 0;
  const count = (n?: number) => (n === undefined ? '–' : String(n));
  const savedToday = numbers ? inr(numbers.today.saved) : '–';
  const confirm = async (b: Booking) => {
    setConfirming(b.id);
    await confirmBooking(b);
    setConfirming(null);
  };

  const openBookings = (segment: 'requested' | 'confirmed') => { setSegment(segment); setTab('bookings'); };
  const openCustomers = () => setTab('customers');

  const stats: Stat[] = canBook ? [
    { label: 'New requests', value: count(numbers?.bookings.requested), icon: 'bell', bg: '#FFF1DB', fg: '#A15C00', onPress: () => openBookings('requested') },
    { label: 'Today’s visits', value: count(numbers?.today_visits), icon: 'calendar', bg: C.blueTint, fg: C.blueDark, onPress: () => openBookings('confirmed') },
    { label: 'Saved for patients today', value: savedToday, icon: 'tag', bg: C.greenSoft, fg: C.green, onPress: openCustomers },
  ] : [
    { label: 'Customers today', value: count(numbers?.today.customers), icon: 'users', bg: C.blueTint, fg: C.blueDark, onPress: openCustomers },
    { label: 'Discount given today', value: savedToday, icon: 'tag', bg: C.greenSoft, fg: C.green, onPress: openCustomers },
    { label: 'Customers this month', value: count(numbers?.month.customers), icon: 'ticket', bg: '#FFF1DB', fg: '#A15C00', onPress: openCustomers },
  ];

  return (
    <View>
      {/* Blue header */}
      <LinearGradient colors={HERO_GRADIENT} locations={[0, 0.6, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[s.hero, { paddingTop: insets.top + 10, paddingHorizontal: gutter + 2 }]}>
        <View style={s.ring} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Logo size={40} radius={13} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: C.white }}>AnytimeHelp</Text>
            <Text style={{ fontSize: 9, fontWeight: '800', letterSpacing: 1.8, color: '#BFD2FF' }}>OFFICIALS</Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            onPress={() => showToast(canBook && newRequests > 0 ? `${newRequests} new booking request${newRequests > 1 ? 's' : ''}` : 'No new notifications')}
            style={s.bell}
          >
            <PartnerIcon name="bell" size={20} color={C.white} />
            {canBook && newRequests > 0 && <View style={s.bellDot} />}
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 22 }}>
          <IconTile icon={biz.icon} size={52} radius={16} bg={biz.iconBg} iconSize={26} style={{ borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)' }} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', letterSpacing: -0.2, color: C.white }}>{biz.name}</Text>
            <Text style={{ fontSize: 13, color: '#DCE6FF' }}>{biz.branch}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <View style={[s.tag, { backgroundColor: 'rgba(34,197,94,0.22)' }]}>
            <PartnerIcon name="check" size={12} color="#B7F5CD" width={3} />
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#B7F5CD' }}>Verified partner</Text>
          </View>
          {[biz.kind, `${biz.me.title} · ${firstName(biz.me.name)}`].map((label) => (
            <View key={label} style={s.tag}><Text style={{ fontSize: 11, fontWeight: '700', color: C.white }}>{label}</Text></View>
          ))}
        </View>
      </LinearGradient>

      <View style={[s.body, { paddingHorizontal: gutter }]}>
        <TouchableOpacity accessibilityRole="button" activeOpacity={0.9} onPress={onVerify} style={s.verifyCard}>
          <LinearGradient colors={GREEN_GRADIENT} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.verifyIcon}>
            <PartnerIcon name="ticket" size={28} color={C.white} />
          </LinearGradient>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>Verify customer code</Text>
            <Text style={{ fontSize: 12.5, lineHeight: 18, color: C.muted }}>Customer shows a 6-digit code from the AnytimeHelp app</Text>
          </View>
          <IconTile icon="chevR" size={38} radius={19} bg={C.blue} iconSize={18} strokeWidth={2.4} />
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          {stats.map((st) => (
            <TouchableOpacity key={st.label} accessibilityRole="button" activeOpacity={0.8} onPress={st.onPress} style={s.stat}>
              <IconTile icon={st.icon} size={30} radius={10} bg={st.bg} color={st.fg} iconSize={16} strokeWidth={2.2} />
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: C.ink }}>{st.value}</Text>
              <Text style={{ fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: C.muted }}>{st.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {canBook ? (
          <>
            <View style={{ gap: 10 }}>
              <SectionHeader title="New booking requests" onSeeAll={() => openBookings('requested')} />
              <ListState loading={requests.loading} error={requests.error} empty={requests.items.length === 0} emptyText="All caught up. New requests from AnytimeHelp users show here." />
              {requests.items.slice(0, 2).map((b) => (
                <View key={b.id} style={s.request}>
                  <TouchableOpacity accessibilityRole="button" activeOpacity={0.8} onPress={() => onOpenBooking(b.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Avatar init={b.init} />
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>{b.name}</Text>
                      <Text style={{ fontSize: 12.5, color: C.slate }}>{b.dept}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <PartnerIcon name="calendar" size={13} color={C.blue} width={2.2} />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: C.blue }}>{b.slot}</Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 11, color: C.faint, alignSelf: 'flex-start' }}>{b.requestedAt}</Text>
                  </TouchableOpacity>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button label="Decline" kind="outline" height={42} disabled={confirming === b.id} onPress={() => onDecline(b)} style={{ borderRadius: 13 }} textStyle={{ fontSize: 13.5, color: C.slate }} />
                    <Button label="Confirm" icon="check" height={42} busy={confirming === b.id} onPress={() => confirm(b)} style={{ flex: 1.6, borderRadius: 13 }} textStyle={{ fontSize: 13.5 }} />
                  </View>
                </View>
              ))}
            </View>

            <View style={{ gap: 10 }}>
              <SectionHeader title="Today’s appointments" />
              <ListState loading={today.loading} error={today.error} empty={visits.length === 0} />
              {visits.map((b) => {
                const st = BOOKING_STATUS[b.status];
                const [time, ampm] = timeText(b.slotAt).split(' ');
                return (
                  <TouchableOpacity key={b.id} accessibilityRole="button" activeOpacity={0.8} onPress={() => onOpenBooking(b.id)} style={s.appointment}>
                    <View style={s.time}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: C.blue }}>{time}</Text>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: C.blue }}>{ampm}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: '800', color: C.ink }}>{b.name}</Text>
                      <Text style={{ fontSize: 12, color: C.muted }}>{b.dept}</Text>
                    </View>
                    <Pill label={st.label} bg={st.bg} fg={st.fg} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <SectionHeader title="Recent customers" onSeeAll={openCustomers} />
            <ListState loading={records.loading} error={records.error} empty={records.items.length === 0} emptyText="No customers yet. Verified codes show here." />
            {records.items.slice(0, 3).map((r) => <RecordCard key={r.id} record={r} compact onPress={() => onOpenRecord(r.id)} />)}
          </View>
        )}

        <LinearGradient colors={['#FFF7E6', '#FFEFD1']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.offer}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' }} />
            <Text style={{ flex: 1, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.4, color: '#A15C00' }}>YOUR LIVE OFFER ON ANYTIMEHELP</Text>
          </View>
          <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '800', color: C.ink }}>{biz.offer}</Text>
          <Text style={{ fontSize: 12.5, color: '#6B5320' }}>{`Shown to AnytimeHelp residents who can visit ${isHospital ? 'the hospital' : 'your shop'}`}</Text>
          <Text style={{ fontSize: 12, color: '#8A6A2A' }}>Offers and banners are managed by the AnytimeHelp team.</Text>
        </LinearGradient>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { paddingHorizontal: 18, paddingBottom: 64, overflow: 'hidden' },
  ring: { position: 'absolute', width: 260, height: 260, borderRadius: 130, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', top: -110, right: -90 },
  bell: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  bellDot: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF5A5F', borderWidth: 1.5, borderColor: C.blue },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  body: { paddingHorizontal: 16, marginTop: -44, gap: 18 },
  verifyCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: 24, backgroundColor: C.white, boxShadow: '0 14px 34px rgba(11,16,32,0.12)' },
  verifyIcon: { width: 58, height: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 18px rgba(14,163,113,0.35)' },
  stat: { flex: 1, gap: 6, paddingVertical: 14, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  request: { gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: '#FDE2B8', backgroundColor: C.white },
  appointment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.white },
  time: { width: 54, alignItems: 'center', paddingVertical: 6, borderRadius: 12, backgroundColor: C.blueSoft },
  offer: { gap: 8, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: '#FBDFA6', overflow: 'hidden' },
});
