import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { Plus, Edit, Trash2, X, BadgeCheck, ImagePlus, Newspaper, Search, Users, Eye, Globe, Phone, ThumbsUp, Heart, Landmark, Smartphone, Settings } from 'lucide-react';
import { io } from 'socket.io-client';
import { socketAuth, isPlatformSuperAdmin, getSelectedArea, setSelectedArea } from '../lib/area';
import '../index.css';
import { confirmDialog } from '../components/ConfirmDialog';
import '../styles/glass.css';
import { initials, avatarColors } from '../lib/avatar';

const API_URL = 'https://api.anytimehelp.co.in/api';
const SOCKET_URL = 'https://api.anytimehelp.co.in';

interface Official {
  _id: string;
  name: string;
  designation: string;
  ward: string;
  bio?: string;
  phone: string;
  // Shown on the representative's profile in their app
  organisation?: string;
  rwas?: string[];
  verified: boolean;
  photo?: string;
  is_active: boolean;
  order: number;
  followers_count: number;
  all_areas?: boolean;
  areas?: { _id: string; name?: string }[];
  // Public Representative app login (phone + OTP on `phone`)
  app_access?: boolean;
  app_last_login_at?: string | null;
}

interface OfficialPost {
  _id: string;
  text: string;
  image_url: string;
  // Short video or voice note posted from the app
  media?: { url: string; type: 'video' | 'audio'; duration?: number };
  createdAt: string;
  counts: { like: number; love: number };
}

const EMPTY = {
  name: '', designation: 'Parshad', ward: '', bio: '', organisation: '', rwas: '', phone: '', order: 100, verified: true, is_active: true,
  all_areas: true, areas: [] as string[], app_access: false,
};

// Super Admin: settings of the Public Representative app (overdue rule, escalation departments)
function RepSettingsModal({ onClose, config }: { onClose: () => void; config: () => any }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [days, setDays] = useState(7);
  const [departments, setDepartments] = useState('');

  useEffect(() => {
    axios.get(`${API_URL}/rep/admin/settings`, config())
      .then(res => {
        setDays(res.data.overdue_days || 7);
        setDepartments((res.data.departments || []).join('\n'));
      })
      .catch(() => toast.error('Could not load the settings'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    const list = departments.split('\n').map(d => d.trim()).filter(Boolean);
    if (!list.length) { toast.error('Add at least one department'); return; }
    if (!(days >= 1 && days <= 365)) { toast.error('Overdue days must be between 1 and 365'); return; }
    setSaving(true);
    try {
      await axios.put(`${API_URL}/rep/admin/settings`, { overdue_days: days, departments: list }, config());
      toast.success('Settings saved');
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Could not save the settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay ar-modal-backdrop">
      <div className="modal-content ar-modal" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <h2 className="modal-title">Representative App Settings</h2>
          <button className="btn-icon" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="modal-body">
          {loading ? (
            <p style={{ color: 'var(--text-muted)' }}>Loading...</p>
          ) : (
            <>
              <div className="form-group">
                <label className="form-label">Overdue after (days)</label>
                <input type="number" min={1} max={365} className="form-control" value={days} onChange={e => setDays(Number(e.target.value))} />
                <small style={{ color: 'var(--text-muted)' }}>An open complaint older than this is shown as overdue in the app.</small>
              </div>
              <div className="form-group">
                <label className="form-label">Escalation departments (one per line)</label>
                <textarea className="form-control" rows={7} value={departments} onChange={e => setDepartments(e.target.value)} placeholder={'MCG Roads\nMCG Water Supply'} />
                <small style={{ color: 'var(--text-muted)' }}>A representative picks one of these when escalating a complaint.</small>
              </div>
            </>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={loading || saving}>{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

// Super Admin: post / delete updates on one official's page
function PostsModal({ official, onClose }: { official: Official; onClose: () => void }) {
  const [posts, setPosts] = useState<OfficialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [posting, setPosting] = useState(false);
  const headers = () => ({ 'x-auth-token': localStorage.getItem('adminToken') || '' });

  const load = async () => {
    try {
      const res = await axios.get(`${API_URL}/officials/${official._id}/posts?limit=50`, { headers: headers() });
      setPosts(res.data?.posts || []);
    } catch {
      toast.error('Failed to load updates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [official._id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !file) return toast.error('Add some text or a photo');
    setPosting(true);
    const t = toast.loading('Posting update...');
    try {
      const fd = new FormData();
      fd.append('text', text.trim());
      if (file) fd.append('image', file);
      await axios.post(`${API_URL}/officials/${official._id}/posts`, fd, { headers: headers() });
      toast.success('Update posted. Followers will be notified.', { id: t });
      setText('');
      setFile(null);
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to post', { id: t });
    } finally {
      setPosting(false);
    }
  };

  const remove = async (id: string) => {
    if (!(await confirmDialog({ title: 'Delete this update?', message: 'It will be removed from the app.', confirmText: 'Delete', danger: true }))) return;
    try {
      await axios.delete(`${API_URL}/officials/posts/${id}`, { headers: headers() });
      setPosts(p => p.filter(x => x._id !== id));
      toast.success('Update deleted');
    } catch {
      toast.error('Failed to delete');
    }
  };

  return (
    <div className="modal-overlay ar-modal-backdrop">
      <div className="modal-content ar-modal" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h2 className="modal-title">Updates · {official.name}</h2>
          <button className="btn-icon" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          <form onSubmit={submit} style={{ marginBottom: 20 }}>
            <div className="form-group">
              <label className="form-label">New update</label>
              <textarea className="form-control" rows={3} maxLength={3000} value={text} onChange={e => setText(e.target.value)} placeholder="e.g., Inspected road resurfacing on the Sushant Lok 2 main road today..." />
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label className="btn btn-outline" style={{ cursor: 'pointer', margin: 0 }}>
                <ImagePlus size={16} /> {file ? 'Change photo' : 'Add photo'}
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => setFile(e.target.files?.[0] || null)} />
              </label>
              {file && <span style={{ fontSize: 13, color: '#6B7280' }}>{file.name} <button type="button" className="btn-icon" onClick={() => setFile(null)}><X size={14} /></button></span>}
              <button type="submit" className="btn btn-primary" style={{ marginLeft: 'auto' }} disabled={posting}>Post Update</button>
            </div>
          </form>

          {loading ? <p>Loading...</p> : posts.length === 0 ? (
            <p style={{ color: '#6B7280', textAlign: 'center' }}>No updates posted yet.</p>
          ) : posts.map(p => (
            <div key={p._id} className="ar-post">
              {p.image_url && <img src={p.image_url} alt="" />}
              {p.media?.type === 'video' && (
                <video src={p.media.url} controls preload="metadata" style={{ display: 'block', width: '100%', maxWidth: 360, borderRadius: 10, background: '#000', margin: '0 0 8px' }} />
              )}
              {p.media?.type === 'audio' && (
                <audio src={p.media.url} controls preload="none" style={{ display: 'block', width: '100%', maxWidth: 360, margin: '0 0 8px' }} />
              )}
              {p.text && <p style={{ margin: '0 0 8px', whiteSpace: 'pre-wrap' }}>{p.text}</p>}
              <div className="ar-post-meta">
                <span>{new Date(p.createdAt).toLocaleString('en-IN')}</span>
                <span title="Likes"><ThumbsUp size={13} /> {p.counts.like}</span>
                <span title="Loves"><Heart size={13} /> {p.counts.love}</span>
                <button className="ar-icon-btn danger" style={{ marginLeft: 'auto', width: 30, height: 30 }} onClick={() => remove(p._id)} title="Delete"><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Officials() {
  const [list, setList] = useState<Official[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [postsFor, setPostsFor] = useState<Official | null>(null);
  const [showRepSettings, setShowRepSettings] = useState(false);
  const [allAreas, setAllAreas] = useState<{ _id: string; name: string; city?: string }[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'visible' | 'hidden'>('all');

  // Officials are managed only by the platform Super Admin
  const canManage = isPlatformSuperAdmin();
  const inAreaView = !!getSelectedArea();
  const config = () => ({ headers: { 'x-auth-token': localStorage.getItem('adminToken') } });

  const fetchList = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/officials?all=true`, config());
      setList(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to fetch officials');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!canManage || inAreaView) return;
    fetchList();
    axios.get(`${API_URL}/areas`, config())
      .then(res => setAllAreas(Array.isArray(res.data) ? res.data.map((a: any) => ({ _id: a._id, name: a.name, city: a.city })) : []))
      .catch(() => toast.error('Failed to load areas'));
    const socket = io(SOCKET_URL, { ...socketAuth(), transports: ['websocket', 'polling'] });
    socket.on('officials_updated', () => fetchList(false));
    return () => { socket.disconnect(); };
  }, []);

  const openAdd = () => { setEditingId(null); setForm({ ...EMPTY }); setIsModalOpen(true); };
  const openEdit = (o: Official) => {
    setEditingId(o._id);
    setForm({
      name: o.name, designation: o.designation, ward: o.ward, bio: o.bio || '', phone: o.phone || '', order: o.order,
      organisation: o.organisation || '', rwas: (o.rwas || []).join(', '),
      verified: o.verified, is_active: o.is_active,
      all_areas: o.all_areas !== false, areas: (o.areas || []).map(a => a._id),
      app_access: !!o.app_access,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = toast.loading(editingId ? 'Updating...' : 'Adding...');
    const digits = form.phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      toast.error('Enter a valid 10-digit mobile number for the official', { id: t });
      return;
    }
    if (!form.all_areas && form.areas.length === 0) {
      toast.error('Select at least one area, or choose All areas', { id: t });
      return;
    }
    try {
      if (editingId) await axios.put(`${API_URL}/officials/${editingId}`, form, config());
      else await axios.post(`${API_URL}/officials`, form, config());
      toast.success(editingId ? 'Official updated' : 'Official added', { id: t });
      setIsModalOpen(false);
      fetchList(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to save', { id: t });
    }
  };

  const executeDelete = async () => {
    if (!deleteId) return;
    const t = toast.loading('Deleting...');
    try {
      await axios.delete(`${API_URL}/officials/${deleteId}`, config());
      toast.success('Official deleted', { id: t });
      setDeleteId(null);
      fetchList(false);
    } catch {
      toast.error('Failed to delete', { id: t });
    }
  };

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  // Show / hide an official in the app straight from its card
  const toggleVisible = async (o: Official) => {
    const next = !o.is_active;
    if (!next && !(await confirmDialog({ title: `Hide "${o.name}"?`, message: 'Residents will no longer see this official in the app. Followers are kept.', confirmText: 'Hide' }))) return;
    try {
      await axios.put(`${API_URL}/officials/${o._id}`, { is_active: next }, config());
      toast.success(next ? 'Official is visible in the app' : 'Official hidden from the app');
      fetchList(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to update');
    }
  };

  // Allow / stop the official signing in to the Public Representative app
  const toggleAppAccess = async (o: Official) => {
    const next = !o.app_access;
    if (next && !o.phone) { toast.error('Add the official\'s mobile number first'); return; }
    if (!next && !(await confirmDialog({ title: `Turn off app access for "${o.name}"?`, message: 'They will be signed out of the Representative app straight away.', confirmText: 'Turn off' }))) return;
    try {
      await axios.put(`${API_URL}/officials/${o._id}`, { app_access: next }, config());
      toast.success(next ? `${o.name} can now sign in to the Representative app` : 'App access turned off');
      fetchList(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to update');
    }
  };

  if (!canManage) {
    return (
      <div className="page-container fade-in">
        <h1 className="page-title">Officials</h1>
        <p className="page-subtitle">Only the Super Admin can manage officials.</p>
      </div>
    );
  }

  // Officials are platform-wide: managed only from the Super Admin view, not inside an area
  if (inAreaView) {
    return (
      <div className="page-container fade-in">
        <h1 className="page-title">Officials</h1>
        <p className="page-subtitle" style={{ marginBottom: 16 }}>
          Officials are managed from the Super Admin view, not inside an area.
        </p>
        <button
          className="btn btn-primary"
          onClick={() => { setSelectedArea(null); window.location.href = '/officials'; }}
        >
          Switch to Super Admin view
        </button>
      </div>
    );
  }

  const totals = list.reduce((t, o) => ({
    visible: t.visible + (o.is_active ? 1 : 0),
    followers: t.followers + (o.followers_count || 0),
    verified: t.verified + (o.verified ? 1 : 0),
  }), { visible: 0, followers: 0, verified: 0 });
  const q = query.trim().toLowerCase();
  const shown = list.filter(o => {
    if (filter === 'visible' && !o.is_active) return false;
    if (filter === 'hidden' && o.is_active) return false;
    if (!q) return true;
    return [o.name, o.designation, o.ward, o.phone, ...(o.areas || []).map(a => a.name)].some(v => (v || '').toLowerCase().includes(q));
  });
  const summary = [
    { label: 'Total officials', value: list.length, icon: <Landmark size={20} />, tint: 'rgba(37, 99, 235, 0.12)', color: '#1D4ED8' },
    { label: 'Visible in app', value: totals.visible, icon: <Eye size={20} />, tint: 'rgba(16, 185, 129, 0.14)', color: '#047857' },
    { label: 'Total followers', value: totals.followers, icon: <Users size={20} />, tint: 'rgba(124, 58, 237, 0.12)', color: '#6D28D9' },
    { label: 'Verified', value: totals.verified, icon: <BadgeCheck size={20} />, tint: 'rgba(245, 158, 11, 0.15)', color: '#B45309' },
  ];
  const AREA_PREVIEW = 4;

  return (
    <div className="ar-page">
      <div className="ar-bg" aria-hidden="true"><span /><span /><span /></div>

      <div className="ar-header">
        <div>
          <div className="ar-eyebrow">Super Admin</div>
          <h1 className="ar-title">Officials</h1>
          <p className="ar-subtitle">Officials are listed in every area. Their status shows only to followers in their own areas.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="ar-ghost" onClick={() => setShowRepSettings(true)} title="Overdue rule and escalation departments for the Representative app">
            <Settings size={16} style={{ marginRight: 6, verticalAlign: '-3px' }} />Rep App Settings
          </button>
          <button className="ar-add-btn" onClick={openAdd}><Plus size={18} /> Add Official</button>
        </div>
      </div>

      <div className="ar-summary">
        {summary.map(s => (
          <div key={s.label} className="ar-stat ar-glass">
            <div className="ar-stat-icon" style={{ background: s.tint, color: s.color }}>{s.icon}</div>
            <div>
              <div className="ar-stat-value">{loading ? '–' : s.value.toLocaleString('en-IN')}</div>
              <div className="ar-stat-label">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="ar-toolbar">
        <label className="ar-search ar-glass">
          <Search size={18} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name, designation, ward, mobile or area" />
          {query && <button className="ar-icon-btn" style={{ width: 26, height: 26, border: 'none' }} onClick={() => setQuery('')} title="Clear search"><X size={14} /></button>}
        </label>
        <div className="ar-filters ar-glass">
          {([['all', 'All'], ['visible', 'Visible'], ['hidden', 'Hidden']] as const).map(([k, label]) => (
            <button key={k} className={`ar-filter ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="ar-grid">{[0, 1, 2].map(i => <div key={i} className="ar-skeleton ar-glass" style={{ height: 300 }} />)}</div>
      ) : list.length === 0 ? (
        <div className="ar-empty ar-glass">
          <Landmark size={32} color="var(--primary)" />
          <h3>No officials yet</h3>
          <p>Add your ward Parshad with "Add Official".</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="ar-empty ar-glass">
          <Search size={28} color="var(--text-muted)" />
          <h3>No matching officials</h3>
          <p>Try a different search or filter.</p>
        </div>
      ) : (
        <div className="ar-grid">
          {shown.map(o => {
            const [c1, c2] = avatarColors(o.name);
            const allAreasOn = o.all_areas !== false;
            const areaNames = (o.areas || []).map(a => a.name || '?');
            const subtitle = [o.designation, o.ward ? `Ward ${o.ward}` : ''].filter(Boolean).join(' · ');
            return (
              <div key={o._id} className={`ar-card ar-glass ${o.is_active ? '' : 'is-hidden'}`}>
                <div className="ar-card-top">
                  <div className="ar-avatar round" style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}>
                    {o.photo ? <img src={o.photo} alt="" /> : initials(o.name)}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ar-name">
                      {o.name} {o.verified && <BadgeCheck size={17} className="ar-verified" />}
                    </div>
                    {subtitle && <div className="ar-meta">{subtitle}</div>}
                    <div className="ar-meta" style={{ marginTop: 8 }}>
                      <span className={`ar-pill ${o.is_active ? 'live' : 'off'}`}><span className="ar-dot" />{o.is_active ? 'Visible' : 'Hidden'}</span>
                      {o.verified && <span className="ar-pill current">Verified</span>}
                      <span className={`ar-pill ${o.app_access ? 'live' : 'off'}`} title={o.app_last_login_at ? `Last sign-in: ${new Date(o.app_last_login_at).toLocaleString('en-IN')}` : 'Never signed in'}>
                        <Smartphone size={12} /> {o.app_access ? 'Rep app on' : 'Rep app off'}
                      </span>
                    </div>
                  </div>
                  <button className="ar-icon-btn" title="Edit official" onClick={() => openEdit(o)}><Edit size={15} /></button>
                </div>

                {o.bio && <div className="ar-bio">{o.bio}</div>}

                <div className="ar-metrics" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                  <div className="ar-metric">
                    <div className="ar-metric-value">{(o.followers_count || 0).toLocaleString('en-IN')}</div>
                    <div className="ar-metric-label">Followers</div>
                  </div>
                  <div className="ar-metric">
                    <div className="ar-metric-value">{allAreasOn ? 'All' : areaNames.length}</div>
                    <div className="ar-metric-label">Status areas</div>
                  </div>
                </div>

                <div>
                  <div className="ar-section-label">Status shown in</div>
                  {allAreasOn ? (
                    <span className="ar-pill current"><Globe size={12} /> All areas, current and future</span>
                  ) : areaNames.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No areas</div>
                  ) : (
                    <div className="ar-phase">
                      {areaNames.slice(0, AREA_PREVIEW).map((n, i) => <span key={i} className="ar-chip">{n}</span>)}
                      {areaNames.length > AREA_PREVIEW && <span className="ar-chip" title={areaNames.slice(AREA_PREVIEW).join(', ')}>+{areaNames.length - AREA_PREVIEW} more</span>}
                    </div>
                  )}
                </div>

                <div className="ar-private" title="Kept private: not shown to residents">
                  <Phone size={14} />
                  <span>App login</span>
                  <strong style={{ marginLeft: 'auto' }}>{o.phone || 'Not set'}</strong>
                </div>

                <div className="ar-footer">
                  <button className="ar-open" onClick={() => setPostsFor(o)}>
                    <Newspaper size={16} /> Updates
                  </button>
                  <button className="ar-ghost" onClick={() => toggleAppAccess(o)} title={o.app_access ? 'Stop this official signing in to the Representative app' : 'Let this official sign in to the Representative app with their mobile number'}>
                    {o.app_access ? 'App off' : 'App on'}
                  </button>
                  <button className="ar-ghost" onClick={() => toggleVisible(o)} title={o.is_active ? 'Hide from the app' : 'Show in the app'}>
                    {o.is_active ? 'Hide' : 'Show'}
                  </button>
                  <button className="ar-icon-btn danger" title="Delete official" onClick={() => setDeleteId(o._id)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isModalOpen && (
        <div className="modal-overlay ar-modal-backdrop">
          <div className="modal-content ar-modal">
            <div className="modal-header">
              <h2 className="modal-title">{editingId ? 'Edit Official' : 'Add Official'}</h2>
              <button className="btn-icon" onClick={() => setIsModalOpen(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="modal-body">
              <div className="form-group">
                <label className="form-label">Name</label>
                <input className="form-control" value={form.name} onChange={e => set('name', e.target.value)} required placeholder="e.g., Sonia Yadav" />
              </div>
              <div className="form-group">
                <label className="form-label">Designation</label>
                <input className="form-control" value={form.designation} onChange={e => set('designation', e.target.value)} placeholder="e.g., Parshad, MLA" />
              </div>
              <div className="form-group">
                <label className="form-label">Ward (Optional)</label>
                <input className="form-control" value={form.ward} onChange={e => set('ward', e.target.value)} placeholder="e.g., 21" />
              </div>
              <div className="form-group">
                <label className="form-label">Corporation / Body (Optional)</label>
                <input className="form-control" maxLength={80} value={form.organisation} onChange={e => set('organisation', e.target.value)} placeholder="e.g., Municipal Corporation of Gurugram" />
              </div>
              <div className="form-group">
                <label className="form-label">RWAs linked (Optional, comma separated)</label>
                <input className="form-control" value={form.rwas} onChange={e => set('rwas', e.target.value)} placeholder="e.g., SLERWA, Sushant Lok 2 RWA" />
              </div>
              <div className="form-group">
                <label className="form-label">About (shown on top of their page)</label>
                <textarea className="form-control" rows={2} maxLength={300} value={form.bio} onChange={e => set('bio', e.target.value)} placeholder="e.g., Updates from your ward councillor on ward works, camps and public meetings." />
              </div>
              <div className="form-group">
                <label className="form-label">Official's App Login Mobile <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input
                  className="form-control"
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={13}
                  pattern="(\+91)?[6-9][0-9]{9}"
                  title="Enter a valid 10-digit mobile number"
                  value={form.phone}
                  onChange={e => set('phone', e.target.value.replace(/[^0-9+]/g, ''))}
                  placeholder="e.g., 9876543210"
                />
                <small style={{ color: '#6B7280', fontSize: 12, display: 'block', marginTop: 4 }}>
                  When the official logs into the app with this number, they can post updates on their own page. Kept private — not shown to residents.
                </small>
              </div>
              <div className="form-group">
                <label className="form-label">Official's Areas (for Status)</label>
                <small style={{ color: '#6B7280', fontSize: 12, display: 'block', marginBottom: 8 }}>
                  The official is listed in every area. Their status is shown only to followers in these areas.
                </small>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600, marginBottom: 8 }}>
                  <input type="checkbox" style={{ width: 'auto' }} checked={form.all_areas} onChange={e => set('all_areas', e.target.checked)} />
                  All areas (current and future)
                </label>
                {!form.all_areas && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 10, maxHeight: 200, overflowY: 'auto' }}>
                    {allAreas.length === 0 ? (
                      <span style={{ fontSize: 13, color: '#6B7280' }}>No areas found.</span>
                    ) : (
                      <>
                        <div style={{ display: 'flex', gap: 12, marginBottom: 8, fontSize: 12 }}>
                          <button type="button" className="btn-link" style={{ background: 'none', border: 'none', color: '#2563EB', cursor: 'pointer', padding: 0 }} onClick={() => set('areas', allAreas.map(a => a._id))}>Select all</button>
                          <button type="button" className="btn-link" style={{ background: 'none', border: 'none', color: '#2563EB', cursor: 'pointer', padding: 0 }} onClick={() => set('areas', [])}>Clear</button>
                          <span style={{ marginLeft: 'auto', color: '#6B7280' }}>{form.areas.length} selected</span>
                        </div>
                        {allAreas.map(a => (
                          <label key={a._id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '4px 0', fontWeight: 400 }}>
                            <input
                              type="checkbox"
                              style={{ width: 'auto' }}
                              checked={form.areas.includes(a._id)}
                              onChange={e => set('areas', e.target.checked ? [...form.areas, a._id] : form.areas.filter(id => id !== a._id))}
                            />
                            <span style={{ fontSize: 14 }}>{a.name}{a.city ? <span style={{ color: '#6B7280' }}> · {a.city}</span> : null}</span>
                          </label>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="form-group">
                <label className="form-label">Display Order (lower shows first)</label>
                <input type="number" className="form-control" value={form.order} onChange={e => set('order', Number(e.target.value))} />
              </div>
              <div className="form-group" style={{ display: 'flex', gap: 20 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" style={{ width: 'auto' }} checked={form.verified} onChange={e => set('verified', e.target.checked)} /> Verified badge
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" style={{ width: 'auto' }} checked={form.is_active} onChange={e => set('is_active', e.target.checked)} /> Visible in app
                </label>
              </div>
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" style={{ width: 'auto' }} checked={form.app_access} onChange={e => set('app_access', e.target.checked)} /> Allow login to the Public Representative app
                </label>
                <small style={{ color: 'var(--text-muted)' }}>They sign in with the mobile number above and an OTP. There is no sign-up in that app.</small>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setIsModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editingId ? 'Update' : 'Add Official'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {postsFor && <PostsModal official={postsFor} onClose={() => setPostsFor(null)} />}
      {showRepSettings && <RepSettingsModal onClose={() => setShowRepSettings(false)} config={config} />}

      {deleteId && (
        <div className="modal-overlay ar-modal-backdrop">
          <div className="modal-content ar-modal" style={{ maxWidth: 400 }}>
            <div className="modal-header"><h2 className="modal-title">Delete Official</h2></div>
            <div className="modal-body">
              <p style={{ fontWeight: 600, marginBottom: 12 }}>Are you sure you want to delete this official?</p>
              <p style={{ color: 'var(--text-secondary)' }}>Their followers list will also be removed.</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: 'var(--danger)' }} onClick={executeDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
