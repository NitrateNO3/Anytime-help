import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import logoImg from '../assets/logo.png';
import { Building2, Landmark, ShieldCheck, Store, UserCog } from 'lucide-react';
import RoleSelect, { type RoleOption } from '../components/RoleSelect';
import { API_URL } from '../lib/area';
import { friendlyError, repApi, saveRepSession } from '../rep/api';
import { savePartnerSession } from '../partner/api';
import './Login.css';

// SuperAdmin / AreaAdmin / SubAdmin are the `portal` values of /auth/admin/*
type Portal = 'SuperAdmin' | 'AreaAdmin' | 'SubAdmin' | 'Representative' | 'Partner';

const PORTALS: (RoleOption<Portal> & { title: string; text: string })[] = [
  { key: 'SuperAdmin', label: 'Super Admin', hint: 'Manage all areas and the platform', icon: ShieldCheck, title: 'Every area, one place.', text: 'Manage areas and their admins, officials, banners and local businesses across Anytime Help.' },
  { key: 'AreaAdmin', label: 'Admin', hint: 'Manage your own area', icon: Building2, title: 'Manage your area efficiently.', text: 'Full control over complaints, residents, staff and announcements in your area.' },
  { key: 'SubAdmin', label: 'Sub-Admin', hint: 'Work on the sections given to you', icon: UserCog, title: 'Your sections, ready to go.', text: 'Open the sections your admin has given you and keep your area running smoothly.' },
  // Public representatives (Officials with app access) and their office team: /representative
  { key: 'Representative', label: 'Representative', hint: 'Public representatives and their office', icon: Landmark, title: 'Stay close to your ward.', text: 'See complaints in your areas, reply to residents, escalate to departments, and share updates, notices and polls.' },
  // Local business owners ONLY (team members use the Staff App): /partner
  { key: 'Partner', label: 'Partner', hint: 'Local business owners only', icon: Store, title: 'Run your business in one place.', text: 'Manage bookings, services, storefront photos, team members and customer check-in codes. Owner login only.' },
];

// Account role each admin portal signs in
const PORTAL_ROLE = { SuperAdmin: 'SuperAdmin', AreaAdmin: 'Admin', SubAdmin: 'SubAdmin' } as const;

// The last role used on this browser is picked again next time
const LAST_PORTAL_KEY = 'loginPortal';
const lastPortal = (): Portal | null => {
  try {
    const saved = localStorage.getItem(LAST_PORTAL_KEY);
    return PORTALS.find((p) => p.key === saved)?.key ?? null;
  } catch {
    return null;
  }
};
const rememberPortal = (key: Portal) => {
  try { localStorage.setItem(LAST_PORTAL_KEY, key); } catch { /* ignore */ }
};

export default function Login() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [timer, setTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [params] = useSearchParams();
  const [loginType, setLoginType] = useState<Portal | null>(() => (params.get('as') === 'representative' ? 'Representative' : lastPortal()));
  const navigate = useNavigate();
  const portal = PORTALS.find((p) => p.key === loginType);

  // Sign in as soon as all 6 OTP digits are filled
  useEffect(() => {
    if (otpSent && !loading && otp.length === 6) verifyOtp();
  }, [otp]);

  useEffect(() => {
    if (timer <= 0) return;
    const id = setTimeout(() => setTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [timer]);

  const switchPortal = (type: Portal) => {
    if (loading || type === loginType) return;
    setLoginType(type);
    setOtpSent(false);
    setOtp('');
    setTimer(0);
  };

  const sendOtp = async () => {
    if (!loginType) {
      toast.error('Please select who you are logging in as');
      return;
    }
    if (phone.length !== 10) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }
    setLoading(true);
    try {
      const res = loginType === 'Representative'
        ? await repApi.post('/auth/send-otp', { phone_number: phone })
        : loginType === 'Partner'
          ? await axios.post(`${API_URL}/auth/send-otp`, { phone_number: phone, role: 'Partner', partner_login: true, owner_only: true })
          : await axios.post(`${API_URL}/auth/admin/send-otp`, { phone_number: phone, portal: loginType });
      setOtpSent(true);
      setOtp('');
      setTimer(Number(res.data?.cooldown) || 0);
      toast.success(res.data?.msg || 'OTP sent');
    } catch (err: any) {
      if (err.response?.data?.cooldown) setTimer(Number(err.response.data.cooldown));
      toast.error(friendlyError(err, 'Could not send OTP'));
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSent) sendOtp();
    else verifyOtp();
  };

  const verifyOtp = async () => {
    if (loading || !loginType) return;
    if (!otp.trim()) {
      toast.error('Please enter the OTP');
      return;
    }
    setLoading(true);

    try {
      if (loginType === 'Representative') {
        const res = await repApi.post('/auth/verify-otp', { phone_number: phone, otp: otp.trim() });
        saveRepSession(res.data.token, res.data.official);
        rememberPortal(loginType);
        toast.success('Logged in successfully!');
        navigate('/representative', { replace: true });
        return;
      }

      if (loginType === 'Partner') {
        const res = await axios.post(`${API_URL}/auth/verify-otp`, {
          phone_number: phone,
          otp: otp.trim(),
          role: 'Partner',
          partner_login: true,
          owner_only: true,
        });
        savePartnerSession(res.data.token, res.data.user, res.data.partner_workspaces || []);
        rememberPortal(loginType);
        toast.success('Logged in to your business dashboard!');
        navigate('/partner', { replace: true });
        return;
      }

      const res = await axios.post(`${API_URL}/auth/admin/verify-otp`, {
        phone_number: phone,
        otp: otp.trim(),
        portal: loginType,
      });

      const { token, user } = res.data;
      if (user.role !== PORTAL_ROLE[loginType]) {
        toast.error(`This number is not registered as ${portal?.label}. Please check "Login as".`);
        setOtpSent(false);
        setOtp('');
        return;
      }

      // A platform Super Admin is treated as a full Admin inside whichever area it selects
      const adminUser = user.role === 'SuperAdmin' ? { ...user, role: 'Admin', isSuperAdmin: true } : user;
      localStorage.setItem('adminToken', token);
      localStorage.setItem('adminUser', JSON.stringify(adminUser));
      localStorage.removeItem('selectedAreaId');
      rememberPortal(loginType);
      toast.success('Logged in successfully!');
      // IndexRedirect (App.tsx) opens the first page this account can use
      navigate('/', { replace: true });
    } catch (err: any) {
      toast.error(friendlyError(err, 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-split">
      <div className="login-left">
        <div style={{ width: '100%', maxWidth: '440px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
            <img src={logoImg} alt="Logo" style={{ width: 70, height: 70, objectFit: 'contain' }} />
            <span style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)' }}>Anytime Help</span>
          </div>

          <h2 className="login-title" style={{ textAlign: 'left' }}>Welcome Back</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '30px', fontSize: '15px' }}>
            Select your role and enter your registered mobile number. We will send an OTP to it.
          </p>

          <form onSubmit={handleLogin}>
            <RoleSelect label="Login as" placeholder="Select your role" options={PORTALS} value={loginType} onChange={switchPortal} disabled={loading} />

            <div className="input-group">
              <label>Mobile Number</label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', fontWeight: 600, color: 'var(--text-main)' }}>+91</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); if (otpSent) { setOtpSent(false); setOtp(''); } }}
                  required
                  placeholder="10-digit mobile number"
                  style={{ paddingLeft: 52 }}
                />
              </div>
            </div>

            {otpSent && (
              <div className="input-group">
                <label>OTP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter OTP"
                  style={{ letterSpacing: 6, fontWeight: 700, fontSize: 18 }}
                  autoFocus
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 13, color: 'var(--text-muted)' }}>
                  <span>Sent to +91 {phone.slice(0, 2)}XXXXX{phone.slice(-3)}</span>
                  {timer > 0 ? (
                    <span>Resend in {timer}s</span>
                  ) : (
                    <button type="button" onClick={sendOtp} disabled={loading} style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                      Resend OTP
                    </button>
                  )}
                </div>
              </div>
            )}

            <button type="submit" className="btn-primary" disabled={loading || !loginType || phone.length !== 10 || (otpSent && !otp)}>
              {loading ? (otpSent ? 'Verifying...' : 'Sending OTP...') : (otpSent ? 'Verify & Sign In' : 'Send OTP')}
            </button>
          </form>
        </div>
      </div>
      <div className="login-right">
        <div style={{ height: '100%', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px', color: 'white', background: 'linear-gradient(135deg, rgba(29, 78, 216, 0.4) 0%, rgba(15, 23, 42, 0.8) 100%)' }}>
          <div style={{ maxWidth: '480px' }}>
            <h1 style={{ fontSize: '48px', fontWeight: 800, marginBottom: '24px', lineHeight: 1.1 }}>{portal?.title || 'Your community, one login.'}</h1>
            <p style={{ fontSize: '18px', opacity: 0.9, lineHeight: 1.6 }}>{portal?.text || 'Admins, sub-admins and public representatives all sign in here. Select your role to continue.'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
