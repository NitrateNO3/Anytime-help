// Write a post: an Update (My channel) or an Announcement (Notice / Event).
// Params: kind = update | notice | event, photo = '1' to open the photo picker at once.
// Posts appear on the official's page in the main app; followers get a notification.
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { api, friendlyError } from '../lib/api';
import { useAppAlert } from '../components/AppAlert';
import { C } from '../lib/theme';

type Kind = 'update' | 'notice' | 'event';
const KINDS: { key: Kind; label: string; hint: string }[] = [
  { key: 'update', label: 'Update', hint: 'A post on your channel.' },
  { key: 'notice', label: 'Notice', hint: 'An announcement, shown with a NOTICE tag.' },
  { key: 'event', label: 'Event', hint: 'An event, shown with an EVENT tag.' },
];

type Picked = { uri: string; mimeType?: string | null; fileName?: string | null };

export default function ComposeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { toast } = useAppAlert();
  const params = useLocalSearchParams<{ kind?: string; photo?: string }>();
  const [kind, setKind] = useState<Kind>(KINDS.some(k => k.key === params.kind) ? (params.kind as Kind) : 'update');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [posting, setPosting] = useState(false);

  const pick = async (from: 'library' | 'camera') => {
    try {
      const perm = from === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast(from === 'camera' ? 'Please allow camera access in Settings.' : 'Please allow photo access in Settings.', 'info');
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, allowsEditing: false };
      const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (!res.canceled && res.assets?.[0]) setPhoto(res.assets[0]);
    } catch {
      toast('Could not open the photos. Please try again.', 'error');
    }
  };

  // Camera button on Home opens this screen with photo=1
  useEffect(() => {
    if (params.photo === '1') pick('library');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!text.trim() && !photo) {
      toast('Please write something or add a photo.', 'error');
      return;
    }
    setPosting(true);
    try {
      const form = new FormData();
      form.append('text', text.trim());
      form.append('kind', kind);
      if (photo) {
        const type = photo.mimeType || 'image/jpeg';
        const ext = type.split('/')[1] || 'jpg';
        form.append('image', { uri: photo.uri, type, name: photo.fileName || `photo.${ext}` } as any);
      }
      await api.post('/posts', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90000 });
      toast(kind === 'update' ? 'Update posted' : 'Announcement posted');
      router.back();
    } catch (err) {
      toast(friendlyError(err, 'Could not post. Please try again.'), 'error');
    } finally {
      setPosting(false);
    }
  };

  const canPost = !!(text.trim() || photo) && !posting;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#FFFFFF' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.bar, { paddingTop: Platform.OS === 'ios' ? 14 : insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8}><Text style={styles.cancel}>Cancel</Text></Pressable>
        <Text style={styles.barTitle}>{kind === 'update' ? 'Post update' : 'Announce'}</Text>
        <Pressable onPress={submit} disabled={!canPost} style={[styles.postBtn, !canPost && { opacity: 0.45 }]}>
          {posting ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.postText}>Post</Text>}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
        <View style={styles.kinds}>
          {KINDS.map(k => (
            <Pressable key={k.key} onPress={() => setKind(k.key)} style={[styles.kind, kind === k.key && styles.kindOn]}>
              <Text style={[styles.kindText, kind === k.key && { color: '#FFFFFF' }]}>{k.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>{KINDS.find(k => k.key === kind)?.hint} Your followers get a notification.</Text>

        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={kind === 'event' ? 'For example: Free health camp this Saturday, 10 AM at the community centre' : kind === 'notice' ? 'For example: Road resurfacing on the main road from Monday' : 'What would you like to share with your ward?'}
          placeholderTextColor={C.faint}
          multiline
          maxLength={3000}
          autoFocus={params.photo !== '1'}
        />
        <Text style={styles.counter}>{text.length}/3000</Text>

        {photo ? (
          <View style={styles.photoWrap}>
            <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
            <Pressable style={styles.removePhoto} onPress={() => setPhoto(null)} hitSlop={6} accessibilityLabel="Remove photo">
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <View style={styles.photoRow}>
            <Pressable style={styles.photoBtn} onPress={() => pick('library')}>
              <Ionicons name="image-outline" size={19} color={C.teal} />
              <Text style={styles.photoBtnText}>Add photo</Text>
            </Pressable>
            <Pressable style={styles.photoBtn} onPress={() => pick('camera')}>
              <Ionicons name="camera-outline" size={19} color={C.teal} />
              <Text style={styles.photoBtnText}>Take photo</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: C.line,
  },
  cancel: { fontSize: 15.5, color: C.muted, fontWeight: '600' },
  barTitle: { fontSize: 16.5, fontWeight: '800', color: C.ink },
  postBtn: { backgroundColor: C.teal, paddingHorizontal: 18, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', minWidth: 70 },
  postText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  kinds: { flexDirection: 'row', backgroundColor: '#F1F5F5', borderRadius: 14, padding: 4 },
  kind: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 11 },
  kindOn: { backgroundColor: C.teal },
  kindText: { fontSize: 14, fontWeight: '700', color: C.ink2 },
  hint: { fontSize: 12.5, color: C.muted, marginTop: 8 },
  input: { minHeight: 160, fontSize: 16.5, color: C.ink, lineHeight: 24, marginTop: 14, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', fontSize: 11.5, color: C.faint },
  photoRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  photoBtn: {
    flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: C.tealLine, backgroundColor: C.tealSoft,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  photoBtnText: { fontSize: 14, fontWeight: '700', color: C.teal },
  photoWrap: { marginTop: 14, height: 240, borderRadius: 16, overflow: 'hidden', backgroundColor: '#EEF2F4' },
  removePhoto: {
    position: 'absolute', top: 10, right: 10, width: 32, height: 32, borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center',
  },
});
