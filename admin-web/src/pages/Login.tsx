import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import toast from 'react-hot-toast';
import logoImg from '../assets/logo.png';
import { friendlyError, repApi, saveRepSession } from '../rep/api';
import '../rep/rep.css';

const API_URL = 'https://api.anytimehelp.co.in/api';

type Portal = 'Admin' | 'SubAdmin' | 'Representative';

const PORTALS: { key: Portal; label: string; title: string; text: string }[] = [
  { key: 'Admin', label: 'Super Admin', title: 'Manage your society efficiently.', text: 'The Anytime Help administrative dashboard gives you full control over complaints, staff management, and analytics.' },
  { key: 'SubAdmin', label: 'Sub-Admin', title: 'Manage your society efficiently.', text: 'The Anytime Help administrative dashboard gives you full control over complaints, staff management, and analytics.' },
  // Public representatives (Officials with app access) and their office team: /representative
  { key: 'Representative', label: 'Representative', title: 'Stay close to your ward.', text: 'See complaints in your areas, reply to residents, escalate to departments, and share updates, notices and polls.' },
];

export default function Login() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [timer, setTimer] = useState(0);
  const [loading, setLoading] = useState(false);
  const [params] = useSearchParams();
  const [loginType, setLoginType] = useState<Portal>(params.get('as') === 'representative' ? 'Representative' : 'Admin');
  const navigate = useNavigate();
  const portal = PORTALS.find((p) => p.key === loginType)!;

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
    if (phone.length !== 10) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }
    setLoading(true);
    try {
      const res = loginType === 'Representative'
        ? await repApi.post('/auth/send-otp', { phone_number: phone })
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
    if (loading) return;
    if (!otp.trim()) {
      toast.error('Please enter the OTP');
      return;
    }
    setLoading(true);

    try {
      if (loginType === 'Representative') {
        const res = await repApi.post('/auth/verify-otp', { phone_number: phone, otp: otp.trim() });
        saveRepSession(res.data.token, res.data.official);
        toast.success('Logged in successfully!');
        navigate('/representative', { replace: true });
        return;
      }

      const res = await axios.post(`${API_URL}/auth/admin/verify-otp`, {
        phone_number: phone,
        otp: otp.trim(),
        portal: loginType,
      });

      // A platform Super Admin signs in from the Admin tab and is treated as a
      // full Admin inside whichever area it selects.
      if (res.data.user.role === 'SuperAdmin' && loginType === 'Admin') {
        localStorage.setItem('adminToken', res.data.token);
        localStorage.setItem('adminUser', JSON.stringify({ ...res.data.user, role: 'Admin', isSuperAdmin: true }));
        localStorage.removeItem('selectedAreaId');
        toast.success('Logged in successfully!');
        navigate('/areas');
        return;
      }

      if (res.data.user.role !== loginType) {
        toast.error(`Unauthorized: Please log in using the correct portal.`);
        setLoading(false);
        return;
      }

      localStorage.setItem('adminToken', res.data.token);
      localStorage.setItem('adminUser', JSON.stringify(res.data.user));
      localStorage.removeItem('selectedAreaId');
      toast.success('Logged in successfully!');
      
      if (loginType === 'SubAdmin') {
        const perms = res.data.user.permissions || [];
        if (perms.includes('Residents')) navigate('/residents');
        else if (perms.includes('Staff Team')) navigate('/staff');
        else if (perms.includes('Committee Members')) navigate('/members');
        else if (perms.includes('Announcements')) navigate('/announcements');
        else if (perms.includes('Directory')) navigate('/directory');
        else navigate('/residents'); // fallback
      } else {
        navigate('/dashboard');
      }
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
            Enter your registered mobile number. We will send an OTP to it.
          </p>

          <div className="login-portals">
            {PORTALS.map((p) => (
              <button key={p.key} type="button" className={loginType === p.key ? 'on' : ''} aria-pressed={loginType === p.key} onClick={() => switchPortal(p.key)}>{p.label}</button>
            ))}
          </div>

          <form onSubmit={handleLogin}>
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
        </div>
      </div>
      <div className="login-right">
        <div style={{ height: '100%', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px', color: 'white', background: 'linear-gradient(135deg, rgba(29, 78, 216, 0.4) 0%, rgba(15, 23, 42, 0.8) 100%)' }}>
          <div style={{ maxWidth: '480px' }}>
            <h1 style={{ fontSize: '48px', fontWeight: 800, marginBottom: '24px', lineHeight: 1.1 }}>{portal.title}</h1>
            <p style={{ fontSize: '18px', opacity: 0.9, lineHeight: 1.6 }}>{portal.text}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
