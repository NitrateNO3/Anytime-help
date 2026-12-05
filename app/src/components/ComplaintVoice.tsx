// Voice notes on complaints: record one while raising a complaint or replying,
// and play the ones attached to a complaint or its replies.
// Recording and playback reuse the chat voice-note setup (expo-audio, AAC .m4a).
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, AppState, Linking, Keyboard } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useAudioRecorder,
  useAudioRecorderState,
  RecordingPresets,
  RecordingOptions,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import * as SecureStore from 'expo-secure-store';
import { AppAlert } from './AppAlert';
import { VoiceNotePlayer, formatDuration, pauseVoiceNotes } from './chat/ChatMedia';

const API_URL = 'https://api.anytimehelp.co.in/api';

export const MAX_COMPLAINT_VOICE_SECONDS = 3 * 60;

// AAC in .m4a plays on both Android and iOS; mono is plenty for speech
const VOICE_RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
};

export type LocalVoice = { uri: string; duration: number };

// Upload a recorded voice note; returns the URL to send with the complaint / reply
export async function uploadComplaintVoice(voice: LocalVoice): Promise<{ url: string; duration: number | null }> {
  const token = await SecureStore.getItemAsync('userToken');
  const form = new FormData();
  form.append('file', { uri: voice.uri, name: 'voice.m4a', type: 'audio/mp4' } as any);
  form.append('duration', String(voice.duration));
  // XMLHttpRequest, not fetch: fetch in this Expo version rejects RN file parts
  const { status, data } = await new Promise<{ status: number; data: any }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/complaints/voice`);
    xhr.setRequestHeader('x-auth-token', token || '');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 90000;
    xhr.onload = () => {
      let parsed: any = {};
      try { parsed = JSON.parse(xhr.responseText || '{}'); } catch {}
      resolve({ status: xhr.status, data: parsed });
    };
    xhr.onerror = () => reject(new Error('Network request failed'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    xhr.send(form as any);
  });
  if (status < 200 || status >= 300 || !data?.url) {
    const err: any = new Error(data?.msg || 'Upload failed');
    err.response = { status, data };
    throw err;
  }
  return { url: data.url, duration: data.duration ?? voice.duration };
}

// Plays a complaint's or a reply's voice note
export function ComplaintVoicePlayer({ uri, duration, style }: { uri: string; duration?: number | null; style?: any }) {
  return (
    <View style={[styles.playerBox, style]}>
      <VoiceNotePlayer uri={uri} duration={duration || undefined} isMe={false} />
    </View>
  );
}

// Record / preview / remove one voice note. `value` is the local recording.
export function ComplaintVoiceRecorder({ value, onChange, disabled, label = 'Record voice note', compact = false }: {
  value: LocalVoice | null;
  onChange: (voice: LocalVoice | null) => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}) {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [isRecording, setIsRecording] = useState(false);
  const recordingRef = useRef(false);

  const start = async () => {
    if (recordingRef.current || disabled) return;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert(
          'Microphone needed',
          'Allow microphone access to record a voice note.',
          [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }],
        );
        return;
      }
      Keyboard.dismiss();
      pauseVoiceNotes();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingRef.current = true;
      setIsRecording(true);
    } catch (e) {
      console.log('Complaint voice recording failed to start:', e);
      recordingRef.current = false;
      setIsRecording(false);
      AppAlert.alert('Error', 'Could not start recording. Please try again.');
    }
  };

  const finish = async (keep: boolean) => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    let millis = recorderState.durationMillis || 0;
    try { millis = recorder.getStatus().durationMillis || millis; } catch {}
    setIsRecording(false);
    try { await recorder.stop(); } catch {}
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    const uri = recorder.uri;
    if (!keep || !uri) return;
    const seconds = millis / 1000;
    if (seconds < 1) {
      AppAlert.alert('Too short', 'The voice note was too short. Tap the mic, speak, then tap Done.');
      return;
    }
    onChange({ uri, duration: Math.round(seconds * 10) / 10 });
  };

  // Stop by itself at the time limit
  useEffect(() => {
    if (isRecording && recorderState.durationMillis >= MAX_COMPLAINT_VOICE_SECONDS * 1000) finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording, recorderState.durationMillis]);

  // Leaving the app or the screen while recording discards the recording
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && recordingRef.current) finish(false);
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

  if (isRecording) {
    return (
      <View style={[styles.recBar, compact && styles.compact]}>
        <View style={styles.recDot} />
        <Text style={styles.recTime}>{formatDuration(recorderState.durationMillis / 1000)}</Text>
        <Text style={styles.recHint} numberOfLines={1}>Recording...</Text>
        <TouchableOpacity onPress={() => finish(false)} style={styles.recCancel} accessibilityLabel="Discard recording" hitSlop={6}>
          <Ionicons name="trash-outline" size={18} color="#EF4444" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => finish(true)} style={styles.recDone} accessibilityLabel="Finish recording" hitSlop={6}>
          <Ionicons name="checkmark" size={18} color="#FFFFFF" />
          <Text style={styles.recDoneText}>Done</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (value) {
    return (
      <View style={[styles.previewRow, compact && styles.compact]}>
        <View style={{ flex: 1 }}>
          <VoiceNotePlayer uri={value.uri} duration={value.duration} isMe={false} />
        </View>
        <TouchableOpacity
          onPress={() => { pauseVoiceNotes(); onChange(null); }}
          disabled={disabled}
          style={styles.removeBtn}
          accessibilityLabel="Remove voice note"
          hitSlop={6}
        >
          <Ionicons name="close" size={16} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={start}
      disabled={disabled}
      activeOpacity={0.8}
      style={[styles.recordBtn, compact && styles.compact, disabled && { opacity: 0.5 }]}
      accessibilityLabel={label}
    >
      <View style={styles.micCircle}>
        <Ionicons name="mic" size={18} color="#FFFFFF" />
      </View>
      <Text style={styles.recordText}>{label}</Text>
      <Text style={styles.recordLimit}>max 3 min</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  compact: { marginTop: 0 },
  playerBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  recordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  micCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  recordText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#1D4ED8' },
  recordLimit: { fontSize: 11, color: '#64748B' },
  recBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#EF4444', marginRight: 8 },
  recTime: { fontSize: 15, fontWeight: '700', color: '#B91C1C', marginRight: 8 },
  recHint: { flex: 1, fontSize: 13, color: '#7F1D1D' },
  recCancel: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  recDone: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16A34A',
    borderRadius: 17,
    paddingHorizontal: 12,
    height: 34,
  },
  recDoneText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13, marginLeft: 4 },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 8,
    marginTop: 10,
  },
  removeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
});
