import React, { useState } from 'react';
import { View, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import { AppAlert } from './AppAlert';
import ProfileAvatar from './ProfileAvatar';

const API_URL = 'https://api.anytimehelp.co.in';

// Largest profile photo a user can upload (the backend allows the same)
export const MAX_PHOTO_MB = 2;
const MAX_PHOTO_BYTES = MAX_PHOTO_MB * 1024 * 1024;

// Avatars are shown small, so the photo is shrunk on the phone before upload:
// longest side at most 800 px, JPEG at 70%. That is usually 60-150 KB instead
// of a 1-3 MB camera photo, which keeps member lists and chats fast.
const PHOTO_MAX_SIDE = 800;
const PHOTO_JPEG_QUALITY = 0.7;

// Resized JPEG of the picked photo, as base64
async function shrinkPhoto(asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const context = ImageManipulator.manipulate(asset.uri);
  const { width = 0, height = 0 } = asset;
  if (width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE) {
    context.resize(width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE });
  }
  const image = await context.renderAsync();
  try {
    const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_JPEG_QUALITY, base64: true });
    if (!result.base64) throw new Error('Could not process photo');
    return result.base64;
  } finally {
    try { image.release(); context.release(); } catch {}
  }
}

// Lets other parts of the app (the required-photo popup) react at once when
// the photo is added or removed
type PhotoListener = (url: string | null) => void;
const photoListeners = new Set<PhotoListener>();
export function onStoredPhotoChange(fn: PhotoListener) {
  photoListeners.add(fn);
  return () => { photoListeners.delete(fn); };
}

type Props = {
  photoUrl?: string | null;
  size?: number;
  iconColor?: string;
  // Ionicons name shown when there is no photo
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  backgroundColor?: string;
  // Name shown in the full-screen viewer header
  name?: string;
  // Called with the new URL (or null when removed) after the server saved it
  onChange?: (url: string | null) => void;
};

// Round avatar with a camera badge. Tapping the photo opens it full screen
// (WhatsApp style, with a pencil to change it); tapping the badge, or the avatar
// when there is no photo, lets the user take a photo, pick one from the
// gallery, or remove the current one. The photo is uploaded
// to the backend and the cached userData in SecureStore is updated.
export default function ProfilePhotoPicker({
  photoUrl, size = 64, iconColor = '#0F172A', fallbackIcon = 'person', backgroundColor = '#EFF6FF', name, onChange,
}: Props) {
  const [uploading, setUploading] = useState(false);

  const saveToStoredUser = async (url: string | null) => {
    try {
      const stored = await SecureStore.getItemAsync('userData');
      if (!stored) return;
      const parsed = JSON.parse(stored);
      if (url) parsed.profile_pic = url;
      else delete parsed.profile_pic;
      await SecureStore.setItemAsync('userData', JSON.stringify(parsed));
    } catch (e) {
      console.log('Could not update stored user photo', e);
    }
    photoListeners.forEach(fn => { try { fn(url); } catch {} });
  };

  const upload = async (base64: string) => {
    // base64 is about 4/3 of the real file size
    const bytes = Math.floor((base64.length * 3) / 4);
    if (bytes > MAX_PHOTO_BYTES) {
      const sizeMb = (bytes / (1024 * 1024)).toFixed(1);
      AppAlert.alert(
        'Photo Too Large',
        `This photo is ${sizeMb} MB even after resizing. Profile photos can be up to ${MAX_PHOTO_MB} MB. Please choose another photo.`,
      );
      return;
    }
    const token = await SecureStore.getItemAsync('userToken');
    if (!token) return;
    setUploading(true);
    try {
      const res = await fetch(`${API_URL}/api/users/me/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        body: JSON.stringify({ image: `data:image/jpeg;base64,${base64}` }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.profile_pic) {
        console.log('Photo upload failed:', res.status, data.message);
        // 4xx messages are written for users; server errors are not
        const friendly = res.status >= 400 && res.status < 500 && data.message;
        Toast.show({ type: 'error', text1: 'Error', text2: friendly || 'Could not upload photo. Please try again.' });
        return;
      }
      await saveToStoredUser(data.profile_pic);
      onChange?.(data.profile_pic);
      Toast.show({ type: 'success', text1: 'Profile photo updated' });
    } catch (e: any) {
      console.log('Photo upload error:', e?.message);
      Toast.show({ type: 'error', text1: 'Error', text2: 'Could not upload photo. Please try again.' });
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = async () => {
    const token = await SecureStore.getItemAsync('userToken');
    if (!token) return;
    setUploading(true);
    try {
      const res = await fetch(`${API_URL}/api/users/me/photo`, {
        method: 'DELETE',
        headers: { 'x-auth-token': token },
      });
      if (!res.ok) throw new Error('Remove failed');
      await saveToStoredUser(null);
      onChange?.(null);
      Toast.show({ type: 'success', text1: 'Profile photo removed' });
    } catch {
      Toast.show({ type: 'error', text1: 'Error', text2: 'Could not remove photo' });
    } finally {
      setUploading(false);
    }
  };

  const pickerOptions: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  };

  // Shrink, then upload. Falls back to an error toast if the photo cannot be read.
  const handlePicked = async (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled || !result.assets?.[0]?.uri) return;
    setUploading(true);
    let base64: string;
    try {
      base64 = await shrinkPhoto(result.assets[0]);
    } catch (e) {
      console.log('Photo resize failed', e);
      setUploading(false);
      Toast.show({ type: 'error', text1: 'Error', text2: 'Could not process this photo. Please try another one.' });
      return;
    }
    setUploading(false);
    upload(base64);
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      AppAlert.alert('Permission Denied', 'Camera permission is required to take a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync(pickerOptions);
    handlePicked(result);
  };

  const pickFromGallery = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      AppAlert.alert('Permission Denied', 'Gallery permission is required to choose a photo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync(pickerOptions);
    handlePicked(result);
  };

  const openOptions = () => {
    if (uploading) return;
    const buttons: { text: string; onPress?: () => void; style?: 'cancel' }[] = [
      { text: 'Take Photo', onPress: takePhoto },
      { text: 'Choose from Gallery', onPress: pickFromGallery },
    ];
    if (photoUrl) buttons.push({ text: 'Remove Photo', onPress: removePhoto });
    buttons.push({ text: 'Cancel', style: 'cancel' });
    AppAlert.alert('Profile Photo', 'Add or change your profile photo', buttons);
  };

  const badge = Math.max(20, Math.round(size * 0.36));

  return (
    <View style={{ width: size, height: size }}>
      <ProfileAvatar
        uri={photoUrl}
        size={size}
        name={name}
        style={{ backgroundColor }}
        fallback={<Ionicons name={fallbackIcon} size={Math.round(size * 0.5)} color={iconColor} />}
        onPressEmpty={openOptions}
        onEdit={openOptions}
      >
        {uploading && (
          <View style={[StyleSheet.absoluteFill, styles.overlay]}>
            <ActivityIndicator color="#FFFFFF" />
          </View>
        )}
      </ProfileAvatar>
      <TouchableOpacity
        onPress={openOptions}
        activeOpacity={0.8}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={[styles.badge, { width: badge, height: badge, borderRadius: badge / 2 }]}
      >
        <Ionicons name="camera" size={Math.round(badge * 0.55)} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', alignItems: 'center' },
  badge: {
    position: 'absolute', right: -2, bottom: -2, backgroundColor: '#2563EB',
    justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#FFFFFF',
  },
});
