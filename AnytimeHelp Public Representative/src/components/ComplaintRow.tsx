// One complaint in the Complaints tab list, as its own card:
// a square on the left (the resident's photo, or the category colour),
// title, "AH-1839 · Rohan Iyer · 3 affected", then pills
// ("1 day open" or "10 days · overdue", status, "Escalated"; or Closed / Resolved).
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { categoryStyle } from '../lib/format';
import type { ComplaintItem } from '../lib/types';

type Pill = { text: string; color: string; bg: string; icon?: keyof typeof Ionicons.glyphMap };

const pillsFor = (item: ComplaintItem): Pill[] => {
  const open = item.status === 'PENDING' || item.status === 'IN_PROGRESS';
  if (!open) {
    return [
      { text: 'Closed', color: '#475569', bg: '#EEF1F5' },
      { text: 'Resolved', color: '#16A34A', bg: '#E3F8EA' },
    ];
  }
  const d = item.days_open;
  const days = `${d} ${d === 1 ? 'day' : 'days'}`;
  const out: Pill[] = [
    item.overdue
      ? { text: `${days} · overdue`, color: '#DC2626', bg: '#FDECEC' }
      : { text: d === 0 ? 'Today' : `${days} open`, color: '#475569', bg: '#EEF1F5' },
    item.status === 'IN_PROGRESS'
      ? { text: 'In progress', color: '#2563EB', bg: '#E8EFFE' }
      : { text: 'Pending', color: '#B45309', bg: '#FEF3C7' },
  ];
  if (item.rep_escalation || item.is_escalated) {
    out.push({ text: 'Escalated', color: '#C2410C', bg: '#FFEDD5', icon: 'arrow-up' });
  }
  return out;
};

export default function ComplaintRow({ item, onPress }: { item: ComplaintItem; onPress: () => void }) {
  const cs = categoryStyle(item.category || item.title);
  const meta = [item.complaint_id, item.filed_by, `${item.affected} affected`].filter(Boolean).join(' · ');

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
      <View style={[styles.square, { backgroundColor: cs.soft }]}>
        {item.thumb ? (
          <Image source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
        ) : (
          <MaterialCommunityIcons name={cs.icon} size={18} color={cs.color} style={{ opacity: 0.55 }} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
        <View style={styles.pills}>
          {pillsFor(item).map(p => (
            <View key={p.text} style={[styles.pill, { backgroundColor: p.bg }]}>
              {p.icon ? <Ionicons name={p.icon} size={10} color={p.color} /> : null}
              <Text style={[styles.pillText, { color: p.color }]}>{p.text}</Text>
            </View>
          ))}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12,
    marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 12,
    backgroundColor: '#FFFFFF', borderRadius: 18,
    shadowColor: '#0F172A', shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  square: {
    width: 36, height: 36, borderRadius: 10, marginTop: 1, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  meta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  pillText: { fontSize: 10.5, fontWeight: '700' },
});
