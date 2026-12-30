import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';
import Toast from 'react-native-toast-message';

const API_URL = 'https://api.anytimehelp.co.in/api';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_WINDOWS = [
  { label: 'Morning', time: '10:00' },
  { label: 'Afternoon', time: '14:00' },
  { label: 'Evening', time: '18:00' },
];

function nextDates(count = 10) {
  const out: Date[] = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    out.push(d);
  }
  return out;
}

function generateSlots(open = '09:00', close = '21:00', stepMin = 30) {
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  const start = oh * 60 + (om || 0);
  const end = ch * 60 + (cm || 0);
  const slots: string[] = [];
  for (let m = start; m < end; m += stepMin) {
    const h = String(Math.floor(m / 60)).padStart(2, '0');
    const min = String(m % 60).padStart(2, '0');
    slots.push(`${h}:${min}`);
  }
  return slots;
}

function formatHHMM(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m || 0).padStart(2, '0')} ${ampm}`;
}

export default function BookSlotScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ business?: string }>();
  const business = useMemo(() => {
    try {
      return params.business ? JSON.parse(params.business) : null;
    } catch {
      return null;
    }
  }, [params.business]);

  const partner = business?.partner || {};
  const services: any[] = Array.isArray(partner.services) && partner.services.length > 0
    ? partner.services
    : (Array.isArray(partner.departments) ? partner.departments.map((d: string) => ({ name: d, amount: 0, pct: 0, duration_min: 30 })) : []);
  const workingHours = partner.workingHours || { open: '09:00', close: '21:00', closedDays: [] };
  const closedDays: string[] = Array.isArray(workingHours.closedDays) ? workingHours.closedDays : [];
  const isHospital = /hospital|clinic/i.test(business?.category || '');

  const dates = useMemo(() => nextDates(10), []);
  const [selectedService, setSelectedService] = useState<string>(services[0]?.name || '');
  const [selectedDateIdx, setSelectedDateIdx] = useState<number>(() => {
    const idx = dates.findIndex((d) => !closedDays.includes(DAYS[d.getDay()]));
    return idx >= 0 ? idx : 0;
  });
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other' | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const [doneNo, setDoneNo] = useState<string | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync('userData')
      .then((raw) => {
        if (raw) {
          const u = JSON.parse(raw);
          if (u?.name) setName(u.name);
        }
      })
      .catch(() => {});
  }, []);

  const activeDate = dates[selectedDateIdx];
  const isDayClosed = activeDate ? closedDays.includes(DAYS[activeDate.getDay()]) : false;

  const slotOptions = useMemo(() => {
    if (!activeDate || isDayClosed) return [];
    const base = partner.bookingMode === 'time_window'
      ? TIME_WINDOWS.map((w) => ({ label: w.label, value: w.time }))
      : generateSlots(workingHours.open, workingHours.close, partner.slotDurationMin || 30)
          .map((t) => ({ label: formatHHMM(t), value: t }));

    const now = Date.now();
    return base.filter((opt) => {
      const [h, m] = opt.value.split(':').map(Number);
      const dt = new Date(activeDate);
      dt.setHours(h, m, 0, 0);
      return dt.getTime() > now + 5 * 60 * 1000;
    });
  }, [activeDate, isDayClosed, partner.bookingMode, partner.slotDurationMin, workingHours.open, workingHours.close]);

  const handleConfirm = async () => {
    if (!business) return;
    if (!selectedService) {
      Toast.show({ type: 'error', text1: 'Select a service' });
      return;
    }
    if (!selectedTime || !activeDate) {
      Toast.show({ type: 'error', text1: 'Choose a date and time slot' });
      return;
    }
    const [h, m] = selectedTime.split(':').map(Number);
    const slotDate = new Date(activeDate);
    slotDate.setHours(h, m, 0, 0);

    setSubmitting(true);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.post(
        `${API_URL}/bookings`,
        {
          business_id: business._id,
          service: selectedService,
          department: selectedService,
          slot: slotDate.toISOString(),
          patient_name: name.trim(),
          note: note.trim(),
          ...(isHospital && age ? { age: Number(age) } : {}),
          ...(isHospital && gender ? { gender } : {}),
        },
        { headers: token ? { 'x-auth-token': token } : {} }
      );
      setDoneNo(res.data?.booking_no || 'Booked');
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Booking failed', text2: err.response?.data?.msg || 'Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (!business) {
    return (
      <SafeAreaView style={s.center}>
        <Text style={{ color: '#64748B' }}>Business not found.</Text>
        <TouchableOpacity onPress={() => router.back()} style={s.btn}><Text style={s.btnTxt}>Go Back</Text></TouchableOpacity>
      </SafeAreaView>
    );
  }

  if (doneNo) {
    return (
      <SafeAreaView style={[s.center, { padding: 24 }]}>
        <Ionicons name="checkmark-circle" size={68} color="#16A34A" />
        <Text style={s.doneTitle}>Booking Requested!</Text>
        <Text style={s.doneNo}>{doneNo}</Text>
        <Text style={s.doneSub}>
          {business.name} has been notified. You will receive a push notification once they confirm your slot.
        </Text>
        <TouchableOpacity onPress={() => router.replace('/my-bookings' as any)} style={[s.btn, { width: '100%' }]}>
          <Text style={s.btnTxt}>View My Bookings</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.back()} style={s.ghostBtn}>
          <Text style={s.ghostTxt}>Back to Home</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>Book a Slot</Text>
          <Text style={s.sub} numberOfLines={1}>{business.name}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        {/* Step 1: Service */}
        <Text style={s.stepTitle}>1. Choose {isHospital ? 'Department' : 'Service'}</Text>
        <View style={{ gap: 8 }}>
          {services.map((sv, idx) => {
            const on = selectedService === sv.name;
            return (
              <TouchableOpacity key={sv._id || idx} onPress={() => setSelectedService(sv.name)} style={[s.svcCard, on && s.svcCardOn]}>
                <Text style={[s.svcName, on && { color: '#1D4ED8' }]}>{sv.name}</Text>
                <Text style={s.svcMeta}>
                  {sv.duration_min ? `${sv.duration_min} min` : ''}
                  {sv.amount ? ` · ₹${sv.amount}` : ''}
                  {sv.pct > 0 ? ` · ${sv.pct}% off` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Step 2: Date & Slot */}
        <Text style={s.stepTitle}>2. Pick Date & Time</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {dates.map((d, idx) => {
            const day = DAYS[d.getDay()];
            const closed = closedDays.includes(day);
            const on = idx === selectedDateIdx;
            return (
              <TouchableOpacity
                key={idx}
                disabled={closed}
                onPress={() => { setSelectedDateIdx(idx); setSelectedTime(''); }}
                style={[s.dateChip, on && s.dateChipOn, closed && { opacity: 0.4 }]}
              >
                <Text style={[s.dateDay, on && { color: '#FFF' }]}>{day}</Text>
                <Text style={[s.dateNum, on && { color: '#FFF' }]}>{d.getDate()}</Text>
                {closed && <Text style={{ fontSize: 9, color: '#DC2626', fontWeight: '700' }}>Closed</Text>}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {slotOptions.length === 0 ? (
          <Text style={s.emptySlot}>No available slots left for this date. Please pick another day.</Text>
        ) : (
          <View style={s.slotGrid}>
            {slotOptions.map((opt) => {
              const on = selectedTime === opt.value;
              return (
                <TouchableOpacity key={opt.value} onPress={() => setSelectedTime(opt.value)} style={[s.slotChip, on && s.slotChipOn]}>
                  <Text style={[s.slotTxt, on && { color: '#FFF' }]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Step 3: Details */}
        <Text style={s.stepTitle}>3. Confirm Details</Text>
        <Text style={s.lbl}>Name (editable for family member)</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Full name" style={s.input} />

        {isHospital && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.lbl}>Age (optional)</Text>
              <TextInput value={age} onChangeText={setAge} keyboardType="numeric" placeholder="e.g. 34" style={s.input} />
            </View>
            <View style={{ flex: 2 }}>
              <Text style={s.lbl}>Gender (optional)</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {(['Male', 'Female', 'Other'] as const).map((g) => (
                  <TouchableOpacity key={g} onPress={() => setGender(g)} style={[s.slotChip, { flex: 1, alignItems: 'center' }, gender === g && s.slotChipOn]}>
                    <Text style={[s.slotTxt, { fontSize: 12 }, gender === g && { color: '#FFF' }]}>{g}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        )}

        <Text style={s.lbl}>Note (optional)</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Any preferences or details…"
          multiline
          style={[s.input, { minHeight: 74, textAlignVertical: 'top' }]}
        />

        <TouchableOpacity disabled={submitting} onPress={handleConfirm} style={[s.btn, submitting && { opacity: 0.6 }]}>
          {submitting ? <ActivityIndicator color="#FFF" /> : <Text style={s.btnTxt}>Confirm Booking</Text>}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: { padding: 6, borderRadius: 12, backgroundColor: '#F1F5F9' },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  sub: { fontSize: 12.5, color: '#64748B' },
  body: { padding: 16, paddingBottom: 40 },
  stepTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginTop: 14, marginBottom: 10 },
  svcCard: { backgroundColor: '#FFF', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  svcCardOn: { borderColor: '#1D4ED8', backgroundColor: '#EFF6FF' },
  svcName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  svcMeta: { fontSize: 12.5, color: '#64748B', marginTop: 2 },
  dateChip: {
    width: 60,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  dateChipOn: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  dateDay: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  dateNum: { fontSize: 18, fontWeight: '800', color: '#0F172A', marginTop: 2 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  slotChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  slotChipOn: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  slotTxt: { fontSize: 13, fontWeight: '700', color: '#334155' },
  emptySlot: { fontSize: 13, color: '#64748B', marginTop: 8 },
  lbl: { fontSize: 12.5, fontWeight: '700', color: '#475569', marginTop: 10, marginBottom: 5 },
  input: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0F172A',
  },
  btn: { marginTop: 22, backgroundColor: '#1D4ED8', borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  btnTxt: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  ghostBtn: { marginTop: 12, paddingVertical: 12 },
  ghostTxt: { color: '#475569', fontSize: 14, fontWeight: '700' },
  doneTitle: { fontSize: 24, fontWeight: '800', color: '#0F172A', marginTop: 12 },
  doneNo: { fontSize: 18, fontWeight: '800', color: '#1D4ED8', marginTop: 4 },
  doneSub: { fontSize: 14, color: '#64748B', textAlign: 'center', marginTop: 8, lineHeight: 21 },
});
