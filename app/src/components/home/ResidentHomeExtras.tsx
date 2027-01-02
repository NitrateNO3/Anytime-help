import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, ActivityIndicator, Image, Modal, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as SecureStore from 'expo-secure-store';
import axios from 'axios';
import Toast from 'react-native-toast-message';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CheckInCode, { type LiveCode } from '../CheckInCode';

const API_URL = 'https://api.anytimehelp.co.in/api';
const { width: SCREEN_WIDTH } = Dimensions.get('window');

const comingSoon = () =>
  Toast.show({ type: 'info', text1: 'Coming soon', text2: 'This feature will be live shortly.', position: 'bottom', visibilityTime: 2000 });

/* ------------------------------ Shared ------------------------------ */

function SectionHead({ title, right, eyebrow }: { title: string; right?: string; eyebrow?: string }) {
  return (
    <View style={s.head}>
      <View style={{ flex: 1 }}>
        {!!eyebrow && <Text style={s.eyebrow}>{eyebrow}</Text>}
        <Text style={s.headTitle}>{title}</Text>
      </View>
      {!!right && <Text style={s.headRight}>{right}</Text>}
    </View>
  );
}

/* ------------------------------ Partner promo ------------------------------ */

// Partner offer cards (e.g. a partner hospital). Universal: the Super Admin
// adds them in the admin panel (Partner Promo); the home screen fetches them.
export type PartnerPromo = {
  _id: string;
  partnerName?: string;
  title: string;
  description?: string;
  points?: string[];
  phone?: string;
  buttonText?: string;
  url?: string;
};

const callNumber = (phone: string) => {
  const tel = phone.replace(/[^\d+]/g, '');
  if (!tel) return;
  Linking.openURL(`tel:${tel}`).catch(() =>
    Toast.show({ type: 'error', text1: 'Could not start the call', text2: phone, position: 'bottom' })
  );
};

// The original Artemis card, shown while the Super Admin has added no promos
function DefaultArtemisCard() {
  return (
    <View style={s.promo}>
      <View style={s.promoRing} />
      <View style={s.promoDot} />
      <View style={s.promoBadge}>
        <View style={s.promoBadgeIcon}>
          <Ionicons name="add" size={14} color="#1D4ED8" />
        </View>
        <View>
          <Text style={s.promoBadgeSmall}>IN PARTNERSHIP WITH</Text>
          <Text style={s.promoBadgeBig}>ARTEMIS HOSPITALS</Text>
        </View>
      </View>
      <Text style={s.promoTitle}>Book hospital visits &{'\n'}save up to 25%</Text>
      <Text style={s.promoSub}>
        Exclusive rates at Artemis Hospitals, Gurugram, and other partners for residents and their families.
      </Text>
      <View style={s.promoChips}>
        {['Up to 25% off', 'Priority OPD slots', 'Family covered'].map(c => (
          <View key={c} style={s.promoChip}>
            <Ionicons name="checkmark" size={13} color="#FFFFFF" />
            <Text style={s.promoChipText}>{c}</Text>
          </View>
        ))}
      </View>
      <TouchableOpacity style={s.promoBtn} activeOpacity={0.85} onPress={comingSoon}>
        <Ionicons name="calendar-outline" size={18} color="#1D4ED8" />
        <Text style={s.promoBtnText}>Book at Artemis</Text>
      </TouchableOpacity>
    </View>
  );
}

// promos === null: still loading (render nothing so the default never flashes)
export function PartnerPromoCard({ promos }: { promos: PartnerPromo[] | null }) {
  if (promos === null) return null;
  if (promos.length === 0) return <DefaultArtemisCard />;
  return (
    <>
      {promos.map(p => (
        <View key={p._id} style={s.promo}>
          <View style={s.promoRing} />
          {!!p.url && <Image source={{ uri: p.url }} style={s.promoImage} resizeMode="cover" />}
          {!!p.partnerName && (
            <View style={s.promoBadge}>
              <View style={s.promoBadgeIcon}>
                <Ionicons name="add" size={14} color="#1D4ED8" />
              </View>
              <View style={{ flexShrink: 1 }}>
                <Text style={s.promoBadgeSmall}>IN PARTNERSHIP WITH</Text>
                <Text style={s.promoBadgeBig} numberOfLines={1}>{p.partnerName.toUpperCase()}</Text>
              </View>
            </View>
          )}
          <Text style={s.promoTitle}>{p.title}</Text>
          {!!p.description && <Text style={s.promoSub}>{p.description}</Text>}
          {!!p.points?.length && (
            <View style={s.promoChips}>
              {p.points.map(c => (
                <View key={c} style={s.promoChip}>
                  <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                  <Text style={s.promoChipText}>{c}</Text>
                </View>
              ))}
            </View>
          )}
          {!!p.phone && (
            <TouchableOpacity style={s.promoBtn} activeOpacity={0.85} onPress={() => callNumber(p.phone!)}>
              <Ionicons name="call-outline" size={18} color="#1D4ED8" />
              <Text style={s.promoBtnText}>{p.buttonText || 'Call to book'}</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </>
  );
}

/* ------------------------------ Why residents love ------------------------------ */

// Universal section edited by the Super Admin (admin: Why Residents Love).
export type HomePerks = {
  enabled?: boolean;
  title?: string;
  perks?: { big: string; sub: string; icon: string; theme: string; link?: string }[];
};

// Same keys and colours as the admin panel (admin-web/src/pages/HomePerks.tsx)
const PERK_THEMES: Record<string, { bg: string; fg: string }> = {
  green: { bg: '#ECFDF5', fg: '#047857' },
  yellow: { bg: '#FEF9C3', fg: '#A16207' },
  pink: { bg: '#FCE7F3', fg: '#BE185D' },
  blue: { bg: '#EEF2FF', fg: '#1E40AF' },
  purple: { bg: '#F3E8FF', fg: '#7E22CE' },
  orange: { bg: '#FFEDD5', fg: '#C2410C' },
  teal: { bg: '#CCFBF1', fg: '#0F766E' },
  red: { bg: '#FEE2E2', fg: '#B91C1C' },
};

const openPerkLink = (link: string) => {
  if (!link) return;
  Linking.openURL(link).catch(() =>
    Toast.show({ type: 'error', text1: 'Could not open link', position: 'bottom' })
  );
};

// data === null: still loading, render nothing
export function WhyResidentsLove({ data }: { data: HomePerks | null }) {
  if (!data || data.enabled === false) return null;
  const perks = (data.perks || []).filter(p => p.big || p.sub);
  if (perks.length === 0) return null;
  return (
    <View style={s.section}>
      <SectionHead title={data.title || 'Why residents love Anytime Help'} />
      <View style={s.perkGrid}>
        {perks.map((p, i) => {
          const c = PERK_THEMES[p.theme] || PERK_THEMES.green;
          const link = (p.link || '').trim();
          return (
            <TouchableOpacity
              key={`${i}-${p.big}`}
              style={[s.perk, { backgroundColor: c.bg }]}
              activeOpacity={link ? 0.85 : 1}
              disabled={!link}
              onPress={() => openPerkLink(link)}
            >
              <View style={s.perkTop}>
                <View style={s.perkIcon}><Ionicons name={(p.icon || 'star-outline') as any} size={18} color={c.fg} /></View>
                {!!link && <Ionicons name="arrow-forward-circle-outline" size={20} color={c.fg} />}
              </View>
              <Text style={[s.perkBig, { color: c.fg }]}>{p.big}</Text>
              <Text style={s.perkSub}>{p.sub}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/* ------------------------------ Sponsored ------------------------------ */

// Universal ads managed by the Super Admin (admin: Sponsored Ads).
export type SponsoredAd = {
  _id?: string;
  title: string;
  sub?: string;
  icon?: string;
  theme?: string;
  link?: string;
  keywords?: string[];
  url?: string;
};

// Same keys and colours as the admin panel (admin-web/src/pages/SponsoredAds.tsx)
const AD_THEMES: Record<string, { colors: readonly [string, string]; fg: string }> = {
  amber: { colors: ['#FEF3C7', '#FDE68A'], fg: '#92400E' },
  blue: { colors: ['#DBEAFE', '#BFDBFE'], fg: '#1E40AF' },
  green: { colors: ['#DCFCE7', '#BBF7D0'], fg: '#166534' },
  pink: { colors: ['#FCE7F3', '#FBCFE8'], fg: '#9D174D' },
  purple: { colors: ['#F3E8FF', '#E9D5FF'], fg: '#6B21A8' },
  teal: { colors: ['#CCFBF1', '#99F6E4'], fg: '#115E59' },
  orange: { colors: ['#FFEDD5', '#FED7AA'], fg: '#9A3412' },
  red: { colors: ['#FEE2E2', '#FECACA'], fg: '#991B1B' },
};

// Shown until the Super Admin adds ads of their own
const SAMPLE_ADS: SponsoredAd[] = [
  { title: 'Trinara Cookies & Namkeen', sub: '100% pure vegetarian · Free home delivery', icon: 'cafe-outline', theme: 'amber' },
  { title: 'Explore Europe', sub: 'Holiday packages from ₹89,999', icon: 'airplane-outline', theme: 'blue' },
  { title: 'FitZone Gym', sub: 'First month at ₹999 for residents', icon: 'barbell-outline', theme: 'green' },
];

export const openAd = (ad: SponsoredAd) => {
  if (!ad.link) return comingSoon();
  Linking.openURL(ad.link).catch(() =>
    Toast.show({ type: 'error', text1: 'Could not open link', position: 'bottom' })
  );
};

// ads === null: still loading, render nothing. configured: the Super Admin
// has added ads (even if all are hidden), so never fall back to the samples.
export function SponsoredAds({ ads, configured }: { ads: SponsoredAd[] | null; configured?: boolean }) {
  if (ads === null) return null;
  const list = configured ? ads : (ads.length > 0 ? ads : SAMPLE_ADS);
  if (list.length === 0) return null;
  return (
    <View style={s.section}>
      <Text style={[s.eyebrow, { marginBottom: 8 }]}>SPONSORED</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.hScroll}>
        {list.map((a, i) => {
          const t = AD_THEMES[a.theme || ''] || AD_THEMES.amber;
          return (
            <TouchableOpacity key={a._id || `${i}-${a.title}`} activeOpacity={0.9} onPress={() => openAd(a)}>
              {a.url ? (
                <View style={[s.ad, s.adImageWrap]}>
                  <Image source={{ uri: a.url }} style={s.adImage} resizeMode="cover" />
                  <View style={s.adTag}><Text style={s.adTagText}>AD</Text></View>
                </View>
              ) : (
                <LinearGradient colors={t.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ad}>
                  <View style={s.adTag}><Text style={s.adTagText}>AD</Text></View>
                  <Ionicons name={(a.icon || 'megaphone-outline') as any} size={42} color={t.fg} />
                  <View style={{ flex: 1, marginLeft: 14 }}>
                    <Text style={[s.adTitle, { color: t.fg }]} numberOfLines={2}>{a.title}</Text>
                    {!!a.sub && <Text style={s.adSub} numberOfLines={2}>{a.sub}</Text>}
                  </View>
                </LinearGradient>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

/* ------------------------------ Local businesses ------------------------------ */

export const CATEGORY_MAP: Record<string, { icon: string; bg: string; fg: string }> = {
  Grocery: { icon: 'basket-outline', bg: '#FEF3C7', fg: '#92400E' },
  Pharmacy: { icon: 'medical-outline', bg: '#DCFCE7', fg: '#166534' },
  Food: { icon: 'restaurant-outline', bg: '#FFE4E6', fg: '#9F1239' },
  Salon: { icon: 'cut-outline', bg: '#FCE7F3', fg: '#9D174D' },
  Services: { icon: 'construct-outline', bg: '#DBEAFE', fg: '#1E3A8A' },
  Other: { icon: 'storefront-outline', bg: '#F1F5F9', fg: '#334155' },
};

// Active shops of the person's area plus the ones shown everywhere
export async function fetchLocalBusinesses(areaId?: string): Promise<any[]> {
  let area = areaId;
  if (!area) {
    const u = JSON.parse((await SecureStore.getItemAsync('userData')) || '{}');
    area = u.area_id || u.area?._id || u.area;
  }
  const res = await axios.get(`${API_URL}/businesses`, { params: area ? { areaId: area } : {}, timeout: 7000 });
  return Array.isArray(res.data) ? res.data : [];
}

export function LocalBusinesses({ areaId }: { areaId?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<string>('All');
  const [businesses, setBusinesses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedBiz, setSelectedBiz] = useState<any | null>(null);
  // Discount code of the open business. Shown in the sheet: a toast opens behind it.
  const [walkIn, setWalkIn] = useState<{ businessId: string; code?: LiveCode; error?: string } | null>(null);
  const [walkInBusy, setWalkInBusy] = useState(false);

  // Again on every return to home, so a business that just opened bookings shows it
  useFocusEffect(useCallback(() => {
    let isMounted = true;
    fetchLocalBusinesses(areaId)
      .then(list => { if (isMounted) setBusinesses(list); })
      .catch(e => console.log('Error fetching businesses:', e))
      .finally(() => { if (isMounted) setLoading(false); });
    return () => { isMounted = false; };
  }, [areaId]));

  const dynamicFilters = React.useMemo(() => {
    const categoriesSet = new Set<string>();
    businesses.forEach(b => {
      const c = b.category || b.cat;
      if (c && typeof c === 'string' && c.trim()) {
        categoriesSet.add(c.trim());
      }
    });

    const items: { key: string; icon: string }[] = [{ key: 'All', icon: 'grid-outline' }];
    categoriesSet.forEach(cat => {
      items.push({
        key: cat,
        icon: CATEGORY_MAP[cat]?.icon || 'storefront-outline'
      });
    });

    return items;
  }, [businesses]);

  const list = filter === 'All' 
    ? businesses 
    : businesses.filter(b => (b.category || b.cat) === filter);

  const getWalkInCode = async (businessId: string) => {
    setWalkInBusy(true);
    try {
      const token = await SecureStore.getItemAsync('userToken');
      const res = await axios.post(
        `${API_URL}/bookings/codes`,
        { business_id: businessId },
        { headers: token ? { 'x-auth-token': token } : {}, timeout: 15000 }
      );
      if (!res.data?.code) throw new Error('No code in response');
      setWalkIn({ businessId, code: { code: String(res.data.code), expires_at: res.data.expires_at } });
    } catch (err: any) {
      setWalkIn({ businessId, error: err.response?.data?.msg || 'Could not get your code. Please check your internet and try again.' });
    } finally {
      setWalkInBusy(false);
    }
  };

  const handleCardPress = (b: any) => {
    setWalkIn(null);
    setSelectedBiz(b);
  };

  // Nothing to show (none added yet, or no connection). Past bookings stay
  // reachable from Profile > My bookings.
  if (!loading && businesses.length === 0) return null;

  return (
    <View style={s.section}>
      <SectionHead eyebrow="EXPLORE" title="Local businesses near you" />
      <TouchableOpacity style={s.myBookings} activeOpacity={0.85} onPress={() => router.push('/my-bookings' as any)}>
        <View style={s.myBookingsIcon}><Ionicons name="calendar" size={18} color="#1D4ED8" /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.myBookingsTitle}>My bookings</Text>
          <Text style={s.myBookingsSub}>See where and when you have booked</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#64748B" />
      </TouchableOpacity>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.hScroll, { gap: 8 }]} style={{ marginBottom: 14 }}>
        {dynamicFilters.map(f => {
          const on = filter === f.key;
          return (
            <TouchableOpacity key={f.key} style={[s.chip, on && s.chipOn]} activeOpacity={0.8} onPress={() => setFilter(f.key)}>
              <Ionicons name={f.icon as any} size={15} color={on ? '#FFFFFF' : '#334155'} />
              <Text style={[s.chipText, on && { color: '#FFFFFF' }]}>{f.key}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading && businesses.length === 0 ? (
        <View style={{ padding: 24, alignItems: 'center' }}>
          <ActivityIndicator size="small" color="#1D4ED8" />
        </View>
      ) : list.length === 0 ? (
        <View style={{ padding: 24, alignItems: 'center', backgroundColor: '#F8FAFC', borderRadius: 16, marginHorizontal: 4 }}>
          <Text style={{ fontSize: 13, color: '#64748B', fontWeight: '500' }}>No businesses found in this category nearby.</Text>
        </View>
      ) : (
        list.map((b, idx) => {
          const cat = b.category || b.cat || 'Services';
          const theme = CATEGORY_MAP[cat] || CATEGORY_MAP.Other;
          const bg = b.bg || theme.bg;
          const fg = b.fg || theme.fg;
          const icon = b.icon || theme.icon;
          const verifiedBadge = b.area?.name ? `${b.area.name} verified` : (b.isUniversal ? 'Verified Partner' : 'SLERWA verified');
          const photoUrl = b.image || (Array.isArray(b.images) && b.images.length > 0 ? b.images[0] : null);
          const totalPhotos = Array.isArray(b.images) && b.images.length > 0 ? b.images.length : (b.image ? 1 : 0);

          return (
            <TouchableOpacity key={b._id || b.name || idx} style={s.biz} activeOpacity={0.9} onPress={() => handleCardPress(b)}>
              <View style={[s.bizTop, { backgroundColor: bg }]}>
                {photoUrl ? (
                  <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                ) : (
                  <>
                    <View style={s.bizCircle} />
                    <Ionicons name={icon as any} size={46} color={fg} />
                  </>
                )}
                <View style={s.verified}>
                  <Ionicons name="checkmark" size={12} color="#0F172A" />
                  <Text style={s.verifiedText}>{verifiedBadge}</Text>
                </View>
                {!!(b.partner?.acceptingBookings || b.partner?.type === 'hospital') && (
                  <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: '#16A34A', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 }}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>Bookable</Text>
                  </View>
                )}
                {!!b.km && (
                  <View style={s.kmTag}><Text style={s.kmText}>{b.km}</Text></View>
                )}
                {totalPhotos > 1 && (
                  <View style={s.photoBadge}>
                    <Ionicons name="images" size={11} color="#FFFFFF" />
                    <Text style={s.photoBadgeText}>{totalPhotos}</Text>
                  </View>
                )}
                {!!b.offer && (
                  <LinearGradient colors={['transparent', 'rgba(15,23,42,0.75)']} style={s.bizShade}>
                    <Ionicons name="pricetag-outline" size={14} color="#FFFFFF" />
                    <Text style={s.bizOffer} numberOfLines={1}>{b.offer}</Text>
                  </LinearGradient>
                )}
              </View>
              <View style={s.bizBody}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={s.bizName} numberOfLines={1}>{b.name}</Text>
                  <Text style={s.bizMeta} numberOfLines={1}>{b.meta || `${cat} · Verified Shop`}</Text>
                </View>
                {!!b.rating && (
                  <View style={s.rating}>
                    <Text style={s.ratingText}>{b.rating}</Text>
                    <Ionicons name="star" size={10} color="#FFFFFF" />
                  </View>
                )}
              </View>
            </TouchableOpacity>
          );
        })
      )}

      {/* Business Details Modal */}
      <Modal
        visible={!!selectedBiz}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedBiz(null)}
      >
        <View style={s.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setSelectedBiz(null)}
          />
          <View style={[s.modalContent, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
            <View style={s.modalHandle} />
            <View style={s.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={s.modalTitle} numberOfLines={1}>{selectedBiz?.name}</Text>
                <Text style={s.modalSub}>
                  {selectedBiz?.category || selectedBiz?.cat} · {selectedBiz?.area?.name ? `${selectedBiz.area.name} Verified` : (selectedBiz?.isUniversal ? 'Verified Partner' : 'SLERWA verified')}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedBiz(null)} style={s.modalCloseBtn}>
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            {/* Gallery if images exist */}
            {Array.isArray(selectedBiz?.images) && selectedBiz.images.length > 0 ? (
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={s.modalGallery}>
                {selectedBiz.images.map((img: string, i: number) => (
                  <Image key={i} source={{ uri: img }} style={s.modalGalleryImg} resizeMode="cover" />
                ))}
              </ScrollView>
            ) : selectedBiz?.image ? (
              <Image source={{ uri: selectedBiz.image }} style={s.modalBannerImg} resizeMode="cover" />
            ) : null}

            {/* Offer Banner if present */}
            {!!selectedBiz?.offer && (
              <View style={s.modalOffer}>
                <Ionicons name="pricetag" size={16} color="#B45309" />
                <Text style={s.modalOfferText}>{selectedBiz.offer}</Text>
              </View>
            )}

            {/* Meta details */}
            {!!selectedBiz?.meta && (
              <Text style={s.modalDesc}>{selectedBiz.meta}</Text>
            )}

            {/* Services Preview */}
            {Array.isArray(selectedBiz?.partner?.services) && selectedBiz.partner.services.length > 0 && (
              <View style={{ marginBottom: 14, gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>Services & Offers</Text>
                {selectedBiz.partner.services.slice(0, 4).map((sv: any, idx: number) => (
                  <View key={sv._id || idx} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: '#1E293B', flex: 1 }}>
                      {sv.name}{sv.duration_min ? ` · ${sv.duration_min} min` : ''}
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#16A34A' }}>
                      {sv.amount ? `₹${sv.amount}` : ''}{sv.pct > 0 ? ` · ${sv.pct}% off` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            </ScrollView>

            {/* Primary Book a Slot CTA when bookings are enabled */}
            {!!(selectedBiz?.partner?.acceptingBookings || (selectedBiz?.partner?.type === 'hospital' && selectedBiz?.partner?.enabled)) && (
              <TouchableOpacity
                style={[s.modalBtn, { backgroundColor: '#1D4ED8' }]}
                activeOpacity={0.85}
                onPress={() => {
                  const bizPayload = JSON.stringify(selectedBiz);
                  setSelectedBiz(null);
                  router.push({ pathname: '/book-slot' as any, params: { business: bizPayload } });
                }}
              >
                <Ionicons name="calendar" size={18} color="#FFFFFF" />
                <Text style={s.modalBtnText}>Book a Slot</Text>
              </TouchableOpacity>
            )}

            {!selectedBiz?.partner?.acceptingBookings && !(selectedBiz?.partner?.type === 'hospital' && selectedBiz?.partner?.enabled) && (
              <View style={s.modalNote}>
                <Ionicons name="information-circle-outline" size={18} color="#475569" />
                <Text style={s.modalNoteText}>
                  Online booking is not open here right now.{selectedBiz?.phone || selectedBiz?.whatsapp ? ' Please contact the business directly.' : ''}
                </Text>
              </View>
            )}

            {/* Walk-in Discount Code CTA if bookings are off but code verification is enabled */}
            {!!walkIn && walkIn.businessId === selectedBiz?._id && (
              walkIn.code ? <CheckInCode value={walkIn.code} /> : <Text style={s.modalError}>{walkIn.error}</Text>
            )}
            {!selectedBiz?.partner?.acceptingBookings && selectedBiz?.partner?.enabled && selectedBiz?.partner?.supportsCodeVerify !== false
              && !(walkIn?.code && walkIn.businessId === selectedBiz?._id) && (
              <TouchableOpacity
                style={[s.modalBtn, { backgroundColor: '#16A34A' }]}
                activeOpacity={0.85}
                disabled={walkInBusy}
                onPress={() => getWalkInCode(selectedBiz._id)}
              >
                {walkInBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="pricetag" size={18} color="#FFFFFF" />}
                <Text style={s.modalBtnText}>Get Discount Code</Text>
              </TouchableOpacity>
            )}

            {/* Secondary actions: equal width, one row */}
            <View style={s.modalActions}>
              {!!selectedBiz?.partner?.enabled && (
                <TouchableOpacity
                  style={s.modalAction}
                  activeOpacity={0.7}
                  onPress={() => {
                    const params = { businessId: String(selectedBiz._id), businessName: selectedBiz.name || '' };
                    setSelectedBiz(null);
                    router.push({ pathname: '/my-bookings' as any, params });
                  }}
                >
                  <Ionicons name="calendar-outline" size={17} color="#1D4ED8" />
                  <Text style={s.modalActionText} numberOfLines={1}>My bookings</Text>
                </TouchableOpacity>
              )}
              {!!selectedBiz?.phone && (
                <TouchableOpacity
                  style={s.modalAction}
                  activeOpacity={0.7}
                  onPress={() => {
                    const clean = String(selectedBiz.phone).replace(/\s+/g, '');
                    Linking.openURL(`tel:${clean}`).catch(() => comingSoon());
                  }}
                >
                  <Ionicons name="call-outline" size={17} color="#1D4ED8" />
                  <Text style={s.modalActionText} numberOfLines={1}>Call</Text>
                </TouchableOpacity>
              )}
              {!!(selectedBiz?.whatsapp || selectedBiz?.phone) && (
                <TouchableOpacity
                  style={s.modalAction}
                  activeOpacity={0.7}
                  onPress={() => {
                    const num = String(selectedBiz.whatsapp || selectedBiz.phone).replace(/\D+/g, '');
                    Linking.openURL(`https://wa.me/${num.length === 10 ? '91' + num : num}`).catch(() => comingSoon());
                  }}
                >
                  <Ionicons name="logo-whatsapp" size={17} color="#16A34A" />
                  <Text style={s.modalActionText} numberOfLines={1}>WhatsApp</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>

      <TouchableOpacity style={s.listCta} activeOpacity={0.8} onPress={comingSoon}>
        <Text style={s.listCtaText}>Own a business nearby? List it on Anytime Help</Text>
      </TouchableOpacity>
    </View>
  );
}

/* ------------------------------ Footer ------------------------------ */

export function HomeFooter() {
  return (
    <View style={s.footer}>
      <Text style={s.footerBig}>Your society,{'\n'}simplified.</Text>
      <Text style={s.footerSmall}>Anytime Help · Developed by Quenchmark</Text>
    </View>
  );
}

const s = StyleSheet.create({
  section: { marginBottom: 26 },
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 },
  eyebrow: { fontSize: 11, fontWeight: '800', color: '#64748B', letterSpacing: 1 },
  headTitle: { fontSize: 19, fontWeight: '800', color: '#0F172A', letterSpacing: -0.3 },
  headRight: { fontSize: 13, color: '#64748B', fontWeight: '600', marginBottom: 2 },
  hScroll: { gap: 12, paddingRight: 16 },

  rating: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#16A34A', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  ratingText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },

  promo: { backgroundColor: '#1D4ED8', borderRadius: 26, padding: 20, marginBottom: 26, overflow: 'hidden' },
  promoRing: { position: 'absolute', right: -60, top: -10, width: 220, height: 220, borderRadius: 110, borderWidth: 28, borderColor: 'rgba(255,255,255,0.06)' },
  promoDot: { position: 'absolute', right: 70, top: 96, width: 12, height: 12, borderRadius: 6, backgroundColor: '#FFFFFF' },
  promoImage: { width: '100%', height: 150, borderRadius: 16, marginBottom: 14, backgroundColor: 'rgba(255,255,255,0.12)' },
  promoBadge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: '#FFFFFF', borderRadius: 22, paddingVertical: 6, paddingLeft: 6, paddingRight: 14, gap: 8, marginBottom: 14 },
  promoBadgeIcon: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: '#1D4ED8', alignItems: 'center', justifyContent: 'center' },
  promoBadgeSmall: { fontSize: 9, fontWeight: '700', color: '#475569', letterSpacing: 0.6 },
  promoBadgeBig: { fontSize: 14, fontWeight: '900', color: '#0F172A', letterSpacing: 0.3 },
  promoTitle: { color: '#FFFFFF', fontSize: 25, fontWeight: '900', lineHeight: 31, letterSpacing: -0.5 },
  promoSub: { color: '#DBEAFE', fontSize: 13.5, lineHeight: 20, marginTop: 8 },
  promoChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  promoChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 },
  promoChipText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  promoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FFFFFF', borderRadius: 16, height: 52, marginTop: 18 },
  promoBtnText: { color: '#1D4ED8', fontSize: 16, fontWeight: '800' },

  perkGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  perk: { width: '48.3%', borderRadius: 20, padding: 14, minHeight: 138 },
  perkTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  perkIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  perkBig: { fontSize: 19, fontWeight: '900', letterSpacing: -0.3 },
  perkSub: { fontSize: 12.5, color: '#334155', marginTop: 6, lineHeight: 18 },

  ad: { width: 290, height: 150, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center' },
  adImageWrap: { padding: 0, overflow: 'hidden', backgroundColor: '#E2E8F0' },
  adImage: { width: '100%', height: '100%' },
  adTag: { position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(15,23,42,0.6)', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  adTagText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  adTitle: { fontSize: 17, fontWeight: '900', lineHeight: 21 },
  adSub: { fontSize: 12.5, color: '#334155', marginTop: 4, lineHeight: 17 },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 38, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  chipOn: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  chipText: { fontSize: 13.5, fontWeight: '700', color: '#334155' },
  biz: { backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: '#EEF2F7', overflow: 'hidden', marginBottom: 14 },
  bizTop: { height: 150, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bizCircle: { position: 'absolute', right: -40, top: -40, width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(255,255,255,0.35)' },
  verified: { position: 'absolute', top: 10, left: 12, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FFFFFF', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  verifiedText: { fontSize: 11, fontWeight: '800', color: '#0F172A' },
  kmTag: { position: 'absolute', top: 10, right: 12, backgroundColor: '#334155', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  kmText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  bizShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 52, flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 14, paddingBottom: 10 },
  bizOffer: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800', flex: 1 },
  bizBody: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  bizName: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  bizMeta: { fontSize: 12.5, color: '#64748B', marginTop: 3 },
  photoBadge: { position: 'absolute', bottom: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(15,23,42,0.75)', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  photoBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },

  // No dark backdrop: it slid up together with the sheet and looked like a black shadow
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, borderColor: '#CBD5E1', paddingHorizontal: 20, paddingTop: 10, maxHeight: '85%' },
  modalHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginBottom: 14 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalTitle: { fontSize: 20, fontWeight: '900', color: '#0F172A' },
  modalSub: { fontSize: 13, color: '#64748B', marginTop: 2, fontWeight: '500' },
  modalCloseBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  modalGallery: { height: 180, marginBottom: 14, borderRadius: 16 },
  modalGalleryImg: { width: SCREEN_WIDTH - 40, height: 180, borderRadius: 16, marginRight: 10 },
  modalBannerImg: { width: '100%', height: 180, borderRadius: 16, marginBottom: 14 },
  modalOffer: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF3C7', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, marginBottom: 12 },
  modalOfferText: { color: '#92400E', fontWeight: '800', fontSize: 13.5 },
  modalDesc: { fontSize: 14, color: '#334155', lineHeight: 20, marginBottom: 16 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  modalAction: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, paddingHorizontal: 6, borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  modalActionText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: '#0F172A' },
  modalNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: '#F1F5F9' },
  modalNoteText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#334155', fontWeight: '600' },
  modalError: { marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2', color: '#B91C1C', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  modalBtn: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 14 },
  modalBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  myBookings: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', padding: 12, marginBottom: 14 },
  myBookingsIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  myBookingsTitle: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  myBookingsSub: { fontSize: 12.5, color: '#64748B', marginTop: 1 },
  listCta: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#93C5FD', backgroundColor: '#F8FAFF', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 2 },
  listCtaText: { color: '#1E40AF', fontWeight: '800', fontSize: 13.5 },

  footer: { paddingTop: 8, paddingBottom: 12 },
  footerBig: { fontSize: 36, fontWeight: '900', color: '#CBD5E1', lineHeight: 40, letterSpacing: -1 },
  footerSmall: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 6 },
});
