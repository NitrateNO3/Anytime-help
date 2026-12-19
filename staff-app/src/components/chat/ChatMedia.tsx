// Photo, video and voice-note pieces for the group chat room.
//
//   ImageTile        photo inside a chat bubble (keeps its shape)
//   ImageViewer      full screen photo opened from an ImageTile
//   VoiceNotePlayer  play / pause bar shown inside a chat bubble
//   VideoTile        tappable preview tile inside a chat bubble
//   VideoViewer      full screen player opened from a VideoTile
//
// Players are created only when the user taps play, so a long chat full of
// voice notes does not load every file up front. Only one voice note plays at
// a time: starting another one pauses the previous.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, Modal, ActivityIndicator, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createAudioPlayer, setAudioModeAsync, AudioPlayer, AudioStatus } from 'expo-audio';
import { useVideoPlayer, createVideoPlayer, VideoView } from 'expo-video';
import { useEvent } from 'expo';
import { Image } from 'expo-image';

export const MAX_VIDEO_SECONDS = 15;

export const formatDuration = (seconds?: number | null) => {
  if (!seconds || !isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Length of a local video in seconds, for when the picker does not report it.
// Loads the file in a hidden player and resolves null if that fails.
export const readVideoDuration = (uri: string, timeoutMs = 6000) => new Promise<number | null>((resolve) => {
  let done = false;
  let player: ReturnType<typeof createVideoPlayer> | null = null;
  let sub: { remove: () => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const finish = (value: number | null) => {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    sub?.remove();
    try { player?.release(); } catch {}
    resolve(value);
  };
  try {
    player = createVideoPlayer({ uri });
    sub = player.addListener('sourceLoad', (p) => finish(p.duration > 0 ? p.duration : null));
    timer = setTimeout(() => finish(player && player.duration > 0 ? player.duration : null), timeoutMs);
  } catch {
    finish(null);
  }
});

// ---------- voice note ----------

let stopActiveVoiceNote: (() => void) | null = null;

// Pause whichever voice note is playing (for example before recording one)
export const pauseVoiceNotes = () => { stopActiveVoiceNote?.(); };

export function VoiceNotePlayer({ uri, duration, isMe, onLongPress }: {
  uri: string;
  duration?: number;
  isMe: boolean;
  onLongPress?: () => void;
}) {
  const playerRef = useRef<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [total, setTotal] = useState(duration || 0);
  const [trackWidth, setTrackWidth] = useState(0);

  // Stable across renders so it can be compared with stopActiveVoiceNote
  const pause = useRef(() => {
    playerRef.current?.pause();
    setPlaying(false);
  }).current;

  useEffect(() => () => {
    if (stopActiveVoiceNote === pause) stopActiveVoiceNote = null;
    playerRef.current?.remove();
    playerRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new uri (local file replaced by the uploaded one) needs a fresh player
  useEffect(() => {
    if (!playerRef.current) return;
    playerRef.current.remove();
    playerRef.current = null;
    setPlaying(false);
    setPosition(0);
  }, [uri]);

  const toggle = async () => {
    if (playing) { pause(); return; }

    if (stopActiveVoiceNote && stopActiveVoiceNote !== pause) stopActiveVoiceNote();
    stopActiveVoiceNote = pause;

    // Loudspeaker, and audible even when the phone is on silent
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});

    let player = playerRef.current;
    if (!player) {
      setLoading(true);
      player = createAudioPlayer({ uri }, { updateInterval: 200 });
      playerRef.current = player;
      player.addListener('playbackStatusUpdate', (st: AudioStatus) => {
        if (st.isLoaded) setLoading(false);
        if (st.duration > 0) setTotal(st.duration);
        setPosition(st.currentTime || 0);
        if (st.didJustFinish) {
          setPlaying(false);
          setPosition(0);
          player?.pause();
          player?.seekTo(0).catch(() => {});
        }
      });
    } else if (total > 0 && position >= total - 0.15) {
      await player.seekTo(0).catch(() => {});
    }
    player.play();
    setPlaying(true);
  };

  const seek = (x: number) => {
    if (!trackWidth || !total) return;
    const t = Math.max(0, Math.min(1, x / trackWidth)) * total;
    setPosition(t);
    playerRef.current?.seekTo(t).catch(() => {});
  };

  const progress = total > 0 ? Math.min(position / total, 1) : 0;
  const fg = isMe ? '#FFFFFF' : '#2563EB';
  const track = isMe ? 'rgba(255,255,255,0.35)' : '#CBD5E1';
  const shown = playing || position > 0 ? position : total;

  return (
    <View style={styles.voiceRow}>
      <TouchableOpacity
        onPress={toggle}
        onLongPress={onLongPress}
        style={[styles.voiceBtn, { backgroundColor: isMe ? 'rgba(255,255,255,0.2)' : '#EFF6FF' }]}
        hitSlop={6}
      >
        {loading
          ? <ActivityIndicator size="small" color={fg} />
          : <Ionicons name={playing ? 'pause' : 'play'} size={20} color={fg} style={!playing && { marginLeft: 2 }} />}
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Pressable
          style={styles.voiceTrackHit}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          onPress={(e) => seek(e.nativeEvent.locationX)}
          onLongPress={onLongPress}
          disabled={!playerRef.current}
        >
          <View style={[styles.voiceTrack, { backgroundColor: track }]}>
            <View style={[styles.voiceFill, { width: `${progress * 100}%`, backgroundColor: fg }]} />
          </View>
          <View style={[styles.voiceKnob, { left: `${progress * 100}%`, backgroundColor: fg }]} />
        </Pressable>
        <View style={styles.voiceInfo}>
          <Ionicons name="mic" size={12} color={isMe ? 'rgba(255,255,255,0.8)' : '#64748B'} />
          <Text style={[styles.voiceTime, isMe && { color: 'rgba(255,255,255,0.85)' }]}>{formatDuration(shown)}</Text>
        </View>
      </View>
    </View>
  );
}

// ---------- photo ----------

// Bubble size for a photo: keeps its shape, within sensible limits
const PHOTO_MAX_W = 240;
const PHOTO_MIN_H = 120;
const PHOTO_MAX_H = 320;
const photoBox = (width?: number, height?: number) => {
  if (!width || !height) return { width: PHOTO_MAX_W, height: PHOTO_MAX_W };
  const h = Math.round((PHOTO_MAX_W * height) / width);
  return { width: PHOTO_MAX_W, height: Math.max(PHOTO_MIN_H, Math.min(PHOTO_MAX_H, h)) };
};

// Full width of its card (channels): keeps the photo's shape, within limits
const fillBox = (width?: number, height?: number) => {
  const ratio = width && height ? width / height : 1;
  return { width: '100%' as const, aspectRatio: Math.max(0.75, Math.min(1.9, ratio)) };
};

export function ImageTile({ uri, width, height, uploading, onPress, onLongPress, fill = false }: {
  uri: string;
  width?: number;
  height?: number;
  uploading?: boolean;
  // Fill the whole width instead of a fixed chat-bubble size
  fill?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      style={({ pressed }) => [styles.photoTile, fill ? fillBox(width, height) : photoBox(width, height), pressed && { opacity: 0.85 }]}
    >
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} cachePolicy="memory-disk" />
      {uploading ? (
        <View style={styles.photoUploading}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : null}
    </Pressable>
  );
}

export function ImageViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!uri} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.viewer}>
        <StatusBar barStyle="light-content" />
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" /> : null}
        <TouchableOpacity onPress={onClose} style={[styles.viewerClose, { top: insets.top + 10 }]} hitSlop={10}>
          <Ionicons name="close" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

// ---------- video ----------

export function VideoTile({ duration, isMe, uploading, onPress, onLongPress }: {
  duration?: number;
  isMe: boolean;
  uploading?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      style={({ pressed }) => [styles.videoTile, isMe && styles.videoTileMe, pressed && { opacity: 0.85 }]}
    >
      <Ionicons name="videocam" size={34} color="rgba(255,255,255,0.18)" style={styles.videoBgIcon} />
      <View style={styles.videoPlay}>
        {uploading
          ? <ActivityIndicator color="#FFFFFF" />
          : <Ionicons name="play" size={26} color="#FFFFFF" style={{ marginLeft: 3 }} />}
      </View>
      <View style={styles.videoBadge}>
        <Ionicons name="videocam" size={12} color="#FFFFFF" />
        <Text style={styles.videoBadgeText}>{uploading ? 'Sending' : formatDuration(duration)}</Text>
      </View>
    </Pressable>
  );
}

function VideoPlayerScreen({ uri, onClose }: { uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer({ uri }, (p) => { p.play(); });
  // Show a spinner while the video loads from the server, and a plain
  // message if it cannot be played, instead of a silent black screen
  const { status } = useEvent(player, 'statusChange', { status: player.status });

  return (
    <View style={styles.viewer}>
      <StatusBar barStyle="light-content" />
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: true }}
      />
      {status === 'loading' || status === 'idle' ? (
        <View style={styles.viewerCenter} pointerEvents="none">
          <ActivityIndicator size="large" color="#FFFFFF" />
        </View>
      ) : null}
      {status === 'error' ? (
        <View style={styles.viewerCenter} pointerEvents="none">
          <Ionicons name="videocam-off-outline" size={40} color="rgba(255,255,255,0.8)" />
          <Text style={styles.viewerError}>This video could not be played.</Text>
        </View>
      ) : null}
      <TouchableOpacity
        onPress={onClose}
        style={[styles.viewerClose, { top: insets.top + 10 }]}
        hitSlop={10}
      >
        <Ionicons name="close" size={24} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

export function VideoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  return (
    <Modal visible={!!uri} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      {uri ? <VideoPlayerScreen uri={uri} onClose={onClose} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  // voice note
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, width: 220, paddingVertical: 2 },
  voiceBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  voiceTrackHit: { height: 18, justifyContent: 'center' },
  voiceTrack: { height: 3, borderRadius: 2, overflow: 'hidden' },
  voiceFill: { height: 3 },
  voiceKnob: { position: 'absolute', width: 11, height: 11, borderRadius: 6, marginLeft: -5, top: 3.5 },
  voiceInfo: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  voiceTime: { fontSize: 11, color: '#64748B', fontVariant: ['tabular-nums'] },

  // photo tile
  photoTile: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#E2E8F0', marginTop: 2, marginBottom: 4 },
  photoUploading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' },

  // video tile
  videoTile: {
    width: 210,
    height: 150,
    borderRadius: 12,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 2,
    marginBottom: 4,
  },
  videoTileMe: { backgroundColor: '#1E3A8A' },
  videoBgIcon: { position: 'absolute', right: 10, top: 10 },
  videoPlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  videoBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },

  // full screen viewer
  viewer: { flex: 1, backgroundColor: '#000000' },
  viewerCenter: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 10 },
  viewerError: { color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '600' },
  viewerClose: {
    position: 'absolute',
    left: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
