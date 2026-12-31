// Shell of the Representative dashboard: sidebar on computers, top bar and
// bottom menu on phones. Everything under /representative needs a rep login
// (login page, "Login as" Representative); admin logins are separate.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CircleUserRound, ClipboardList, House, LogOut, Radio } from 'lucide-react';
import '../layouts/AdminLayout.css';
import '../styles/theme.css';
import './rep.css';
import logoImg from '../assets/logo.png';
import { confirmDialog } from '../components/ConfirmDialog';
import { clearRepSession, getRepToken, getSavedRep, REP_LOGIN, repApi, saveRep, setSignedOutHandler } from './api';
import { RepContext } from './context';
import type { ComplaintSummary, RepProfile } from './types';
import { Avatar } from './ui';

const NAV = [
  { to: '/representative', label: 'Home', icon: House },
  { to: '/representative/complaints', label: 'Complaints', icon: ClipboardList },
  { to: '/representative/channel', label: 'My channel', icon: Radio },
  { to: '/representative/profile', label: 'Profile', icon: CircleUserRound },
];

export default function RepLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [me, setMeState] = useState<RepProfile | null>(getSavedRep);
  const [overdue, setOverdue] = useState(0);

  const setMe = useCallback((p: RepProfile) => { setMeState(p); saveRep(p); }, []);

  useEffect(() => {
    // Access turned off by the Super Admin, or removed from the office team
    setSignedOutHandler((msg) => {
      toast.error(msg || 'Please sign in again.', { id: 'rep-signed-out' });
      navigate(REP_LOGIN, { replace: true });
    });
    return () => setSignedOutHandler(null);
  }, [navigate]);

  useEffect(() => {
    if (!getRepToken()) return;
    // Fresh name, photo and access level; the saved copy shows meanwhile
    repApi.get<RepProfile>('/me').then((res) => setMe(res.data)).catch(() => {});
    repApi.get<ComplaintSummary>('/complaints/summary').then((res) => setOverdue(res.data.tabs.overdue)).catch(() => {});
  }, [setMe]);

  const value = useMemo(() => ({ me, setMe, overdue, setOverdue }), [me, setMe, overdue]);

  if (!getRepToken()) return <Navigate to={REP_LOGIN} replace />;

  const logout = async () => {
    const ok = await confirmDialog({
      title: 'Log out?', message: 'You can sign in again with your mobile number and an OTP.', confirmText: 'Log out', danger: true,
    });
    if (!ok) return;
    clearRepSession();
    navigate(REP_LOGIN, { replace: true });
  };

  const active = (to: string) => (to === '/representative' ? pathname.replace(/\/$/, '') === to : pathname.startsWith(to));
  const badge = (to: string) => (to.endsWith('/complaints') && overdue > 0
    ? <span className="rp-badge" title={`${overdue} overdue`}>{overdue > 99 ? '99+' : overdue}</span>
    : null);

  return (
    <RepContext.Provider value={value}>
      <div className="app-container rp-vars rp-shell">
        <aside className="sidebar sb rp-side">
          <div className="sb-bg" aria-hidden="true"><span /><span /></div>
          <div className="sb-logo">
            <div className="sb-logo-mark"><img src={logoImg} alt="" /></div>
            <div className="sb-logo-text">
              <div className="sb-logo-name">Anytime Help</div>
              <div className="sb-logo-sub">Public Representatives</div>
            </div>
          </div>
          <nav className="sb-nav">
            {NAV.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className={`sb-link ${active(to) ? 'active' : ''}`} aria-current={active(to) ? 'page' : undefined}>
                <span className="sb-link-icon"><Icon size={18} /></span>
                <span className="sb-link-text">{label}</span>
                {badge(to)}
              </Link>
            ))}
          </nav>
          <div className="sb-bottom">
            <Link to="/representative/profile" className="rp-me">
              <Avatar src={me?.photo} name={me?.name} size={40} />
              <span>
                <b>{me?.signed_in_as || me?.name}</b>
                <small>{me?.role === 'assistant' ? 'Personal assistant' : me?.role === 'office' ? 'Office' : me?.designation || 'Representative'}</small>
              </span>
            </Link>
            <button type="button" className="sb-signout" onClick={logout}><LogOut size={18} /><span className="sb-link-text">Log out</span></button>
          </div>
        </aside>

        <main className="main-content glass-main rp-main">
          <div className="glass-main-bg" aria-hidden="true"><span /><span /><span /></div>
          <div className="rp-topbar">
            <img src={logoImg} alt="" />
            <span><b>Anytime Help</b><small>Public Representatives</small></span>
            <button type="button" className="rp-round" onClick={logout} aria-label="Log out"><LogOut size={17} /></button>
          </div>
          <Outlet />
        </main>

        <nav className="rp-bottomnav" aria-label="Menu">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={active(to) ? 'on' : ''} aria-current={active(to) ? 'page' : undefined}>
              <span className="rp-bn-icon"><Icon size={21} />{badge(to)}</span>
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </RepContext.Provider>
  );
}
