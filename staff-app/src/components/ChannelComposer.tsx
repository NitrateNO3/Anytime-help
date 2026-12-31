// Message bar for channels: text, photo / video (camera or gallery) and voice notes.
// Works like the group chat composer (same limits, same photo shrinking, same
// AAC voice recording) and reuses the chat media helpers.
// Media is handed to the parent through onSendMedia; uploadChannelMedia below
// does the upload to POST /community/sections/:id/upload.
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Pressable, Modal, StyleSheet, Platform,
  KeyboardAvoidingView, StatusBar, ActivityIndicator, Keyboard, Linking, AppState, BackHandler,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardOpen } from '../utils/useKeyboardOpen';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import {
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
  RecordingOptions,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { AppAlert } from './AppAlert';
import GlassSurface from './GlassSurface';
import { formatDuration, readVideoDuration, pauseVoiceNotes, MAX_VIDEO_SECONDS } from './chat/ChatMedia';

const API_URL = 'https://api.anytimehelp.co.in/api';

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
// Photos are shrunk on the phone before upload: longest side 1600 px, JPEG 75%
const PHOTO_MAX_SIDE = 1600;
const PHOTO_JPEG_QUALITY = 0.75;
const MAX_VOICE_SECONDS = 5 * 60;
// AAC in .m4a plays on both Android and iOS; mono is plenty for speech
const VOICE_RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
};

// '#RRGGBB' + alpha -> 'rgba(...)' for the fade behind the bar
const hexToRgba = (hex: string, alpha: number) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(238,242,247,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

export interface ChannelAttachment {
  url: string;
  type: 'image' | 'video' | 'audio' | 'file';
  name?: string;
  mime?: string;
  duration?: number;
  width?: number;
  height?: number;
}

// A photo, video or voice note on the phone that has not been uploaded yet
export interface ChannelLocalMedia {
  uri: string;
  type: 'image' | 'video' | 'audio';
  mime: string;
  name: string;
  duration?: number;
  width?: number;
  height?: number;
}

// Upload one photo / video / voice note and post it (send=1) in the same request.
// Returns the posted message when the server created it, else just the attachment.
export async function uploadChannelMedia(sectionId: string, media: ChannelLocalMedia, text?: string): Promise<{ attachment: ChannelAttachment; message?: any }> {
  const token = await SecureStore.getItemAsync('userToken');
  const form = new FormData();
  form.append('file', { uri: media.uri, name: media.name, type: media.mime } as any);
  if (media.duration) form.append('duration', String(media.duration));
  if (media.width) form.append('width', String(media.width));
  if (media.height) form.append('height', String(media.height));
  form.append('send', '1');
  if (text) form.append('text', text);
  // XMLHttpRequest, not fetch: fetch in this Expo version rejects RN file parts
  const { status, data } = await new Promise<{ status: number; data: any }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/community/sections/${sectionId}/upload`);
    xhr.setRequestHeader('x-auth-token', token || '');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 120000;
    xhr.onload = () => {
      let parsed: any = {};
      try { parsed = JSON.parse(xhr.responseText || '{}'); } catch {}
      resolve({ status: xhr.status, data: parsed });
    };
    xhr.onerror = () => reject(new Error('Network request failed'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    xhr.send(form as any);
  });
  if (status < 200 || status >= 300 || !data?.attachment?.url) {
    const err: any = new Error(data?.msg || 'Upload failed');
    err.response = { status, data };
    throw err;
  }
  return { attachment: data.attachment, message: data.message };
}

export default function ChannelComposer({ value, onChangeText, onSendText, onSendMedia, placeholder, onRecordingStart, maxLength = 4000, busy = false, fadeColor = '#EEF2F7', bottomPadding = 0, onHeightChange }: {
  value: string;
  onChangeText: (text: string) => void;
  onSendText: () => void;
  onSendMedia: (media: ChannelLocalMedia, caption: string) => void;
  placeholder: string;
  // e.g. stop the typing indicator
  onRecordingStart?: () => void;
  maxLength?: number;
  // Something is still being posted: sending is paused
  busy?: boolean;
  // Screen background: the soft fade behind the floating glass blends into it
  fadeColor?: string;
  // Extra space below the bar (e.g. the phone's bottom inset)
  bottomPadding?: number;
  // The bar floats over the list; the list pads its bottom by this height
  onHeightChange?: (height: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const [attachOpen, setAttachOpen] = useState(false);
  const [photoDraft, setPhotoDraft] = useState<ChannelLocalMedia | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  // The preview opens at once with the picked photo; the shrunk copy that is
  // sent (photoDraft) arrives a moment later. One modal only: a second modal
  // for the spinner could stay stuck on Android, blocking touches and Back.
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoSource, setPhotoSource] = useState<string | null>(null);
  const photoJob = useRef(0);
  const [isRecording, setIsRecording] = useState(false);
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const recorderState = useAudioRecorderState(recorder, 250);
  const recordingRef = useRef(false);

  // ---------- photo / video ----------

  const askPermission = async (fromCamera: boolean, what: string) => {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      AppAlert.alert(
        'Permission needed',
        fromCamera ? `Allow camera access to ${what}.` : 'Allow photo library access to choose photos and videos.',
        [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }],
      );
      return false;
    }
    return true;
  };

  // Open the caption preview and shrink the photo in the background
  const preparePhoto = async (asset: ImagePicker.ImagePickerAsset) => {
    const job = ++photoJob.current;
    setPhotoDraft(null);
    setPhotoSource(asset.uri);
    setPhotoCaption(value.trim());
    setPhotoOpen(true);
    try {
      const context = ImageManipulator.manipulate(asset.uri);
      const { width = 0, height = 0 } = asset;
      if (width > PHOTO_MAX_SIDE || height > PHOTO_MAX_SIDE) {
        context.resize(width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE });
      }
      const image = await context.renderAsync();
      try {
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_JPEG_QUALITY });
        if (job !== photoJob.current) return; // closed or replaced meanwhile
        setPhotoDraft({
          uri: saved.uri,
          type: 'image',
          mime: 'image/jpeg',
          name: 'photo.jpg',
          width: saved.width,
          height: saved.height,
        });
      } finally {
        try { image.release(); context.release(); } catch {}
      }
    } catch (e) {
      console.log('Photo prepare failed:', e);
      if (job !== photoJob.current) return;
      // Could not shrink it (rare): send the picked file as it is
      const lower = (asset.fileName || asset.uri).toLowerCase();
      const isPng = (asset.mimeType || '').includes('png') || lower.endsWith('.png');
      setPhotoDraft({
        uri: asset.uri,
        type: 'image',
        mime: asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : (isPng ? 'image/png' : 'image/jpeg'),
        name: asset.fileName || (isPng ? 'photo.png' : 'photo.jpg'),
        width: asset.width || undefined,
        height: asset.height || undefined,
      });
    }
  };

  const sendPhotoDraft = () => {
    if (!photoDraft) return;
    const draft = photoDraft;
    const caption = photoCaption.trim();
    photoJob.current++;
    setPhotoOpen(false);
    setPhotoDraft(null);
    setPhotoSource(null);
    setPhotoCaption('');
    // The caption started from what was typed in the bar; it is sent with the photo
    if (value.trim()) onChangeText('');
    onSendMedia(draft, caption);
  };

  // Check a picked video (length, size, type) and send it
  const sendVideoAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    let seconds = asset.duration ? asset.duration / 1000 : null;
    if (!seconds) seconds = await readVideoDuration(asset.uri);
    if (!seconds) {
      AppAlert.alert('Video not supported', 'Could not read the length of this video. Please try another one.');
      return;
    }
    // Small allowance: camera apps often stop a few milliseconds past the limit
    if (seconds > MAX_VIDEO_SECONDS + 0.5) {
      AppAlert.alert(
        'Video too long',
        `Videos can be up to ${MAX_VIDEO_SECONDS} seconds. This one is ${Math.round(seconds)} seconds.`,
      );
      return;
    }
    if (asset.fileSize && asset.fileSize > MAX_VIDEO_BYTES) {
      AppAlert.alert('Video too large', 'This video is larger than 50 MB. Please record a smaller one.');
      return;
    }
    const lower = (asset.fileName || asset.uri).toLowerCase();
    const isMov = lower.endsWith('.mov');
    const mime = asset.mimeType && asset.mimeType.startsWith('video/')
      ? asset.mimeType
      : (isMov ? 'video/quicktime' : 'video/mp4');
    onSendMedia({
      uri: asset.uri,
      type: 'video',
      mime,
      name: asset.fileName || (isMov ? 'video.mov' : 'video.mp4'),
      duration: Math.min(seconds, MAX_VIDEO_SECONDS),
    }, '');
  };

  const VIDEO_OPTIONS: ImagePicker.ImagePickerOptions = {
    videoMaxDuration: MAX_VIDEO_SECONDS,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    // iOS: convert to 720p H.264 MP4 so it plays on Android too
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
  };

  // Close the attach sheet and wait for it to finish closing: opening the
  // camera or gallery while a modal is still on screen can fail silently
  const closeSheet = () => new Promise<void>((resolve) => {
    setAttachOpen(false);
    setTimeout(resolve, 350);
  });

  const takePhoto = async () => {
    await closeSheet();
    try {
      if (!(await askPermission(true, 'take a photo'))) return;
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
      if (result.canceled || !result.assets?.length) return;
      await preparePhoto(result.assets[0]);
    } catch (e) {
      console.log('Camera failed:', e);
      AppAlert.alert('Error', 'Could not open the camera. Please try again.');
    }
  };

  const recordVideo = async () => {
    await closeSheet();
    try {
      if (!(await askPermission(true, 'record a video'))) return;
      const result = await ImagePicker.launchCameraAsync({ ...VIDEO_OPTIONS, mediaTypes: ['videos'] });
      if (result.canceled || !result.assets?.length) return;
      await sendVideoAsset(result.assets[0]);
    } catch (e) {
      console.log('Video record failed:', e);
      AppAlert.alert('Error', 'Could not open the camera. Please try again.');
    }
  };

  const pickFromGallery = async () => {
    await closeSheet();
    try {
      if (!(await askPermission(false, ''))) return;
      const result = await ImagePicker.launchImageLibraryAsync({ ...VIDEO_OPTIONS, mediaTypes: ['images', 'videos'], quality: 1 });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      if (asset.type === 'video') await sendVideoAsset(asset);
      else await preparePhoto(asset);
    } catch (e) {
      console.log('Gallery pick failed:', e);
      AppAlert.alert('Error', 'Could not open the gallery. Please try again.');
    }
  };

  // ---------- voice note ----------

  const startRecording = async () => {
    if (recordingRef.current) return;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert(
          'Microphone needed',
          'Allow microphone access to send voice messages.',
          [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }],
        );
        return;
      }
      Keyboard.dismiss();
      onRecordingStart?.();
      pauseVoiceNotes();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingRef.current = true;
      setIsRecording(true);
    } catch (e) {
      console.log('Recording failed to start:', e);
      recordingRef.current = false;
      setIsRecording(false);
      AppAlert.alert('Error', 'Could not start recording. Please try again.');
    }
  };

  const finishRecording = async (send: boolean) => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    let millis = recorderState.durationMillis || 0;
    try { millis = recorder.getStatus().durationMillis || millis; } catch {}
    const seconds = millis / 1000;
    setIsRecording(false);
    try { await recorder.stop(); } catch {}
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    const uri = recorder.uri;
    if (!send || !uri) return;
    if (seconds < 1) {
      AppAlert.alert('Too short', 'Voice message was too short. Tap the mic, speak, then tap send.');
      return;
    }
    onSendMedia({ uri, type: 'audio', mime: 'audio/mp4', name: 'voice.m4a', duration: seconds }, '');
  };

  // Long voice notes stop and send themselves at the limit
  useEffect(() => {
    if (isRecording && recorderState.durationMillis >= MAX_VOICE_SECONDS * 1000) finishRecording(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording, recorderState.durationMillis]);

  // Leaving the channel or the app while recording discards the recording
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && recordingRef.current) finishRecording(false);
    });
    return () => {
      sub.remove();
      if (recordingRef.current) {
        recordingRef.current = false;
        try { recorder.stop().catch(() => {}); } catch {}
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back while recording discards it instead of leaving the channel
  useEffect(() => {
    if (!isRecording) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      finishRecording(false);
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording]);

  const closePhotoDraft = () => {
    photoJob.current++;
    setPhotoOpen(false);
    setPhotoDraft(null);
    setPhotoSource(null);
    setPhotoCaption('');
  };

  // Same floating liquid-glass bar as the group chat: round + button, Message
  // pill and mic / send button (Liquid Glass on iOS 26+, blur on older iOS,
  // near-solid white on Android). The list scrolls behind it.
  return (
    <>
      <View
        style={[styles.composer, { paddingBottom: 8 + bottomPadding }]}
        onLayout={(e) => onHeightChange?.(Math.round(e.nativeEvent.layout.height))}
        pointerEvents="box-none"
      >
        {/* Soft fade so text passing behind the buttons stays calm */}
        <LinearGradient
          pointerEvents="none"
          colors={[hexToRgba(fadeColor, 0), hexToRgba(fadeColor, 0.85)]}
          style={StyleSheet.absoluteFill}
        />
        {isRecording ? (
          <View style={styles.inputRow}>
            <GlassSurface radius={23} interactive style={styles.roundGlass}>
              <TouchableOpacity style={styles.roundTouch} onPress={() => finishRecording(false)} hitSlop={6} activeOpacity={0.7} accessibilityLabel="Discard voice message">
                <Ionicons name="trash-outline" size={21} color="#DC2626" />
              </TouchableOpacity>
            </GlassSurface>
            <GlassSurface radius={23} style={styles.inputGlass}>
              <View style={styles.recBar}>
                <View style={styles.recDot} />
                <Text style={styles.recTime}>{formatDuration(recorderState.durationMillis / 1000)}</Text>
                <Text style={styles.recHint} numberOfLines={1}>Recording voice message</Text>
              </View>
            </GlassSurface>
            <GlassSurface radius={23} interactive tint="#2563EB" style={styles.roundGlass}>
              <TouchableOpacity style={styles.roundTouch} onPress={() => finishRecording(true)} activeOpacity={0.8} accessibilityLabel="Send voice message">
                <Ionicons name="send" size={19} color="#FFFFFF" style={{ marginLeft: 2 }} />
              </TouchableOpacity>
            </GlassSurface>
          </View>
        ) : (
          <View style={styles.inputRow}>
            <GlassSurface radius={23} interactive style={styles.roundGlass}>
              <TouchableOpacity
                style={styles.roundTouch}
                onPress={() => { Keyboard.dismiss(); setAttachOpen(true); }}
                hitSlop={6}
                activeOpacity={0.7}
                accessibilityLabel="Send a photo or video"
              >
                <Ionicons name="add" size={28} color="#0F172A" />
              </TouchableOpacity>
            </GlassSurface>
            <GlassSurface radius={23} interactive style={styles.inputGlass}>
              <TextInput
                style={styles.input}
                placeholder={placeholder}
                placeholderTextColor="#64748B"
                value={value}
                onChangeText={onChangeText}
                multiline
                maxLength={maxLength}
              />
            </GlassSurface>
            {busy ? (
              <GlassSurface radius={23} tint="#2563EB" style={styles.roundGlass}>
                <View style={styles.roundTouch}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                </View>
              </GlassSurface>
            ) : value.trim() ? (
              <GlassSurface radius={23} interactive tint="#2563EB" style={styles.roundGlass}>
                <TouchableOpacity style={styles.roundTouch} onPress={onSendText} activeOpacity={0.8} accessibilityLabel="Send message">
                  <Ionicons name="send" size={19} color="#FFFFFF" style={{ marginLeft: 2 }} />
                </TouchableOpacity>
              </GlassSurface>
            ) : (
              <GlassSurface radius={23} interactive tint="#2563EB" style={styles.roundGlass}>
                <TouchableOpacity style={styles.roundTouch} onPress={startRecording} activeOpacity={0.8} accessibilityLabel="Record a voice message">
                  <Ionicons name="mic" size={21} color="#FFFFFF" />
                </TouchableOpacity>
              </GlassSurface>
            )}
          </View>
        )}
      </View>

      {/* Send a photo or video */}
      <Modal visible={attachOpen} transparent animationType="fade" onRequestClose={() => setAttachOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setAttachOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.attachTitle}>Send a photo or video</Text>
            <Text style={styles.attachSub}>Videos can be up to {MAX_VIDEO_SECONDS} seconds long.</Text>
            <TouchableOpacity style={styles.sheetItem} onPress={takePhoto}>
              <View style={[styles.attachIcon, { backgroundColor: '#DBEAFE' }]}>
                <Ionicons name="camera" size={19} color="#2563EB" />
              </View>
              <Text style={styles.sheetItemText}>Camera</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={recordVideo}>
              <View style={[styles.attachIcon, { backgroundColor: '#FEE2E2' }]}>
                <Ionicons name="videocam" size={19} color="#DC2626" />
              </View>
              <Text style={styles.sheetItemText}>Record video</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={pickFromGallery}>
              <View style={[styles.attachIcon, { backgroundColor: '#EDE9FE' }]}>
                <Ionicons name="images" size={18} color="#7C3AED" />
              </View>
              <Text style={styles.sheetItemText}>Gallery</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Photo preview with an optional caption, like WhatsApp */}
      <Modal visible={photoOpen} animationType="slide" onRequestClose={closePhotoDraft} statusBarTranslucent navigationBarTranslucent>
        <KeyboardAvoidingView style={styles.photoPreview} behavior="padding">
          <StatusBar barStyle="light-content" />
          <View style={[styles.photoPreviewTop, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity onPress={closePhotoDraft} hitSlop={10} style={styles.photoPreviewClose} accessibilityLabel="Close">
              <Ionicons name="close" size={26} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={{ flex: 1 }}>
            {photoDraft || photoSource ? (
              <ExpoImage source={{ uri: photoDraft?.uri || photoSource! }} style={StyleSheet.absoluteFill} contentFit="contain" />
            ) : null}
            {!photoDraft ? (
              <View style={styles.photoPreparing} pointerEvents="none">
                <ActivityIndicator size="large" color="#FFFFFF" />
              </View>
            ) : null}
          </View>
          <View style={[styles.photoPreviewBar, { paddingBottom: keyboardOpen ? 10 : Math.max(insets.bottom, 10) + 4 }]}>
            <View style={styles.photoCaptionPill}>
              <Ionicons name="image-outline" size={20} color="#CBD5E1" style={{ marginLeft: 14, marginBottom: 12 }} />
              <TextInput
                style={styles.photoCaptionInput}
                value={photoCaption}
                onChangeText={setPhotoCaption}
                placeholder="Add a caption..."
                placeholderTextColor="#94A3B8"
                multiline
                maxLength={maxLength}
              />
            </View>
            <TouchableOpacity
              style={[styles.photoSendBtn, !photoDraft && { opacity: 0.5 }]}
              onPress={sendPhotoDraft}
              disabled={!photoDraft}
              activeOpacity={0.8}
              accessibilityLabel="Send photo"
            >
              <Ionicons name="send" size={20} color="#FFFFFF" style={{ marginLeft: 3 }} />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  composer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 4,
    paddingHorizontal: 8,
    paddingTop: 10,
  },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  roundGlass: { width: 46, height: 46 },
  roundTouch: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  inputGlass: { flex: 1, minHeight: 46, justifyContent: 'center' },
  input: {
    minHeight: 46,
    maxHeight: 120,
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'ios' ? 13 : 11,
    paddingBottom: Platform.OS === 'ios' ? 13 : 11,
    fontSize: 15.5,
    color: '#0F172A',
  },
  // voice recording bar (inside the glass pill)
  recBar: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#DC2626' },
  recTime: { fontSize: 15, fontWeight: '700', color: '#0F172A', fontVariant: ['tabular-nums'] },
  recHint: { fontSize: 13, color: '#64748B', flexShrink: 1 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8 },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 12 },
  attachTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  attachSub: { fontSize: 12, color: '#64748B', marginTop: 2, marginBottom: 8 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sheetItemText: { fontSize: 15, color: '#0F172A', fontWeight: '500' },
  attachIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  photoPreview: { flex: 1, backgroundColor: '#000000' },
  photoPreviewTop: { paddingHorizontal: 14, paddingBottom: 8 },
  photoPreviewClose: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  photoPreviewBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingTop: 10, backgroundColor: '#000000' },
  photoCaptionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: '#1E293B',
  },
  photoCaptionInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    paddingHorizontal: 10,
    paddingRight: 16,
    paddingTop: Platform.OS === 'ios' ? 14 : 12,
    paddingBottom: Platform.OS === 'ios' ? 14 : 12,
    fontSize: 16,
    color: '#FFFFFF',
  },
  photoSendBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreparing: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
});
