import { useEffect, useState } from 'react';
import axios from 'axios';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, Users, LogOut, Megaphone, Image as ImageIcon, Home, BookOpen, ListPlus, MessageSquare, Building2, MapPin, BadgeCheck, Wrench, Pin, Handshake, Heart, Megaphone as AdIcon, Store, UserCog, ChevronDown, Flag, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import './AdminLayout.css';
import '../styles/theme.css';
import { getRepToken } from '../rep/api';
import { API_URL, getSelectedArea, setSelectedArea } from '../lib/area';
import logoImg from '../assets/logo.png';
import AdminProfileCard from '../components/AdminProfileCard';

// Platform-wide pages: only in the Super Admin view, never inside an area.
// '/areas' lists every area and its admins, so it is hidden inside an area too
// (the Super Admin goes back with the "Super Admin" option in the area switcher).
const SUPER_ADMIN_ONLY = ['/areas', '/officials', '/maintenance', '/banners', '/partner-promos', '/home-perks', '/sponsored-ads', '/businesses'];

export default function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const adminUserStr = localStorage.getItem('adminUser');
  const adminUser = adminUserStr ? JSON.parse(adminUserStr) : null;
  const isSuperAdmin = adminUser?.role === 'Admin';
  // Platform super admin: manages all areas and switches between them
  const isPlatformAdmin = !!adminUser?.isSuperAdmin;
  const [areas, setAreas] = useState<{ _id: string; name: string }[]>([]);
  // Sidebar can be folded down to icons only; remembered on this browser
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === '1');
  const toggleSidebar = () => setCollapsed((c) => {
    localStorage.setItem('sidebarCollapsed', c ? '0' : '1');
    return !c;
  });
  const selectedArea = getSelectedArea();

  useEffect(() => {
    if (!isPlatformAdmin) return;
    axios.get(`${API_URL}/areas`, { headers: { 'x-auth-token': localStorage.getItem('adminToken') || '' } })
      .then((res) => {
        setAreas(res.data);
        // Forget a selection that no longer exists
        if (selectedArea && !res.data.some((a: any) => a._id === selectedArea)) {
          setSelectedArea(null);
          navigate('/areas');
        }
      })
      .catch(() => {});
  }, [isPlatformAdmin]);

  // Area-specific screens need an area picked first (see the prompt below)
  // (Areas, Officials and Businesses are Super Admin screens and work without an area.)
  // '/' only redirects to the first page (IndexRedirect in App.tsx), so it must render.
  const needsArea = isPlatformAdmin && !selectedArea && !['/', '/areas', ...SUPER_ADMIN_ONLY, '/businesses'].includes(location.pathname);

  // Platform-wide pages never open inside an area (e.g. via a bookmarked URL)
  const onSuperAdminOnlyPage = SUPER_ADMIN_ONLY.includes(location.pathname);
  useEffect(() => {
    if (selectedArea && onSuperAdminOnlyPage) navigate('/dashboard', { replace: true });
  }, [selectedArea, onSuperAdminOnlyPage, navigate]);

  const switchArea = (id: string) => {
    setSelectedArea(id || null);
    // Full reload so every screen and socket reconnects inside the new area.
    // Areas and the Super-Admin-only pages don't exist inside an area: go to the dashboard.
    const stay = location.pathname !== '/areas' && !SUPER_ADMIN_ONLY.includes(location.pathname);
    window.location.href = id ? (stay ? location.pathname : '/dashboard') : '/areas';
  };
  
  const hasAccess = (section: string) => {
    if (isSuperAdmin) return true;
    if (adminUser?.role === 'SubAdmin' && adminUser?.permissions?.includes(section)) return true;
    return false;
  };

  useEffect(() => {
    if (!adminUser) {
      // A signed-in representative goes to their own dashboard
      navigate(getRepToken() ? '/representative' : '/login');
    }
  }, [adminUser, navigate]);

  if (!adminUser) return null;

  const roleLabel = isPlatformAdmin ? 'Super Admin' : adminUser.role === 'SubAdmin' ? 'Sub-Admin' : 'Admin';

  const handleLogout = () => {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminUser');
    localStorage.removeItem('selectedAreaId');
    navigate('/login');
  };

  type NavItem = { to: string; label: string; icon: typeof Home; active?: boolean };
  const is = (path: string) => location.pathname === path;

  // Platform-wide pages: Super Admin view only, never inside an area
  const platformItems: NavItem[] = isPlatformAdmin && !selectedArea ? [
    { to: '/areas', label: 'Areas', icon: MapPin },
    { to: '/officials', label: 'Officials', icon: BadgeCheck },
    { to: '/banners', label: 'Banners', icon: ImageIcon },
    { to: '/partner-promos', label: 'Partner Promo', icon: Handshake },
    { to: '/home-perks', label: 'Why Residents Love', icon: Heart },
    { to: '/sponsored-ads', label: 'Sponsored Ads', icon: AdIcon },
    // Local businesses are managed by Main Super Admin only
    { to: '/businesses', label: 'Local Businesses', icon: Store },
    { to: '/maintenance', label: 'Maintenance', icon: Wrench },
  ] : [];

  // Area screens, each behind its section permission for Sub-Admins.
  // 'Staff Team' used to include Categories and 'Committee Members' Chat Groups: older Sub-Admins keep them.
  const areaItems = ([
    hasAccess('Overview') && { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    hasAccess('Residents') && { to: '/residents', label: 'Residents', icon: Home },
    hasAccess('Staff Team') && { to: '/staff', label: 'Staff Team', icon: Users },
    (hasAccess('Categories') || hasAccess('Staff Team')) && { to: '/categories', label: 'Categories', icon: ListPlus },
    hasAccess('Committee Members') && { to: '/members', label: 'Members', icon: Users },
    (hasAccess('Chat Groups') || hasAccess('Committee Members')) && { to: '/chat-groups', label: 'Chat Groups', icon: MessageSquare },
    (isSuperAdmin || hasAccess('Community') || hasAccess('Communities')) && {
      to: '/communities', label: 'Channels', icon: Building2,
      active: location.pathname.startsWith('/communities') || location.pathname.startsWith('/community'),
    },
    // Reported channel messages and stories: same people who manage Channels
    (isSuperAdmin || hasAccess('Community') || hasAccess('Communities')) && { to: '/reports', label: 'Reports', icon: Flag },
    hasAccess('Sub-Admins') && { to: '/subadmins', label: 'Sub-Admins', icon: UserCog },
    hasAccess('Announcements') && { to: '/announcements', label: 'Announcements', icon: Megaphone },
    // Area official page story (area Admin / Super Admin inside an area / Sub-Admin with 'Area Story')
    hasAccess('Area Story') && { to: '/area-story', label: 'Area Story', icon: Pin },
    hasAccess('Directory') && { to: '/directory', label: 'Directory', icon: BookOpen },
  ] as (NavItem | false)[]).filter((x): x is NavItem => !!x);

  const areaGroupLabel = isPlatformAdmin
    ? (areas.find((a) => a._id === selectedArea)?.name || 'Area')
    : 'Manage';

  const renderItem = ({ to, label, icon: Icon, active }: NavItem) => {
    const on = active ?? is(to);
    return (
      <Link key={to} to={to} className={`sb-link ${on ? 'active' : ''}`} title={collapsed ? label : undefined} aria-label={label}>
        <span className="sb-link-icon"><Icon size={18} /></span>
        <span className="sb-link-text">{label}</span>
      </Link>
    );
  };

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className={`sidebar sb ${collapsed ? 'collapsed' : ''}`}>
        <div className="sb-bg" aria-hidden="true"><span /><span /></div>

        <div className="sb-logo">
          <div className="sb-logo-mark"><img src={logoImg} alt="" /></div>
          <div className="sb-logo-text">
            <div className="sb-logo-name">Anytime Help</div>
            <div className="sb-logo-sub">{roleLabel} Dashboard</div>
          </div>
          <button
            type="button"
            className="sb-toggle"
            onClick={toggleSidebar}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>

        {isPlatformAdmin && (
          <div className="sb-switcher">
            {/* Folded: a map pin that opens the sidebar to pick an area */}
            <button type="button" className="sb-switcher-icon" onClick={toggleSidebar} title={`Viewing: ${areaGroupLabel === 'Area' ? 'Super Admin' : areaGroupLabel}`}>
              <MapPin size={18} />
            </button>
            <label htmlFor="area-switcher" className="sb-label">Viewing</label>
            <div className="sb-select">
              <MapPin size={16} className="sb-select-icon" />
              <select id="area-switcher" value={selectedArea || ''} onChange={(e) => switchArea(e.target.value)}>
                <option value="">Super Admin (all areas)</option>
                {areas.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
              </select>
              <ChevronDown size={16} className="sb-select-chevron" />
            </div>
          </div>
        )}

        <nav className="sb-nav">
          {platformItems.length > 0 && (
            <div className="sb-group">
              <div className="sb-label">Platform</div>
              {platformItems.map(renderItem)}
            </div>
          )}
          {areaItems.length > 0 && (
            <div className="sb-group">
              <div className="sb-label">{areaGroupLabel}</div>
              {areaItems.map(renderItem)}
            </div>
          )}
        </nav>

        <div className="sb-bottom">
          <AdminProfileCard
            name={adminUser.name}
            roleLabel={roleLabel}
            initialPhoto={adminUser.profile_pic}
          />
          <button type="button" className="sb-signout" onClick={handleLogout} title={collapsed ? 'Sign Out' : undefined}>
            <LogOut size={18} />
            <span className="sb-link-text">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      {/* glass-main: shared glass theme for every screen, in every area (styles/theme.css) */}
      <main className="main-content glass-main">
        <div className="glass-main-bg" aria-hidden="true"><span /><span /><span /></div>
        {needsArea ? (
          <div style={{ maxWidth: 560, margin: '60px auto', textAlign: 'center', background: 'white', border: '1px solid var(--border-color)', borderRadius: 16, padding: '36px 28px' }}>
            <div style={{ width: 56, height: 56, borderRadius: 16, background: 'rgba(37, 99, 235, 0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <MapPin size={28} color="var(--primary)" />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>Please select an area</h2>
            <p style={{ margin: '0 0 24px', color: 'var(--text-muted)', fontSize: 15, lineHeight: 1.5 }}>
              You are viewing as Super Admin. Select the area (sub admin) whose data you want to see.
            </p>
            {areas.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {areas.map((a) => (
                  <button key={a._id} className="btn btn-secondary" onClick={() => switchArea(a._id)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px 16px', fontSize: 15 }}>
                    <MapPin size={16} /> {a.name}
                  </button>
                ))}
              </div>
            ) : (
              <Link to="/areas" className="btn btn-primary" style={{ display: 'inline-flex' }}>Go to Areas</Link>
            )}
          </div>
        ) : (selectedArea && onSuperAdminOnlyPage) ? null : (
          <Outlet />
        )}
      </main>
    </div>
  );
}
