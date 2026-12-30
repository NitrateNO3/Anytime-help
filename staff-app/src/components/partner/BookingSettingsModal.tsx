import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { PartnerBusiness, PartnerService, partnerRequest } from './api';
import { DAYS_OF_WEEK, getCategoryPreset, SLOT_DURATIONS } from './presets';

type Props = {
  visible: boolean;
  business: PartnerBusiness | null;
  onClose: () => void;
  onSaved: (updated: PartnerBusiness) => void;
};

export default function BookingSettingsModal({ visible, business, onClose, onSaved }: Props) {
  const [acceptingBookings, setAcceptingBookings] = useState(false);
  const [supportsCodeVerify, setSupportsCodeVerify] = useState(true);
  const [bookingMode, setBookingMode] = useState<'time_slot' | 'time_window'>('time_slot');
  const [slotDurationMin, setSlotDurationMin] = useState<15 | 30 | 45 | 60>(30);
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('21:00');
  const [closedDays, setClosedDays] = useState<string[]>([]);
  const [services, setServices] = useState<PartnerService[]>([]);
  const [saving, setSaving] = useState(false);

  // Add service draft
  const [sName, setSName] = useState('');
  const [sAmount, setSAmount] = useState('');
  const [sDuration, setSDuration] = useState('30');
  const [sPct, setSPct] = useState('0');
  const [sMinBill, setSMinBill] = useState('0');

  useEffect(() => {
    if (visible && business) {
      setAcceptingBookings(Boolean(business.acceptingBookings));
      setSupportsCodeVerify(business.supportsCodeVerify !== false);
      setBookingMode(business.bookingMode || 'time_slot');
      setSlotDurationMin(business.slotDurationMin || 30);
      setOpenTime(business.workingHours?.open || '09:00');
      setCloseTime(business.workingHours?.close || '21:00');
      setClosedDays(business.workingHours?.closedDays || []);
      setServices(Array.isArray(business.services) ? business.services : []);
    }
  }, [visible, business]);

  const preset = getCategoryPreset(business?.category);

  const toggleClosedDay = (day: string) => {
    setClosedDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const addService = () => {
    const name = sName.trim();
    if (!name) {
      Toast.show({ type: 'error', text1: 'Name required', text2: `Enter a ${preset.service.toLowerCase()} name.` });
      return;
    }
    const pct = Number(sPct || 0);
    if (!(pct >= 0 && pct <= 100)) {
      Toast.show({ type: 'error', text1: 'Invalid discount', text2: 'Discount must be between 0 and 100%.' });
      return;
    }
    setServices((prev) => [
      ...prev,
      {
        name,
        amount: Math.max(0, Number(sAmount || 0)),
        duration_min: Math.max(5, Number(sDuration || 30)),
        pct,
        min_bill: Math.max(0, Number(sMinBill || 0)),
      },
    ]);
    setSName('');
    setSAmount('');
    setSDuration('30');
    setSPct('0');
    setSMinBill('0');
  };

  const removeService = (idx: number) => {
    setServices((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!business) return;
    if (acceptingBookings && services.length === 0) {
      Toast.show({
        type: 'error',
        text1: `Add at least one ${preset.service.toLowerCase()}`,
        text2: 'Customers need a service to pick when booking.',
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        acceptingBookings,
        supportsCodeVerify,
        bookingMode,
        slotDurationMin,
        workingHours: {
          open: openTime.trim(),
          close: closeTime.trim(),
          closedDays,
        },
        services: services.map((sv) => ({
          ...(sv.id ? { _id: sv.id } : {}),
          name: sv.name,
          amount: Number(sv.amount || 0),
          duration_min: Number(sv.duration_min || 30),
          pct: Number(sv.pct || 0),
          min_bill: Number(sv.min_bill || 0),
        })),
      };
      const res = await partnerRequest<{ business: PartnerBusiness }>('put', `/${business.id}/settings`, payload);
      Toast.show({ type: 'success', text1: 'Settings saved', text2: 'Your booking setup is updated.' });
      onSaved(res.business);
      onClose();
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Save failed', text2: err.response?.data?.msg || 'Check your hours and services.' });
    } finally {
      setSaving(false);
    }
  };

  if (!business) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.screen}>
        <View style={s.header}>
          <Text style={s.title}>{preset.booking} Settings & {preset.servicePlural}</Text>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Ionicons name="close" size={22} color="#334155" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
          {/* Toggles */}
          <View style={s.card}>
            <View style={s.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={s.toggleTitle}>Accepting {preset.bookingPlural}</Text>
                <Text style={s.toggleSub}>Show "Book a Slot" button to residents</Text>
              </View>
              <Switch value={acceptingBookings} onValueChange={setAcceptingBookings} trackColor={{ true: '#16A34A' }} />
            </View>
            <View style={s.divider} />
            <View style={s.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={s.toggleTitle}>6-Digit Check-In Code</Text>
                <Text style={s.toggleSub}>Verify arriving {preset.customerPlural.toLowerCase()} with in-app code</Text>
              </View>
              <Switch value={supportsCodeVerify} onValueChange={setSupportsCodeVerify} trackColor={{ true: '#1D4ED8' }} />
            </View>
          </View>

          {/* Booking Mode & Slot Duration */}
          <Text style={s.label}>Booking Mode</Text>
          <View style={s.row}>
            {[
              { key: 'time_slot' as const, label: 'Exact Time Slots' },
              { key: 'time_window' as const, label: 'Time Windows' },
            ].map((opt) => (
              <TouchableOpacity
                key={opt.key}
                onPress={() => setBookingMode(opt.key)}
                style={[s.optionBtn, bookingMode === opt.key && s.optionBtnOn]}
              >
                <Text style={[s.optionText, bookingMode === opt.key && s.optionTextOn]}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {bookingMode === 'time_slot' && (
            <>
              <Text style={s.label}>Slot Duration (minutes)</Text>
              <View style={s.row}>
                {SLOT_DURATIONS.map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setSlotDurationMin(d)}
                    style={[s.optionBtn, slotDurationMin === d && s.optionBtnOn]}
                  >
                    <Text style={[s.optionText, slotDurationMin === d && s.optionTextOn]}>{d}m</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          {/* Working Hours */}
          <Text style={s.label}>Working Hours (24h format, e.g. 09:00 / 21:00)</Text>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.miniLabel}>Opens</Text>
              <TextInput value={openTime} onChangeText={setOpenTime} placeholder="09:00" style={s.input} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.miniLabel}>Closes</Text>
              <TextInput value={closeTime} onChangeText={setCloseTime} placeholder="21:00" style={s.input} />
            </View>
          </View>

          <Text style={s.label}>Closed Days</Text>
          <View style={s.chipWrap}>
            {DAYS_OF_WEEK.map((day) => {
              const closed = closedDays.includes(day);
              return (
                <TouchableOpacity key={day} onPress={() => toggleClosedDay(day)} style={[s.chip, closed && s.chipClosed]}>
                  <Text style={[s.chipText, closed && s.chipTextOn]}>{day}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Services List */}
          <Text style={s.label}>{preset.servicePlural} ({services.length})</Text>
          {services.map((sv, idx) => (
            <View key={sv.id || `${sv.name}-${idx}`} style={s.serviceItem}>
              <View style={{ flex: 1 }}>
                <Text style={s.serviceName}>{sv.name}</Text>
                <Text style={s.serviceMeta}>
                  ₹{sv.amount || 0} · {sv.duration_min || 30} min · {sv.pct || 0}% off
                  {sv.min_bill ? ` (min ₹${sv.min_bill})` : ''}
                </Text>
              </View>
              <TouchableOpacity onPress={() => removeService(idx)} style={s.delBtn}>
                <Ionicons name="trash-outline" size={18} color="#DC2626" />
              </TouchableOpacity>
            </View>
          ))}

          {/* Add Service Form */}
          <View style={s.addCard}>
            <Text style={s.addTitle}>Add New {preset.service}</Text>
            <TextInput value={sName} onChangeText={setSName} placeholder={`e.g. ${preset.service} name`} style={s.input} />
            <View style={[s.row, { marginTop: 8 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.miniLabel}>Price (₹)</Text>
                <TextInput value={sAmount} onChangeText={setSAmount} keyboardType="numeric" placeholder="300" style={s.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.miniLabel}>Minutes</Text>
                <TextInput value={sDuration} onChangeText={setSDuration} keyboardType="numeric" placeholder="30" style={s.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.miniLabel}>Disc. %</Text>
                <TextInput value={sPct} onChangeText={setSPct} keyboardType="numeric" placeholder="0" style={s.input} />
              </View>
            </View>
            <TouchableOpacity onPress={addService} style={s.addBtn}>
              <Ionicons name="add" size={18} color="#1D4ED8" />
              <Text style={s.addBtnText}>Add {preset.service}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity disabled={saving} onPress={handleSave} style={[s.saveBtn, saving && { opacity: 0.6 }]}>
            {saving ? <ActivityIndicator color="#FFF" /> : <Text style={s.saveBtnText}>Save Settings</Text>}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 14,
    paddingHorizontal: 18,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  title: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  closeBtn: { padding: 6, borderRadius: 20, backgroundColor: '#F1F5F9' },
  body: { padding: 18, paddingBottom: 40 },
  card: { backgroundColor: '#FFF', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  toggleTitle: { fontSize: 14.5, fontWeight: '700', color: '#0F172A' },
  toggleSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  divider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 10 },
  label: { fontSize: 13, fontWeight: '700', color: '#1E293B', marginTop: 16, marginBottom: 8 },
  miniLabel: { fontSize: 11, fontWeight: '600', color: '#64748B', marginBottom: 4 },
  row: { flexDirection: 'row', gap: 8 },
  optionBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  optionBtnOn: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  optionText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  optionTextOn: { color: '#FFF' },
  input: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  chipClosed: { backgroundColor: '#DC2626', borderColor: '#DC2626' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  chipTextOn: { color: '#FFF' },
  serviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  serviceName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  serviceMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  delBtn: { padding: 8 },
  addCard: {
    marginTop: 8,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  addTitle: { fontSize: 13.5, fontWeight: '800', color: '#1E40AF', marginBottom: 8 },
  addBtn: {
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addBtnText: { fontSize: 13.5, fontWeight: '700', color: '#1D4ED8' },
  saveBtn: {
    marginTop: 22,
    backgroundColor: '#1D4ED8',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
});
