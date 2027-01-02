import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Building2, Landmark, ShieldCheck, Store, UserCog } from 'lucide-react';
import logoImg from '../assets/logo.png';
import { API_URL } from '../lib/area';
import { friendlyError, saveRepSession } from '../rep/api';
import { savePartnerSession } from '../partner/api';
import './Login.css';

type WebSession = {
  portal: 'SuperAdmin' | 'AreaAdmin' | 'SubAdmin' | 'Representative' | 'Partner';
  label: string;
  businessName?: string;
  token: string;
  user?: any;
  official?: any;
  partner_workspaces?: any[];
};

const PORTAL_ICON = {
  SuperAdmin: ShieldCheck,
  AreaAdmin: Building2,
  SubAdmin: UserCog,
  Representative: Landmark,
  Partner: Store,
} as const;

export default function Login() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [timer, setTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [choices, setChoices] = useState<WebSession[] | null>(null);
  const navigate = useNavigate();

  // Auto-verify as soon as all 6 OTP digits are typed
  useEffect(() => {
    if (otpSent && !loading && otp.length === 6) verifyOtp();
  }, [otp]);

  useEffect(() => {
    if (timer <= 0) return;
    const id = setTimeout(() => setTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [timer]);

  const enterSession = (session: WebSession) => {
    if (session.portal === 'Representative') {
      saveRepSession(session.token, session.official);
      toast.success('Logged in successfully!');
      navigate('/representative', { replace: true });
      return;
    }

    if (session.portal === 'Partner') {
      savePartnerSession(session.token, session.user, session.partner_workspaces || []);
      toast.success('Logged in to your business dashboard!');
      navigate('/partner', { replace: true });
      return;
    }

    // SuperAdmin / AreaAdmin / SubAdmin
    const adminUser = session.user?.role === 'SuperAdmin'
      ? { ...session.user, role: 'Admin', isSuperAdmin: true }
      : session.user;
    localStorage.setItem('adminToken', session.token);
    localStorage.setItem('adminUser', JSON.stringify(adminUser));
    localStorage.removeItem('selectedAreaId');
    toast.success('Logged in successfully!');
    navigate('/', { replace: true });
  };

  const sendOtp = async () => {
    if (phone.length !== 10) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post(`${API_URL}/auth/web/send-otp`, { phone_number: phone });
      setOtpSent(true);
      setOtp('');
      setChoices(null);
      setTimer(Number(res.data?.cooldown) || 0);
      toast.success(res.data?.msg || 'OTP sent');
    } catch (err: any) {
      if (err.response?.data?.cooldown) setTimer(Number(err.response.data.cooldown));
      toast.error(friendlyError(err, 'Could not send OTP'));
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    if (loading) return;
    if (!otp.trim()) {
      toast.error('Please enter the OTP');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post(`${API_URL}/auth/web/verify-otp`, {
        phone_number: phone,
        otp: otp.trim(),
      });
      const sessions: WebSession[] = Array.isArray(res.data?.sessions) ? res.data.sessions : [];
      if (sessions.length === 0) {
        toast.error('This number is not registered for the web portal.');
        return;
      }
      if (sessions.length === 1) {
        enterSession(sessions[0]);
      } else {
        // Rare case: phone belongs to more than one web role
        setChoices(sessions);
      }
    } catch (err: any) {
      toast.error(friendlyError(err, 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSent) sendOtp();
    else verifyOtp();
  };

  return (
    <div className="login-split">
      <div className="login-left">
        <div style={{ width: '100%', maxWidth: '440px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '40px' }}>
            <img src={logoImg} alt="Logo" style={{ width: 70, height: 70, objectFit: 'contain' }} />
            <span style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)' }}>Anytime Help</span>
          </div>

          {choices ? (
            <>
              <h2 className="login-title" style={{ textAlign: 'left' }}>Choose Dashboard</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: '24px', fontSize: '15px' }}>
                This number has access to more than one portal. Pick where to go.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {choices.map((session) => {
                  const Icon = PORTAL_ICON[session.portal];
                  return (
                    <button
                      key={session.portal}
                      type="button"
                      onClick={() => enterSession(session)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '14px 16px',
                        borderRadius: 14,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ width: 40, height: 40, borderRadius: 12, background: '#EFF6FF', color: '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Icon size={20} />
                      </div>
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>{session.label}</div>
                        {session.businessName && <div style={{ fontSize: 12.5, color: '#64748B' }}>{session.businessName}</div>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <h2 className="login-title" style={{ textAlign: 'left' }}>Welcome Back</h2>
              <p style={{ color: 'var(--text-muted)', marginBottom: '30px', fontSize: '15px' }}>
                Enter your registered mobile number. We will send an OTP and open your dashboard automatically.
              </p>

              <form onSubmit={handleLogin}>
                <div className="input-group">
                  <label>Mobile Number</label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', fontWeight: 600, color: 'var(--text-main)' }}>+91</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                        if (otpSent) { setOtpSent(false); setOtp(''); }
                      }}
                      required
                      placeholder="10-digit mobile number"
                      style={{ paddingLeft: 52 }}
                      autoFocus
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

                <button type="submit" className="btn-primary" disabled={loading || phone.length !== 10 || (otpSent && !otp)}>
                  {loading ? (otpSent ? 'Verifying...' : 'Sending OTP...') : (otpSent ? 'Verify & Sign In' : 'Send OTP')}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
      <div className="login-right">
        <div style={{ height: '100%', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px', color: 'white', background: 'linear-gradient(135deg, rgba(29, 78, 216, 0.4) 0%, rgba(15, 23, 42, 0.8) 100%)' }}>
          <div style={{ maxWidth: '480px' }}>
            <h1 style={{ fontSize: '48px', fontWeight: 800, marginBottom: '24px', lineHeight: 1.1 }}>One number, your dashboard.</h1>
            <p style={{ fontSize: '18px', opacity: 0.9, lineHeight: 1.6 }}>Enter your registered mobile number and we will automatically open the right portal for you.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
