// Decline / reschedule sheet of a booking (used on Home and on the booking screen)
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DECLINE_REASONS, Booking, dayText, slotAt, timeText } from './api';
import { firstName, usePartner } from './store';
import { C, Choices, Sheet } from './ui';

const DAYS_AHEAD = 14;
// Every half hour from 8 AM to 8 PM that is still to come
const timesOn = (day: number) =>
  Array.from({ length: 25 }, (_, i) => slotAt(day, 8 * 60 + i * 30)).filter((d) => d.getTime() > Date.now());

export default function BookingSheet({ kind, booking, onClose, onDone }: {
  kind: 'decline' | 'reschedule'; booking: Booking; onClose: () => void; onDone?: (next: Booking) => void;
}) {
  const { declineBooking, rescheduleBooking, showError } = usePartner();
  const days = useMemo(() => Array.from({ length: DAYS_AHEAD }, (_, i) => i).filter((d) => timesOn(d).length > 0), []);
  const [reason, setReason] = useState<string | null>(null);
  const [day, setDay] = useState(days[0]);
  const [slot, setSlot] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (kind === 'decline' ? !reason : !slot) {
      showError({ message: kind === 'decline' ? 'Pick a reason' : 'Pick a time' });
      return;
    }
    setBusy(true);
    const next = kind === 'decline' ? await declineBooking(booking, reason!) : await rescheduleBooking(booking, slot!);
    setBusy(false);
    if (next) { onDone?.(next); onClose(); }
  };

  if (kind === 'decline') {
    return (
      <Sheet title={`Decline ${booking.no}?`} sub={`Pick a reason. ${firstName(booking.name)} will see it in the app.`} cta="Decline booking" ctaColor="#C2311E" busy={busy} onSubmit={submit} onClose={onClose}>
        <Choices options={DECLINE_REASONS} pick={reason} onPick={setReason} />
      </Sheet>
    );
  }
  return (
    <Sheet title="Suggest a new time" sub={`${booking.name} · ${booking.dept}`} cta="Send new time" busy={busy} onSubmit={submit} onClose={onClose}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map((d) => <Chip key={d} label={dayText(slotAt(d, 0))} on={d === day} onPress={() => { setDay(d); setSlot(null); }} />)}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        {timesOn(day).map((t) => <Chip key={t.getTime()} label={timeText(t)} on={t.getTime() === slot?.getTime()} onPress={() => setSlot(t)} />)}
      </View>
    </Sheet>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} style={[s.chip, on && { borderColor: C.blue, backgroundColor: C.blueTint }]}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: on ? C.blueDark : C.slate }}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  chip: { height: 42, minWidth: 78, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: '#E3E7EF', backgroundColor: C.white },
});
