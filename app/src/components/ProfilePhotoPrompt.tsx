import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCopilot } from 'react-native-copilot';
import { onStoredPhotoChange } from './ProfilePhotoPicker';

// Optional profile photo: users without a photo see this popup once each time
// the app is opened. They can "Add photo" (opens Edit Profile) or "Skip for now".
// Either choice hides it for the rest of this app session; the next app launch
// shows it again until a photo is saved (ProfilePhotoPicker writes it to the
// stored userData). Removing the photo later brings it back on the next launch.
// It waits while the app tour or another popup (block update) is on screen.

const FIRST_DELAY = 2500;
const RETURN_DELAY = 450;

// App blues (tab bar, buttons, avatars)
const HERO_TOP = '#1E3A8A';
const HERO_BOTTOM = '#2563EB';
const BLUE = '#2563EB';

type Props = {
  user: any;
  // Where "Add photo" goes, e.g. '/member/edit-profile'
  editProfilePath: string;
  // Hold the prompt while another popup is on screen
  blocked?: boolean;
};

const initialsOf = (name?: string) =>
  (name || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

const hasId = (u: any) => !!(u && (u._id || u.id));

// Module-level so it is shared by every layout that mounts the prompt and resets
// only when the app process restarts (i.e. the app is opened again).
let dismissedThisSession = false;

export default function ProfilePhotoPrompt({ user, editProfilePath, blocked = false }: Props) {
  const pathname = usePathname();
  const { visible: tourVisible } = useCopilot();
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(dismissedThisSession);
  // Latest user from the stored copy, so a photo added in Edit Profile is seen at once
  const [stored, setStored] = useState<any>(null);
  const firstCheck = useRef(true);

  const onEditScreen = pathname === editProfilePath;

  // Re-read the saved user whenever the screen changes (e.g. back from Edit Profile)
  useEffect(() => {
    let alive = true;
    SecureStore.getItemAsync('userData')
      .then(v => { if (alive) setStored(v ? JSON.parse(v) : null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [pathname, user?.profile_pic]);

  // Photo added or removed anywhere (Edit Profile, Settings): update at once
  useEffect(() => onStoredPhotoChange(url => {
    setStored((prev: any) => {
      if (!prev) return prev;
      const next = { ...prev };
      if (url) next.profile_pic = url;
      else delete next.profile_pic;
      return next;
    });
  }), []);

  // The saved copy is always the freshest (updated on every fetch and photo change),
  // so a removed photo brings the popup back even if the screen's user is older
  const current = hasId(stored) ? stored : user;
  const needsPhoto = hasId(current) && !current.profile_pic;
  const canShow = needsPhoto && !dismissed && !blocked && !tourVisible && !onEditScreen;

  const backdrop = useRef(new Animated.Value(0)).current;
  const card = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!canShow) {
      if (visible && !onEditScreen) setVisible(false);
      return;
    }
    if (visible) return;
    const t = setTimeout(() => {
      firstCheck.current = false;
      setVisible(true);
    }, firstCheck.current ? FIRST_DELAY : RETURN_DELAY);
    return () => clearTimeout(t);
  }, [canShow, visible, onEditScreen]);

  // Enter animation + soft pulsing ring around the avatar
  useEffect(() => {
    if (!visible) return;
    backdrop.setValue(0);
    card.setValue(0);
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(card, { toValue: 1, damping: 16, stiffness: 170, mass: 0.9, useNativeDriver: true }),
    ]).start();
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true }),
    );
    pulse.setValue(0);
    loop.start();
    return () => loop.stop();
  }, [visible]);

  const close = (after?: () => void) => {
    dismissedThisSession = true;
    setDismissed(true);
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(card, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => {
      setVisible(false);
      after?.();
    });
  };

  const onAdd = () => close(() => router.push(editProfilePath as any));
  const onSkip = () => close();

  if (!visible) return null;

  const cardStyle = {
    opacity: card.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateY: card.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
      { scale: card.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
    ],
  };
  const ringStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
  };

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onSkip}>
      <View style={s.root}>
        <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdrop }]} />

        <Animated.View style={[s.card, cardStyle]}>
          <LinearGradient colors={[HERO_TOP, HERO_BOTTOM]} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={s.hero}>
            <View style={[s.heroRing, { width: 220, height: 220, borderRadius: 110, top: -90, right: -70 }]} />
            <View style={[s.heroRing, { width: 120, height: 120, borderRadius: 60, bottom: -50, left: -30 }]} />

            <View style={s.avatarWrap}>
              <Animated.View style={[s.pulseRing, ringStyle]} />
              <View style={s.avatar}>
                <Text style={s.avatarText}>{initialsOf(user?.name)}</Text>
              </View>
              <View style={s.cameraBadge}>
                <Ionicons name="camera" size={15} color="#FFFFFF" />
              </View>
            </View>
          </LinearGradient>

          <View style={s.body}>
            <Text style={s.title}>Add your profile photo</Text>
            <Text style={s.message}>
              A clear photo helps your neighbours and our team recognise you, and builds trust in the community.
            </Text>

            <View style={s.points}>
              <Point icon="shield-checkmark-outline" text="Look trusted in chats and complaints" />
              <Point icon="people-outline" text="Easy for others to recognise you" />
            </View>

            <TouchableOpacity style={s.primary} onPress={onAdd} activeOpacity={0.88}>
              <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
              <Text style={s.primaryText}>Add photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.note} onPress={onSkip} activeOpacity={0.6}>
              <Text style={s.noteText}>Skip for now</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function Point({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={s.point}>
      <View style={s.pointIcon}>
        <Ionicons name={icon} size={15} color={BLUE} />
      </View>
      <Text style={s.pointText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  backdrop: { backgroundColor: 'rgba(15,23,42,0.6)' },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: '#FFFFFF', borderRadius: 26, overflow: 'hidden',
    elevation: 16, shadowColor: '#0F172A', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.25, shadowRadius: 24,
  },
  hero: { height: 150, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  heroRing: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)' },
  avatarWrap: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  pulseRing: { position: 'absolute', width: 92, height: 92, borderRadius: 46, borderWidth: 2, borderColor: '#93C5FD' },
  avatar: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.35)',
  },
  avatarText: { color: '#1D4ED8', fontSize: 28, fontWeight: '900', letterSpacing: 0.5 },
  cameraBadge: {
    position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: BLUE,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF',
  },
  body: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 14 },
  title: { fontSize: 20, fontWeight: '800', color: '#0F172A', textAlign: 'center', letterSpacing: -0.3 },
  message: { fontSize: 14, lineHeight: 20, color: '#64748B', textAlign: 'center', marginTop: 8 },
  points: { marginTop: 16, gap: 10, backgroundColor: '#F8FAFF', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#DBEAFE' },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pointIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1, fontSize: 13, color: '#334155', fontWeight: '600' },
  primary: {
    marginTop: 18, height: 50, borderRadius: 25, backgroundColor: BLUE, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryText: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800' },
  note: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44, marginTop: 4 },
  noteText: { color: '#64748B', fontSize: 14, fontWeight: '700' },
});
