import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PartnerIcon from './PartnerIcon';
import { toBooking } from './api';
import { BookingSegment, usePartner, usePartnerList } from './store';
import { Avatar, BOOKING_STATUS, C, ListState, Pill, ShowMore, useGutter } from './ui';

const SEGMENTS: { key: BookingSegment; label: string }[] = [
  { key: 'requested', label: 'Requests' },
  { key: 'confirmed', label: 'Upcoming' },
  { key: 'past', label: 'Past' },
];

export default function BookingsTab({ onOpenBooking }: { onOpenBooking: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const gutter = useGutter();
  const { biz, stats, segment, setSegment } = usePartner();
  const list = usePartnerList(`/bookings?status=${segment}`, toBooking);

  return (
    <View style={{ paddingTop: insets.top + 12, paddingHorizontal: gutter, gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text style={s.title}>Appointments</Text>
        <Text style={{ fontSize: 13, color: C.muted }}>Booked by AnytimeHelp users at {biz.name}</Text>
      </View>

      <View accessibilityRole="tablist" style={s.segments}>
        {SEGMENTS.map(({ key, label }) => {
          const on = key === segment;
          return (
            <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setSegment(key)} style={[s.segment, on && s.segmentOn]}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1, fontSize: 13, fontWeight: '800', color: on ? C.ink : C.muted }}>{label}</Text>
              <View style={[s.count, { backgroundColor: on ? (key === 'requested' ? '#F59E0B' : C.blue) : '#D5DBE6' }]}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: on ? C.white : C.slate }}>{stats ? stats.bookings[key] : '–'}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <ListState loading={list.loading} error={list.error} empty={list.items.length === 0} />
      {list.items.map((b) => {
        const st = BOOKING_STATUS[b.status];
        return (
          <TouchableOpacity key={b.id} accessibilityRole="button" activeOpacity={0.8} onPress={() => onOpenBooking(b.id)} style={[s.card, { borderColor: st.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar init={b.init} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: C.ink }}>{b.name}</Text>
                <Text style={{ fontSize: 12, color: C.muted }}>{[b.no, b.about].filter(Boolean).join(' · ')}</Text>
              </View>
              <Pill label={st.label} bg={st.bg} fg={st.fg} />
            </View>
            <View style={s.details}>
              <View style={s.detail}><PartnerIcon name="stetho" size={15} color={C.blue} /><Text style={s.detailText}>{b.dept}</Text></View>
              <View style={s.detail}><PartnerIcon name="calendar" size={15} color={C.blue} /><Text style={s.detailText}>{b.slot}</Text></View>
            </View>
          </TouchableOpacity>
        );
      })}
      <ShowMore list={list} />
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5, color: C.ink },
  segments: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 16, backgroundColor: '#E9EDF4' },
  segment: { flex: 1, height: 40, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  segmentOn: { backgroundColor: C.white, boxShadow: '0 2px 8px rgba(11,16,32,0.08)' },
  count: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  card: { gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, backgroundColor: C.white },
  details: { gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: C.soft },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailText: { flex: 1, fontSize: 13, fontWeight: '700', color: C.ink },
});
