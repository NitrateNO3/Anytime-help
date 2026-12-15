// Change / remove the profile photo or the background (cover) picture.
// One hook used by Home and Profile, so both stay in step:
//
//   const pics = usePictureEditor(profile => setProfile(profile));
//   pics.open('cover')            // shows the change / remove sheet
//   pics.view('photo', ref)       // opens the picture full screen from that view
//                                 // (or the sheet when there is no picture yet)
//   pics.busy === 'cover'         // while uploading
//   {pics.sheet}                  // render once in the screen
import React, { useState } from 'react';
import type { View as RNViewComponent } from 'react-native';
type RNView = React.ComponentRef<typeof RNViewComponent>;
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { api, friendlyError } from '../lib/api';
import { saveProfile, type RepProfile } from '../lib/session';
import { C } from '../lib/theme';
import { useAppAlert } from './AppAlert';
import PhotoViewer, { type ViewerOrigin } from './PhotoViewer';

export type PictureKind = 'photo' | 'cover';

const TEXT: Record<PictureKind, { title: string; done: string; removed: string; removeAsk: string }> = {
  photo: {
    title: 'Profile photo',
    done: 'Profile photo updated',
    removed: 'Profile photo removed',
    removeAsk: 'This photo will be removed from your profile.',
  },
  cover: {
    title: 'Background picture',
    done: 'Background updated',
    removed: 'Background removed',
    removeAsk: 'The default background will be shown instead.',
  },
};

export function usePictureEditor(onProfile: (p: RepProfile) => void, profile: RepProfile | null | undefined) {
  const insets = useSafeAreaInsets();
  const { toast, confirm } = useAppAlert();
  const [sheetFor, setSheetFor] = useState<PictureKind | null>(null);
  const [busy, setBusy] = useState<PictureKind | null>(null);
  const [viewing, setViewing] = useState<{ kind: PictureKind; origin: ViewerOrigin | null } | null>(null);

  const uriOf = (kind: PictureKind) => (kind === 'photo' ? profile?.photo : profile?.cover_photo) || '';

  // inset: space between the measured view and the picture inside it (the
  // Avatar's white ring)
  const view = (kind: PictureKind, node: RNView | null, inset = 0) => {
    if (busy) return;
    if (!uriOf(kind)) {
      setSheetFor(kind);
      return;
    }
    if (!node) {
      setViewing({ kind, origin: null });
      return;
    }
    node.measureInWindow((x, y, w, h) => {
      setViewing({
        kind,
        origin: w && h ? { x: x + inset, y: y + inset, width: w - inset * 2, height: h - inset * 2, round: kind === 'photo' } : null,
      });
    });
  };

  const apply = (next: RepProfile) => {
    onProfile(next);
    saveProfile(next).catch(() => {});
  };

  const pick = async (kind: PictureKind, from: 'library' | 'camera') => {
    setSheetFor(null);
    try {
      const perm = from === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast(from === 'camera' ? 'Please allow camera access in Settings.' : 'Please allow photo access in Settings.', 'info');
        return;
      }
      // iOS can only crop to a square, so the wide background is not cropped there
      const opts: ImagePicker.ImagePickerOptions = kind === 'photo'
        ? { mediaTypes: ['images'], quality: 0.7, allowsEditing: true, aspect: [1, 1] }
        : { mediaTypes: ['images'], quality: 0.75, allowsEditing: Platform.OS === 'android', aspect: [2, 1] };
      const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const asset = !res.canceled ? res.assets?.[0] : null;
      if (!asset) return;

      setBusy(kind);
      const type = asset.mimeType || 'image/jpeg';
      const ext = type.split('/')[1] || 'jpg';
      const form = new FormData();
      form.append('image', { uri: asset.uri, type, name: asset.fileName || `photo.${ext}` } as any);
      const up = await api.put<RepProfile>(`/me/${kind}`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 90000 });
      apply(up.data);
      toast(TEXT[kind].done);
    } catch (err) {
      toast(friendlyError(err, 'Could not update the picture. Please try again.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (kind: PictureKind) => {
    setSheetFor(null);
    const ok = await confirm({ title: 'Remove picture?', message: TEXT[kind].removeAsk, confirmText: 'Remove', danger: true });
    if (!ok) return;
    setBusy(kind);
    try {
      const res = await api.delete<RepProfile>(`/me/${kind}`);
      apply(res.data);
      toast(TEXT[kind].removed);
    } catch (err) {
      toast(friendlyError(err, 'Could not remove the picture. Please try again.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const canRemove = sheetFor === 'photo' ? !!profile?.has_own_photo : sheetFor === 'cover' ? !!profile?.cover_photo : false;

  const sheet = (
    <>
    <PhotoViewer
      visible={!!viewing}
      uri={viewing ? uriOf(viewing.kind) : ''}
      title={viewing?.kind === 'cover' ? 'Background picture' : profile?.name || 'Profile photo'}
      origin={viewing?.origin}
      onClose={() => setViewing(null)}
      // Kind taken now: the viewer is already closed (viewing = null) when Edit runs
      onEdit={viewing ? ((k: PictureKind) => () => setSheetFor(k))(viewing.kind) : undefined}
    />
    <Modal visible={!!sheetFor} transparent animationType="fade" onRequestClose={() => setSheetFor(null)}>
      <Pressable style={styles.backdrop} onPress={() => setSheetFor(null)}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
          <Text style={styles.title}>{sheetFor ? TEXT[sheetFor].title : ''}</Text>
          <Pressable style={styles.row} onPress={() => sheetFor && pick(sheetFor, 'camera')}>
            <Ionicons name="camera-outline" size={21} color={C.teal} />
            <Text style={styles.rowText}>Take photo</Text>
          </Pressable>
          <Pressable style={styles.row} onPress={() => sheetFor && pick(sheetFor, 'library')}>
            <Ionicons name="image-outline" size={21} color={C.teal} />
            <Text style={styles.rowText}>Choose from gallery</Text>
          </Pressable>
          {canRemove ? (
            <Pressable style={styles.row} onPress={() => sheetFor && remove(sheetFor)}>
              <Ionicons name="trash-outline" size={21} color={C.red} />
              <Text style={[styles.rowText, { color: C.red }]}>Remove</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.cancel} onPress={() => setSheetFor(null)}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
    </>
  );

  return {
    view,
    open: (kind: PictureKind) => { if (!busy) setSheetFor(kind); },
    busy,
    sheet,
  };
}

// Small round "change background" button shown on the cover
export function CoverEditButton({ onPress, style }: { onPress: () => void; style?: object }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={[styles.coverBtn, style]} accessibilityRole="button" accessibilityLabel="Change background picture">
      <Ionicons name="image-outline" size={15} color="#FFFFFF" />
      <Text style={styles.coverBtnText}>Edit cover</Text>
    </Pressable>
  );
}

// Dark fade at the top and bottom of a cover picture, so white text and the
// buttons stay readable on any photo
export const COVER_SCRIM = ['rgba(15,23,42,0.55)', 'rgba(15,23,42,0.12)', 'rgba(15,23,42,0.35)'] as const;

// Teal background used when no cover picture is set
export const COVER_DEFAULT = ['#0F5B52', '#1C7366', '#2E8B7C'] as const;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 16, paddingHorizontal: 16 },
  title: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 6, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: C.line },
  rowText: { fontSize: 15.5, fontWeight: '600', color: C.ink },
  cancel: { marginTop: 12, height: 50, borderRadius: 14, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 15.5, fontWeight: '700', color: C.ink2 },
  coverBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, height: 30, borderRadius: 15,
    backgroundColor: 'rgba(15,23,42,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)',
  },
  coverBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
