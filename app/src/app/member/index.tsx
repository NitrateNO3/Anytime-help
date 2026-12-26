import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar as RNStatusBar, BackHandler, Platform, RefreshControl, Image, FlatList, Dimensions, useWindowDimensions, Linking, Modal, Animated } from 'react-native';
import ZoomableImage from '../../components/ZoomableImage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import axios from 'axios';
import { io } from 'socket.io-client';
import { socketAuth } from '../../utils/socketAuth';

import Toast from 'react-native-toast-message';
import { walkthroughable, CopilotStep, useCopilot } from 'react-native-copilot';
import {
  PartnerPromoCard, WhyResidentsLove, SponsoredAds, LocalBusinesses, HomeFooter, type PartnerPromo, type HomePerks, type SponsoredAd,
} from '../../components/home/ResidentHomeExtras';
import HomeHeader, { CompactHomeHeader } from '../../components/home/HomeHeader';
import { onUpdateReceived } from '../../services/pushNotifications';
import useImageRatio from '../../utils/useImageRatio';
import { loadHomeSnapshot, saveHomeSnapshot } from '../../utils/homeCache';

import { useTabBarSpace } from '../../components/GlassTabBar';
// Scroll offset after which the compact white header replaces the blue one
const COMPACT_AT = 260;
const NOTICE_FALLBACK_IMAGE = 'https://anytimehelp-media.s3.ap-southeast-2.amazonaws.com/announcements/1794924123387_nmj7fw1ztnpinocv97rd.jpg';

// Featured updates: cards peek so the next one is visible
const FEATURED_GAP = 12;

const API_URL = 'https://api.anytimehelp.co.in/api';

const WalkthroughableView = walkthroughable(View);

export default function MemberHome() {
  // Four labels share a row: smaller text on narrow phones, so long words don't touch
  const labelSize = { fontSize: Math.min(12.5, useWindowDimensions().width / 34) };
  // Room under the content for the floating tab bar (follows the phone's navigation bar)
  const tabBarSpace = useTabBarSpace();
  const { start } = useCopilot();
  const router = useRouter();
  const { t } = useTranslation();
  const [user, setUser] = useState<any>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  // Unread updates (fee reminders + replies on my complaints): the dot on the bell
  const [reminderUnread, setReminderUnread] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [compactVisible, setCompactVisible] = useState(false);
  const compactRef = useRef(false);

  // Member Banners State
  const [banners, setBanners] = useState<any[]>([]);
  // True once the banner list is known (saved copy or server answer)
  const [bannersReady, setBannersReady] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);
  const bannerFlatListRef = useRef<FlatList>(null);
  const [bannerCardWidth, setBannerCardWidth] = useState(Dimensions.get('window').width - 32);
  const bannerIndexRef = useRef(0);

  // Bottom Banners Slider State
  const [bottomBanners, setBottomBanners] = useState<any[]>([]);
  const [bottomBannerIndex, setBottomBannerIndex] = useState(0);
  const bottomBannerFlatListRef = useRef<FlatList>(null);
  const bottomBannerIndexRef = useRef(0);
  const [bottomBannerCardWidth, setBottomBannerCardWidth] = useState(Dimensions.get('window').width - 32);
  // One banner fills the row; several peek (~85% wide)
  const featuredCardWidth = bottomBanners.length > 1 ? Math.round(bottomBannerCardWidth * 0.86) : bottomBannerCardWidth;

  // Fullscreen Banner Image Preview Modal State
  const [previewImage, setPreviewImage] = useState<{ url: string; title?: string; link?: string } | null>(null);

  // Complaint stats & Latest announcement state
  const [stats, setStats] = useState({ pending: 0, inProgress: 0, resolved: 0 });
  // Complaints overview range: 'all' (cached in the home snapshot) or last 30 days
  const [statsRange, setStatsRange] = useState<'30' | 'all'>('all');
  const statsRangeRef = useRef<'30' | 'all'>('all');
  const [stats30, setStats30] = useState<{ pending: number; inProgress: number; resolved: number } | null>(null);
  const [latestAnnouncement, setLatestAnnouncement] = useState<any>(null);

  // Until the first data arrives (from the phone cache or the server) the
  // numbers show a dash and the notice area a placeholder, instead of "0" and
  // "No updates" that then jump to the real data.
  const [statsLoaded, setStatsLoaded] = useState(false);
  const [noticeLoaded, setNoticeLoaded] = useState(false);
  // Which parts the server has answered; cached data never overwrites those
  const fetchedRef = useRef({ stats: false, banners: false, bottomBanners: false, announcement: false });

  useEffect(() => {
    loadHomeSnapshot('member').then((snap) => {
      if (!snap) return;
      const f = fetchedRef.current;
      if (snap.stats && !f.stats) { setStats(snap.stats); setStatsLoaded(true); }
      if (Array.isArray(snap.banners) && !f.banners) { setBanners(snap.banners); setBannersReady(true); }
      if (Array.isArray(snap.bottomBanners) && !f.bottomBanners) setBottomBanners(snap.bottomBanners);
      if (!f.announcement && 'latestAnnouncement' in snap) setLatestAnnouncement(snap.latestAnnouncement ?? null);
      if (Array.isArray(snap.bottomBanners) && 'latestAnnouncement' in snap) setNoticeLoaded(true);
    });
  }, []);

  // Keep the cache in step once the server has answered every part
  useEffect(() => {
    const f = fetchedRef.current;
    if (!(f.stats && f.banners && f.bottomBanners && f.announcement)) return;
    saveHomeSnapshot('member', { stats, banners, bottomBanners, latestAnnouncement });
  }, [stats, banners, bottomBanners, latestAnnouncement]);

  const fetchBanners = async () => {
    try {
      const res = await axios.get(`${API_URL}/staff-banners?target=Member`);
      if (Array.isArray(res.data)) {
        fetchedRef.current.banners = true;
        setBanners(res.data);
      }
    } catch (e) {
      console.log('Error fetching member banners:', e);
    } finally {
      setBannersReady(true);
    }
  };

  const fetchBottomBanners = async () => {
    try {
      const res = await axios.get(`${API_URL}/bottom-banners?target=Member`);
      if (Array.isArray(res.data)) {
        fetchedRef.current.bottomBanners = true;
        setBottomBanners(res.data);
      }
    } catch (e) {
      console.log('Error fetching member bottom banners:', e);
    }
  };

  // Partner promo cards, same in every area (Super Admin: Partner Promo)
  const [partnerPromos, setPartnerPromos] = useState<PartnerPromo[] | null>(null);
  const fetchPartnerPromos = async () => {
    try {
      const res = await axios.get(`${API_URL}/partner-promos`);
      setPartnerPromos(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.log('Error fetching partner promos:', e);
      setPartnerPromos(prev => prev ?? []);
    }
  };

  // "Why residents love" section, same in every area (Super Admin: Why Residents Love)
  const [homePerks, setHomePerks] = useState<HomePerks | null>(null);
  const fetchHomePerks = async () => {
    try {
      const res = await axios.get(`${API_URL}/home-perks`);
      setHomePerks(res.data || null);
    } catch (e) {
      console.log('Error fetching home perks:', e);
      // Backend not reachable or not updated yet: keep the original cards
      setHomePerks(prev => prev ?? {
        enabled: true,
        title: 'Why residents love Anytime Help',
        perks: [
          { big: '15% off', sub: 'Lab tests, scans and health check-ups', icon: 'flask-outline', theme: 'green' },
          { big: 'Priority', sub: 'OPD slots kept for residents', icon: 'time-outline', theme: 'yellow' },
          { big: '40+ offers', sub: 'From verified shops near your society', icon: 'pricetag-outline', theme: 'pink' },
        ],
      });
    }
  };

  // Sponsored ads, same in every area (Super Admin: Sponsored Ads)
  const [sponsoredAds, setSponsoredAds] = useState<SponsoredAd[] | null>(null);
  const [sponsoredConfigured, setSponsoredConfigured] = useState(false);
  const fetchSponsoredAds = async () => {
    try {
      const res = await axios.get(`${API_URL}/sponsored-ads`);
      setSponsoredConfigured(!!res.data?.configured);
      setSponsoredAds(Array.isArray(res.data?.ads) ? res.data.ads : []);
    } catch (e) {
      console.log('Error fetching sponsored ads:', e);
      setSponsoredAds(prev => prev ?? []);
    }
  };

  const fetchStats30 = async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (!token) return;
      const res = await axios.get(`${API_URL}/complaints?page=1&limit=1&overall_stats=true&days=30`, {
        headers: { 'x-auth-token': token }
      });
      if (res.data?.stats) {
        setStats30({
          pending: Number(res.data.stats.pending) || 0,
          inProgress: Number(res.data.stats.inProgress) || 0,
          resolved: Number(res.data.stats.resolved) || 0,
        });
      }
    } catch (e) {
      console.log('Error fetching member 30-day stats:', e);
    }
  };

  const selectStatsRange = (range: '30' | 'all') => {
    statsRangeRef.current = range;
    setStatsRange(range);
    if (range === '30') fetchStats30();
  };

  const fetchStats = async () => {
    if (statsRangeRef.current === '30') fetchStats30();
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (token) {
        const url = `${API_URL}/complaints?page=1&limit=5&overall_stats=true`;
        
        const res = await axios.get(url, {
          headers: { 'x-auth-token': token }
        });

        if (res.data?.stats) {
          fetchedRef.current.stats = true;
          setStats({
            pending: Number(res.data.stats.pending) || 0,
            inProgress: Number(res.data.stats.inProgress) || 0,
            resolved: Number(res.data.stats.resolved) || 0,
          });
        } else if (Array.isArray(res.data)) {
          fetchedRef.current.stats = true;
          setStats({
            pending: res.data.filter((c: any) => c.status === 'PENDING').length,
            inProgress: res.data.filter((c: any) => c.status === 'IN_PROGRESS').length,
            resolved: res.data.filter((c: any) => c.status === 'RESOLVED' || c.status === 'DONE').length,
          });
        }
      }
    } catch (e) {
      console.log('Error fetching member stats:', e);
    }
  };

  const fetchReminderUnread = async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (!token) return;
      const res = await axios.get(`${API_URL}/updates/unread-count`, {
        headers: { 'x-auth-token': token }
      });
      setReminderUnread(Number(res.data?.unread) || 0);
    } catch (e) {
      console.log('Error fetching updates count:', e);
    }
  };

  // A reminder or complaint reply arriving while the app is open bumps the bell right away
  useEffect(() => onUpdateReceived(() => { fetchReminderUnread(); }), []);

  const fetchAnnouncementsData = async () => {
    try {
      const token = await SecureStore.getItemAsync('userToken');
      if (token) {
        const res = await axios.get(`${API_URL}/announcements`, {
          headers: { 'x-auth-token': token }
        });
        const announcements = res.data || [];
        if (announcements.length > 0) {
          fetchedRef.current.announcement = true;
          setLatestAnnouncement(announcements[0]);
        } else {
          fetchedRef.current.announcement = true;
          setLatestAnnouncement(null);
        }
        const lastCountStr = await SecureStore.getItemAsync('last_announcements_count');
        const lastCount = lastCountStr ? parseInt(lastCountStr, 10) : 0;
        if (announcements.length > lastCount) {
          setUnreadCount(announcements.length - lastCount);
        } else {
          setUnreadCount(0);
        }
      }
    } catch (e) {
      console.log('Error fetching announcements:', e);
    }
  };

  // Bottom Banner auto-advance slider timer
  useEffect(() => {
    if (bottomBanners.length > 1) {
      const currentBanner = bottomBanners[bottomBannerIndex];
      const durationSec = Number(currentBanner?.duration) > 0 ? Number(currentBanner.duration) : 4;
      const durationMs = durationSec * 1000;

      const timer = setTimeout(() => {
        const nextIndex = bottomBannerIndex >= bottomBanners.length - 1 ? 0 : bottomBannerIndex + 1;
        bottomBannerIndexRef.current = nextIndex;
        setBottomBannerIndex(nextIndex);
        if (bottomBannerCardWidth > 0 && bottomBannerFlatListRef.current) {
          bottomBannerFlatListRef.current.scrollToOffset({
            offset: nextIndex * (featuredCardWidth + FEATURED_GAP),
            animated: true,
          });
        }
      }, durationMs);

      return () => clearTimeout(timer);
    }
  }, [bottomBanners, bottomBannerIndex, bottomBannerCardWidth]);

  const handleBottomBannerPress = (banner: any) => {
    if (!banner) return;
    if (banner.link) {
      const link = String(banner.link).trim();
      if (link.startsWith('http://') || link.startsWith('https://')) {
        Linking.openURL(link).catch((err) => console.log('Failed to open banner url:', err));
        return;
      } else if (link.startsWith('/')) {
        router.push(link as any);
        return;
      }
    }
    router.push('/member-announcements' as any);
  };

  const { startTour } = useLocalSearchParams();
  const [lastStartTour, setLastStartTour] = useState<string | null>(null);

  useEffect(() => {
    if (startTour && startTour !== lastStartTour) {
      if (start) {
        setLastStartTour(startTour as string);
        setTimeout(() => {
          try {
            start();
            SecureStore.setItemAsync('hasViewedMemberTour', 'true');
          } catch (e) {
            console.log('Copilot start error:', e);
          }
        }, 1000);
      }
    }
  }, [startTour, start, lastStartTour]);

  useFocusEffect(
    useCallback(() => {
      SecureStore.getItemAsync('userData').then((data) => {
        if (data) setUser(JSON.parse(data));
      });

      SecureStore.getItemAsync('userToken').then((token) => {
        if (token) {
          axios.get(`${API_URL}/users/me`, { headers: { 'x-auth-token': token } })
            .then((res) => {
              if (res.data) {
                setUser(res.data);
                SecureStore.setItemAsync('userData', JSON.stringify(res.data));
              }
            })
            .catch(() => {});
        }
      });

      if (!startTour) {
        SecureStore.getItemAsync('hasViewedMemberTour').then((data) => {
          if (!data && start) {
            setTimeout(() => {
              try {
                start();
                SecureStore.setItemAsync('hasViewedMemberTour', 'true');
              } catch (e) {
                console.log('Copilot start error:', e);
              }
            }, 1000);
          }
        });
      }

      // The notice area picks "Featured updates" or "Latest notice" only once both have answered
      Promise.all([fetchAnnouncementsData(), fetchBottomBanners()]).finally(() => setNoticeLoaded(true));
      fetchBanners();
      fetchReminderUnread();
      fetchPartnerPromos();
      fetchHomePerks();
      fetchSponsoredAds();
      fetchStats().finally(() => setStatsLoaded(true));

      const socket = io(API_URL.replace('/api', ''), { ...socketAuth, transports: ['websocket', 'polling'] });
      socket.on('announcement_changed', () => {
        fetchAnnouncementsData();
      });
      socket.on('complaint_changed', () => {
        fetchStats();
      });
      socket.on('member_banner_changed', () => {
        fetchBanners();
      });
      socket.on('banner_changed', () => {
        fetchBanners();
      });
      socket.on('bottom_banners_changed', () => {
        fetchBottomBanners();
      });
      socket.on('partner_promos_changed', () => {
        fetchPartnerPromos();
      });
      socket.on('home_perks_changed', () => {
        fetchHomePerks();
      });
      socket.on('sponsored_ads_changed', () => {
        fetchSponsoredAds();
      });
      socket.on('user_updated', async (data: any) => {
        const stored = await SecureStore.getItemAsync('userData');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed._id === data.userId || parsed.id === data.userId) {
            try {
              const token = await SecureStore.getItemAsync('userToken');
              if (token) {
                const res = await axios.get(`${API_URL}/users/me`, {
                  headers: { 'x-auth-token': token }
                });
                if (res.data) {
                  const updatedUser = { ...parsed, ...res.data };
                  await SecureStore.setItemAsync('userData', JSON.stringify(updatedUser));
                  setUser(updatedUser);
                }
              }
            } catch (err) {
              console.log('Failed to fetch fresh user data via socket:', err);
              const fallbackUser = { ...parsed, permissions: data.permissions, name: data.name, designation: data.designation };
              await SecureStore.setItemAsync('userData', JSON.stringify(fallbackUser));
              setUser(fallbackUser);
            }
          }
        }
      });

      let lastBackPress = 0;
      const onBackPress = () => {
        const now = Date.now();
        if (now - lastBackPress < 2000) {
          BackHandler.exitApp();
          return true;
        }
        lastBackPress = now;
        Toast.show({
          type: 'info',
          text1: t('common.pressBackAgain', { defaultValue: 'Press back again to exit' }),
          visibilityTime: 2000,
          position: 'bottom',
        });
        return true;
      };
      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      
      return () => {
        subscription.remove();
        socket.disconnect();
      };
    }, [start, startTour])
  );

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    await Promise.all([
      fetchBanners(),
      fetchBottomBanners(),
      fetchPartnerPromos(),
      fetchHomePerks(),
      fetchSponsoredAds(),
      fetchAnnouncementsData(),
      fetchReminderUnread(),
      fetchStats()
    ]);
    setRefreshing(false);
  }, []);

  const formatAnnouncementDate = (dateStr: any) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      const now = new Date();
      const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays === 0) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 7) return `${diffDays}d ago`;
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    } catch {
      return '';
    }
  };

  // Poster banners are sized to their real shape so they are never cut
  const featuredRatio = useImageRatio(bottomBanners[0]?.url);
  // Notice posters are often tall: allow down to 0.6 so they are shown whole
  const noticeRatio = useImageRatio(latestAnnouncement?.image || NOTICE_FALLBACK_IMAGE, 16 / 9, 0.6);

  const shownStats = statsRange === '30' ? stats30 : (statsLoaded ? stats : null);

  return (
    <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
      <StatusBar style={compactVisible ? 'dark' : 'light'} />

      {/* White bar that takes over once the blue header scrolls away */}
      <CompactHomeHeader
        user={user}
        opacity={scrollY.interpolate({ inputRange: [COMPACT_AT - 60, COMPACT_AT], outputRange: [0, 1], extrapolate: 'clamp' })}
        visible={compactVisible}
        onAvatar={() => router.navigate('/member/settings')}
        onSearch={() => router.push('/member-search' as any)}
      />

      {/* Main Content Body */}
      <Animated.ScrollView
        style={styles.bodyScroll}
        contentContainerStyle={styles.scrollContentContainer}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (e: any) => {
            const show = e.nativeEvent.contentOffset.y > COMPACT_AT - 30;
            if (show !== compactRef.current) { compactRef.current = show; setCompactVisible(show); }
          },
        })}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#1D4ED8']} />
        }
      >
        {/* Teal header: brand, bell, avatar, search, banner slider */}
        <View style={styles.heroBleed}>
          <HomeHeader
            user={user}
            portalLabel="MEMBER PORTAL"
            offerFor="members"
            unreadCount={reminderUnread}
            banners={banners}
            bannersReady={bannersReady}
            onBell={() => router.push('/updates' as any)}
            onAvatar={() => router.navigate('/member/settings')}
            onSearch={() => router.push('/member-search' as any)}
            onBannerPress={(b) => setPreviewImage({ url: b.url, title: b.title, link: b.link })}
          />
        </View>

        {/* Profile incomplete warning */}
        {(!user?.address || user?.address.trim() === '') && (
          <TouchableOpacity 
            style={styles.incompleteProfileBanner}
            onPress={() => router.push('/member/edit-profile' as any)}
            activeOpacity={0.8}
          >
            <View style={styles.warningIconCircle}>
              <Ionicons name="warning" size={20} color="#EF4444" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.warningTitle}>Complete Your Profile</Text>
              <Text style={styles.warningSub}>Your address is missing. Tap here to add it.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#EF4444" />
          </TouchableOpacity>
        )}

        {/* 6 Circular Quick Actions (2 Rows of 3) */}
        <View style={styles.quickActionsContainer}>
          <View style={styles.sixGridWrapper}>
            {/* 1: Raise Complaint */}
            <View style={styles.gridItemColumn}>
              <CopilotStep text="यहाँ से किसी भी निवासी (resident) के लिए एक नई शिकायत दर्ज करें।" order={1} name="raise_complaint">
                <WalkthroughableView>
                  <TouchableOpacity 
                    style={styles.actionTouchable}
                    onPress={() => router.push('/member-raise' as any)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.circleIcon, { backgroundColor: '#DBEAFE', borderColor: '#BFDBFE' }]}>
                      <Ionicons name="add-circle-outline" size={28} color="#2563EB" />
                    </View>
                    <Text style={[styles.actionLabel, labelSize]} numberOfLines={2}>
                      {t('member.raiseComplaint', { defaultValue: 'Raise Issue' })}
                    </Text>
                  </TouchableOpacity>
                </WalkthroughableView>
              </CopilotStep>
            </View>

            {/* 2: All / My Complaints */}
            <View style={styles.gridItemColumn}>
              <CopilotStep text="शिकायतें देखें" order={2} name="all_complaints">
                <WalkthroughableView>
                  <TouchableOpacity 
                    style={styles.actionTouchable}
                    onPress={() => router.push('/member-complaints' as any)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.circleIcon, { backgroundColor: '#D1FAE5', borderColor: '#A7F3D0' }]}>
                      <Ionicons name="document-text-outline" size={26} color="#059669" />
                    </View>
                    <Text style={[styles.actionLabel, labelSize]} numberOfLines={2}>
                      {user?.permissions?.includes('All Complaints') 
                        ? t('member.allComplaints', { defaultValue: 'Complaints' }) 
                        : t('resident.myComplaints', 'My Complaints')}
                    </Text>
                  </TouchableOpacity>
                </WalkthroughableView>
              </CopilotStep>
            </View>

            {/* 3: Announcements */}
            <View style={styles.gridItemColumn}>
              <CopilotStep text="यहाँ से नई सूचनाएँ पोस्ट करें या ज़रूरी घोषणाएँ देखें।" order={3} name="announcements">
                <WalkthroughableView>
                  <TouchableOpacity 
                    style={styles.actionTouchable}
                    onPress={() => router.push('/member-announcements' as any)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.circleIcon, { backgroundColor: '#EDE9FE', borderColor: '#DDD6FE' }]}>
                      <Ionicons name="notifications-outline" size={26} color="#7C3AED" />
                      {unreadCount > 0 && (
                        <View style={styles.badgeContainer}>
                          <Text style={styles.badgeText}>{unreadCount}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.actionLabel, labelSize]} numberOfLines={2}>
                      {t('resident.announcements', 'Notices')}
                    </Text>
                  </TouchableOpacity>
                </WalkthroughableView>
              </CopilotStep>
            </View>

            {/* 4: Residents List (only if admin granted 'Resident' permission) */}
            {user?.permissions?.some((p: string) => ['Resident', 'Residents', 'Residents List'].includes(p)) && (
            <View style={styles.gridItemColumn}>
              <CopilotStep text="सभी निवासियों की सूची देखें।" order={5} name="residents_list">
                <WalkthroughableView>
                  <TouchableOpacity 
                    style={styles.actionTouchable}
                    onPress={() => router.push('/member-residents' as any)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.circleIcon, { backgroundColor: '#FCE7F3', borderColor: '#FBCFE8' }]}>
                      <Ionicons name="people-outline" size={26} color="#DB2777" />
                    </View>
                    <Text style={[styles.actionLabel, labelSize]} numberOfLines={2}>
                      {t('member.residents', { defaultValue: 'Residents' })}
                    </Text>
                  </TouchableOpacity>
                </WalkthroughableView>
              </CopilotStep>
            </View>
            )}

            {/* 5: Directory */}
            <View style={styles.gridItemColumn}>
              <CopilotStep text="RWA कमेटी और मैनेजमेंट डायरेक्टरी देखने व संपर्क करने के लिए यहाँ टैप करें।" order={4} name="directory">
                <WalkthroughableView>
                  <TouchableOpacity 
                    style={styles.actionTouchable}
                    onPress={() => router.push('/member-directory' as any)}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.circleIcon, { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }]}>
                      <Ionicons name="call-outline" size={26} color="#D97706" />
                    </View>
                    <Text style={[styles.actionLabel, labelSize]} numberOfLines={2}>
                      {t('resident.directory', 'Directory')}
                    </Text>
                  </TouchableOpacity>
                </WalkthroughableView>
              </CopilotStep>
            </View>
          </View>
        </View>

        {/* Status Tracker: Pending | Progress | Done */}
        <View style={styles.trackerContainer}>
          <View style={styles.trackerHeader}>
            <View style={[styles.trackerTitleGroup, { flex: 1, marginRight: 8 }]}>
              <Text style={styles.trackerTitle}>Complaints overview</Text>
              {!!user?.phase && <Text style={styles.trackerArea} numberOfLines={1}>{user.phase}</Text>}
            </View>
            <View style={styles.rangeSwitch}>
              <TouchableOpacity
                style={[styles.rangeBtn, statsRange === '30' && styles.rangeBtnOn]}
                activeOpacity={0.7}
                onPress={() => selectStatsRange('30')}
              >
                <Text style={[styles.rangeText, statsRange === '30' && styles.rangeTextOn]}>30 days</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.rangeBtn, statsRange === 'all' && styles.rangeBtnOn]}
                activeOpacity={0.7}
                onPress={() => selectStatsRange('all')}
              >
                <Text style={[styles.rangeText, statsRange === 'all' && styles.rangeTextOn]}>All time</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.trackerStatsRow}>
            <View style={styles.statCol}>
              <Text style={[styles.statNumber, { color: '#0F172A' }]}>
                {shownStats ? (shownStats.pending + shownStats.inProgress + shownStats.resolved).toLocaleString('en-IN') : '–'}
              </Text>
              <Text style={styles.statLabel}>Registered</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCol}>
              <Text style={[styles.statNumber, { color: '#15803D' }]}>{shownStats ? shownStats.resolved.toLocaleString('en-IN') : '–'}</Text>
              <Text style={styles.statLabel}>Resolved</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCol}>
              <Text style={[styles.statNumber, { color: '#A16207' }]}>
                {shownStats ? (shownStats.pending + shownStats.inProgress).toLocaleString('en-IN') : '–'}
              </Text>
              <Text style={styles.statLabel}>Pending</Text>
            </View>
          </View>
        </View>

        {/* Dynamic Bottom Banner Slider Section */}
        <View style={styles.announcementSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>
              {bottomBanners.length > 0 ? 'Featured updates' : 'Latest notice'}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/member-announcements' as any)}
              style={styles.trackerSeeAllBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.trackerSeeAllText}>Announcements</Text>
            </TouchableOpacity>
          </View>

          {bottomBanners.length > 0 ? (
            bottomBanners.length === 1 ? (
              <TouchableOpacity 
                style={styles.announcementCard}
                onPress={() => setPreviewImage({ url: bottomBanners[0].url, title: bottomBanners[0].title, link: bottomBanners[0].link })}
                activeOpacity={0.88}
              >
                <View style={[styles.noticeBannerContainer, { height: Math.round(bottomBannerCardWidth / featuredRatio) }]}>
                  <ExpoImage
                    source={{ uri: bottomBanners[0].url }}
                    style={styles.noticeBannerImage}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    transition={200}
                  />
                  <LinearGradient
                    colors={['transparent', 'rgba(15, 23, 42, 0.65)']}
                    style={styles.noticeBannerGradient}
                  />
                  {bottomBanners[0].title ? (
                    <View style={styles.bottomBannerCaptionOverlay}>
                      <Text style={styles.bottomBannerCaptionText} numberOfLines={1}>
                        {bottomBanners[0].title}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.noticeTagOverlay}>
                    <Ionicons name="sparkles" size={11} color="#FFFFFF" style={{ marginRight: 3 }} />
                    <Text style={styles.noticeTagOverlayText}>Featured</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ) : (
              <View
                onLayout={(e) => {
                  const w = e.nativeEvent.layout.width;
                  if (w > 0) setBottomBannerCardWidth(w);
                }}
              >
                <FlatList
                  ref={bottomBannerFlatListRef}
                  data={bottomBanners}
                  horizontal
                  // Peeking cards: snap one card (+gap) at a time
                  snapToInterval={featuredCardWidth + FEATURED_GAP}
                  decelerationRate="fast"
                  showsHorizontalScrollIndicator={false}
                  style={{ overflow: 'visible' }}
                  ItemSeparatorComponent={() => <View style={{ width: FEATURED_GAP }} />}
                  keyExtractor={(item, index) => item._id || `bottom-banner-${index}`}
                  getItemLayout={(_, index) => ({
                    length: featuredCardWidth + FEATURED_GAP,
                    offset: (featuredCardWidth + FEATURED_GAP) * index,
                    index,
                  })}
                  onMomentumScrollEnd={(e: any) => {
                    if (featuredCardWidth > 0) {
                      const idx = Math.round(e.nativeEvent.contentOffset.x / (featuredCardWidth + FEATURED_GAP));
                      const safeIdx = Math.max(0, Math.min(idx, bottomBanners.length - 1));
                      bottomBannerIndexRef.current = safeIdx;
                      setBottomBannerIndex(safeIdx);
                    }
                  }}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      activeOpacity={0.9}
                      onPress={() => setPreviewImage({ url: item.url, title: item.title, link: item.link })}
                      style={[styles.featuredCard, { width: featuredCardWidth, height: Math.round(featuredCardWidth / featuredRatio) }]}
                    >
                      <ExpoImage
                        source={{ uri: item.url }}
                        style={styles.noticeBannerImage}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        transition={200}
                      />
                      <LinearGradient
                        colors={['transparent', 'rgba(15, 23, 42, 0.65)']}
                        style={styles.noticeBannerGradient}
                      />
                      {item.title ? (
                        <View style={styles.bottomBannerCaptionOverlay}>
                          <Text style={styles.bottomBannerCaptionText} numberOfLines={1}>
                            {item.title}
                          </Text>
                        </View>
                      ) : null}
                      <View style={styles.noticeTagOverlay}>
                        <Ionicons name="sparkles" size={11} color="#FFFFFF" style={{ marginRight: 3 }} />
                        <Text style={styles.noticeTagOverlayText}>Featured</Text>
                      </View>
                    </TouchableOpacity>
                  )}
                />
              </View>
            )
          ) : !noticeLoaded ? (
            <View style={[styles.emptyAnnouncementCard, { minHeight: 180, backgroundColor: '#F1F5F9', borderStyle: 'solid' }]} />
          ) : latestAnnouncement ? (
            <TouchableOpacity 
              style={styles.announcementCard}
              onPress={() => setPreviewImage({ 
                url: latestAnnouncement.image || NOTICE_FALLBACK_IMAGE, 
                title: latestAnnouncement.title,
                link: '/member-announcements'
              })}
              activeOpacity={0.88}
            >
              <View style={[styles.noticeBannerContainer, { height: Math.round(bottomBannerCardWidth / noticeRatio) }]}>
                <ExpoImage
                  source={{ uri: latestAnnouncement.image || NOTICE_FALLBACK_IMAGE }}
                  style={styles.noticeBannerImage}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  transition={200}
                />
                {/* No dark overlay or tag on the poster: they hid its text. The
                    section title above already says it is the latest notice. */}
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.emptyAnnouncementCard}>
              <Ionicons name="checkmark-circle-outline" size={28} color="#94A3B8" />
              <Text style={styles.emptyAnnouncementText}>No active updates</Text>
              <Text style={styles.emptyAnnouncementSub}>You can broadcast new announcements anytime.</Text>
            </View>
          )}
        </View>

        {/* New sections: static UI until their backend is ready */}
        <PartnerPromoCard promos={partnerPromos} />
        <WhyResidentsLove data={homePerks} />
        <SponsoredAds ads={sponsoredAds} configured={sponsoredConfigured} />
        <LocalBusinesses areaId={user?.area_id || user?.area?._id || user?.area} />
        <HomeFooter />

        {/* Room for the floating tab bar */}
        <View style={{ height: tabBarSpace }} />
      </Animated.ScrollView>

      {/* Fullscreen Banner Image Preview Modal */}
      <Modal
        visible={!!previewImage}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
        statusBarTranslucent={true}
      >
        <View style={styles.imageModalBackdrop}>
          <SafeAreaView style={styles.imageModalSafeArea}>
            {/* Top Bar with Title and Close Button */}
            <View style={styles.imageModalHeader}>
              <View style={{ flex: 1, marginRight: 12 }}>
                {previewImage?.title ? (
                  <Text style={styles.imageModalTitle} numberOfLines={1}>
                    {previewImage.title}
                  </Text>
                ) : (
                  <Text style={styles.imageModalTitle}>Image Preview</Text>
                )}
              </View>
              <TouchableOpacity
                style={styles.imageModalCloseBtn}
                onPress={() => setPreviewImage(null)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Main Center Image */}
            <View style={styles.imageModalImageContainer}>
              {previewImage?.url ? (
                <ZoomableImage uri={previewImage.url} style={styles.imageModalFullImage} />
              ) : null}
            </View>

            {/* Action Footer (if link exists or close) */}
            <View style={styles.imageModalFooter}>
              {previewImage?.link ? (
                <TouchableOpacity
                  style={styles.imageModalActionBtn}
                  onPress={() => {
                    const link = previewImage.link?.trim();
                    setPreviewImage(null);
                    if (link) {
                      if (link.startsWith('http://') || link.startsWith('https://')) {
                        Linking.openURL(link).catch((e) => console.log('Err opening link:', e));
                      } else if (link.startsWith('/')) {
                        router.push(link as any);
                      }
                    }
                  }}
                  activeOpacity={0.85}
                >
                  <Ionicons name="open-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.imageModalActionText}>Visit Link</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.imageModalDismissBtn}
                  onPress={() => setPreviewImage(null)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.imageModalDismissText}>Close</Text>
                </TouchableOpacity>
              )}
            </View>
          </SafeAreaView>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { 
    flex: 1, 
    backgroundColor: '#FFFFFF'
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ? RNStatusBar.currentHeight + 8 : 30) : 48,
    paddingBottom: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerLogo: {
    width: 38,
    height: 38,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
  },
  searchPlaceholder: {
    flex: 1,
    color: '#64748B',
    fontSize: 14,
  },
  avatarInitials: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  greetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  trackerArea: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
    marginLeft: 6,
    flexShrink: 1,
  },
  rangeSwitch: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 3,
  },
  rangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  rangeBtnOn: {
    backgroundColor: '#FFFFFF',
    elevation: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  rangeTextOn: {
    color: '#0F172A',
  },
  statCol: {
    flex: 1,
    paddingLeft: 4,
  },
  statDivider: {
    width: 1,
    alignSelf: 'stretch',
    backgroundColor: '#E2E8F0',
    marginHorizontal: 10,
  },
  featuredCard: {
    height: 150,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  headerWrapper: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    elevation: 6,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
  },
  headerGradient: {
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ? RNStatusBar.currentHeight + 10 : 32) : 44,
    paddingBottom: 20,
    paddingHorizontal: 20,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandLogoCircle: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    backgroundColor: 'transparent',
  },
  brandTextGroup: {
    justifyContent: 'center',
  },
  brandName: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.1,
  },
  portalPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    marginTop: 2,
  },
  portalPillText: {
    color: '#FCD34D',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  avatarContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1D4ED8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  userWelcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  greetingText: {
    fontSize: 22,
    color: '#0F172A',
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  memberIdBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  memberIdText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  designationBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
  },
  designationText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bodyScroll: {
    flex: 1,
  },
  // Hero spans the full width and touches the top edge
  heroBleed: {
    marginHorizontal: -16,
    marginTop: -16,
    marginBottom: 16,
  },
  scrollContentContainer: {
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 28,
  },
  incompleteProfileBanner: {
    backgroundColor: '#FEF2F2',
    padding: 12,
    borderRadius: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
  },
  warningIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  warningTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
  },
  warningSub: {
    fontSize: 11,
    color: '#B91C1C',
  },
  bannerSection: {
    marginBottom: 18,
  },
  bannerCardWrapper: {
    borderRadius: 16,
    overflow: 'hidden',
    height: 145,
    backgroundColor: '#0F172A',
    position: 'relative',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerTitleGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bannerTitleText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bannerDotsContainer: {
    position: 'absolute',
    bottom: 7,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
  },
  bannerDot: {
    height: 5,
    borderRadius: 2.5,
  },
  bannerDotActive: {
    width: 16,
    backgroundColor: '#F59E0B',
  },
  bannerDotInactive: {
    width: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
  },
  fallbackBanner: {
    borderRadius: 16,
    padding: 16,
    height: 135,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 2,
    shadowColor: '#1E1B4B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },
  fallbackTag: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginBottom: 6,
  },
  fallbackTagText: {
    color: '#FCD34D',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  fallbackTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
  },
  fallbackSub: {
    color: '#C7D2FE',
    fontSize: 12,
    lineHeight: 16,
  },
  fallbackIconBox: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickActionsContainer: {
    marginBottom: 18,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  sixGridWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    rowGap: 16,
    width: '100%',
  },
  gridItemColumn: {
    width: '25%',
    alignItems: 'center',
  },
  actionTouchable: {
    alignItems: 'center',
    width: '100%',
  },
  // Rounded-square pastel tile
  circleIcon: {
    width: 66,
    height: 66,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    borderWidth: 1,
    position: 'relative',
  },
  actionLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#0F172A',
    textAlign: 'center',
    lineHeight: 16,
  },
  badgeContainer: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  trackerContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    marginBottom: 26,
    borderWidth: 1,
    borderColor: '#EEF2F7',
  },
  trackerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  trackerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  trackerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#1E293B',
  },
  trackerSeeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  trackerSeeAllText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563EB',
    marginRight: 2,
  },
  trackerStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statBox: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
  },
  statIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  statNumber: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 12.5,
    fontWeight: '500',
    color: '#64748B',
  },
  announcementSection: {
    marginBottom: 26,
  },
  announcementCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
  },
  noticeBannerContainer: {
    width: '100%',
    height: 145,
    backgroundColor: '#F1F5F9',
    position: 'relative',
  },
  noticeBannerImage: {
    width: '100%',
    height: '100%',
  },
  noticeBannerGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 60,
  },
  bottomBannerCaptionOverlay: {
    position: 'absolute',
    bottom: 8,
    left: 12,
    right: 60,
  },
  bottomBannerCaptionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  noticeTagOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  noticeTagOverlayText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  announcementContentPadding: {
    padding: 14,
  },
  noticeDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  announcementCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  noticeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF5FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E9D5FF',
  },
  noticeTagText: {
    color: '#7C3AED',
    fontSize: 11,
    fontWeight: '700',
  },
  announcementDate: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '500',
  },
  announcementTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 4,
  },
  announcementSnippet: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
    marginBottom: 10,
  },
  announcementFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
  },
  readMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
    marginRight: 4,
  },
  emptyAnnouncementCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  emptyAnnouncementText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    marginTop: 8,
    marginBottom: 2,
  },
  emptyAnnouncementSub: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
  },
  /* Fullscreen Image Preview Modal Styles */
  imageModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
  },
  imageModalSafeArea: {
    flex: 1,
    justifyContent: 'space-between',
  },
  imageModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ? RNStatusBar.currentHeight + 8 : 20) : 12,
    paddingBottom: 12,
    zIndex: 10,
  },
  imageModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  imageModalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageModalImageContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  imageModalFullImage: {
    width: Dimensions.get('window').width - 24,
    height: '100%',
    maxHeight: Dimensions.get('window').height * 0.78,
  },
  imageModalFooter: {
    paddingHorizontal: 24,
    paddingBottom: Platform.OS === 'ios' ? 24 : 20,
    alignItems: 'center',
  },
  imageModalActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 24,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
  },
  imageModalActionText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  imageModalDismissBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingVertical: 10,
    paddingHorizontal: 28,
    borderRadius: 20,
  },
  imageModalDismissText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '600',
  },
});
