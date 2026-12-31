import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurTargetView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import Toast from 'react-native-toast-message';
import {
  PartnerBooking,
  PartnerBusiness,
  PartnerRecord,
  PartnerStats,
  PartnerTeamMember,
  formatInr,
  formatSlot,
  partnerRequest,
} from '../../components/partner/api';
import { getCategoryPreset } from '../../components/partner/presets';
import EditProfileModal from '../../components/partner/EditProfileModal';
import BookingSettingsModal from '../../components/partner/BookingSettingsModal';
import VerifyCodeModal from '../../components/partner/VerifyCodeModal';
import { Avatar, Button, Card, EmptyState, Field, FormSection, FullScreenModal, IconName, IconTile, MetaRow, P, Pill, Segmented, Sheet } from '../../components/partner/ui';
import GlassTabBar, { GlassTab, useTabBarSpace } from '../../components/GlassTabBar';
import Toggle from '../../components/Toggle';
import { errorFeel, successFeel, tickFeel } from '../../utils/haptics';

type Tab = 'home' | 'bookings' | 'customers' | 'manage';
type Segment = 'requested' | 'confirmed' | 'past';

const DECLINE_REASONS = ['Slot unavailable', 'Shop closed', 'Fully booked', 'Please reschedule'];

const STATUS: Record<PartnerBooking['status'], { label: string; color: string; bg: string }> = {
  requested: { label: 'New request', color: P.warn, bg: P.warnSoft },
  confirmed: { label: 'Confirmed', color: P.primary, bg: P.primarySoft },
  completed: { label: 'Completed', color: P.success, bg: P.successSoft },
  declined: { label: 'Declined', color: P.danger, bg: P.dangerSoft },
  cancelled: { label: 'Cancelled', color: P.muted, bg: '#EEF1F6' },
};

const ACCESS_LABEL: Record<PartnerTeamMember['access'], string> = { verify: 'Verify', bookings: 'Bookings', admin: 'Admin' };

export default function PartnerDashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const contentRef = useRef<ComponentRef<typeof View>>(null); // blurred by the tab bar on Android
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [business, setBusiness] = useState<PartnerBusiness | null>(null);
  const [me, setMe] = useState<PartnerTeamMember | null>(null);
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState(''); // why the dashboard could not open
  const [tab, setTab] = useState<Tab>('home');
  const [segment, setSegment] = useState<Segment>('requested');

  const [pending, setPending] = useState<PartnerBooking[]>([]);
  const [bookings, setBookings] = useState<PartnerBooking[]>([]);
  const [records, setRecords] = useState<PartnerRecord[]>([]);
  const [searchQ, setSearchQ] = useState('');

  // Modals
  const [showProfile, setShowProfile] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [declineTarget, setDeclineTarget] = useState<PartnerBooking | null>(null);
  const [declineReason, setDeclineReason] = useState(DECLINE_REASONS[0]);
  const [togglingTo, setTogglingTo] = useState<boolean | null>(null); // switch position while saving
  const [showTeam, setShowTeam] = useState(false);
  const [team, setTeam] = useState<PartnerTeamMember[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberPhone, setEditMemberPhone] = useState('');

  const isOwnerAdmin = me?.access === 'admin';

  const preset = getCategoryPreset(business?.category);

  const loadWorkspace = useCallback(async (knownId?: string | null) => {
    try {
      let id = knownId || businessId;
      if (!id) {
        const ws = await partnerRequest<{ workspaces: { business: PartnerBusiness }[] }>('get', '/workspaces');
        const first = ws?.workspaces?.[0]?.business;
        if (!first) {
          setProblem('No business is linked to this number. Please contact the AnytimeHelp admin.');
          return;
        }
        id = first.id;
        setBusinessId(id);
      }
      const data = await partnerRequest<{ business: PartnerBusiness; me: PartnerTeamMember; stats: PartnerStats }>('get', `/${id}`);
      setBusiness(data.business);
      setMe(data.me || null);
      setProblem('');
      setStats(data.stats);

      const reqs = await partnerRequest<{ items: PartnerBooking[] }>('get', `/${id}/bookings?status=requested`).catch(() => ({ items: [] }));
      setPending(reqs.items || []);

      const recs = await partnerRequest<{ items: PartnerRecord[] }>('get', `/${id}/discounts?q=${encodeURIComponent(searchQ)}`).catch(() => ({ items: [] }));
      setRecords(recs.items || []);
    } catch (err: any) {
      // Never sends anyone to login: a login that is really over is handled in _layout
      setProblem((err.response?.status === 403 && err.response?.data?.msg) || 'Could not load your dashboard. Please check your internet and try again.');
      Toast.show({ type: 'error', text1: 'Could not load dashboard' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [businessId, searchQ]);

  const loadBookings = useCallback(async (seg: Segment, idOverride?: string | null) => {
    const id = idOverride || businessId;
    if (!id) return;
    try {
      const res = await partnerRequest<{ items: PartnerBooking[] }>('get', `/${id}/bookings?status=${seg}`);
      setBookings(res.items || []);
    } catch (_) {
      setBookings([]);
    }
  }, [businessId]);

  const loadTeam = useCallback(async () => {
    if (!businessId) return;
    try {
      const list = await partnerRequest<PartnerTeamMember[]>('get', `/${businessId}/team`);
      setTeam(Array.isArray(list) ? list : []);
    } catch (_) {}
  }, [businessId]);

  useEffect(() => {
    loadWorkspace();
  }, []);

  useEffect(() => {
    if (tab === 'bookings' && businessId) loadBookings(segment);
  }, [tab, segment, businessId]);

  useEffect(() => {
    if (tab === 'customers' && businessId) {
      const t = setTimeout(() => {
        partnerRequest<{ items: PartnerRecord[] }>('get', `/${businessId}/discounts?q=${encodeURIComponent(searchQ)}`)
          .then((r) => setRecords(r.items || []))
          .catch(() => {});
      }, 250);
      return () => clearTimeout(t);
    }
  }, [searchQ, tab, businessId]);

  const onRefresh = () => {
    setRefreshing(true);
    loadWorkspace();
    if (tab === 'bookings') loadBookings(segment);
  };

  const toggleAccepting = async (next: boolean) => {
    if (!business) return;
    if (next && (!business.services || business.services.length === 0)) {
      Toast.show({ type: 'info', text1: `Add a ${preset.service.toLowerCase()} first`, text2: 'Set up your services before enabling bookings.' });
      setShowSettings(true);
      return;
    }
    setTogglingTo(next);
    try {
      const res = await partnerRequest<{ business: PartnerBusiness }>('put', `/${business.id}/settings`, { acceptingBookings: next });
      setBusiness(res.business);
      Toast.show({ type: 'success', text1: next ? `${preset.bookingPlural} are now Open` : `${preset.bookingPlural} Paused` });
      if (!next && tab === 'bookings') setTab('home');
    } catch (err: any) {
      errorFeel();
      Toast.show({ type: 'error', text1: 'Could not update', text2: err.response?.data?.msg || 'Try again.' });
    } finally {
      setTogglingTo(null);
    }
  };

  const confirmBooking = async (b: PartnerBooking) => {
    if (!businessId) return;
    try {
      await partnerRequest('post', `/${businessId}/bookings/${b.id}/confirm`);
      successFeel();
      Toast.show({ type: 'success', text1: `${preset.booking} confirmed` });
      loadWorkspace();
      if (tab === 'bookings') loadBookings(segment);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Failed', text2: err.response?.data?.msg || 'Could not confirm.' });
    }
  };

  const submitDecline = async () => {
    if (!businessId || !declineTarget) return;
    try {
      await partnerRequest('post', `/${businessId}/bookings/${declineTarget.id}/decline`, { reason: declineReason });
      setDeclineTarget(null);
      // After the sheet is gone, so the message shows on the dashboard
      setTimeout(() => Toast.show({ type: 'success', text1: `${preset.booking} declined` }), 450);
      loadWorkspace();
      if (tab === 'bookings') loadBookings(segment);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Failed', text2: err.response?.data?.msg || 'Could not decline.' });
    }
  };

  const addTeamMember = async () => {
    if (!businessId) return;
    if (!memberName.trim() || !memberPhone.trim()) {
      Toast.show({ type: 'error', text1: 'Name and phone required', text2: 'Enter both name and 10-digit mobile number.' });
      return;
    }
    try {
      await partnerRequest('post', `/${businessId}/team`, {
        name: memberName.trim(),
        phone: memberPhone.trim(),
        title: 'Staff',
        access: 'bookings',
      });
      setMemberName('');
      setMemberPhone('');
      loadTeam();
      Toast.show({ type: 'success', text1: 'Team member added' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Error', text2: err.response?.data?.msg || 'Could not add member.' });
    }
  };

  const startEditMember = (m: PartnerTeamMember) => {
    setEditingMemberId(m.id);
    setEditMemberName(m.name);
    setEditMemberPhone(m.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''));
  };

  const saveEditMember = async () => {
    if (!businessId || !editingMemberId) return;
    if (!editMemberName.trim() || !editMemberPhone.trim()) {
      Toast.show({ type: 'error', text1: 'Name and phone required' });
      return;
    }
    try {
      await partnerRequest('put', `/${businessId}/team/${editingMemberId}`, {
        name: editMemberName.trim(),
        phone: editMemberPhone.trim(),
      });
      setEditingMemberId(null);
      loadTeam();
      Toast.show({ type: 'success', text1: 'Team member updated' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not update', text2: err.response?.data?.msg || 'Try again.' });
    }
  };

  const removeTeamMember = async (memberId: string) => {
    if (!businessId) return;
    try {
      await partnerRequest('delete', `/${businessId}/team/${memberId}`);
      loadTeam();
      Toast.show({ type: 'success', text1: 'Removed' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Cannot remove', text2: err.response?.data?.msg || 'Try again.' });
    }
  };

  const handleLogout = async () => {
    try {
      await partnerRequest('put', '/push-token', { token: '' }).catch(() => {});
    } catch (_) {}
    await SecureStore.deleteItemAsync('userToken');
    await SecureStore.deleteItemAsync('userData');
    await SecureStore.deleteItemAsync('partnerWorkspaces');
    router.replace('/login');
  };

  const openTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  if (!loading && !business) {
    return (
      <View style={s.center}>
        <StatusBar barStyle="dark-content" />
        <EmptyState icon="storefront-outline" title="Dashboard not available" sub={problem} />
        <View style={{ alignSelf: 'stretch', gap: 10, paddingHorizontal: 32 }}>
          <Button label="Try again" onPress={() => { setLoading(true); loadWorkspace(); }} />
          <Button label="Log out" kind="soft" onPress={handleLogout} />
        </View>
      </View>
    );
  }

  if (loading || !business) {
    return (
      <View style={s.center}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color={P.primary} />
        <Text style={s.loadingText}>Loading your dashboard</Text>
      </View>
    );
  }

  const bookingsLower = preset.bookingPlural.toLowerCase();
  const showChecklist = !business.services || business.services.length === 0;
  const accepting = togglingTo ?? business.acceptingBookings;
  const tabs: GlassTab[] = [
    { key: 'home', label: 'Home', activeIcon: 'home', inactiveIcon: 'home-outline' },
    ...(business.acceptingBookings
      ? [{ key: 'bookings', label: preset.bookingPlural, activeIcon: 'calendar', inactiveIcon: 'calendar-outline', badge: stats?.bookings.requested } as GlassTab]
      : []),
    { key: 'customers', label: preset.customerPlural, activeIcon: 'people', inactiveIcon: 'people-outline' },
    { key: 'manage', label: 'Manage', activeIcon: 'settings', inactiveIcon: 'settings-outline' },
  ];
  // Home has a blue header; the full-screen forms are white at the top
  const lightStatusBar = tab === 'home' && !showProfile && !showSettings && !showTeam;

  const segments: { key: Segment; label: string }[] = [
    { key: 'requested', label: `Requests (${stats?.bookings.requested ?? 0})` },
    { key: 'confirmed', label: `Upcoming (${stats?.bookings.confirmed ?? 0})` },
    { key: 'past', label: `Past (${stats?.bookings.past ?? 0})` },
  ];

  const renderBooking = (b: PartnerBooking) => {
    const st = STATUS[b.status] || STATUS.cancelled;
    const canDecline = b.status === 'requested' || b.status === 'confirmed';
    return (
      <Card key={b.id} style={{ gap: 12 }}>
        <View style={s.rowTop}>
          <Avatar name={b.patient.name} />
          <View style={{ flex: 1 }}>
            <Text style={s.rowTitle} numberOfLines={1}>{b.patient.name}</Text>
            <Text style={s.rowSub} numberOfLines={1}>{b.booking_no}</Text>
          </View>
          <Pill label={st.label} color={st.color} bg={st.bg} />
        </View>
        <View style={{ gap: 6 }}>
          <MetaRow icon="calendar-outline" text={formatSlot(b.slot)} />
          <MetaRow icon="briefcase-outline" text={b.department} />
          {!!b.note && <MetaRow icon="chatbox-outline" text={b.note} />}
        </View>
        {!!b.decline_reason && <Text style={s.reason}>Reason: {b.decline_reason}</Text>}
        {(canDecline || !!b.patient.phone) && (
          <View style={s.actions}>
            {b.status === 'requested' && <Button compact label="Confirm" icon="checkmark" onPress={() => confirmBooking(b)} style={{ flex: 1 }} />}
            {canDecline && <Button compact label="Decline" kind="soft" onPress={() => setDeclineTarget(b)} style={{ flex: 1 }} />}
            {!!b.patient.phone && (
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${b.patient.phone}`).catch(() => {})}
                accessibilityRole="button"
                accessibilityLabel={`Call ${b.patient.name}`}
                style={s.callBtn}
              >
                <Ionicons name="call" size={18} color={P.primary} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </Card>
    );
  };

  const renderStats = (items: { label: string; value: string | number }[]) => (
    <Card style={s.stats}>
      {items.map((it, i) => (
        <View key={it.label} style={[s.stat, i > 0 && s.statLine]}>
          <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{it.value}</Text>
          <Text style={s.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{it.label}</Text>
        </View>
      ))}
    </Card>
  );

  const renderTitle = (title: string, sub: string) => (
    <View>
      <Text style={s.pageTitle}>{title}</Text>
      <Text style={s.pageSub}>{sub}</Text>
    </View>
  );

  const menu: { title: string; sub: string; icon: IconName; onPress: () => void }[] = [
    ...(isOwnerAdmin
      ? [{ title: 'Business profile', sub: 'Photos, category, offer and contact', icon: 'storefront-outline' as IconName, onPress: () => setShowProfile(true) }]
      : []),
    { title: `${preset.booking} settings`, sub: `Hours, slots and ${preset.servicePlural.toLowerCase()}`, icon: 'calendar-outline', onPress: () => setShowSettings(true) },
    ...(isOwnerAdmin
      ? [{ title: 'Team members', sub: 'View, add, edit or remove staff', icon: 'people-outline' as IconName, onPress: () => { loadTeam(); setShowTeam(true); } }]
      : []),
  ];

  return (
    <View style={s.root}>
      <StatusBar barStyle={lightStatusBar ? 'light-content' : 'dark-content'} />
      <BlurTargetView ref={contentRef} style={s.root}>
        {/* Solid strip behind the status bar, so scrolled content never runs under the clock */}
        <View style={{ height: insets.top, backgroundColor: tab === 'home' ? P.primaryDeep : P.bg }} />
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{ paddingBottom: tabBarSpace }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[P.primary]} tintColor={P.primary} />}
        >
          {tab === 'home' && (
            <>
              <LinearGradient colors={[P.primaryDeep, P.primary]} style={s.hero}>
                <View style={s.heroTop}>
                  <IconTile icon={preset.icon as IconName} color="#FFFFFF" bg="rgba(255,255,255,0.16)" size={50} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.heroName} numberOfLines={1}>{business.name}</Text>
                    <Text style={s.heroMeta} numberOfLines={1}>{business.category} · {business.partner_id || 'Partner'}</Text>
                  </View>
                </View>
                <View style={s.openRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.openTitle}>{accepting ? `Open for ${bookingsLower}` : `${preset.bookingPlural} paused`}</Text>
                    <Text style={s.openSub} numberOfLines={1}>
                      {accepting ? `Residents can send ${bookingsLower}` : 'Turn on to receive requests'}
                    </Text>
                  </View>
                  <Toggle
                    value={accepting}
                    disabled={togglingTo !== null}
                    onValueChange={toggleAccepting}
                    onColor="#22C55E"
                    offColor="#7C93D6"
                    accessibilityLabel={`Accept ${bookingsLower}`}
                  />
                </View>
              </LinearGradient>

              <View style={s.page}>
                {showChecklist && (
                  <Card style={s.setup}>
                    <Text style={s.setupTitle}>Finish setting up</Text>
                    {[
                      `Add your first ${preset.service.toLowerCase()} with price and discount`,
                      'Set opening hours and slot duration',
                      `Turn on ${bookingsLower}`,
                    ].map((step, i) => (
                      <View key={step} style={s.setupStep}>
                        <Text style={s.setupNum}>{i + 1}</Text>
                        <Text style={s.setupText}>{step}</Text>
                      </View>
                    ))}
                    <Button compact label="Set up now" onPress={() => setShowSettings(true)} style={{ marginTop: 4 }} />
                  </Card>
                )}

                {business.supportsCodeVerify && (
                  <TouchableOpacity activeOpacity={0.85} accessibilityRole="button" onPress={() => { tickFeel(); setShowVerify(true); }}>
                    <Card style={s.menuRow}>
                      <IconTile icon="qr-code" color="#FFFFFF" bg={P.success} size={48} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowTitle}>Verify {preset.customer.toLowerCase()} code</Text>
                        <Text style={s.rowSub}>Enter the 6-digit code from their app</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={P.faint} />
                    </Card>
                  </TouchableOpacity>
                )}

                {renderStats([
                  { label: 'New requests', value: stats?.bookings.requested ?? 0 },
                  { label: business.acceptingBookings ? 'Visits today' : `${preset.customerPlural} today`, value: business.acceptingBookings ? (stats?.today_visits ?? 0) : (stats?.today.customers ?? 0) },
                  { label: 'Saved today', value: formatInr(stats?.today.saved ?? 0) },
                ])}

                {business.acceptingBookings && (
                  <>
                    <View style={s.sectionHead}>
                      <Text style={s.sectionTitle}>Pending requests</Text>
                      {pending.length > 0 && (
                        <TouchableOpacity hitSlop={10} accessibilityRole="button" onPress={() => { setSegment('requested'); openTab('bookings'); }}>
                          <Text style={s.link}>See all</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {pending.length === 0
                      ? <Card><EmptyState icon="calendar-outline" title="No pending requests" sub={`New ${bookingsLower} from residents will show here.`} /></Card>
                      : pending.slice(0, 3).map(renderBooking)}
                  </>
                )}
              </View>
            </>
          )}

          {tab === 'bookings' && (
            <View style={s.page}>
              {renderTitle(preset.bookingPlural, 'Confirm requests and see who is coming')}
              <Segmented options={segments} value={segment} onChange={setSegment} />
              {bookings.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="calendar-outline"
                    title={segment === 'requested' ? 'No new requests' : segment === 'confirmed' ? `No upcoming ${bookingsLower}` : `No past ${bookingsLower}`}
                    sub="Pull down to refresh."
                  />
                </Card>
              ) : bookings.map(renderBooking)}
            </View>
          )}

          {tab === 'customers' && (
            <View style={s.page}>
              {renderTitle(preset.customerPlural, 'Completed visits and savings')}
              {renderStats([
                { label: 'This month', value: stats?.month.customers ?? 0 },
                { label: 'Billed', value: formatInr(stats?.month.billed ?? 0) },
                { label: 'Saved', value: formatInr(stats?.month.saved ?? 0) },
              ])}
              <Field
                icon="search-outline"
                value={searchQ}
                onChangeText={setSearchQ}
                placeholder="Search by name or 6-digit code"
                returnKeyType="search"
                autoCorrect={false}
              />
              {records.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={searchQ ? 'search-outline' : 'receipt-outline'}
                    title={searchQ ? 'No matches found' : 'No completed records yet'}
                    sub={searchQ ? 'Try another name or code.' : `Verify a ${preset.customer.toLowerCase()} code to add the first one.`}
                  />
                </Card>
              ) : records.map((r) => (
                <Card key={r.id} style={s.rowTop}>
                  <Avatar name={r.customer.name} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{r.customer.name}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{r.service}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{r.record_no}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.amount}>{formatInr(r.payable)}</Text>
                    <Text style={s.rowSub}>Bill {formatInr(r.bill)}</Text>
                    <Text style={[s.rowSub, { color: P.success }]}>Saved {formatInr(r.saved)} ({r.pct}%)</Text>
                  </View>
                </Card>
              ))}
            </View>
          )}

          {tab === 'manage' && (
            <View style={s.page}>
              {renderTitle('Manage', business.name)}
              <Card style={s.menu}>
                {menu.map((item, i) => (
                  <TouchableOpacity key={item.title} activeOpacity={0.7} accessibilityRole="button" onPress={item.onPress} style={[s.menuRow, s.menuItem, i > 0 && s.menuLine]}>
                    <IconTile icon={item.icon} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>{item.title}</Text>
                      <Text style={s.rowSub}>{item.sub}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={P.faint} />
                  </TouchableOpacity>
                ))}
              </Card>
              <Card style={s.menu}>
                <TouchableOpacity activeOpacity={0.7} accessibilityRole="button" onPress={handleLogout} style={[s.menuRow, s.menuItem]}>
                  <IconTile icon="log-out-outline" color={P.danger} bg={P.dangerSoft} />
                  <Text style={[s.rowTitle, { color: P.danger }]}>Log out</Text>
                </TouchableOpacity>
              </Card>
            </View>
          )}
        </ScrollView>
      </BlurTargetView>

      <GlassTabBar tabs={tabs} activeKey={tab} onChange={(key) => openTab(key as Tab)} blurTarget={contentRef} />

      <EditProfileModal
        visible={showProfile}
        business={business}
        onClose={() => setShowProfile(false)}
        onSaved={(updated) => setBusiness(updated)}
      />
      <BookingSettingsModal
        visible={showSettings}
        business={business}
        onClose={() => setShowSettings(false)}
        onSaved={(updated) => {
          setBusiness(updated);
          if (!updated.acceptingBookings && tab === 'bookings') setTab('home');
        }}
      />
      <VerifyCodeModal
        visible={showVerify}
        business={business}
        onClose={() => setShowVerify(false)}
        onCompleted={() => loadWorkspace()}
      />

      <Sheet
        visible={!!declineTarget}
        title={`Decline ${preset.booking.toLowerCase()}`}
        onClose={() => setDeclineTarget(null)}
        footer={<Button label={`Decline ${preset.booking.toLowerCase()}`} kind="danger" onPress={submitDecline} />}
      >
        <Text style={s.sheetText}>Choose a reason. The {preset.customer.toLowerCase()} will see it.</Text>
        <View style={{ gap: 8 }}>
          {DECLINE_REASONS.map((r) => {
            const on = declineReason === r;
            return (
              <Pressable
                key={r}
                onPress={() => { tickFeel(); setDeclineReason(r); }}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={[s.option, on && s.optionOn]}
              >
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? P.danger : P.faint} />
                <Text style={s.optionText}>{r}</Text>
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      <FullScreenModal visible={showTeam} title="Team members" subtitle="People who can use this dashboard" onClose={() => { setEditingMemberId(null); setShowTeam(false); }}>
        {team.map((m) => {
          const isEditing = editingMemberId === m.id;
          return (
            <Card key={m.id} style={{ gap: 10 }}>
              {isEditing ? (
                <>
                  <Field label="Name" icon="person-outline" value={editMemberName} onChangeText={setEditMemberName} placeholder="Full name" />
                  <Field label="Mobile number" icon="call-outline" value={editMemberPhone} onChangeText={setEditMemberPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit number" />
                  <View style={s.actions}>
                    <Button label="Cancel" kind="soft" compact onPress={() => setEditingMemberId(null)} style={{ flex: 1 }} />
                    <Button label="Save" compact onPress={saveEditMember} style={{ flex: 1 }} />
                  </View>
                </>
              ) : (
                <View style={s.rowTop}>
                  <Avatar name={m.name} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {m.name}{m.is_owner ? ' (Owner)' : (m.is_me ? ' (You)' : '')}
                    </Text>
                    <Text style={s.rowSub}>{m.phone}</Text>
                  </View>
                  {m.is_owner ? (
                    <Pill label="Owner" color={P.primary} bg={P.primarySoft} />
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity onPress={() => startEditMember(m)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Edit ${m.name}`} style={[s.removeBtn, { backgroundColor: P.primarySoft }]}>
                        <Ionicons name="create-outline" size={18} color={P.primary} />
                      </TouchableOpacity>
                      {!m.is_me && (
                        <TouchableOpacity onPress={() => removeTeamMember(m.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Remove ${m.name}`} style={s.removeBtn}>
                          <Ionicons name="trash-outline" size={18} color={P.danger} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              )}
            </Card>
          );
        })}
        <FormSection title="Add a member" sub="They log in with the Partner option and this mobile number.">
          <Field label="Name" icon="person-outline" value={memberName} onChangeText={setMemberName} placeholder="Full name" />
          <Field label="Mobile number" icon="call-outline" value={memberPhone} onChangeText={setMemberPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit number" />
          <Button label="Add member" icon="person-add-outline" onPress={addTeamMember} />
        </FormSection>
      </FullScreenModal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: P.bg },
  loadingText: { marginTop: 12, fontSize: 14, color: P.muted },
  page: { padding: 16, gap: 14 },
  pageTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.4, color: P.ink },
  pageSub: { fontSize: 14, color: P.muted, marginTop: 2 },

  hero: { paddingTop: 12, paddingBottom: 20, paddingHorizontal: 16, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  heroName: { fontSize: 21, fontWeight: '800', letterSpacing: -0.2, color: '#FFFFFF' },
  heroMeta: { fontSize: 13, color: '#D3E0FF', marginTop: 2 },
  openRow: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: 'rgba(255,255,255,0.13)', paddingHorizontal: 16, paddingVertical: 13, borderRadius: 18 },
  openTitle: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  openSub: { fontSize: 12.5, color: '#D3E0FF', marginTop: 2 },

  setup: { gap: 10 },
  setupTitle: { fontSize: 16, fontWeight: '700', color: P.ink },
  setupStep: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  setupNum: { width: 24, height: 24, borderRadius: 12, overflow: 'hidden', textAlign: 'center', lineHeight: 24, fontSize: 12.5, fontWeight: '700', color: P.warn, backgroundColor: P.warnSoft },
  setupText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: P.ink2 },

  stats: { flexDirection: 'row', paddingHorizontal: 0, paddingVertical: 16 },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  statLine: { borderLeftWidth: 1, borderLeftColor: P.line },
  statValue: { fontSize: 22, fontWeight: '800', color: P.ink, fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, color: P.muted, marginTop: 3 },

  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: P.ink },
  link: { fontSize: 14, fontWeight: '600', color: P.primary },

  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { fontSize: 15.5, fontWeight: '700', color: P.ink },
  rowSub: { fontSize: 12.5, lineHeight: 18, color: P.muted, marginTop: 1 },
  reason: { fontSize: 13, color: P.danger },
  amount: { fontSize: 16, fontWeight: '800', color: P.ink, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 8 },
  callBtn: { width: 48, minHeight: 44, borderRadius: 13, backgroundColor: P.primarySoft, alignItems: 'center', justifyContent: 'center' },
  removeBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: P.dangerSoft, alignItems: 'center', justifyContent: 'center' },

  menu: { paddingVertical: 4 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  menuItem: { paddingVertical: 13 },
  menuLine: { borderTopWidth: 1, borderTopColor: P.line },

  sheetText: { fontSize: 14.5, lineHeight: 21, color: P.muted, marginBottom: 14 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: P.fieldLine, backgroundColor: P.field },
  optionOn: { borderColor: P.danger, backgroundColor: P.dangerSoft },
  optionText: { fontSize: 14.5, fontWeight: '600', color: P.ink },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: P.ink2, marginBottom: 6 },
});
