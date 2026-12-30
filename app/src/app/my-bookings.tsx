import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';
import Toast from 'react-native-toast-message';
import { AppAlert } from '../components/AppAlert';
import CheckInCode, { type LiveCode } from '../components/CheckInCode';

const API_URL = 'https://api.anytimehelp.co.in/api';

type Segment = 'all' | 'requested' | 'confirmed' | 'past';

type Booking = {
  id: string;
  booking_no: string;
  department: string;
  slot: string;
  requested_at?: string;
  status: 'requested' | 'confirmed' | 'completed' | 'declined' | 'cancelled';
  rescheduled?: boolean;
  decline_reason?: string;
  note?: string;
  saved?: number | null;
  patient?: { name?: string; age?: number | null; gender?: string };
  partner?: { id: string; name: string; branch?: string; phone?: string } | null;
};

const SEGMENTS: { key: Segment; label: string; empty: string }[] = [
  { key: 'all', label: 'All', empty: 'No bookings yet. Book a slot from Local businesses on the home screen.' },
  { key: 'requested', label: 'Pending', empty: 'No bookings are waiting for confirmation.' },
  { key: 'confirmed', label: 'Upcoming', empty: 'No upcoming bookings.' },
  { key: 'past', label: 'Past', empty: 'No past bookings.' },
];

const STATUS: Record<Booking['status'], { label: string; bg: string; fg: string }> = {
  requested: { label: 'Pending', bg: '#FEF3C7', fg: '#92400E' },
  confirmed: { label: 'Confirmed', bg: '#EFF6FF', fg: '#1D4ED8' },
  completed: { label: 'Completed', bg: '#DCFCE7', fg: '#166534' },
  declined: { label: 'Declined', bg: '#FEE2E2', fg: '#B91C1C' },
  cancelled: { label: 'Cancelled', bg: '#F1F5F9', fg: '#475569' },
};

const IST = 'Asia/Kolkata';
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true });

// Still open, but its day is long gone (nobody confirmed or completed it)
const isMissed = (b: Booking) =>
  ['requested', 'confirmed'].includes(b.status) && new Date(b.slot).getTime() < Date.now() - 24 * 60 * 60 * 1000;
const segmentOf = (b: Booking): Segment =>
  isMissed(b) || (b.status !== 'requested' && b.status !== 'confirmed') ? 'past' : b.status;

function Detail({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View style={s.detailRow}>
      <Text style={s.detailLabel}>{label}</Text>
      <Text style={s.detailValue}>{value}</Text>
    </View>
  );
}

export default function MyBookingsScreen() {
  const router = useRouter();
  // businessId: opened from a business card. bookingId: opened from a notification.
  const params = useLocalSearchParams<{ businessId?: string; businessName?: string; bookingId?: string }>();
  const [segment, setSegment] = useState<Segment>('all');
  const [pickedId, setBusinessId] = useState<string | null>(params.businessId || null);
  const [openId, setOpenId] = useState<string | null>(params.bookingId || null);
  const [items, setItems] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // 6-digit check-in code, shown inside its booking card (no SMS)
  const [shown, setShown] = useState<{ bookingId: string; code?: LiveCode; error?: string } | null>(null);
  const [codeBusy, setCodeBusy] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.get(`${API_URL}/bookings`, {
        headers: token ? { 'x-auth-token': token } : {},
        timeout: 15000,
      });
      setItems(Array.isArray(res.data) ? res.data : []);
      setFailed(false);
    } catch (_) {
      setFailed(true);
      Toast.show({ type: 'error', text1: 'Could not load bookings', text2: 'Please try again.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadBookings(); }, [loadBookings]));

  // Every business the person has booked at, with how many times
  const businesses = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    items.forEach((b) => {
      if (!b.partner) return;
      const entry = map.get(b.partner.id) || { id: b.partner.id, name: b.partner.name, count: 0 };
      entry.count += 1;
      map.set(entry.id, entry);
    });
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [items]);

  // Opened from a business with no bookings: show all bookings, never an empty page
  const chosen = businesses.find((b) => b.id === pickedId);
  const businessId = chosen ? chosen.id : null;
  const noneHere = !!pickedId && !chosen && items.length > 0;
  const ofBusiness = businessId ? items.filter((b) => b.partner?.id === businessId) : items;
  const inSegment = segment === 'all' ? ofBusiness : ofBusiness.filter((b) => segmentOf(b) === segment);
  // The booking a notification was about comes first
  const filtered = [...inSegment.filter((b) => b.id === params.bookingId), ...inSegment.filter((b) => b.id !== params.bookingId)];
  const countOf = (key: Segment) => (key === 'all' ? ofBusiness.length : ofBusiness.filter((b) => segmentOf(b) === key).length);

  const cancelBooking = async (bookingId: string) => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      await axios.post(
        `${API_URL}/bookings/${bookingId}/cancel`,
        {},
        { headers: token ? { 'x-auth-token': token } : {} }
      );
      Toast.show({ type: 'success', text1: 'Booking cancelled' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not cancel', text2: err.response?.data?.msg || 'Please try again.' });
    }
    loadBookings();
  };

  const handleCancel = (b: Booking) =>
    AppAlert.alert('Cancel this booking?', `${b.partner?.name || 'Local business'}: ${b.department}, ${formatDate(b.slot)}, ${formatTime(b.slot)}`, [
      { text: 'Keep booking', style: 'cancel' },
      { text: 'Cancel booking', style: 'destructive', onPress: () => { cancelBooking(b.id); } },
    ]);

  const handleShowCode = async (b: Booking) => {
    if (shown?.bookingId === b.id && shown.code) { setShown(null); return; }
    setCodeBusy(b.id);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.post(
        `${API_URL}/bookings/codes`,
        { business_id: b.partner?.id, booking_id: b.id },
        { headers: token ? { 'x-auth-token': token } : {}, timeout: 15000 }
      );
      if (!res.data?.code) throw new Error('No code in response');
      setShown({ bookingId: b.id, code: { code: String(res.data.code), expires_at: res.data.expires_at } });
    } catch (err: any) {
      setShown({ bookingId: b.id, error: err.response?.data?.msg || 'Could not get your code. Please check your internet and try again.' });
    } finally {
      setCodeBusy(null);
    }
  };

  const callBusiness = (phone: string) =>
    Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() =>
      Toast.show({ type: 'error', text1: 'Could not start the call', text2: phone })
    );

  const renderBooking = (b: Booking) => {
    const open = openId === b.id;
    const missed = isMissed(b);
    const st = missed ? { label: 'Date passed', bg: '#F1F5F9', fg: '#475569' } : (STATUS[b.status] || STATUS.requested);
    const active = b.status === 'requested' || b.status === 'confirmed';
    return (
      <TouchableOpacity key={b.id} style={s.card} activeOpacity={0.9} onPress={() => setOpenId(open ? null : b.id)}>
        <View style={s.topRow}>
          <Text style={s.bizName} numberOfLines={1}>{b.partner?.name || 'Local business'}</Text>
          <View style={[s.pill, { backgroundColor: st.bg }]}><Text style={[s.pillTxt, { color: st.fg }]}>{st.label}</Text></View>
        </View>
        <Text style={s.service}>{b.department}</Text>
        <View style={s.whenRow}>
          <View style={s.when}>
            <Ionicons name="calendar-outline" size={15} color="#1D4ED8" />
            <Text style={s.whenTxt}>{formatDate(b.slot)}</Text>
          </View>
          <View style={s.when}>
            <Ionicons name="time-outline" size={15} color="#1D4ED8" />
            <Text style={s.whenTxt}>{formatTime(b.slot)}</Text>
          </View>
        </View>
        {!!b.decline_reason && <Text style={s.decline}>Reason: {b.decline_reason}</Text>}
        {b.status === 'completed' && b.saved !== null && b.saved !== undefined && (
          <Text style={s.saved}>Saved ₹{b.saved} on this visit</Text>
        )}

        {open && (
          <View style={s.details}>
            <Detail label="Booking ID" value={b.booking_no} />
            <Detail label="Booked on" value={b.requested_at ? `${formatDate(b.requested_at)}, ${formatTime(b.requested_at)}` : ''} />
            <Detail label="Booked for" value={[b.patient?.name, b.patient?.age != null ? `${b.patient.age} yrs` : '', b.patient?.gender].filter(Boolean).join(', ')} />
            <Detail label="Branch" value={b.partner?.branch} />
            <Detail label="Time changed" value={b.rescheduled ? 'Rescheduled by the business' : ''} />
            <Detail label="Your note" value={b.note} />
            {!!b.partner?.phone && (
              <TouchableOpacity onPress={() => callBusiness(b.partner!.phone!)} style={s.callBtn}>
                <Ionicons name="call-outline" size={16} color="#1D4ED8" />
                <Text style={s.callTxt}>Call business</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={s.moreRow}>
          <Text style={s.moreTxt}>{open ? 'Hide details' : 'View details'}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color="#64748B" />
        </View>

        {b.status === 'confirmed' && !missed && shown?.bookingId === b.id && (
          shown.code ? <CheckInCode value={shown.code} /> : <Text style={s.codeError}>{shown.error}</Text>
        )}

        {active && !missed && (
          <View style={s.actions}>
            <TouchableOpacity onPress={() => handleCancel(b)} style={s.cancelBtn}>
              <Text style={s.cancelTxt}>Cancel booking</Text>
            </TouchableOpacity>
            {b.status === 'confirmed' && (
              <TouchableOpacity disabled={!!codeBusy} onPress={() => handleShowCode(b)} style={s.codeBtn}>
                {codeBusy === b.id
                  ? <ActivityIndicator size="small" color="#FFF" />
                  : <Ionicons name="keypad-outline" size={16} color="#FFF" />}
                <Text style={s.codeBtnTxt}>{shown?.bookingId === b.id && shown.code ? 'Hide code' : 'Check-in code'}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/' as any))} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>My Bookings</Text>
          {items.length > 0 && (
            <Text style={s.subtitle} numberOfLines={1}>
              {chosen
                ? `${chosen.count} ${chosen.count === 1 ? 'booking' : 'bookings'} at ${chosen.name}`
                : `${items.length} ${items.length === 1 ? 'booking' : 'bookings'} at ${businesses.length} ${businesses.length === 1 ? 'business' : 'businesses'}`}
            </Text>
          )}
        </View>
      </View>

      <View style={s.segRow}>
        {SEGMENTS.map((seg) => (
          <TouchableOpacity key={seg.key} onPress={() => setSegment(seg.key)} style={[s.seg, segment === seg.key && s.segOn]}>
            <Text style={[s.segTxt, segment === seg.key && s.segTxtOn]} numberOfLines={1}>
              {seg.label}{countOf(seg.key) > 0 ? ` ${countOf(seg.key)}` : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {businesses.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.chips}>
          <TouchableOpacity onPress={() => setBusinessId(null)} style={[s.chip, !businessId && s.chipOn]}>
            <Text style={[s.chipTxt, !businessId && s.chipTxtOn]}>All businesses</Text>
          </TouchableOpacity>
          {businesses.map((biz) => (
            <TouchableOpacity key={biz.id} onPress={() => setBusinessId(biz.id)} style={[s.chip, businessId === biz.id && s.chipOn]}>
              <Text style={[s.chipTxt, businessId === biz.id && s.chipTxtOn]} numberOfLines={1}>{biz.name} ({biz.count})</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadBookings(); }} />}
      >
        {loading ? (
          <ActivityIndicator size="large" color="#1D4ED8" style={{ marginTop: 40 }} />
        ) : failed && items.length === 0 ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={s.empty}>Could not load your bookings.</Text>
            <TouchableOpacity onPress={() => { setLoading(true); loadBookings(); }} style={s.retryBtn}>
              <Text style={s.retryTxt}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : filtered.length === 0 ? (
          <Text style={s.empty}>
            {SEGMENTS.find((x) => x.key === segment)?.empty}
          </Text>
        ) : (
          <>
            {noneHere && (
              <View style={s.notice}>
                <Ionicons name="information-circle-outline" size={18} color="#1D4ED8" />
                <Text style={s.noticeTxt}>
                  You have not booked at {params.businessName || 'this business'} yet. Showing all your bookings.
                </Text>
              </View>
            )}
            {filtered.map(renderBooking)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  backBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9' },
  title: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  subtitle: { fontSize: 12.5, color: '#64748B', marginTop: 1 },
  segRow: { flexDirection: 'row', marginHorizontal: 16, marginTop: 14, backgroundColor: '#E9EEF5', padding: 4, borderRadius: 14, gap: 4 },
  seg: { flex: 1, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#FFF' },
  segTxt: { fontSize: 12.5, fontWeight: '700', color: '#64748B' },
  segTxtOn: { color: '#0F172A' },
  chips: { paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  chip: { maxWidth: 220, height: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0' },
  chipOn: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  chipTxt: { fontSize: 13, fontWeight: '700', color: '#334155' },
  chipTxtOn: { color: '#FFF' },
  body: { padding: 16, paddingBottom: 40 },
  empty: { textAlign: 'center', color: '#64748B', marginTop: 40, fontSize: 14 },
  card: { backgroundColor: '#FFF', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bizName: { fontSize: 16, fontWeight: '800', color: '#0F172A', flex: 1, marginRight: 10 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillTxt: { fontSize: 11, fontWeight: '800' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, backgroundColor: '#EFF6FF', marginBottom: 12 },
  noticeTxt: { flex: 1, fontSize: 13, lineHeight: 18, color: '#1E3A8A', fontWeight: '600' },
  service: { fontSize: 13.5, color: '#334155', fontWeight: '600', marginTop: 3 },
  whenRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, marginTop: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: '#F8FAFC' },
  when: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  whenTxt: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  details: { marginTop: 14, gap: 10 },
  detailRow: { flexDirection: 'row', gap: 12 },
  detailLabel: { width: 96, fontSize: 12.5, color: '#64748B' },
  detailValue: { flex: 1, fontSize: 13, fontWeight: '600', color: '#0F172A' },
  callBtn: { height: 46, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#EFF6FF', marginTop: 4 },
  callTxt: { color: '#1D4ED8', fontWeight: '700', fontSize: 14 },
  moreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  moreTxt: { fontSize: 13, fontWeight: '700', color: '#475569' },
  retryBtn: { marginTop: 14, backgroundColor: '#1D4ED8', paddingHorizontal: 22, paddingVertical: 11, borderRadius: 12 },
  retryTxt: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  decline: { fontSize: 12.5, color: '#DC2626', marginTop: 6, fontWeight: '600' },
  saved: { fontSize: 13, color: '#16A34A', marginTop: 6, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  codeBtn: { flex: 1, height: 46, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#1D4ED8' },
  codeBtnTxt: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  codeError: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  cancelBtn: { flex: 1, height: 46, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E2E8F0' },
  cancelTxt: { color: '#B91C1C', fontWeight: '700', fontSize: 14 },
});
