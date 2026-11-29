import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Animated, Easing, Pressable, BackHandler } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';

// Invites users without a profile photo to add one.
// - Waits a few seconds after the home screen opens, at most once per app launch
// - "Maybe later" hides it for SNOOZE_DAYS
// - Never shows during the first-run app tour or while another popup (block update) is open

const SNOOZE_KEY = 'profilePhotoPromptSnoozedAt';
const SNOOZE_DAYS = 3;
const SHOW_DELAY = 2500;

const HERO_TOP = '#0D3346';
const HERO_BOTTOM = '#1C6A66';

// One prompt per app launch, shared by every screen that mounts it
let shownThisLaunch = false;

type Props = {
  user: any;
  // Where "Add photo" goes, e.g. '/member/edit-profile'
  editProfilePath: string;
  // SecureStore key set once the first-run tour has played
  tourKey: string;
  // Hold the prompt while another popup is on screen
  blocked?: boolean;
};

const initialsOf = (name?: string) =>
  (name || 'U').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export default function ProfilePhotoPrompt({ user, editProfilePath, tourKey, blocked = false }: Props) {
  const [visible, setVisible] = useState(false);
  const tourSeenAtStart = useRef<boolean | null>(null);
  const latest = useRef({ user, blocked });
  latest.current = { user, blocked };

  const backdrop = useRef(new Animated.Value(0)).current;
  const card = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  // Read the tour flag before the home screen sets it, so a brand new user
  // gets the tour first and this prompt on a later launch
  useEffect(() => {
    SecureStore.getItemAsync(tourKey).then(v => { tourSeenAtStart.current = !!v; }).catch(() => { tourSeenAtStart.current = false; });
  }, [tourKey]);

  const hasUser = !!(user && (user._id || user.id));
  const hasPhoto = !!user?.profile_pic;

  useEffect(() => {
    if (shownThisLaunch || !hasUser || hasPhoto || blocked) return;
    const t = setTimeout(async () => {
      const { user: u, blocked: b } = latest.current;
      if (shownThisLaunch || b || !u || u.profile_pic || !tourSeenAtStart.current) return;
      try {
        const at = Number(await SecureStore.getItemAsync(SNOOZE_KEY));
        if (at && Date.now() - at < SNOOZE_DAYS * 24 * 60 * 60 * 1000) return;
      } catch {}
      if (shownThisLaunch || latest.current.blocked || latest.current.user?.profile_pic) return;
      shownThisLaunch = true;
      setVisible(true);
    }, SHOW_DELAY);
    return () => clearTimeout(t);
  }, [hasUser, hasPhoto, blocked]);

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

  const close = (then?: () => void) => {
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(card, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => {
      setVisible(false);
      then?.();
    });
  };

  const snooze = () => {
    SecureStore.setItemAsync(SNOOZE_KEY, String(Date.now())).catch(() => {});
  };

  const onLater = () => { snooze(); close(); };
  const onAdd = () => { snooze(); close(() => router.push(editProfilePath as any)); };

  // Android back button acts like "Maybe later"
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onLater(); return true; });
    return () => sub.remove();
  }, [visible]);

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
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onLater}>
      <View style={s.root}>
        <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdrop }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onLater} />
        </Animated.View>

        <Animated.View style={[s.card, cardStyle]}>
          <LinearGradient colors={[HERO_TOP, HERO_BOTTOM]} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={s.hero}>
            <View style={[s.heroRing, { width: 220, height: 220, borderRadius: 110, top: -90, right: -70 }]} />
            <View style={[s.heroRing, { width: 120, height: 120, borderRadius: 60, bottom: -50, left: -30 }]} />

            <TouchableOpacity style={s.closeBtn} onPress={onLater} hitSlop={10} activeOpacity={0.7}>
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </TouchableOpacity>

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
            <TouchableOpacity style={s.secondary} onPress={onLater} activeOpacity={0.7}>
              <Text style={s.secondaryText}>Maybe later</Text>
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
        <Ionicons name={icon} size={15} color={HERO_BOTTOM} />
      </View>
      <Text style={s.pointText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  backdrop: { backgroundColor: 'rgba(8,20,30,0.55)' },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: '#FFFFFF', borderRadius: 26, overflow: 'hidden',
    elevation: 16, shadowColor: '#0F172A', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.25, shadowRadius: 24,
  },
  hero: { height: 150, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  heroRing: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)' },
  closeBtn: {
    position: 'absolute', top: 12, right: 12, width: 32, height: 32, borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center',
  },
  avatarWrap: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  pulseRing: { position: 'absolute', width: 92, height: 92, borderRadius: 46, borderWidth: 2, borderColor: '#5EE9C9' },
  avatar: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.35)',
  },
  avatarText: { color: HERO_TOP, fontSize: 28, fontWeight: '900', letterSpacing: 0.5 },
  cameraBadge: {
    position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: '#1C8A7F',
    alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF',
  },
  body: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 14 },
  title: { fontSize: 20, fontWeight: '800', color: '#0F172A', textAlign: 'center', letterSpacing: -0.3 },
  message: { fontSize: 14, lineHeight: 20, color: '#64748B', textAlign: 'center', marginTop: 8 },
  points: { marginTop: 16, gap: 10, backgroundColor: '#F8FAFC', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#EEF2F6' },
  point: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pointIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E6F4F2', alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1, fontSize: 13, color: '#334155', fontWeight: '600' },
  primary: {
    marginTop: 18, height: 50, borderRadius: 25, backgroundColor: HERO_TOP, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryText: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '800' },
  secondary: { height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  secondaryText: { color: '#64748B', fontSize: 14, fontWeight: '700' },
});
