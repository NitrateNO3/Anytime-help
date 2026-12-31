import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { 
  Store, Plus, Trash2, Edit2, Search, RotateCcw, X, 
  MapPin, Globe, Phone, Star, Tag, UploadCloud, ImageIcon, Eye, KeyRound
} from 'lucide-react';
import '../styles/glass.css';
import toast from 'react-hot-toast';
import { confirmDialog } from '../components/ConfirmDialog';

const API_URL = import.meta.env.VITE_API_URL || 'https://api.anytimehelp.co.in/api';

const CATEGORY_COLORS: Record<string, { bg: string; fg: string; border: string }> = {
  Grocery: { bg: '#FEF3C7', fg: '#92400E', border: '#FDE68A' },
  Pharmacy: { bg: '#DCFCE7', fg: '#166534', border: '#BBF7D0' },
  Food: { bg: '#FFE4E6', fg: '#9F1239', border: '#FECDD3' },
  Salon: { bg: '#FCE7F3', fg: '#9D174D', border: '#FBCFE8' },
  Services: { bg: '#DBEAFE', fg: '#1E3A8A', border: '#BFDBFE' },
  Other: { bg: '#F1F5F9', fg: '#334155', border: '#E2E8F0' },
};

interface Area {
  _id: string;
  name: string;
  city?: string;
}

interface Business {
  _id: string;
  name: string;
  category: string;
  meta?: string;
  offer?: string;
  km?: string;
  rating?: string;
  phone?: string;
  whatsapp?: string;
  image?: string;
  images?: string[];
  area?: Area | null;
  isUniversal: boolean;
  isActive: boolean;
  sortOrder: number;
  partner?: {
    enabled?: boolean;
    acceptingBookings?: boolean;
    partner_id?: string;
  };
  createdAt: string;
}

interface TeamMemberDraft {
  id?: string;
  name: string;
  phone: string;
  is_owner?: boolean;
  isDirty?: boolean;
}

const RESERVED_TEST_PHONES = ['9999999999', '8888888888'];
const normalizePhone10 = (raw: string) =>
  raw.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

export default function Businesses() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [selectedAreaFilter, setSelectedAreaFilter] = useState<string>('All');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<Business | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form Fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Grocery');
  const [isUniversal, setIsUniversal] = useState<boolean>(true);
  const [targetAreaId, setTargetAreaId] = useState<string>('');
  const [meta, setMeta] = useState('');
  const [offer, setOffer] = useState('');
  const [km, setKm] = useState('');
  const [rating, setRating] = useState('4.5');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState('0');
  const [teamMembers, setTeamMembers] = useState<TeamMemberDraft[]>([]);
  const [removedMemberIds, setRemovedMemberIds] = useState<string[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);

  // Dynamically collect all unique categories from businesses + common defaults
  const allCategories = useMemo(() => {
    const set = new Set<string>(['All', 'Grocery', 'Pharmacy', 'Food', 'Salon', 'Services']);
    businesses.forEach((b) => {
      if (b.category && b.category.trim()) set.add(b.category.trim());
    });
    return Array.from(set);
  }, [businesses]);

  useEffect(() => {
    fetchBusinesses();
    fetchAreas();
  }, []);

  const fetchBusinesses = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_URL}/businesses?all=true`);
      setBusinesses(res.data || []);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to fetch businesses');
    } finally {
      setLoading(false);
    }
  };

  const fetchAreas = async () => {
    try {
      const res = await axios.get(`${API_URL}/areas`);
      setAreas(res.data || []);
    } catch (err) {
      console.error('Failed to fetch areas:', err);
    }
  };

  const handleOpenCreate = () => {
    setEditingBusiness(null);
    setName('');
    setCategory('Grocery');
    setIsUniversal(true);
    setTargetAreaId(areas[0]?._id || '');
    setMeta('Open till 10 PM');
    setOffer('');
    setKm('0.5 km');
    setRating('4.5');
    setPhone('');
    setWhatsapp('');
    setImages([]);
    setIsActive(true);
    setSortOrder('0');
    setTeamMembers([]);
    setRemovedMemberIds([]);
    setIsModalOpen(true);
  };

  const handleOpenEdit = async (biz: Business) => {
    setEditingBusiness(biz);
    setName(biz.name || '');
    setCategory(biz.category || 'Grocery');
    setIsUniversal(biz.isUniversal ?? !biz.area);
    setTargetAreaId(biz.area?._id || areas[0]?._id || '');
    setMeta(biz.meta || '');
    setOffer(biz.offer || '');
    setKm(biz.km || '');
    setRating(biz.rating || '4.5');
    setPhone(biz.phone || '');
    setWhatsapp(biz.whatsapp || '');
    setImages(biz.images && biz.images.length > 0 ? [...biz.images] : (biz.image ? [biz.image] : []));
    setIsActive(biz.isActive ?? true);
    setSortOrder(String(biz.sortOrder ?? 0));
    setTeamMembers([]);
    setRemovedMemberIds([]);
    setIsModalOpen(true);
    try {
      setLoadingTeam(true);
      const res = await axios.get(`${API_URL}/businesses/${biz._id}/members`);
      const rows = Array.isArray(res.data) ? res.data : [];
      setTeamMembers(
        rows.map((m: any) => ({
          id: m.id,
          name: m.name || '',
          phone: normalizePhone10(m.phone || ''),
          is_owner: Boolean(m.is_owner),
          isDirty: false,
        }))
      );
    } catch {
      toast.error('Could not load team members');
    } finally {
      setLoadingTeam(false);
    }
  };

  const handleAddTeamRow = () => {
    setTeamMembers((prev) => [...prev, { name: '', phone: '', is_owner: false, isDirty: true }]);
  };

  const handleUpdateTeamRow = (index: number, field: 'name' | 'phone', value: string) => {
    setTeamMembers((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value, isDirty: true } : row))
    );
  };

  const handleRemoveTeamRow = (index: number) => {
    const target = teamMembers[index];
    if (target?.is_owner) return;
    if (target?.id) setRemovedMemberIds((prev) => [...prev, target.id!]);
    setTeamMembers((prev) => prev.filter((_, idx) => idx !== index));
  };

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxDim = 1200;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(event.target?.result as string);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = () => resolve(event.target?.result as string);
        img.src = event.target?.result as string;
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      if (file.size > 15 * 1024 * 1024) {
        toast.error(`"${file.name}" is larger than 15MB`);
        continue;
      }
      try {
        const compressedBase64 = await compressImage(file);
        if (compressedBase64) {
          setImages((prev) => [...prev, compressedBase64]);
        }
      } catch (err) {
        console.error('Image compression error:', err);
      }
    }

    e.target.value = '';
  };

  const handleRemoveImage = (indexToRemove: number) => {
    setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Business name is required');
      return;
    }

    if (!isUniversal && !targetAreaId) {
      toast.error('Please select a specific location/area');
      return;
    }

    const cleanPhone = normalizePhone10(phone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      toast.error('Please enter a valid 10-digit mobile number');
      return;
    }
    if (RESERVED_TEST_PHONES.includes(cleanPhone)) {
      toast.error('Reserved test phone numbers cannot be used for a business');
      return;
    }

    // Validate optional team members (non-owner rows)
    const editableMembers = teamMembers.filter((m) => !m.is_owner);
    const seenPhones = new Set<string>([cleanPhone]);
    const cleanedMembers: TeamMemberDraft[] = [];
    for (let i = 0; i < editableMembers.length; i++) {
      const m = editableMembers[i];
      const mName = m.name.trim();
      const mPhone = normalizePhone10(m.phone);
      if (!mName) {
        toast.error(`Team member #${i + 1}: name is required`);
        return;
      }
      if (!/^[6-9]\d{9}$/.test(mPhone)) {
        toast.error(`Team member #${i + 1}: enter a valid 10-digit mobile number`);
        return;
      }
      if (RESERVED_TEST_PHONES.includes(mPhone)) {
        toast.error(`Team member #${i + 1}: reserved test numbers are not allowed`);
        return;
      }
      if (seenPhones.has(mPhone)) {
        toast.error(`Duplicate phone number ${mPhone} (matches owner or another team member)`);
        return;
      }
      seenPhones.add(mPhone);
      cleanedMembers.push({ ...m, name: mName, phone: mPhone });
    }

    try {
      setSubmitting(true);
      const payload = {
        name: name.trim(),
        category,
        isUniversal,
        area: isUniversal ? null : targetAreaId,
        meta: meta.trim(),
        offer: offer.trim(),
        km: km.trim(),
        rating: rating.trim(),
        phone: cleanPhone,
        whatsapp: whatsapp.trim(),
        images,
        image: images[0] || '',
        isActive,
        sortOrder: Number(sortOrder) || 0,
        ...(!editingBusiness && cleanedMembers.length > 0
          ? { team_members: cleanedMembers.map((m) => ({ name: m.name, phone: m.phone })) }
          : {}),
      };

      if (editingBusiness) {
        await axios.put(`${API_URL}/businesses/${editingBusiness._id}`, payload);
        for (const removedId of removedMemberIds) {
          await axios.delete(`${API_URL}/businesses/${editingBusiness._id}/members/${removedId}`);
        }
        for (const m of cleanedMembers) {
          if (m.id) {
            if (m.isDirty) {
              await axios.put(`${API_URL}/businesses/${editingBusiness._id}/members/${m.id}`, {
                name: m.name,
                phone: m.phone,
              });
            }
          } else {
            await axios.post(`${API_URL}/businesses/${editingBusiness._id}/members`, {
              name: m.name,
              phone: m.phone,
              title: 'Staff',
            });
          }
        }
        toast.success('Business updated successfully!');
      } else {
        await axios.post(`${API_URL}/businesses`, payload);
        toast.success('Business added successfully!');
      }

      setIsModalOpen(false);
      fetchBusinesses();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to save business');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string, bizName: string) => {
    if (!window.confirm(`Are you sure you want to delete "${bizName}"?`)) return;

    try {
      await axios.delete(`${API_URL}/businesses/${id}`);
      toast.success('Business deleted');
      setBusinesses(prev => prev.filter(b => b._id !== id));
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete business');
    }
  };

  const handleToggleStatus = async (biz: Business) => {
    try {
      const updated = !biz.isActive;
      await axios.put(`${API_URL}/businesses/${biz._id}`, { isActive: updated });
      setBusinesses(prev => prev.map(b => b._id === biz._id ? { ...b, isActive: updated } : b));
      toast.success(`Business ${updated ? 'activated' : 'hidden'}`);
    } catch (err: any) {
      toast.error('Failed to update status');
    }
  };

  // Older listings have no partner login: sending the phone creates it
  const [enablingId, setEnablingId] = useState<string | null>(null);
  const handleEnablePartner = async (biz: Business) => {
    const cleanPhone = normalizePhone10(biz.phone || '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      toast.error('Add a valid 10-digit mobile number first');
      handleOpenEdit(biz);
      return;
    }
    const ok = await confirmDialog({
      title: 'Enable partner login?',
      message: `The owner of "${biz.name}" will be able to log in to the staff app with ${cleanPhone}, add services and turn on bookings. Check that this number belongs to the owner.`,
      confirmText: 'Enable',
    });
    if (!ok) return;
    try {
      setEnablingId(biz._id);
      await axios.put(`${API_URL}/businesses/${biz._id}`, { phone: cleanPhone });
      toast.success('Partner login enabled');
      fetchBusinesses();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Could not enable partner login');
    } finally {
      setEnablingId(null);
    }
  };

  // Filtered List
  const filtered = businesses.filter(biz => {
    if (search.trim()) {
      const q = search.toLowerCase();
      const match = (biz.name || '').toLowerCase().includes(q)
        || (biz.meta || '').toLowerCase().includes(q)
        || (biz.offer || '').toLowerCase().includes(q)
        || (biz.phone || '').includes(q);
      if (!match) return false;
    }

    if (selectedCat !== 'All' && biz.category !== selectedCat) {
      return false;
    }

    if (selectedAreaFilter === 'universal') {
      if (!biz.isUniversal) return false;
    } else if (selectedAreaFilter !== 'All') {
      if (biz.isUniversal || biz.area?._id !== selectedAreaFilter) return false;
    }

    return true;
  });

  const liveCount = businesses.filter(b => b.isActive).length;
  const universalCount = businesses.filter(b => b.isUniversal).length;
  const offerCount = businesses.filter(b => !!b.offer).length;
  const summary = [
    { label: 'Total businesses', value: businesses.length, icon: <Store size={20} />, tint: 'rgba(37, 99, 235, 0.12)', color: '#1D4ED8' },
    { label: 'Active in app', value: liveCount, icon: <Eye size={20} />, tint: 'rgba(16, 185, 129, 0.14)', color: '#047857' },
    { label: 'Universal', value: universalCount, icon: <Globe size={20} />, tint: 'rgba(124, 58, 237, 0.12)', color: '#6D28D9' },
    { label: 'With offers', value: offerCount, icon: <Tag size={20} />, tint: 'rgba(245, 158, 11, 0.15)', color: '#B45309' },
  ];
  const filtersOn = !!search || selectedCat !== 'All' || selectedAreaFilter !== 'All';

  return (
    <div className="ar-page">
      <div className="ar-bg" aria-hidden="true"><span /><span /><span /></div>

      <div className="ar-header">
        <div>
          <div className="ar-eyebrow">Super Admin</div>
          <h1 className="ar-title">Local Businesses</h1>
          <p className="ar-subtitle">Local and universal businesses shown in the app, with photos, offers and locations.</p>
        </div>
        <button className="ar-add-btn" onClick={handleOpenCreate}><Plus size={18} /> Add Business</button>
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
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, offer or phone" />
        </label>
        <select className="ar-select ar-glass" value={selectedAreaFilter} onChange={(e) => setSelectedAreaFilter(e.target.value)} title="Location">
          <option value="All">All locations and universal</option>
          <option value="universal">Universal only (all users)</option>
          {areas.map(a => <option key={a._id} value={a._id}>{a.name} only</option>)}
        </select>
        {filtersOn && (
          <button className="ar-outline" style={{ height: 46 }} onClick={() => { setSearch(''); setSelectedCat('All'); setSelectedAreaFilter('All'); }} title="Reset filters">
            <RotateCcw size={15} /> Reset
          </button>
        )}
      </div>

      <div className="ar-pills">
        {allCategories.map(cat => (
          <button key={cat} className={`ar-pill-btn ${selectedCat === cat ? 'active' : ''}`} onClick={() => setSelectedCat(cat)}>{cat}</button>
        ))}
      </div>

      {loading ? (
        <div className="ar-grid">{[0, 1, 2].map(i => <div key={i} className="ar-skeleton ar-glass" style={{ height: 340 }} />)}</div>
      ) : filtered.length === 0 ? (
        <div className="ar-empty ar-glass">
          <Store size={32} color="var(--primary)" />
          <h3>No businesses found</h3>
          <p style={{ marginBottom: 16 }}>{businesses.length === 0 ? 'No businesses have been added yet. Add your first local business.' : 'No businesses match the selected filters.'}</p>
          {businesses.length === 0 && <button className="ar-add-btn" onClick={handleOpenCreate}><Plus size={18} /> Add Business</button>}
        </div>
      ) : (
        <div className="ar-grid">
          {filtered.map((biz) => {
            const catStyle = CATEGORY_COLORS[biz.category] || CATEGORY_COLORS.Other;
            const coverImage = biz.images?.[0] || biz.image;
            const photoCount = (biz.images?.length) || (biz.image ? 1 : 0);
            return (
              <div key={biz._id} className={`ar-card ar-glass flush ${biz.isActive ? '' : 'is-hidden'}`}>
                <div className="ar-media" style={coverImage ? undefined : { background: `linear-gradient(135deg, ${catStyle.bg}, ${catStyle.border})`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {coverImage
                    ? <img src={coverImage} alt={biz.name} />
                    : <span style={{ fontSize: 34, fontWeight: 800, color: catStyle.fg }}>{biz.name.slice(0, 2).toUpperCase()}</span>}
                  <span className="ar-pill" style={{ color: catStyle.fg }}>{biz.category}</span>
                  {photoCount > 0 && <span className="ar-media-count"><ImageIcon size={12} /> {photoCount}</span>}
                </div>

                <div className="ar-card-body">
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="ar-name">{biz.name}</div>
                      {biz.meta && <div className="ar-meta">{biz.meta}</div>}
                    </div>
                    <button className="ar-icon-btn" title="Edit" onClick={() => handleOpenEdit(biz)}><Edit2 size={15} /></button>
                  </div>

                  <div className="ar-meta" style={{ marginTop: 0 }}>
                    <span className={`ar-pill ${biz.isActive ? 'live' : 'off'}`}><span className="ar-dot" />{biz.isActive ? 'Active' : 'Hidden'}</span>
                    {biz.isUniversal
                      ? <span className="ar-pill current"><Globe size={12} /> Universal</span>
                      : <span className="ar-pill type"><MapPin size={12} /> {biz.area?.name || 'Local area'}</span>}
                    <span className={`ar-pill ${biz.partner?.acceptingBookings ? 'live' : 'type'}`}>
                      {biz.partner?.acceptingBookings ? 'Bookings: On' : biz.partner?.enabled ? 'Setup Pending' : 'No partner login'}
                    </span>
                  </div>

                  {biz.offer && <div className="ar-offer"><Tag size={13} /> {biz.offer}</div>}

                  <div className="ar-info">
                    {biz.km && <span><MapPin size={13} /> {biz.km}</span>}
                    {biz.rating && <span style={{ color: '#D97706', fontWeight: 700 }}><Star size={13} fill="#D97706" /> {biz.rating}</span>}
                    {biz.phone && <a href={`tel:${biz.phone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}><Phone size={13} /> {biz.phone}</a>}
                  </div>

                  {!biz.partner?.enabled && (
                    <button className="ar-ghost" style={{ width: '100%', marginTop: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} disabled={enablingId === biz._id} onClick={() => handleEnablePartner(biz)}>
                      <KeyRound size={14} /> {enablingId === biz._id ? 'Enabling...' : 'Enable partner login'}
                    </button>
                  )}

                  <div className="ar-footer">
                    <button className="ar-ghost" style={{ flex: 1 }} onClick={() => handleToggleStatus(biz)}>{biz.isActive ? 'Hide from app' : 'Show in app'}</button>
                    <button className="ar-icon-btn danger" title="Delete" onClick={() => handleDelete(biz._id, biz.name)}><Trash2 size={16} /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="ar-modal-backdrop" style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: 16
        }}>
          <div className="ar-modal" style={{
            background: 'white',
            borderRadius: 16,
            width: '100%',
            maxWidth: 620,
            maxHeight: '92vh',
            overflowY: 'auto',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
          }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>
                {editingBusiness ? 'Edit Local Business' : 'Add New Local Business'}
              </h2>
              <button onClick={() => setIsModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ padding: '20px 24px' }}>
              {/* Business Photos (No limit) */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)', margin: 0 }}>
                    Business Photos / Banners (No Limit)
                  </label>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--primary)' }}>
                    {images.length} {images.length === 1 ? 'image' : 'images'} selected
                  </span>
                </div>

                <label style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '2px dashed var(--border-color)',
                  borderRadius: 10,
                  padding: '16px 12px',
                  cursor: 'pointer',
                  background: '#F8FAFC',
                  transition: 'all 0.15s ease'
                }}>
                  <UploadCloud size={24} style={{ color: 'var(--primary)', marginBottom: 4 }} />
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary)' }}>Click to upload photos (No limit)</span>
                  <span style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>Upload store banner, products, menu, or offers (JPG, PNG, WebP)</span>
                  <input type="file" multiple accept="image/*" onChange={handleImageUpload} style={{ display: 'none' }} />
                </label>

                {images.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', gap: 8, marginTop: 10, maxHeight: 180, overflowY: 'auto', padding: 2 }}>
                    {images.map((imgUrl, idx) => (
                      <div key={idx} style={{ position: 'relative', width: '100%', height: 75, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                        <img src={imgUrl} alt="preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        {idx === 0 && (
                          <span style={{ position: 'absolute', bottom: 2, left: 2, background: 'rgba(0,0,0,0.75)', color: 'white', fontSize: 9, fontWeight: 700, padding: '1px 5px', borderRadius: 4 }}>
                            Cover
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          style={{ position: 'absolute', top: 3, right: 3, background: 'rgba(239,68,68,0.9)', color: 'white', border: 'none', borderRadius: '50%', width: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Business Name */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Business Name <span style={{ color: 'red' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Fresh Basket Supermart"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
              </div>

              {/* Category */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Category <span style={{ color: 'red' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Grocery, Pharmacy, Food, Bakery, Salon, Services..."
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <span style={{ fontSize: 11, color: '#64748B', alignSelf: 'center', marginRight: 4 }}>Quick pick:</span>
                  {['Grocery', 'Pharmacy', 'Food', 'Salon', 'Bakery', 'Laundry', 'Services', 'Pet Care', 'Other'].map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setCategory(sug)}
                      style={{
                        fontSize: 11,
                        padding: '3px 8px',
                        borderRadius: 12,
                        border: category === sug ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                        background: category === sug ? 'rgba(37, 99, 235, 0.1)' : '#F8FAFC',
                        color: category === sug ? 'var(--primary)' : '#475569',
                        fontWeight: category === sug ? 700 : 500,
                        cursor: 'pointer'
                      }}
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scope: Universal vs Location Specific */}
              <div style={{ marginBottom: 18, background: '#F8FAFC', padding: 14, borderRadius: 10, border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--text-main)', marginBottom: 8 }}>
                  Target Visibility / Scope <span style={{ color: 'red' }}>*</span>
                </label>
                
                <div style={{ display: 'flex', gap: 16, marginBottom: isUniversal ? 0 : 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="scope"
                      checked={isUniversal}
                      onChange={() => setIsUniversal(true)}
                    />
                    <span>Universal (all areas, all users)</span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="scope"
                      checked={!isUniversal}
                      onChange={() => setIsUniversal(false)}
                    />
                    <span>Location specific (one society)</span>
                  </label>
                </div>

                {!isUniversal && (
                  <div style={{ marginTop: 10 }}>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 }}>
                      Select Society Area:
                    </label>
                    <select
                      value={targetAreaId}
                      onChange={(e) => setTargetAreaId(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border-color)', fontSize: 13, background: 'white' }}
                    >
                      {areas.map(a => (
                        <option key={a._id} value={a._id}>{a.name} {a.city ? `(${a.city})` : ''}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Offer Text */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Promotional Offer Tag
                </label>
                <input
                  type="text"
                  placeholder="e.g. 10% off on orders above ₹500"
                  value={offer}
                  onChange={(e) => setOffer(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
              </div>

              {/* Timings / Subtitle */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Timings / Subtitle
                </label>
                <input
                  type="text"
                  placeholder="e.g. Grocery · Open till 10 PM"
                  value={meta}
                  onChange={(e) => setMeta(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
              </div>

              {/* 2-Column: Distance & Rating */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                    Distance / Location Tag
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 0.6 km or Block C"
                    value={km}
                    onChange={(e) => setKm(e.target.value)}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                    Rating (out of 5)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 4.5"
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                  />
                </div>
              </div>

              {/* Phone / WhatsApp */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Owner Login Phone Number <span style={{ color: '#DC2626' }}>*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  Must be unique (10 digits). The business owner logs into the Staff App with this number via OTP to set up their services & bookings.
                </div>
              </div>

              {/* Optional Team Members */}
              <div style={{
                marginBottom: 16,
                padding: 12,
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-body, #F8FAFC)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
                      Team Members (Optional)
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Not compulsory. If you add a member, both name and unique 10-digit phone are required.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddTeamRow}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--primary)',
                      background: '#EFF6FF',
                      color: 'var(--primary)',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Plus size={14} /> Add Member
                  </button>
                </div>

                {loadingTeam ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>Loading team members…</div>
                ) : teamMembers.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 0' }}>
                    No team members added. Owner can also add staff later from the Staff App.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {teamMembers.map((member, idx) => (
                      <div key={member.id || `new-${idx}`} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {member.is_owner ? (
                          <div style={{
                            flex: 1,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: '1px solid #BFDBFE',
                            background: '#EFF6FF',
                            fontSize: 13,
                          }}>
                            <span style={{ fontWeight: 600, color: '#1E3A8A' }}>
                              {member.name} · {member.phone}
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8' }}>Owner</span>
                          </div>
                        ) : (
                          <>
                            <input
                              type="text"
                              required
                              placeholder="Member name *"
                              value={member.name}
                              onChange={(e) => handleUpdateTeamRow(idx, 'name', e.target.value)}
                              style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 13 }}
                            />
                            <input
                              type="tel"
                              required
                              placeholder="10-digit phone *"
                              value={member.phone}
                              onChange={(e) => handleUpdateTeamRow(idx, 'phone', e.target.value)}
                              style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 13 }}
                            />
                            <button
                              type="button"
                              title="Remove member"
                              onClick={() => handleRemoveTeamRow(idx)}
                              className="ar-icon-btn danger"
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Active Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                <input
                  type="checkbox"
                  id="isActiveToggle"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  style={{ width: 16, height: 16 }}
                />
                <label htmlFor="isActiveToggle" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)', cursor: 'pointer' }}>
                  Active (Visible on Mobile App)
                </label>
              </div>

              {/* Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border-color)' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'white', color: '#475569', fontWeight: 600, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn btn-primary"
                  style={{ padding: '9px 20px', borderRadius: 8, fontWeight: 600 }}
                >
                  {submitting ? 'Saving...' : editingBusiness ? 'Update Business' : 'Save Business'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
