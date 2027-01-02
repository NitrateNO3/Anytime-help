import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit2,
  Home,
  LogOut,
  Phone,
  Plus,
  QrCode,
  Search,
  Settings,
  Store,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  clearPartnerSession,
  formatInr,
  formatSlot,
  getPartnerToken,
  partnerApi,
  savePartnerSession,
  type PartnerBooking,
  type PartnerBusiness,
  type PartnerRecord,
  type PartnerService,
  type PartnerStats,
  type PartnerTeamMember,
} from './api';
import { BUSINESS_CATEGORIES, DAYS_OF_WEEK, getCategoryPreset, SLOT_DURATIONS } from './presets';
import './PartnerDashboard.css';

// Loaded only when opened: it brings the chart library with it
const PartnerAnalytics = lazy(() => import('./PartnerAnalytics'));

type Tab = 'home' | 'bookings' | 'customers' | 'analytics' | 'manage';
type Segment = 'requested' | 'confirmed' | 'past';
type ManageSection = 'menu' | 'profile' | 'settings' | 'team';

const DECLINE_REASONS = ['Slot unavailable', 'Shop closed', 'Fully booked', 'Please reschedule'];

export default function PartnerDashboard() {
  const navigate = useNavigate();
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [business, setBusiness] = useState<PartnerBusiness | null>(null);
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('home');
  const [segment, setSegment] = useState<Segment>('requested');
  const [manageSection, setManageSection] = useState<ManageSection>('menu');

  const [pending, setPending] = useState<PartnerBooking[]>([]);
  const [bookings, setBookings] = useState<PartnerBooking[]>([]);
  const [records, setRecords] = useState<PartnerRecord[]>([]);
  const [searchQ, setSearchQ] = useState('');

  // Verify Code modal
  const [showVerify, setShowVerify] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [matched, setMatched] = useState<any>(null);
  const [selServiceId, setSelServiceId] = useState('');
  const [billAmt, setBillAmt] = useState('');
  const [receipt, setReceipt] = useState<PartnerRecord | null>(null);

  // Decline modal
  const [declineTarget, setDeclineTarget] = useState<PartnerBooking | null>(null);
  const [declineReason, setDeclineReason] = useState(DECLINE_REASONS[0]);

  // Edit Profile form
  const [pCat, setPCat] = useState('Services');
  const [pOffer, setPOffer] = useState('');
  const [pMeta, setPMeta] = useState('');
  const [pHours, setPHours] = useState('');
  const [pKm, setPKm] = useState('');
  const [pBranch, setPBranch] = useState('');
  const [pWhatsapp, setPWhatsapp] = useState('');
  const [pImages, setPImages] = useState<string[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);

  // OTP phone change
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneStep, setPhoneStep] = useState<'PHONE' | 'OTP'>('PHONE');
  const [phoneBusy, setPhoneBusy] = useState(false);

  // Booking settings form
  const [sAccept, setSAccept] = useState(false);
  const [sVerify, setSVerify] = useState(true);
  const [sMode, setSMode] = useState<'time_slot' | 'time_window'>('time_slot');
  const [sDur, setSDur] = useState<15 | 30 | 45 | 60>(30);
  const [sOpen, setSOpen] = useState('09:00');
  const [sClose, setSClose] = useState('21:00');
  const [sClosedDays, setSClosedDays] = useState<string[]>([]);
  const [sServices, setSServices] = useState<PartnerService[]>([]);
  const [svcName, setSvcName] = useState('');
  const [svcAmt, setSvcAmt] = useState('');
  const [svcMin, setSvcMin] = useState('30');
  const [svcPct, setSvcPct] = useState('0');
  const [savingSettings, setSavingSettings] = useState(false);

  // Team
  const [team, setTeam] = useState<PartnerTeamMember[]>([]);
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');

  const preset = getCategoryPreset(business?.category);

  const syncForms = (b: PartnerBusiness) => {
    setPCat(b.category || 'Services');
    setPOffer(b.offer || '');
    setPMeta(b.meta || '');
    setPHours(b.hours || '');
    setPKm(b.km || '');
    setPBranch(b.branch || '');
    setPWhatsapp(b.whatsapp || '');
    setPImages(Array.isArray(b.images) ? b.images : (b.image ? [b.image] : []));
    setSAccept(Boolean(b.acceptingBookings));
    setSVerify(b.supportsCodeVerify !== false);
    setSMode(b.bookingMode || 'time_slot');
    setSDur(b.slotDurationMin || 30);
    setSOpen(b.workingHours?.open || '09:00');
    setSClose(b.workingHours?.close || '21:00');
    setSClosedDays(b.workingHours?.closedDays || []);
    setSServices(Array.isArray(b.services) ? b.services : []);
  };

  const loadWorkspace = useCallback(async (knownId?: string | null) => {
    if (!getPartnerToken()) {
      navigate('/login', { replace: true });
      return;
    }
    try {
      let id = knownId || businessId;
      if (!id) {
        const ws = await partnerApi.get('/workspaces');
        const first = ws.data?.workspaces?.[0]?.business;
        if (!first) {
          toast.error('No business linked to this phone number');
          clearPartnerSession();
          navigate('/login', { replace: true });
          return;
        }
        id = first.id;
        setBusinessId(id);
      }
      const data = await partnerApi.get(`/${id}`);
      setBusiness(data.data.business);
      setStats(data.data.stats);
      setIsOwner(Boolean(data.data.me?.is_owner));
      syncForms(data.data.business);

      const reqs = await partnerApi.get(`/${id}/bookings?status=requested`).catch(() => ({ data: { items: [] } }));
      setPending(reqs.data?.items || []);

      const recs = await partnerApi.get(`/${id}/discounts?q=${encodeURIComponent(searchQ)}`).catch(() => ({ data: { items: [] } }));
      setRecords(recs.data?.items || []);
    } catch (err: any) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        clearPartnerSession();
        navigate('/login', { replace: true });
      } else {
        toast.error('Could not load dashboard');
      }
    } finally {
      setLoading(false);
    }
  }, [businessId, navigate, searchQ]);

  const loadBookings = useCallback(async (seg: Segment) => {
    if (!businessId) return;
    const res = await partnerApi.get(`/${businessId}/bookings?status=${seg}`).catch(() => ({ data: { items: [] } }));
    setBookings(res.data?.items || []);
  }, [businessId]);

  const loadTeam = useCallback(async () => {
    if (!businessId) return;
    const res = await partnerApi.get(`/${businessId}/team`).catch(() => ({ data: [] }));
    setTeam(Array.isArray(res.data) ? res.data : []);
  }, [businessId]);

  useEffect(() => {
    loadWorkspace();
  }, []);

  useEffect(() => {
    if (tab === 'bookings' && businessId) loadBookings(segment);
  }, [tab, segment, businessId, loadBookings]);

  useEffect(() => {
    if (tab === 'customers' && businessId) {
      const id = setTimeout(() => {
        partnerApi.get(`/${businessId}/discounts?q=${encodeURIComponent(searchQ)}`)
          .then((r) => setRecords(r.data?.items || []))
          .catch(() => {});
      }, 250);
      return () => clearTimeout(id);
    }
  }, [searchQ, tab, businessId]);

  const handleLogout = () => {
    clearPartnerSession();
    navigate('/login', { replace: true });
  };

  const toggleAccepting = async () => {
    if (!business) return;
    const next = !business.acceptingBookings;
    if (next && (!business.services || business.services.length === 0)) {
      toast.error(`Add at least one ${preset.service.toLowerCase()} first`);
      setTab('manage');
      setManageSection('settings');
      return;
    }
    try {
      const res = await partnerApi.put(`/${business.id}/settings`, { acceptingBookings: next });
      setBusiness(res.data.business);
      syncForms(res.data.business);
      toast.success(next ? `${preset.bookingPlural} are now Open` : `${preset.bookingPlural} Paused`);
      if (!next && tab === 'bookings') setTab('home');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not update');
    }
  };

  const confirmBooking = async (b: PartnerBooking) => {
    if (!businessId) return;
    try {
      await partnerApi.post(`/${businessId}/bookings/${b.id}/confirm`);
      toast.success(`${preset.booking} confirmed`);
      loadWorkspace();
      if (tab === 'bookings') loadBookings(segment);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not confirm');
    }
  };

  const submitDecline = async () => {
    if (!businessId || !declineTarget) return;
    try {
      await partnerApi.post(`/${businessId}/bookings/${declineTarget.id}/decline`, { reason: declineReason });
      toast.success(`${preset.booking} declined`);
      setDeclineTarget(null);
      loadWorkspace();
      if (tab === 'bookings') loadBookings(segment);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not decline');
    }
  };

  const handleVerify = async () => {
    if (!business) return;
    const clean = verifyCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      toast.error('Enter the 6-digit code');
      return;
    }
    setVerifyBusy(true);
    try {
      const res = await partnerApi.post(`/${business.id}/verify`, { code: clean });
      setMatched(res.data);
      const bookSvc = res.data.booking
        ? res.data.services.find((sv: PartnerService) => sv.name === res.data.booking.department)
        : res.data.services[0];
      const chosen = bookSvc || res.data.services[0];
      if (chosen) {
        setSelServiceId(chosen.id || '');
        setBillAmt(chosen.amount ? String(chosen.amount) : '');
      }
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Invalid or expired code');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleApplyDiscount = async () => {
    if (!business || !matched) return;
    if (!selServiceId || !(Number(billAmt) > 0)) {
      toast.error(`Select a ${preset.service.toLowerCase()} and enter bill amount`);
      return;
    }
    setVerifyBusy(true);
    try {
      const res = await partnerApi.post(`/${business.id}/discounts`, {
        code: matched.code,
        service_id: selServiceId,
        bill: Number(billAmt),
      });
      setReceipt(res.data);
      loadWorkspace();
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not complete');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (pImages.length >= 5) {
      toast.error('Max 5 photos allowed (1 banner + 4 gallery)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPImages((prev) => [...prev, reader.result as string]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const saveProfile = async () => {
    if (!business) return;
    setSavingProfile(true);
    try {
      const res = await partnerApi.put(`/${business.id}/settings`, {
        category: pCat,
        offer: pOffer.trim(),
        meta: pMeta.trim(),
        hours: pHours.trim(),
        km: pKm.trim(),
        branch: pBranch.trim(),
        whatsapp: pWhatsapp.trim(),
        images: pImages,
      });
      setBusiness(res.data.business);
      syncForms(res.data.business);
      toast.success('Business profile saved');
      setManageSection('menu');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not save profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const sendPhoneOtp = async () => {
    if (!business) return;
    const clean = newPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(clean)) {
      toast.error('Enter a valid 10-digit mobile number');
      return;
    }
    setPhoneBusy(true);
    try {
      const res = await partnerApi.post(`/${business.id}/phone/send-otp`, { new_phone: clean });
      setPhoneStep('OTP');
      toast.success(res.data?.msg || 'OTP sent to new number');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not send OTP');
    } finally {
      setPhoneBusy(false);
    }
  };

  const verifyPhoneOtp = async () => {
    if (!business) return;
    const clean = newPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^\d{6}$/.test(phoneOtp.trim())) {
      toast.error('Enter the 6-digit OTP');
      return;
    }
    setPhoneBusy(true);
    try {
      const res = await partnerApi.post(`/${business.id}/phone/verify-otp`, { new_phone: clean, otp: phoneOtp.trim() });
      if (res.data.token) savePartnerSession(res.data.token, res.data.user, res.data.partner_workspaces || []);
      setBusiness({ ...business, phone: clean });
      setShowPhoneModal(false);
      setPhoneStep('PHONE');
      setNewPhone('');
      setPhoneOtp('');
      toast.success('Login phone updated');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Verification failed');
    } finally {
      setPhoneBusy(false);
    }
  };

  const addService = () => {
    if (!svcName.trim()) {
      toast.error(`Enter ${preset.service.toLowerCase()} name`);
      return;
    }
    const pct = Number(svcPct || 0);
    if (!(pct >= 0 && pct <= 100)) {
      toast.error('Discount must be between 0 and 100%');
      return;
    }
    setSServices((prev) => [
      ...prev,
      { name: svcName.trim(), amount: Math.max(0, Number(svcAmt || 0)), duration_min: Math.max(5, Number(svcMin || 30)), pct, min_bill: 0 },
    ]);
    setSvcName('');
    setSvcAmt('');
    setSvcMin('30');
    setSvcPct('0');
  };

  const saveSettings = async () => {
    if (!business) return;
    if (sAccept && sServices.length === 0) {
      toast.error(`Add at least one ${preset.service.toLowerCase()} first`);
      return;
    }
    setSavingSettings(true);
    try {
      const res = await partnerApi.put(`/${business.id}/settings`, {
        acceptingBookings: sAccept,
        supportsCodeVerify: sVerify,
        bookingMode: sMode,
        slotDurationMin: sDur,
        workingHours: { open: sOpen.trim(), close: sClose.trim(), closedDays: sClosedDays },
        services: sServices.map((sv) => ({
          ...(sv.id ? { _id: sv.id } : {}),
          name: sv.name,
          amount: Number(sv.amount || 0),
          duration_min: Number(sv.duration_min || 30),
          pct: Number(sv.pct || 0),
          min_bill: Number(sv.min_bill || 0),
        })),
      });
      setBusiness(res.data.business);
      syncForms(res.data.business);
      toast.success('Booking settings saved');
      setManageSection('menu');
      if (!res.data.business.acceptingBookings && tab === 'bookings') setTab('home');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const addMember = async () => {
    if (!businessId || !mName.trim() || !mPhone.trim()) {
      toast.error('Enter both name and 10-digit phone number');
      return;
    }
    try {
      await partnerApi.post(`/${businessId}/team`, { name: mName.trim(), phone: mPhone.trim(), title: 'Staff', access: 'bookings' });
      setMName('');
      setMPhone('');
      loadTeam();
      toast.success('Team member added');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not add member');
    }
  };

  const saveEditMember = async () => {
    if (!businessId || !editId || !editName.trim() || !editPhone.trim()) {
      toast.error('Enter both name and 10-digit phone number');
      return;
    }
    try {
      await partnerApi.put(`/${businessId}/team/${editId}`, { name: editName.trim(), phone: editPhone.trim() });
      setEditId(null);
      loadTeam();
      toast.success('Team member updated');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not update member');
    }
  };

  const removeMember = async (memberId: string) => {
    if (!businessId) return;
    try {
      await partnerApi.delete(`/${businessId}/team/${memberId}`);
      loadTeam();
      toast.success('Member removed');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not remove member');
    }
  };

  if (loading || !business) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', fontWeight: 600 }}>
        Loading your business dashboard…
      </div>
    );
  }

  const showChecklist = !business.services || business.services.length === 0;

  return (
    <div className="pd-shell">
      <aside className="pd-sidebar">
        <div className="pd-brand">
          <div className="pd-brand-icon"><Store size={20} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="pd-brand-name">{business.name}</div>
            <div className="pd-brand-sub">{business.category} · {business.partner_id || 'Partner'}</div>
          </div>
        </div>

        <nav className="pd-nav">
          <button className={`pd-nav-btn ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>
            <Home size={18} /> Home
          </button>
          {business.acceptingBookings && (
            <button className={`pd-nav-btn ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
              <Calendar size={18} /> {preset.bookingPlural}
              {(stats?.bookings.requested || 0) > 0 && <span className="pd-badge">{stats?.bookings.requested}</span>}
            </button>
          )}
          <button className={`pd-nav-btn ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>
            <Users size={18} /> {preset.customerPlural}
          </button>
          {isOwner && (
            <button className={`pd-nav-btn ${tab === 'analytics' ? 'active' : ''}`} onClick={() => setTab('analytics')}>
              <BarChart3 size={18} /> Analytics
            </button>
          )}
          <button className={`pd-nav-btn ${tab === 'manage' ? 'active' : ''}`} onClick={() => { setTab('manage'); setManageSection('menu'); }}>
            <Settings size={18} /> Manage
          </button>
        </nav>

        <button className="pd-logout-btn" onClick={handleLogout}>
          <LogOut size={17} /> Log Out
        </button>
      </aside>

      <main className="pd-main">
        {tab === 'home' && (
          <>
            <div className="pd-hero">
              <div>
                <h1 className="pd-hero-title">{business.name}</h1>
                <div className="pd-hero-sub">{business.category} · {business.branch || business.km || business.partner_id}</div>
              </div>
              <div className="pd-switch-pill">
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>
                    {business.acceptingBookings ? `Open for ${preset.bookingPlural}` : `${preset.bookingPlural} Paused`}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#DBEAFE' }}>Toggle resident bookings</div>
                </div>
                <button className={`pd-toggle ${business.acceptingBookings ? 'on' : ''}`} onClick={toggleAccepting} aria-label="Toggle bookings">
                  <span className="pd-toggle-knob" />
                </button>
              </div>
            </div>

            {showChecklist && (
              <div className="pd-check">
                <div style={{ fontSize: 16, fontWeight: 800, color: '#92400E', marginBottom: 8 }}>Finish Setting Up Your Business</div>
                <div style={{ fontSize: 13.5, color: '#78350F', lineHeight: 1.7 }}>
                  1. Add your first {preset.service.toLowerCase()} (name, price, discount %)<br />
                  2. Set opening hours & slot duration<br />
                  3. Turn on Accepting {preset.bookingPlural}
                </div>
                <button className="pd-btn" style={{ marginTop: 12, background: '#D97706' }} onClick={() => { setTab('manage'); setManageSection('settings'); }}>
                  Set Up Now
                </button>
              </div>
            )}

            {business.supportsCodeVerify && (
              <button className="pd-verify-cta" onClick={() => { setVerifyCode(''); setMatched(null); setReceipt(null); setShowVerify(true); }}>
                <div className="pd-verify-icon"><QrCode size={24} /></div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A' }}>Verify {preset.customer} Code</div>
                  <div style={{ fontSize: 13, color: '#64748B' }}>Enter the 6-digit in-app code shown at your counter (no SMS needed)</div>
                </div>
                <ChevronRight size={20} color="#1D4ED8" />
              </button>
            )}

            <div className="pd-kpis">
              <div className="pd-kpi"><div className="pd-kpi-val">{stats?.bookings.requested ?? 0}</div><div className="pd-kpi-lbl">New Requests</div></div>
              <div className="pd-kpi"><div className="pd-kpi-val">{business.acceptingBookings ? (stats?.today_visits ?? 0) : (stats?.today.customers ?? 0)}</div><div className="pd-kpi-lbl">Today</div></div>
              <div className="pd-kpi"><div className="pd-kpi-val">{formatInr(stats?.today.saved ?? 0)}</div><div className="pd-kpi-lbl">Saved Today</div></div>
            </div>

            {business.acceptingBookings && (
              <div className="pd-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Pending Requests</h3>
                  <button className="pd-btn soft" onClick={() => { setSegment('requested'); setTab('bookings'); }}>See all</button>
                </div>
                {pending.length === 0 ? (
                  <div style={{ color: '#64748B', fontSize: 14 }}>No pending requests right now.</div>
                ) : (
                  pending.slice(0, 4).map((b) => (
                    <div key={b.id} style={{ border: '1px solid #E2E8F0', borderRadius: 14, padding: 14, marginBottom: 10, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 15 }}>{b.patient.name}</div>
                        <div style={{ fontSize: 13, color: '#64748B' }}>{b.booking_no} · {b.department} · {formatSlot(b.slot)}</div>
                        {b.note && <div style={{ fontSize: 12.5, color: '#475569', fontStyle: 'italic', marginTop: 4 }}>“{b.note}”</div>}
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="pd-btn" onClick={() => confirmBooking(b)}>Confirm</button>
                        <button className="pd-btn soft" onClick={() => setDeclineTarget(b)}>Decline</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}

        {tab === 'bookings' && (
          <>
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 14px' }}>{preset.bookingPlural}</h1>
            <div className="pd-segs">
              {(['requested', 'confirmed', 'past'] as Segment[]).map((seg) => (
                <button key={seg} className={`pd-seg ${segment === seg ? 'active' : ''}`} onClick={() => setSegment(seg)}>
                  {seg === 'requested' ? 'Requests' : seg === 'confirmed' ? 'Upcoming' : 'Past'} ({stats?.bookings[seg] ?? 0})
                </button>
              ))}
            </div>
            {bookings.length === 0 ? (
              <div className="pd-card" style={{ color: '#64748B' }}>No {segment} {preset.bookingPlural.toLowerCase()} yet.</div>
            ) : (
              bookings.map((b) => (
                <div key={b.id} className="pd-card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 15.5 }}>{b.patient.name}</strong>
                      <span className="pd-pill">{b.status.toUpperCase()}</span>
                    </div>
                    <div style={{ fontSize: 13, color: '#64748B', marginTop: 4 }}>{b.booking_no} · {b.department} · {formatSlot(b.slot)}</div>
                    {b.note && <div style={{ fontSize: 13, color: '#334155', fontStyle: 'italic', marginTop: 4 }}>“{b.note}”</div>}
                    {b.decline_reason && <div style={{ fontSize: 13, color: '#DC2626', marginTop: 4 }}>Reason: {b.decline_reason}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {b.status === 'requested' && <button className="pd-btn" onClick={() => confirmBooking(b)}>Confirm</button>}
                    {(b.status === 'requested' || b.status === 'confirmed') && <button className="pd-btn soft" onClick={() => setDeclineTarget(b)}>Decline</button>}
                    {b.patient.phone && (
                      <a href={`tel:${b.patient.phone}`} className="pd-btn soft" style={{ textDecoration: 'none' }}><Phone size={15} /></a>
                    )}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'customers' && (
          <>
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 14px' }}>{preset.customerPlural} & History</h1>
            <div className="pd-kpis">
              <div className="pd-kpi"><div className="pd-kpi-val">{stats?.month.customers ?? 0}</div><div className="pd-kpi-lbl">This Month</div></div>
              <div className="pd-kpi"><div className="pd-kpi-val">{formatInr(stats?.month.billed ?? 0)}</div><div className="pd-kpi-lbl">Total Billed</div></div>
              <div className="pd-kpi"><div className="pd-kpi-val">{formatInr(stats?.month.saved ?? 0)}</div><div className="pd-kpi-lbl">Total Saved</div></div>
            </div>
            <div className="pd-card">
              <div style={{ position: 'relative', marginBottom: 14 }}>
                <Search size={16} color="#64748B" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
                <input className="pd-input" style={{ paddingLeft: 36 }} placeholder="Search by name or 6-digit code…" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
              </div>
              {records.length === 0 ? (
                <div style={{ color: '#64748B', fontSize: 14 }}>No completed records yet.</div>
              ) : (
                records.map((r) => (
                  <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid #F1F5F9' }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14.5 }}>{r.customer.name}</div>
                      <div style={{ fontSize: 12.5, color: '#64748B' }}>{r.record_no} · {r.service}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 800, color: '#16A34A' }}>{formatInr(r.payable)}</div>
                      <div style={{ fontSize: 12, color: '#64748B' }}>Bill {formatInr(r.bill)} · Saved {formatInr(r.saved)} ({r.pct}%)</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {tab === 'analytics' && isOwner && (
          <Suspense fallback={<div className="pd-card">Loading your numbers…</div>}>
            <PartnerAnalytics
              business={business}
              preset={preset}
              onOpenBookings={() => { setSegment('requested'); setTab('bookings'); }}
              onOpenManage={(section) => { setTab('manage'); setManageSection(section); }}
            />
          </Suspense>
        )}

        {tab === 'manage' && manageSection === 'menu' && (
          <>
            <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 14px' }}>Manage Business</h1>
            {[
              { key: 'profile' as const, title: 'Edit Business Profile', sub: 'Banner, photos, category, offer, timing, distance, WhatsApp & OTP phone change', icon: Store },
              { key: 'settings' as const, title: `${preset.booking} Settings & ${preset.servicePlural}`, sub: 'Open/pause bookings, hours, slot duration, discount % & service list', icon: Clock },
              { key: 'team' as const, title: 'Team Members', sub: 'View, add, edit name/phone or remove staff members', icon: Users },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  className="pd-verify-cta"
                  onClick={() => {
                    setManageSection(item.key);
                    if (item.key === 'team') loadTeam();
                  }}
                >
                  <div className="pd-verify-icon" style={{ background: '#EFF6FF', color: '#1D4ED8' }}><Icon size={22} /></div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15.5, fontWeight: 800, color: '#0F172A' }}>{item.title}</div>
                    <div style={{ fontSize: 13, color: '#64748B' }}>{item.sub}</div>
                  </div>
                  <ChevronRight size={20} color="#94A3B8" />
                </button>
              );
            })}
          </>
        )}

        {tab === 'manage' && manageSection === 'profile' && (
          <div className="pd-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Edit Business Profile</h2>
              <button className="pd-btn soft" onClick={() => setManageSection('menu')}>Back</button>
            </div>

            <label className="pd-label">Banner & Gallery Photos ({pImages.length}/5)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
              {pImages.map((src, idx) => (
                <div key={idx} className="pd-thumb">
                  <img src={src} alt="" />
                  <button
                    onClick={() => setPImages((prev) => prev.filter((_, i) => i !== idx))}
                    style={{ position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: '50%', border: 'none', background: '#DC2626', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              {pImages.length < 5 && (
                <label className="pd-thumb" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, cursor: 'pointer', background: '#EFF6FF', color: '#1D4ED8', borderStyle: 'dashed', borderColor: '#93C5FD' }}>
                  <Upload size={18} />
                  <span style={{ fontSize: 11, fontWeight: 700 }}>Upload</span>
                  <input type="file" accept="image/*" hidden onChange={handleImageUpload} />
                </label>
              )}
            </div>

            <label className="pd-label">Category</label>
            <div className="pd-chips">
              {BUSINESS_CATEGORIES.map((c) => (
                <button key={c} type="button" className={`pd-chip ${pCat === c ? 'active' : ''}`} onClick={() => setPCat(c)}>{c}</button>
              ))}
            </div>

            <div className="pd-grid-2">
              <div><label className="pd-label">Promotion / Offer</label><input className="pd-input" value={pOffer} onChange={(e) => setPOffer(e.target.value)} /></div>
              <div><label className="pd-label">Timing / Subtitle</label><input className="pd-input" value={pMeta} onChange={(e) => setPMeta(e.target.value)} /></div>
              <div><label className="pd-label">Display Hours</label><input className="pd-input" value={pHours} onChange={(e) => setPHours(e.target.value)} /></div>
              <div><label className="pd-label">Distance / Market Label</label><input className="pd-input" value={pKm} onChange={(e) => setPKm(e.target.value)} /></div>
              <div><label className="pd-label">Branch / Address</label><input className="pd-input" value={pBranch} onChange={(e) => setPBranch(e.target.value)} /></div>
              <div><label className="pd-label">Contact WhatsApp</label><input className="pd-input" value={pWhatsapp} onChange={(e) => setPWhatsapp(e.target.value)} /></div>
            </div>

            <div style={{ marginTop: 18, padding: 14, borderRadius: 14, background: '#EFF6FF', border: '1px solid #BFDBFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#1E40AF' }}>Owner Login Phone</div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>+91 {business.phone}</div>
              </div>
              <button className="pd-btn" onClick={() => { setPhoneStep('PHONE'); setNewPhone(''); setPhoneOtp(''); setShowPhoneModal(true); }}>Change (OTP)</button>
            </div>

            <div className="pd-ro">
              <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', marginBottom: 6 }}>Managed by Super Admin (Read-Only)</div>
              <div className="pd-ro-row"><span>Partner ID</span><strong>{business.partner_id || '—'}</strong></div>
              <div className="pd-ro-row"><span>Rating</span><strong>★ {business.rating || '4.5'}</strong></div>
              <div className="pd-ro-row"><span>Visibility Area</span><strong>{business.isUniversal ? 'Universal (All Areas)' : (business.area || 'Local Area')}</strong></div>
              <div className="pd-ro-row"><span>Status</span><strong>{business.isActive ? 'Active' : 'Suspended'}</strong></div>
              <div className="pd-ro-row"><span>Ranking Order</span><strong>#{business.sortOrder ?? 0}</strong></div>
            </div>

            <button className="pd-btn" style={{ marginTop: 18 }} disabled={savingProfile} onClick={saveProfile}>
              {savingProfile ? 'Saving…' : 'Save Profile Changes'}
            </button>
          </div>
        )}

        {tab === 'manage' && manageSection === 'settings' && (
          <div className="pd-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{preset.booking} Settings & {preset.servicePlural}</h2>
              <button className="pd-btn soft" onClick={() => setManageSection('menu')}>Back</button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid #E2E8F0' }}>
              <div><strong>Accepting {preset.bookingPlural}</strong><div style={{ fontSize: 12.5, color: '#64748B' }}>Show "Book a Slot" to residents</div></div>
              <button className={`pd-toggle dark ${sAccept ? 'on' : ''}`} onClick={() => setSAccept((v) => !v)}><span className="pd-toggle-knob" /></button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid #E2E8F0' }}>
              <div><strong>6-Digit Check-In Code</strong><div style={{ fontSize: 12.5, color: '#64748B' }}>Verify arriving {preset.customerPlural.toLowerCase()} with in-app code</div></div>
              <button className={`pd-toggle dark ${sVerify ? 'on' : ''}`} onClick={() => setSVerify((v) => !v)}><span className="pd-toggle-knob" /></button>
            </div>

            <label className="pd-label">Booking Mode</label>
            <div className="pd-chips">
              <button className={`pd-chip ${sMode === 'time_slot' ? 'active' : ''}`} onClick={() => setSMode('time_slot')}>Exact Time Slots</button>
              <button className={`pd-chip ${sMode === 'time_window' ? 'active' : ''}`} onClick={() => setSMode('time_window')}>Time Windows</button>
            </div>

            {sMode === 'time_slot' && (
              <>
                <label className="pd-label">Slot Duration (minutes)</label>
                <div className="pd-chips">
                  {SLOT_DURATIONS.map((d) => (
                    <button key={d} className={`pd-chip ${sDur === d ? 'active' : ''}`} onClick={() => setSDur(d)}>{d}m</button>
                  ))}
                </div>
              </>
            )}

            <div className="pd-grid-2">
              <div><label className="pd-label">Opens (HH:MM)</label><input className="pd-input" value={sOpen} onChange={(e) => setSOpen(e.target.value)} /></div>
              <div><label className="pd-label">Closes (HH:MM)</label><input className="pd-input" value={sClose} onChange={(e) => setSClose(e.target.value)} /></div>
            </div>

            <label className="pd-label">Closed Days</label>
            <div className="pd-chips">
              {DAYS_OF_WEEK.map((d) => {
                const closed = sClosedDays.includes(d);
                return (
                  <button key={d} className={`pd-chip ${closed ? 'closed' : ''}`} onClick={() => setSClosedDays((prev) => closed ? prev.filter((x) => x !== d) : [...prev, d])}>{d}</button>
                );
              })}
            </div>

            <label className="pd-label">{preset.servicePlural} ({sServices.length})</label>
            {sServices.map((sv, idx) => (
              <div key={sv.id || idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid #E2E8F0', borderRadius: 10, marginBottom: 8 }}>
                <div>
                  <strong>{sv.name}</strong>
                  <div style={{ fontSize: 12.5, color: '#64748B' }}>₹{sv.amount} · {sv.duration_min} min · {sv.pct}% off</div>
                </div>
                <button className="pd-btn soft" onClick={() => setSServices((prev) => prev.filter((_, i) => i !== idx))}><Trash2 size={15} color="#DC2626" /></button>
              </div>
            ))}

            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 12, padding: 14, marginTop: 10 }}>
              <div style={{ fontWeight: 800, fontSize: 13.5, color: '#1E40AF', marginBottom: 8 }}>Add {preset.service}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto', gap: 8 }}>
                <input className="pd-input" placeholder="Name" value={svcName} onChange={(e) => setSvcName(e.target.value)} />
                <input className="pd-input" type="number" placeholder="Price ₹" value={svcAmt} onChange={(e) => setSvcAmt(e.target.value)} />
                <input className="pd-input" type="number" placeholder="Min" value={svcMin} onChange={(e) => setSvcMin(e.target.value)} />
                <input className="pd-input" type="number" placeholder="Disc %" value={svcPct} onChange={(e) => setSvcPct(e.target.value)} />
                <button className="pd-btn" onClick={addService}><Plus size={16} /></button>
              </div>
            </div>

            <button className="pd-btn" style={{ marginTop: 18 }} disabled={savingSettings} onClick={saveSettings}>
              {savingSettings ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        )}

        {tab === 'manage' && manageSection === 'team' && (
          <div className="pd-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Team Members</h2>
              <button className="pd-btn soft" onClick={() => setManageSection('menu')}>Back</button>
            </div>
            {team.map((m) => (
              <div key={m.id} style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: 12, marginBottom: 10 }}>
                {editId === m.id ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <input className="pd-input" style={{ flex: 1 }} value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Name" />
                    <input className="pd-input" style={{ flex: 1 }} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="10-digit phone" />
                    <button className="pd-btn soft" onClick={() => setEditId(null)}>Cancel</button>
                    <button className="pd-btn" onClick={saveEditMember}>Save</button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{m.name} {m.is_owner ? '(Owner)' : ''}</strong>
                      <div style={{ fontSize: 12.5, color: '#64748B' }}>{m.phone}</div>
                    </div>
                    {m.is_owner ? (
                      <span className="pd-pill">Owner</span>
                    ) : (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="pd-btn soft" onClick={() => { setEditId(m.id); setEditName(m.name); setEditPhone(m.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')); }}>
                          <Edit2 size={14} />
                        </button>
                        <button className="pd-btn soft" onClick={() => removeMember(m.id)}>
                          <Trash2 size={14} color="#DC2626" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 12, padding: 14, marginTop: 14 }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>Add Team Member</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <input className="pd-input" style={{ flex: 1 }} placeholder="Member name *" value={mName} onChange={(e) => setMName(e.target.value)} />
                <input className="pd-input" style={{ flex: 1 }} placeholder="10-digit phone *" value={mPhone} onChange={(e) => setMPhone(e.target.value)} />
                <button className="pd-btn" onClick={addMember}><Plus size={15} /> Add Member</button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Verify 6-Digit Check-In Code Modal */}
      {showVerify && (
        <div className="pd-modal-bg" onClick={() => setShowVerify(false)}>
          <div className="pd-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>
                {receipt ? 'Completed Receipt' : matched ? `Confirm ${preset.customer}` : 'Verify Check-In Code'}
              </h3>
              <button className="pd-btn soft" onClick={() => setShowVerify(false)}><X size={16} /></button>
            </div>
            {receipt ? (
              <div>
                <div style={{ textAlign: 'center', marginBottom: 14 }}>
                  <CheckCircle2 size={46} color="#16A34A" />
                  <div style={{ fontWeight: 800, marginTop: 6 }}>{receipt.record_no}</div>
                </div>
                <div className="pd-ro-row"><span>{preset.customer}</span><strong>{receipt.customer.name}</strong></div>
                <div className="pd-ro-row"><span>{preset.service}</span><strong>{receipt.service}</strong></div>
                <div className="pd-ro-row"><span>Total Bill</span><strong>{formatInr(receipt.bill)}</strong></div>
                <div className="pd-ro-row"><span>Discount ({receipt.pct}%)</span><strong style={{ color: '#16A34A' }}>−{formatInr(receipt.saved)}</strong></div>
                <div className="pd-ro-row" style={{ borderTop: '1px solid #E2E8F0', paddingTop: 10, marginTop: 6, fontSize: 16 }}>
                  <strong>Payable</strong><strong>{formatInr(receipt.payable)}</strong>
                </div>
                <button className="pd-btn" style={{ width: '100%', marginTop: 16 }} onClick={() => setShowVerify(false)}>Done</button>
              </div>
            ) : matched ? (
              <div>
                <div style={{ background: '#EFF6FF', padding: 12, borderRadius: 12, marginBottom: 12 }}>
                  <div style={{ fontWeight: 800 }}>{matched.customer.name}</div>
                  {matched.booking && <div style={{ fontSize: 12.5, color: '#475569' }}>{matched.booking.booking_no} · {matched.booking.department}</div>}
                </div>
                <label className="pd-label">Select {preset.service}</label>
                <select className="pd-select" value={selServiceId} onChange={(e) => setSelServiceId(e.target.value)}>
                  {matched.services.map((sv: PartnerService) => (
                    <option key={sv.id} value={sv.id}>{sv.name} (₹{sv.amount} · {sv.pct}% off)</option>
                  ))}
                </select>
                <label className="pd-label">Bill Amount (₹)</label>
                <input className="pd-input" type="number" value={billAmt} onChange={(e) => setBillAmt(e.target.value)} />
                <button className="pd-btn green" style={{ width: '100%', marginTop: 16 }} disabled={verifyBusy} onClick={handleApplyDiscount}>
                  {verifyBusy ? 'Saving…' : 'Complete & Record'}
                </button>
              </div>
            ) : (
              <div>
                <p style={{ color: '#64748B', fontSize: 14, marginTop: 0 }}>
                  Ask the {preset.customer.toLowerCase()} to show the 6-digit code from their AnytimeHelp app screen (no SMS needed).
                </p>
                <input className="pd-input" style={{ textAlign: 'center', fontSize: 24, fontWeight: 800, letterSpacing: 8 }} maxLength={6} placeholder="••••••" value={verifyCode} onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))} />
                <button className="pd-btn" style={{ width: '100%', marginTop: 14 }} disabled={verifyBusy} onClick={handleVerify}>
                  {verifyBusy ? 'Verifying…' : 'Verify Code'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Decline Modal */}
      {declineTarget && (
        <div className="pd-modal-bg" onClick={() => setDeclineTarget(null)}>
          <div className="pd-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 800 }}>Decline {preset.booking}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              {DECLINE_REASONS.map((r) => (
                <button key={r} className={`pd-chip ${declineReason === r ? 'closed' : ''}`} style={{ textAlign: 'left', padding: 10 }} onClick={() => setDeclineReason(r)}>{r}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="pd-btn soft" onClick={() => setDeclineTarget(null)}>Cancel</button>
              <button className="pd-btn danger" onClick={submitDecline}>Decline</button>
            </div>
          </div>
        </div>
      )}

      {/* OTP Login Phone Change Modal */}
      {showPhoneModal && (
        <div className="pd-modal-bg" onClick={() => setShowPhoneModal(false)}>
          <div className="pd-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800 }}>Change Login Phone</h3>
            <p style={{ color: '#64748B', fontSize: 13.5, marginTop: 0 }}>
              {phoneStep === 'PHONE'
                ? 'Enter a new unique 10-digit mobile number. An SMS OTP will be sent to verify it.'
                : `Enter the 6-digit OTP sent to +91 ${newPhone}.`}
            </p>
            {phoneStep === 'PHONE' ? (
              <input className="pd-input" maxLength={10} placeholder="10-digit mobile number" value={newPhone} onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, ''))} />
            ) : (
              <input className="pd-input" maxLength={6} style={{ textAlign: 'center', fontSize: 22, letterSpacing: 6, fontWeight: 800 }} placeholder="6-digit OTP" value={phoneOtp} onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, ''))} />
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="pd-btn soft" onClick={() => setShowPhoneModal(false)}>Cancel</button>
              <button className="pd-btn" disabled={phoneBusy} onClick={phoneStep === 'PHONE' ? sendPhoneOtp : verifyPhoneOtp}>
                {phoneBusy ? 'Please wait…' : (phoneStep === 'PHONE' ? 'Send OTP' : 'Verify & Update')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
