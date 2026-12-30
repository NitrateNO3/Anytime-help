import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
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

type Tab = 'home' | 'bookings' | 'customers' | 'manage';
type Segment = 'requested' | 'confirmed' | 'past';

const DECLINE_REASONS = ['Slot unavailable', 'Shop closed', 'Fully booked', 'Please reschedule'];

export default function PartnerDashboardScreen() {
  const router = useRouter();
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [business, setBusiness] = useState<PartnerBusiness | null>(null);
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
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
  const [showTeam, setShowTeam] = useState(false);
  const [team, setTeam] = useState<PartnerTeamMember[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberAccess, setMemberAccess] = useState<'verify' | 'bookings' | 'admin'>('verify');

  const preset = getCategoryPreset(business?.category);

  const loadWorkspace = useCallback(async (knownId?: string | null) => {
    try {
      let id = knownId || businessId;
      if (!id) {
        const ws = await partnerRequest<{ workspaces: { business: PartnerBusiness }[] }>('get', '/workspaces');
        const first = ws?.workspaces?.[0]?.business;
        if (!first) {
          Toast.show({ type: 'error', text1: 'No business linked', text2: 'Contact AnytimeHelp admin.' });
          return;
        }
        id = first.id;
        setBusinessId(id);
      }
      const data = await partnerRequest<{ business: PartnerBusiness; stats: PartnerStats }>('get', `/${id}`);
      setBusiness(data.business);
      setStats(data.stats);

      const reqs = await partnerRequest<{ items: PartnerBooking[] }>('get', `/${id}/bookings?status=requested`).catch(() => ({ items: [] }));
      setPending(reqs.items || []);

      const recs = await partnerRequest<{ items: PartnerRecord[] }>('get', `/${id}/discounts?q=${encodeURIComponent(searchQ)}`).catch(() => ({ items: [] }));
      setRecords(recs.items || []);
    } catch (err: any) {
      if (err.response?.status === 403 || err.response?.status === 401) {
        Toast.show({ type: 'error', text1: 'Session ended', text2: err.response?.data?.msg || 'Please log in again.' });
        router.replace('/login');
      } else {
        Toast.show({ type: 'error', text1: 'Could not load dashboard' });
      }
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
    try {
      const res = await partnerRequest<{ business: PartnerBusiness }>('put', `/${business.id}/settings`, { acceptingBookings: next });
      setBusiness(res.business);
      Toast.show({ type: 'success', text1: next ? `${preset.bookingPlural} are now Open` : `${preset.bookingPlural} Paused` });
      if (!next && tab === 'bookings') setTab('home');
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Could not update', text2: err.response?.data?.msg || 'Try again.' });
    }
  };

  const confirmBooking = async (b: PartnerBooking) => {
    if (!businessId) return;
    try {
      await partnerRequest('post', `/${businessId}/bookings/${b.id}/confirm`);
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
      Toast.show({ type: 'success', text1: `${preset.booking} declined` });
      setDeclineTarget(null);
      loadWorkspace();
      if (tab === 'bookings') loadBookings(segment);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Failed', text2: err.response?.data?.msg || 'Could not decline.' });
    }
  };

  const addTeamMember = async () => {
    if (!businessId) return;
    try {
      await partnerRequest('post', `/${businessId}/team`, {
        name: memberName.trim(),
        phone: memberPhone.trim(),
        access: memberAccess,
      });
      setMemberName('');
      setMemberPhone('');
      loadTeam();
      Toast.show({ type: 'success', text1: 'Team member added' });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Error', text2: err.response?.data?.msg || 'Could not add member.' });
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

  if (loading || !business) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color="#1D4ED8" />
        <Text style={{ marginTop: 10, color: '#64748B', fontWeight: '600' }}>Loading your dashboard…</Text>
      </View>
    );
  }

  const showChecklist = !business.services || business.services.length === 0;
  const visibleTabs: { key: Tab; label: string; icon: any }[] = [
    { key: 'home', label: 'Home', icon: 'home' },
    ...(business.acceptingBookings ? [{ key: 'bookings' as Tab, label: preset.bookingPlural, icon: 'calendar' }] : []),
    { key: 'customers', label: preset.customerPlural, icon: 'people' },
    { key: 'manage', label: 'Manage', icon: 'settings' },
  ];

  return (
    <SafeAreaView style={s.root} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {tab === 'home' && (
          <View>
            <LinearGradient colors={['#1E3A8A', '#1D4ED8']} style={s.hero}>
              <View style={s.heroTop}>
                <View style={s.heroIcon}>
                  <Ionicons name={preset.icon as any} size={24} color="#FFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.heroName} numberOfLines={1}>{business.name}</Text>
                  <Text style={s.heroMeta}>{business.category} · {business.partner_id || 'Partner'}</Text>
                </View>
              </View>
              <View style={s.statusBar}>
                <View style={{ flex: 1 }}>
                  <Text style={s.statusTitle}>{business.acceptingBookings ? `Open for ${preset.bookingPlural}` : `${preset.bookingPlural} Paused`}</Text>
                  <Text style={s.statusSub}>{business.branch || business.km || 'Tap to toggle visibility'}</Text>
                </View>
                <Switch
                  value={business.acceptingBookings}
                  onValueChange={toggleAccepting}
                  trackColor={{ false: 'rgba(255,255,255,0.35)', true: '#22C55E' }}
                />
              </View>
            </LinearGradient>

            <View style={s.pad}>
              {/* First-Time Setup Checklist */}
              {showChecklist && (
                <TouchableOpacity onPress={() => setShowSettings(true)} style={s.checkCard}>
                  <Text style={s.checkTitle}>Complete Your Quick Setup</Text>
                  <Text style={s.checkItem}>1. Add your first {preset.service.toLowerCase()} (name, price, discount %)</Text>
                  <Text style={s.checkItem}>2. Set opening hours & slot duration</Text>
                  <Text style={s.checkItem}>3. Turn on "Accepting {preset.bookingPlural}"</Text>
                  <View style={s.checkBtn}>
                    <Text style={s.checkBtnText}>Set Up Now →</Text>
                  </View>
                </TouchableOpacity>
              )}

              {/* Verify 6-Digit Check-In Code CTA */}
              {business.supportsCodeVerify && (
                <TouchableOpacity onPress={() => setShowVerify(true)} style={s.verifyCard}>
                  <View style={s.verifyIcon}>
                    <Ionicons name="qr-code" size={24} color="#FFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.verifyTitle}>Verify {preset.customer} Code</Text>
                    <Text style={s.verifySub}>Enter the 6-digit in-app code shown at your counter</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={22} color="#1D4ED8" />
                </TouchableOpacity>
              )}

              {/* KPIs */}
              <View style={s.kpiRow}>
                <View style={s.kpi}>
                  <Text style={s.kpiVal}>{stats?.bookings.requested ?? 0}</Text>
                  <Text style={s.kpiLbl}>New Requests</Text>
                </View>
                <View style={s.kpi}>
                  <Text style={s.kpiVal}>{business.acceptingBookings ? (stats?.today_visits ?? 0) : (stats?.today.customers ?? 0)}</Text>
                  <Text style={s.kpiLbl}>Today</Text>
                </View>
                <View style={s.kpi}>
                  <Text style={s.kpiVal}>{formatInr(stats?.today.saved ?? 0)}</Text>
                  <Text style={s.kpiLbl}>Saved Today</Text>
                </View>
              </View>

              {/* Pending Requests */}
              {business.acceptingBookings && (
                <View style={{ marginTop: 18 }}>
                  <View style={s.secHead}>
                    <Text style={s.secTitle}>Pending Requests</Text>
                    <TouchableOpacity onPress={() => { setSegment('requested'); setTab('bookings'); }}>
                      <Text style={s.seeAll}>See all</Text>
                    </TouchableOpacity>
                  </View>
                  {pending.length === 0 ? (
                    <Text style={s.emptyTxt}>No pending requests right now.</Text>
                  ) : (
                    pending.slice(0, 3).map((b) => (
                      <View key={b.id} style={s.bCard}>
                        <Text style={s.bName}>{b.patient.name}</Text>
                        <Text style={s.bMeta}>{b.department} · {formatSlot(b.slot)}</Text>
                        {!!b.note && <Text style={s.bNote}>“{b.note}”</Text>}
                        <View style={s.bActions}>
                          <TouchableOpacity onPress={() => confirmBooking(b)} style={s.confirmBtn}>
                            <Text style={s.confirmTxt}>Confirm</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => setDeclineTarget(b)} style={s.declineBtn}>
                            <Text style={s.declineTxt}>Decline</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          </View>
        )}

        {tab === 'bookings' && (
          <View style={[s.pad, { paddingTop: 52 }]}>
            <Text style={s.pageTitle}>{preset.bookingPlural}</Text>
            <View style={s.segRow}>
              {(['requested', 'confirmed', 'past'] as Segment[]).map((seg) => {
                const on = segment === seg;
                const label = seg === 'requested' ? 'Requests' : seg === 'confirmed' ? 'Upcoming' : 'Past';
                return (
                  <TouchableOpacity key={seg} onPress={() => setSegment(seg)} style={[s.seg, on && s.segOn]}>
                    <Text style={[s.segTxt, on && s.segTxtOn]}>{label} ({stats?.bookings[seg] ?? 0})</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {bookings.length === 0 ? (
              <Text style={s.emptyTxt}>No {segment} {preset.bookingPlural.toLowerCase()} yet.</Text>
            ) : (
              bookings.map((b) => (
                <View key={b.id} style={s.bCard}>
                  <View style={s.bTop}>
                    <Text style={s.bName}>{b.patient.name}</Text>
                    <View style={s.pill}><Text style={s.pillTxt}>{b.status.toUpperCase()}</Text></View>
                  </View>
                  <Text style={s.bMeta}>{b.booking_no} · {b.department}</Text>
                  <Text style={s.bMeta}>{formatSlot(b.slot)}</Text>
                  {!!b.note && <Text style={s.bNote}>“{b.note}”</Text>}
                  {!!b.decline_reason && <Text style={[s.bNote, { color: '#DC2626' }]}>Reason: {b.decline_reason}</Text>}
                  <View style={s.bActions}>
                    {b.status === 'requested' && (
                      <TouchableOpacity onPress={() => confirmBooking(b)} style={s.confirmBtn}>
                        <Text style={s.confirmTxt}>Confirm</Text>
                      </TouchableOpacity>
                    )}
                    {(b.status === 'requested' || b.status === 'confirmed') && (
                      <TouchableOpacity onPress={() => setDeclineTarget(b)} style={s.declineBtn}>
                        <Text style={s.declineTxt}>Decline</Text>
                      </TouchableOpacity>
                    )}
                    {!!b.patient.phone && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`tel:${b.patient.phone}`).catch(() => {})}
                        style={s.callBtn}
                      >
                        <Ionicons name="call" size={16} color="#1D4ED8" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {tab === 'customers' && (
          <View style={[s.pad, { paddingTop: 52 }]}>
            <Text style={s.pageTitle}>{preset.customerPlural} & History</Text>
            <View style={s.kpiRow}>
              <View style={s.kpi}><Text style={s.kpiVal}>{stats?.month.customers ?? 0}</Text><Text style={s.kpiLbl}>This Month</Text></View>
              <View style={s.kpi}><Text style={s.kpiVal}>{formatInr(stats?.month.billed ?? 0)}</Text><Text style={s.kpiLbl}>Billed</Text></View>
              <View style={s.kpi}><Text style={s.kpiVal}>{formatInr(stats?.month.saved ?? 0)}</Text><Text style={s.kpiLbl}>Saved</Text></View>
            </View>
            <TextInput
              value={searchQ}
              onChangeText={setSearchQ}
              placeholder={`Search ${preset.customer.toLowerCase()} name or 6-digit code…`}
              style={s.search}
            />
            {records.length === 0 ? (
              <Text style={s.emptyTxt}>No completed records yet.</Text>
            ) : (
              records.map((r) => (
                <View key={r.id} style={s.bCard}>
                  <View style={s.bTop}>
                    <Text style={s.bName}>{r.customer.name}</Text>
                    <Text style={s.recAmt}>{formatInr(r.payable)}</Text>
                  </View>
                  <Text style={s.bMeta}>{r.record_no} · {r.service}</Text>
                  <Text style={s.bMeta}>Bill {formatInr(r.bill)} · Saved {formatInr(r.saved)} ({r.pct}%)</Text>
                </View>
              ))
            )}
          </View>
        )}

        {tab === 'manage' && (
          <View style={[s.pad, { paddingTop: 52 }]}>
            <Text style={s.pageTitle}>Manage Business</Text>
            {[
              { title: 'Edit Business Profile', sub: 'Banner, photos, category, offer, timing, distance, WhatsApp & OTP phone change', icon: 'storefront-outline', onPress: () => setShowProfile(true) },
              { title: `${preset.booking} Settings & ${preset.servicePlural}`, sub: 'Open/pause bookings, hours, slot gap, discount % & service list', icon: 'time-outline', onPress: () => setShowSettings(true) },
              { title: 'Team Members', sub: 'Add optional reception or helper phone numbers', icon: 'people-outline', onPress: () => { loadTeam(); setShowTeam(true); } },
            ].map((item) => (
              <TouchableOpacity key={item.title} onPress={item.onPress} style={s.menuCard}>
                <View style={s.menuIcon}>
                  <Ionicons name={item.icon as any} size={22} color="#1D4ED8" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.menuTitle}>{item.title}</Text>
                  <Text style={s.menuSub}>{item.sub}</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
              </TouchableOpacity>
            ))}

            <TouchableOpacity onPress={handleLogout} style={[s.menuCard, { marginTop: 20, borderColor: '#FECACA' }]}>
              <View style={[s.menuIcon, { backgroundColor: '#FEF2F2' }]}>
                <Ionicons name="log-out-outline" size={22} color="#DC2626" />
              </View>
              <Text style={[s.menuTitle, { color: '#DC2626' }]}>Log Out</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Bottom Tab Bar */}
      <View style={s.tabBar}>
        {visibleTabs.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} style={s.tabItem}>
              <Ionicons name={(active ? t.icon : `${t.icon}-outline`) as any} size={22} color={active ? '#1D4ED8' : '#64748B'} />
              <Text style={[s.tabLabel, active && s.tabLabelOn]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Modals */}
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

      {/* Decline Reason Dialog */}
      <Modal visible={!!declineTarget} transparent animationType="fade" onRequestClose={() => setDeclineTarget(null)}>
        <View style={s.overlay}>
          <View style={s.dialog}>
            <Text style={s.dialogTitle}>Decline {preset.booking}</Text>
            <View style={{ gap: 8, marginVertical: 12 }}>
              {DECLINE_REASONS.map((r) => (
                <TouchableOpacity key={r} onPress={() => setDeclineReason(r)} style={[s.reasonBtn, declineReason === r && s.reasonBtnOn]}>
                  <Text style={[s.reasonTxt, declineReason === r && { color: '#DC2626', fontWeight: '800' }]}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity onPress={() => setDeclineTarget(null)} style={[s.declineBtn, { flex: 1 }]}>
                <Text style={s.declineTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={submitDecline} style={[s.confirmBtn, { flex: 1, backgroundColor: '#DC2626' }]}>
                <Text style={s.confirmTxt}>Decline</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Team Modal */}
      <Modal visible={showTeam} animationType="slide" onRequestClose={() => setShowTeam(false)}>
        <View style={s.teamScreen}>
          <View style={s.teamHead}>
            <Text style={s.pageTitle}>Team Members</Text>
            <TouchableOpacity onPress={() => setShowTeam(false)} style={{ padding: 6 }}>
              <Ionicons name="close" size={24} color="#334155" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={s.pad}>
            {team.map((m) => (
              <View key={m.id} style={s.bCard}>
                <View style={s.bTop}>
                  <Text style={s.bName}>{m.name} {m.is_me ? '(You)' : ''}</Text>
                  {!m.is_me && (
                    <TouchableOpacity onPress={() => removeTeamMember(m.id)}>
                      <Ionicons name="trash-outline" size={18} color="#DC2626" />
                    </TouchableOpacity>
                  )}
                </View>
                <Text style={s.bMeta}>{m.phone} · {m.access.toUpperCase()}</Text>
              </View>
            ))}
            <View style={s.addTeam}>
              <Text style={s.secTitle}>Add Helper</Text>
              <TextInput value={memberName} onChangeText={setMemberName} placeholder="Name" style={s.search} />
              <TextInput value={memberPhone} onChangeText={setMemberPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile number" style={s.search} />
              <View style={s.segRow}>
                {(['verify', 'bookings', 'admin'] as const).map((a) => (
                  <TouchableOpacity key={a} onPress={() => setMemberAccess(a)} style={[s.seg, memberAccess === a && s.segOn]}>
                    <Text style={[s.segTxt, memberAccess === a && s.segTxtOn]}>{a.toUpperCase()}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity onPress={addTeamMember} style={[s.confirmBtn, { marginTop: 10 }]}>
                <Text style={s.confirmTxt}>Add Member</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC' },
  hero: { paddingTop: 52, paddingBottom: 22, paddingHorizontal: 18, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  heroName: { fontSize: 20, fontWeight: '800', color: '#FFF' },
  heroMeta: { fontSize: 12.5, color: '#DBEAFE', marginTop: 2 },
  statusBar: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  statusTitle: { fontSize: 14, fontWeight: '800', color: '#FFF' },
  statusSub: { fontSize: 12, color: '#DBEAFE', marginTop: 1 },
  pad: { padding: 16 },
  checkCard: { backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FCD34D', borderRadius: 16, padding: 14, marginBottom: 14 },
  checkTitle: { fontSize: 15, fontWeight: '800', color: '#92400E', marginBottom: 6 },
  checkItem: { fontSize: 13, color: '#78350F', marginBottom: 3 },
  checkBtn: { marginTop: 10, alignSelf: 'flex-start', backgroundColor: '#D97706', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  checkBtnText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  verifyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    marginBottom: 14,
  },
  verifyIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center' },
  verifyTitle: { fontSize: 15.5, fontWeight: '800', color: '#0F172A' },
  verifySub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  kpiRow: { flexDirection: 'row', gap: 10, marginVertical: 6 },
  kpi: { flex: 1, backgroundColor: '#FFF', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', alignItems: 'center' },
  kpiVal: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  kpiLbl: { fontSize: 11.5, color: '#64748B', marginTop: 2, fontWeight: '600' },
  secHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  secTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  seeAll: { fontSize: 13, fontWeight: '700', color: '#1D4ED8' },
  emptyTxt: { fontSize: 13.5, color: '#64748B', textAlign: 'center', marginTop: 18 },
  pageTitle: { fontSize: 24, fontWeight: '800', color: '#0F172A', marginBottom: 12 },
  segRow: { flexDirection: 'row', gap: 6, backgroundColor: '#E2E8F0', padding: 4, borderRadius: 14, marginBottom: 12 },
  seg: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segOn: { backgroundColor: '#FFF' },
  segTxt: { fontSize: 12, fontWeight: '700', color: '#64748B' },
  segTxtOn: { color: '#0F172A' },
  bCard: { backgroundColor: '#FFF', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 10 },
  bTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bName: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  bMeta: { fontSize: 12.5, color: '#64748B', marginTop: 3 },
  bNote: { fontSize: 12.5, color: '#334155', marginTop: 6, fontStyle: 'italic' },
  bActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  confirmBtn: { flex: 1, backgroundColor: '#1D4ED8', paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  confirmTxt: { color: '#FFF', fontWeight: '800', fontSize: 13.5 },
  declineBtn: { flex: 1, backgroundColor: '#F1F5F9', paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  declineTxt: { color: '#334155', fontWeight: '700', fontSize: 13.5 },
  callBtn: { paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10, backgroundColor: '#EFF6FF' },
  pill: { backgroundColor: '#EFF6FF', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  pillTxt: { fontSize: 10, fontWeight: '800', color: '#1D4ED8' },
  recAmt: { fontSize: 15, fontWeight: '800', color: '#16A34A' },
  search: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, marginVertical: 8 },
  menuCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFF', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 10 },
  menuIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  menuTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  menuSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  tabBar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingVertical: 8 },
  tabItem: { flex: 1, alignItems: 'center', gap: 2 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  tabLabelOn: { color: '#1D4ED8', fontWeight: '800' },
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: 20 },
  dialog: { backgroundColor: '#FFF', borderRadius: 18, padding: 18 },
  dialogTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  reasonBtn: { padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' },
  reasonBtnOn: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  reasonTxt: { fontSize: 14, color: '#334155', fontWeight: '600' },
  teamScreen: { flex: 1, backgroundColor: '#F8FAFC' },
  teamHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 52, paddingHorizontal: 16, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  addTeam: { marginTop: 12, backgroundColor: '#FFF', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0' },
});
