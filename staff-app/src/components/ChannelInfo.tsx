// Channel info page: opened by tapping the logo / name in a channel's header.
// Shows the channel's logo, name, followers, About text, who can post, its
// admins, when it was created, and the photos / videos posted in it.
// Everything comes from data the channel screen already has (no extra request).
import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ActivityIndicator, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import ProfileAvatar from './ProfileAvatar';
import VerifiedBadge from './VerifiedBadge';

export interface ChannelInfoAdmin {
  _id: string;
  name?: string;
  designation?: string;
  role?: string;
  profile_pic?: string;
}

export interface ChannelInfoMedia {
  id: string;
  type: 'image' | 'video';
  url: string;
}

interface Props {
  name: string;
  logo?: string;
  initials: string;
  verified: boolean;
  communityName?: string;
  description?: string;
  followersCount: number;
  createdAt?: string;
  isStaffChat: boolean;
  followersCanPost: boolean;
  isFollowing: boolean;
  canPost: boolean;
  followLoading: boolean;
  admins: ChannelInfoAdmin[];
  media: ChannelInfoMedia[];
  onBack: () => void;
  onToggleFollow: () => void;
  onOpenImage: (uri: string) => void;
  onOpenVideo: (uri: string) => void;
  // Tap on an admin: opens their profile card
  onOpenAdmin?: (admin: ChannelInfoAdmin) => void;
}

const GRID_GAP = 4;
const GRID_COLS = 3;
const MAX_MEDIA = 9;

const formatCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

export default function ChannelInfo(p: Props) {
  const { t } = useTranslation();
  const tileSize = (Dimensions.get('window').width - 32 - 32 - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;

  const created = p.createdAt ? new Date(p.createdAt) : null;
  const createdText = created && !isNaN(created.getTime())
    ? created.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  const whoCanPost = p.isStaffChat
    ? t('community.infoPostStaff', { defaultValue: 'Only staff picked by the RWA admin can post' })
    : p.followersCanPost
      ? t('community.infoPostFollowers', { defaultValue: 'All followers can post' })
      : t('community.infoPostAdmins', { defaultValue: 'Only channel admins can post' });

  const followersLabel = p.isStaffChat
    ? t('community.infoMembers', { count: p.followersCount, defaultValue: `${formatCount(p.followersCount)} members` })
    : t('community.infoFollowers', { count: p.followersCount, defaultValue: `${formatCount(p.followersCount)} followers` });

  return (
    <View style={s.screen}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={p.onBack} style={s.backBtn} activeOpacity={0.7} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color="#0F172A" />
        </TouchableOpacity>
        <Text style={s.topTitle}>{t('community.channelInfo', { defaultValue: 'Channel info' })}</Text>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Logo, name and followers */}
        <View style={s.hero}>
          <TouchableOpacity activeOpacity={p.logo ? 0.85 : 1} disabled={!p.logo} onPress={() => p.logo && p.onOpenImage(p.logo)}>
            <ProfileAvatar
              uri={p.logo || undefined}
              size={104}
              name={p.name}
              style={{ backgroundColor: '#E0E7FF' }}
              fallback={<Text style={s.heroInitials}>{p.initials}</Text>}
            />
          </TouchableOpacity>
          <View style={s.nameRow}>
            <Text style={s.name} numberOfLines={2}>{p.name}</Text>
            {p.verified && <VerifiedBadge size={20} style={{ marginLeft: 6 }} />}
          </View>
          <Text style={s.meta}>
            {[t('community.channel', { defaultValue: 'Channel' }), followersLabel].join(' · ')}
          </Text>
          {!!p.communityName && <Text style={s.community} numberOfLines={1}>{p.communityName}</Text>}

          {!p.isStaffChat && (
            <TouchableOpacity
              style={[s.followBtn, p.isFollowing ? s.followingBtn : s.notFollowingBtn]}
              activeOpacity={0.8}
              disabled={p.followLoading}
              onPress={p.onToggleFollow}
            >
              {p.followLoading ? (
                <ActivityIndicator size="small" color="#2563EB" />
              ) : (
                <>
                  <Ionicons name={p.isFollowing ? 'checkmark' : 'add'} size={18} color={p.isFollowing ? '#0F172A' : '#FFFFFF'} style={{ marginRight: 6 }} />
                  <Text style={[s.followText, { color: p.isFollowing ? '#0F172A' : '#FFFFFF' }]}>
                    {p.isFollowing ? t('community.following', { defaultValue: 'Following' }) : t('community.follow', { defaultValue: 'Follow' })}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>

        {/* About */}
        {!!p.description?.trim() && (
          <View style={s.card}>
            <Text style={s.cardLabel}>{t('community.infoAbout', { defaultValue: 'About' })}</Text>
            <Text style={s.about}>{p.description.trim()}</Text>
          </View>
        )}

        {/* Details */}
        <View style={s.card}>
          <InfoRow icon="create-outline" text={whoCanPost} />
          {p.canPost && (
            <InfoRow icon="checkmark-circle-outline" text={t('community.infoYouCanPost', { defaultValue: 'You can post in this channel' })} color="#067A52" />
          )}
          {!!createdText && (
            <InfoRow icon="calendar-outline" text={t('community.infoCreated', { date: createdText, defaultValue: `Created on ${createdText}` })} />
          )}
        </View>

        {/* Photos and videos */}
        {p.media.length > 0 && (
          <View style={s.card}>
            <View style={s.cardHead}>
              <Text style={s.cardLabel}>{t('community.infoMedia', { defaultValue: 'Photos and videos' })}</Text>
              <Text style={s.cardCount}>{p.media.length}</Text>
            </View>
            <View style={s.grid}>
              {p.media.slice(0, MAX_MEDIA).map((m) => (
                <TouchableOpacity
                  key={m.id}
                  activeOpacity={0.85}
                  style={[s.tile, { width: tileSize, height: tileSize }]}
                  onPress={() => (m.type === 'image' ? p.onOpenImage(m.url) : p.onOpenVideo(m.url))}
                >
                  {m.type === 'image' ? (
                    <Image source={{ uri: m.url }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, s.videoTile]}>
                      <Ionicons name="play-circle" size={34} color="#FFFFFF" />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Channel admins */}
        {p.admins.length > 0 && (
          <View style={s.card}>
            <View style={s.cardHead}>
              <Text style={s.cardLabel}>
                {p.isStaffChat
                  ? t('community.infoStaffPosting', { defaultValue: 'Staff who can post' })
                  : t('community.infoAdmins', { defaultValue: 'Channel admins' })}
              </Text>
              <Text style={s.cardCount}>{p.admins.length}</Text>
            </View>
            {p.admins.map((a, i) => {
              const nm = a.name || t('community.member', { defaultValue: 'Member' });
              const sub = a.designation || a.role || '';
              return (
                <TouchableOpacity
                  key={a._id || String(i)}
                  style={[s.adminRow, i > 0 && s.adminDivider]}
                  activeOpacity={0.7}
                  disabled={!p.onOpenAdmin || !a._id}
                  onPress={() => p.onOpenAdmin?.(a)}
                >
                  <ProfileAvatar
                    uri={a.profile_pic || undefined}
                    size={40}
                    name={nm}
                    style={{ backgroundColor: '#EEF2FF' }}
                    fallback={<Text style={s.adminInitials}>{nm.trim().charAt(0).toUpperCase()}</Text>}
                    onPress={p.onOpenAdmin && a._id ? () => p.onOpenAdmin?.(a) : undefined}
                  />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={s.adminName} numberOfLines={1}>{nm}</Text>
                    {!!sub && <Text style={s.adminSub} numberOfLines={1}>{sub}</Text>}
                  </View>
                  {!!p.onOpenAdmin && <Ionicons name="chevron-forward" size={18} color="#CBD5E1" />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

function InfoRow({ icon, text, color = '#334155' }: { icon: keyof typeof Ionicons.glyphMap; text: string; color?: string }) {
  return (
    <View style={s.infoRow}>
      <Ionicons name={icon} size={19} color={color === '#334155' ? '#64748B' : color} />
      <Text style={[s.infoText, { color }]}>{text}</Text>
    </View>
  );
}

export const infoStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F6FA' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#EEF1F6' },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9', marginRight: 10 },
  topTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  content: { padding: 16 },
  hero: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, paddingVertical: 24, paddingHorizontal: 16, marginBottom: 12 },
  heroInitials: { fontSize: 34, fontWeight: '800', color: '#3730A3' },
  nameRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, paddingHorizontal: 8 },
  name: { fontSize: 22, fontWeight: '800', color: '#0F172A', textAlign: 'center', flexShrink: 1 },
  meta: { fontSize: 14, color: '#64748B', marginTop: 4 },
  community: { fontSize: 13, color: '#94A3B8', marginTop: 2 },
  followBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 21, paddingHorizontal: 24, marginTop: 16, minWidth: 150 },
  followingBtn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  notFollowingBtn: { backgroundColor: '#2563EB' },
  followText: { fontSize: 15, fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, marginBottom: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  cardLabel: { fontSize: 13, fontWeight: '800', color: '#64748B', letterSpacing: 0.3, textTransform: 'uppercase' },
  cardCount: { fontSize: 13, fontWeight: '700', color: '#94A3B8' },
  about: { fontSize: 15, color: '#0F172A', lineHeight: 22, marginTop: 8 },
  infoRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  infoText: { fontSize: 14.5, marginLeft: 12, flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  tile: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#E2E8F0' },
  videoTile: { backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  adminRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  adminDivider: { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  adminInitials: { fontSize: 16, fontWeight: '800', color: '#4338CA' },
  adminName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  adminSub: { fontSize: 13, color: '#64748B', marginTop: 1 },
});

const s = infoStyles;
