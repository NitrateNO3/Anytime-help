// One complaint, as on the Home "Needs your attention" list and the Complaints tab:
// category icon, title, location, "N days · overdue", "N residents affected", and
// either the "Escalated by you to ..." line or an Escalate button.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { categoryStyle, dateTime, STATUS_LABEL } from '../lib/format';
import type { ComplaintItem } from '../lib/types';
import { C, radius, shadow } from '../lib/theme';

type Props = {
  item: ComplaintItem;
  onPress: () => void;
  onEscalate?: () => void;
  showStatus?: boolean;
};

export default function ComplaintCard({ item, onPress, onEscalate, showStatus }: Props) {
  const cs = categoryStyle(item.category || item.title);
  const open = item.status === 'PENDING' || item.status === 'IN_PROGRESS';
  const days = `${item.days_open} ${item.days_open === 1 ? 'day' : 'days'}`;
  const place = [item.location, item.area_name].filter(Boolean).join(', ');

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.92 }]}>
      <View style={styles.row}>
        <View style={[styles.iconBox, { backgroundColor: cs.soft }]}>
          <MaterialCommunityIcons name={cs.icon} size={21} color={cs.color} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
          {place ? <Text style={styles.place} numberOfLines={1}>{place}</Text> : null}
          <View style={styles.pills}>
            {open ? (
              <View style={[styles.pill, item.overdue ? styles.pillRed : styles.pillGrey]}>
                <Text style={[styles.pillText, item.overdue ? { color: C.red } : null]}>
                  {item.overdue ? `${days} · overdue` : `${days} open`}
                </Text>
              </View>
            ) : null}
            <View style={[styles.pill, styles.pillGrey]}>
              <Text style={styles.pillText}>
                {item.affected} {item.affected === 1 ? 'resident' : 'residents'} affected
              </Text>
            </View>
            {showStatus ? (
              <View style={[styles.pill, open ? styles.pillGrey : styles.pillGreen]}>
                <Text style={[styles.pillText, !open && { color: C.greenText }]}>{STATUS_LABEL[item.status] || item.status}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      {item.rep_escalation ? (
        <View style={styles.escalatedRow}>
          <Ionicons name="arrow-up" size={13} color={C.orangeText} />
          <Text style={styles.escalatedText} numberOfLines={2}>
            Escalated by you to {item.rep_escalation.department} · {dateTime(item.rep_escalation.at)}
          </Text>
        </View>
      ) : open && onEscalate ? (
        <Pressable onPress={onEscalate} style={({ pressed }) => [styles.escalateBtn, pressed && { backgroundColor: '#DDF0EB' }]} hitSlop={4}>
          <Ionicons name="arrow-up" size={15} color={C.teal} />
          <Text style={styles.escalateText}>Escalate</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: radius.card, padding: 14, borderWidth: 1, borderColor: C.line, ...shadow },
  row: { flexDirection: 'row', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15.5, fontWeight: '700', color: C.ink },
  place: { fontSize: 13, color: C.muted, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  pillRed: { backgroundColor: C.redSoft },
  pillGrey: { backgroundColor: '#F1F5F9' },
  pillGreen: { backgroundColor: C.greenSoft },
  pillText: { fontSize: 11.5, fontWeight: '600', color: C.muted },
  escalatedRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 },
  escalatedText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: C.orangeText },
  escalateBtn: {
    marginTop: 12, height: 40, borderRadius: 12, borderWidth: 1.2, borderColor: C.tealLine,
    backgroundColor: C.tealSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  escalateText: { fontSize: 14, fontWeight: '700', color: C.teal },
});
