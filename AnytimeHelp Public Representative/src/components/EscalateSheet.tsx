// Bottom sheet to escalate a complaint to an outside department (the list is
// set by the Super Admin in admin panel > Officials > Rep App Settings).
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../lib/api';
import type { ComplaintItem } from '../lib/types';
import { useAppAlert } from './AppAlert';
import { C } from '../lib/theme';

type Props = {
  complaint: ComplaintItem | null;
  onClose: () => void;
  onDone: (updated: ComplaintItem) => void;
};

export default function EscalateSheet({ complaint, onClose, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!complaint) return;
    setPicked(null);
    setNote('');
    setLoading(true);
    api.get('/departments')
      .then(res => setDepartments(res.data?.departments || []))
      .catch(err => toast(friendlyError(err, 'Could not load the departments.'), 'error'))
      .finally(() => setLoading(false));
  }, [complaint, toast]);

  const submit = async () => {
    if (!complaint || !picked) return;
    setSaving(true);
    try {
      const res = await api.post(`/complaints/${complaint._id}/escalate`, { department: picked, note: note.trim() });
      toast(`Escalated to ${picked}`);
      onDone(res.data);
      onClose();
    } catch (err) {
      toast(friendlyError(err, 'Could not escalate. Please try again.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!complaint} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Escalate complaint</Text>
          <Text style={styles.sub} numberOfLines={2}>{complaint?.title}</Text>

          <Text style={styles.label}>Send to</Text>
          {loading ? (
            <ActivityIndicator color={C.teal} style={{ marginVertical: 20 }} />
          ) : (
            <ScrollView style={{ maxHeight: 240 }} contentContainerStyle={styles.chips}>
              {departments.map(d => (
                <Pressable key={d} onPress={() => setPicked(d)} style={[styles.chip, picked === d && styles.chipOn]}>
                  {picked === d ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : null}
                  <Text style={[styles.chipText, picked === d && { color: '#FFFFFF' }]}>{d}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}

          <Text style={styles.label}>Note (optional)</Text>
          <TextInput
            style={styles.note}
            value={note}
            onChangeText={setNote}
            placeholder="For example: raised with the JE on phone today"
            placeholderTextColor={C.faint}
            multiline
            maxLength={500}
          />

          <Pressable
            style={[styles.button, (!picked || saving) && { opacity: 0.5 }]}
            disabled={!picked || saving}
            onPress={submit}
          >
            {saving ? <ActivityIndicator color="#FFFFFF" /> : (
              <>
                <Ionicons name="arrow-up" size={17} color="#FFFFFF" />
                <Text style={styles.buttonText}>Escalate</Text>
              </>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 14 },
  title: { fontSize: 19, fontWeight: '800', color: C.ink },
  sub: { fontSize: 14, color: C.muted, marginTop: 4 },
  label: { fontSize: 13.5, fontWeight: '700', color: C.ink2, marginTop: 18, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 9,
    borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFA',
  },
  chipOn: { backgroundColor: C.teal, borderColor: C.teal },
  chipText: { fontSize: 13.5, fontWeight: '600', color: C.ink2 },
  note: {
    minHeight: 76, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFA',
    padding: 12, fontSize: 14.5, color: C.ink, textAlignVertical: 'top',
  },
  button: {
    marginTop: 18, height: 52, borderRadius: 14, backgroundColor: C.teal,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
