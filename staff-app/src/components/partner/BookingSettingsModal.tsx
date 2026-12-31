import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import Toggle from '../Toggle';
import { PartnerBusiness, PartnerService, formatInr, partnerRequest } from './api';
import { DAYS_OF_WEEK, getCategoryPreset, SLOT_DURATIONS } from './presets';
import { Button, Chip, Field, FormSection, FullScreenModal, P, Segmented } from './ui';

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
      onSaved(res.business);
      onClose();
      // After this modal is gone, so the message shows on the dashboard
      setTimeout(() => Toast.show({ type: 'success', text1: 'Settings saved', text2: 'Your booking setup is updated.' }), 450);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Save failed', text2: err.response?.data?.msg || 'Check your hours and services.' });
    } finally {
      setSaving(false);
    }
  };

  if (!business) return null;

  const service = preset.service.toLowerCase();

  return (
    <FullScreenModal
      visible={visible}
      title={`${preset.booking} settings`}
      subtitle={`Hours, slots and ${preset.servicePlural.toLowerCase()}`}
      onClose={onClose}
      footer={<Button label="Save settings" busy={saving} onPress={handleSave} />}
    >
      <FormSection title="Availability">
        <View style={s.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.toggleTitle}>Accept {preset.bookingPlural.toLowerCase()}</Text>
            <Text style={s.toggleSub}>Residents see the "Book a Slot" button</Text>
          </View>
          <Toggle value={acceptingBookings} onValueChange={setAcceptingBookings} accessibilityLabel={`Accept ${preset.bookingPlural.toLowerCase()}`} />
        </View>
        <View style={s.divider} />
        <View style={s.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.toggleTitle}>6-digit check-in code</Text>
            <Text style={s.toggleSub}>Verify arriving {preset.customerPlural.toLowerCase()} with their in-app code</Text>
          </View>
          <Toggle value={supportsCodeVerify} onValueChange={setSupportsCodeVerify} accessibilityLabel="6-digit check-in code" />
        </View>
      </FormSection>

      <FormSection title="Slots">
        <View>
          <Text style={s.label}>Booking mode</Text>
          <Segmented
            options={[{ key: 'time_slot', label: 'Exact time slots' }, { key: 'time_window', label: 'Time windows' }]}
            value={bookingMode}
            onChange={setBookingMode}
          />
        </View>
        {bookingMode === 'time_slot' && (
          <View>
            <Text style={s.label}>Slot duration</Text>
            <Segmented options={SLOT_DURATIONS.map((d) => ({ key: d, label: `${d} min` }))} value={slotDurationMin} onChange={setSlotDurationMin} />
          </View>
        )}
      </FormSection>

      <FormSection title="Working hours" sub="Use 24-hour time, for example 09:00 and 21:00.">
        <View style={s.row}>
          <Field label="Opens" icon="time-outline" value={openTime} onChangeText={setOpenTime} placeholder="09:00" keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
          <Field label="Closes" icon="time-outline" value={closeTime} onChangeText={setCloseTime} placeholder="21:00" keyboardType="numbers-and-punctuation" style={{ flex: 1 }} />
        </View>
        <View>
          <Text style={s.label}>Closed on</Text>
          <View style={s.chips}>
            {DAYS_OF_WEEK.map((day) => (
              <Chip key={day} label={day} on={closedDays.includes(day)} onColor={P.danger} onPress={() => toggleClosedDay(day)} />
            ))}
          </View>
        </View>
      </FormSection>

      <FormSection title={`${preset.servicePlural} (${services.length})`} sub={services.length === 0 ? `Add at least one ${service} to accept ${preset.bookingPlural.toLowerCase()}.` : undefined}>
        {services.length > 0 && (
          <View>
            {services.map((sv, idx) => (
              <View key={sv.id || `${sv.name}-${idx}`} style={[s.service, idx > 0 && s.serviceLine]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.serviceName}>{sv.name}</Text>
                  <Text style={s.serviceMeta}>
                    {formatInr(sv.amount)} · {sv.duration_min || 30} min · {sv.pct || 0}% off
                    {sv.min_bill ? ` (min ${formatInr(sv.min_bill)})` : ''}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => removeService(idx)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Remove ${sv.name}`} style={s.remove}>
                  <Ionicons name="trash-outline" size={18} color={P.danger} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
        <View style={s.addBox}>
          <Field label={`New ${service}`} value={sName} onChangeText={setSName} placeholder={`${preset.service} name`} />
          <View style={s.row}>
            <Field label="Price (₹)" value={sAmount} onChangeText={setSAmount} keyboardType="numeric" placeholder="300" style={{ flex: 1 }} />
            <Field label="Minutes" value={sDuration} onChangeText={setSDuration} keyboardType="numeric" placeholder="30" style={{ flex: 1 }} />
            <Field label="Discount %" value={sPct} onChangeText={setSPct} keyboardType="numeric" placeholder="0" style={{ flex: 1 }} />
          </View>
          <Button label={`Add ${service}`} icon="add" kind="soft" compact onPress={addService} />
        </View>
      </FormSection>
    </FullScreenModal>
  );
}

const s = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  toggleTitle: { fontSize: 15, fontWeight: '600', color: P.ink },
  toggleSub: { fontSize: 12.5, lineHeight: 18, color: P.muted, marginTop: 2 },
  divider: { height: 1, backgroundColor: P.line },
  label: { fontSize: 13, fontWeight: '600', color: P.ink2, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  service: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  serviceLine: { borderTopWidth: 1, borderTopColor: P.line },
  serviceName: { fontSize: 15, fontWeight: '600', color: P.ink },
  serviceMeta: { fontSize: 12.5, color: P.muted, marginTop: 2 },
  remove: { width: 38, height: 38, borderRadius: 12, backgroundColor: P.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  addBox: { gap: 12, paddingTop: 14, borderTopWidth: 1, borderTopColor: P.line },
});
