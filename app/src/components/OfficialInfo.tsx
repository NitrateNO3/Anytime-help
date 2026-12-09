// Official info page: opened by tapping the photo / name in an official's page header.
// Same look as the channel info page (ChannelInfo). Shows the official's photo,
// name, designation, ward, followers, bio and the photos / videos they posted.
// The official's phone number is private on the server and is never shown.
import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, ActivityIndicator, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import ProfileAvatar from './ProfileAvatar';
import VerifiedBadge from './VerifiedBadge';
import { infoStyles as s, ChannelInfoMedia } from './ChannelInfo';

interface Props {
  name: string;
  photo?: string;
  initials: string;
  avatarBg: string;
  avatarFg: string;
  verified: boolean;
  designation?: string;
  ward?: string;
  bio?: string;
  followersCount: number;
  isFollowing: boolean;
  isMine: boolean;
  followLoading: boolean;
  media: ChannelInfoMedia[];
  onBack: () => void;
  onToggleFollow: () => void;
  onOpenImage: (uri: string) => void;
  onOpenVideo: (uri: string) => void;
}

const GRID_GAP = 4;
const GRID_COLS = 3;
const MAX_MEDIA = 9;

const formatCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

export default function OfficialInfo(p: Props) {
  const { t } = useTranslation();
  const tileSize = (Dimensions.get('window').width - 32 - 32 - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
  const followersLabel = t('community.infoFollowers', { count: p.followersCount, defaultValue: `${formatCount(p.followersCount)} followers` });
  const wardText = p.ward ? t('community.infoWard', { ward: p.ward, defaultValue: `Ward ${p.ward}` }) : '';

  return (
    <View style={s.screen}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={p.onBack} style={s.backBtn} activeOpacity={0.7} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color="#0F172A" />
        </TouchableOpacity>
        <Text style={s.topTitle}>{t('community.officialInfo', { defaultValue: 'Official info' })}</Text>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Photo, name and followers */}
        <View style={s.hero}>
          <TouchableOpacity activeOpacity={p.photo ? 0.85 : 1} disabled={!p.photo} onPress={() => p.photo && p.onOpenImage(p.photo)}>
            <ProfileAvatar
              uri={p.photo || undefined}
              size={104}
              name={p.name}
              style={{ backgroundColor: p.avatarBg }}
              fallback={<Text style={[s.heroInitials, { color: p.avatarFg }]}>{p.initials}</Text>}
            />
          </TouchableOpacity>
          <View style={s.nameRow}>
            <Text style={s.name} numberOfLines={2}>{p.name}</Text>
            {p.verified && <VerifiedBadge size={20} style={{ marginLeft: 6 }} />}
          </View>
          {!!(p.designation || wardText) && (
            <Text style={s.meta}>{[p.designation, wardText].filter(Boolean).join(' · ')}</Text>
          )}
          <Text style={s.community}>{followersLabel}</Text>

          {!p.isMine && (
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
        {!!p.bio?.trim() && (
          <View style={s.card}>
            <Text style={s.cardLabel}>{t('community.infoAbout', { defaultValue: 'About' })}</Text>
            <Text style={s.about}>{p.bio.trim()}</Text>
          </View>
        )}

        {/* Details */}
        <View style={s.card}>
          {!!p.designation && <Row icon="briefcase-outline" text={p.designation} />}
          {!!wardText && <Row icon="location-outline" text={wardText} />}
          {p.isMine ? (
            <Row icon="checkmark-circle-outline" text={t('community.infoOfficialMine', { defaultValue: 'This is your page. You can post updates here.' })} color="#067A52" />
          ) : (
            <Row
              icon={p.isFollowing ? 'notifications-outline' : 'lock-closed-outline'}
              text={p.isFollowing
                ? t('community.infoOfficialFollowing', { defaultValue: 'You will see their updates and Status on your Home screen' })
                : t('community.infoOfficialFollow', { defaultValue: 'Follow to see their updates and Status' })}
            />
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

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

function Row({ icon, text, color = '#334155' }: { icon: keyof typeof Ionicons.glyphMap; text: string; color?: string }) {
  return (
    <View style={s.infoRow}>
      <Ionicons name={icon} size={19} color={color === '#334155' ? '#64748B' : color} />
      <Text style={[s.infoText, { color }]}>{text}</Text>
    </View>
  );
}
