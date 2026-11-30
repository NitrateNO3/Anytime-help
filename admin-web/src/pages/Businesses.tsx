import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { 
  Store, Plus, Trash2, Edit2, Search, RotateCcw, X, 
  MapPin, Globe, Phone, Star, Tag, UploadCloud, ImageIcon
} from 'lucide-react';
import toast from 'react-hot-toast';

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
  createdAt: string;
}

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
    setIsModalOpen(true);
  };

  const handleOpenEdit = (biz: Business) => {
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
    setIsModalOpen(true);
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
        phone: phone.trim(),
        whatsapp: whatsapp.trim(),
        images,
        image: images[0] || '',
        isActive,
        sortOrder: Number(sortOrder) || 0,
      };

      if (editingBusiness) {
        await axios.put(`${API_URL}/businesses/${editingBusiness._id}`, payload);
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

  return (
    <div className="container" style={{ padding: '24px', maxWidth: 1280, margin: '0 auto' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(37, 99, 235, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--primary)' }}>
              <Store size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>Local Businesses</h1>
              <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
                Manage local and universal businesses shown in the mobile app with photos, offers, and locations.
              </p>
            </div>
          </div>
        </div>

        <button 
          onClick={handleOpenCreate}
          className="btn btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', fontWeight: 600, borderRadius: 10 }}
        >
          <Plus size={18} />
          <span>Add Business</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div style={{ background: 'white', borderRadius: 14, padding: 16, border: '1px solid var(--border-color)', marginBottom: 20, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
        {/* Search */}
        <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
          <Search size={18} style={{ position: 'absolute', left: 12, top: 11, color: '#94A3B8' }} />
          <input 
            type="text" 
            placeholder="Search by name, offer, or phone..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%', padding: '9px 12px 9px 38px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
          />
        </div>

        {/* Category Pills */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {allCategories.map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCat(cat)}
              style={{
                padding: '6px 12px',
                borderRadius: 20,
                fontSize: 13,
                fontWeight: 600,
                border: '1px solid',
                borderColor: selectedCat === cat ? 'var(--primary)' : 'var(--border-color)',
                background: selectedCat === cat ? 'var(--primary)' : 'white',
                color: selectedCat === cat ? 'white' : '#475569',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Location Scope Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>Location:</span>
          <select 
            value={selectedAreaFilter}
            onChange={(e) => setSelectedAreaFilter(e.target.value)}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 13, fontWeight: 500 }}
          >
            <option value="All">All Locations & Universal</option>
            <option value="universal">🌐 Universal Only (All Users)</option>
            {areas.map(a => (
              <option key={a._id} value={a._id}>📍 {a.name} Only</option>
            ))}
          </select>

          {(search || selectedCat !== 'All' || selectedAreaFilter !== 'All') && (
            <button 
              onClick={() => { setSearch(''); setSelectedCat('All'); setSelectedAreaFilter('All'); }}
              title="Reset Filters"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 6 }}
            >
              <RotateCcw size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Content Table / Cards */}
      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', background: 'white', borderRadius: 14, border: '1px solid var(--border-color)' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          <p style={{ color: 'var(--text-muted)' }}>Loading businesses...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', background: 'white', borderRadius: 14, border: '1px solid var(--border-color)' }}>
          <Store size={44} style={{ color: '#CBD5E1', margin: '0 auto 12px' }} />
          <h3 style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-main)', margin: '0 0 4px' }}>No Businesses Found</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: '0 0 16px' }}>
            {businesses.length === 0 ? 'No businesses have been added yet. Add your first local business!' : 'No businesses match the selected filters.'}
          </p>
          <button onClick={handleOpenCreate} className="btn btn-primary" style={{ padding: '8px 16px', borderRadius: 8, fontWeight: 600 }}>
            + Add Business
          </button>
        </div>
      ) : (
        <div style={{ background: 'white', borderRadius: 14, border: '1px solid var(--border-color)', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 14 }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)', color: '#64748B', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  <th style={{ padding: '14px 16px' }}>Business</th>
                  <th style={{ padding: '14px 16px' }}>Category</th>
                  <th style={{ padding: '14px 16px' }}>Target Scope</th>
                  <th style={{ padding: '14px 16px' }}>Offer / Discount</th>
                  <th style={{ padding: '14px 16px' }}>Photos</th>
                  <th style={{ padding: '14px 16px' }}>Distance / Rating</th>
                  <th style={{ padding: '14px 16px' }}>Contact</th>
                  <th style={{ padding: '14px 16px' }}>Status</th>
                  <th style={{ padding: '14px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((biz) => {
                  const catStyle = CATEGORY_COLORS[biz.category] || CATEGORY_COLORS.Other;
                  const coverImage = biz.images?.[0] || biz.image;
                  const photoCount = (biz.images?.length) || (biz.image ? 1 : 0);

                  return (
                    <tr key={biz._id} style={{ borderBottom: '1px solid var(--border-color)', transition: 'background 0.15s' }}>
                      {/* Name & Cover Thumbnail */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          {coverImage ? (
                            <img 
                              src={coverImage} 
                              alt={biz.name} 
                              style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border-color)', flexShrink: 0 }} 
                            />
                          ) : (
                            <div style={{ width: 44, height: 44, borderRadius: 8, background: catStyle.bg, color: catStyle.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontWeight: 700, fontSize: 15, border: `1px solid ${catStyle.border}` }}>
                              {biz.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: 14 }}>{biz.name}</div>
                            {biz.meta && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{biz.meta}</div>}
                          </div>
                        </div>
                      </td>

                      {/* Category Badge */}
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ 
                          display: 'inline-block',
                          padding: '3px 10px', 
                          borderRadius: 12, 
                          fontSize: 12, 
                          fontWeight: 700, 
                          background: catStyle.bg, 
                          color: catStyle.fg,
                          border: `1px solid ${catStyle.border}`
                        }}>
                          {biz.category}
                        </span>
                      </td>

                      {/* Scope Badge (Universal vs Location-wise) */}
                      <td style={{ padding: '14px 16px' }}>
                        {biz.isUniversal ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' }}>
                            <Globe size={13} />
                            Universal
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600, background: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0' }}>
                            <MapPin size={13} />
                            {biz.area?.name || 'Local Area'}
                          </span>
                        )}
                      </td>

                      {/* Offer */}
                      <td style={{ padding: '14px 16px' }}>
                        {biz.offer ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#B45309', background: '#FEF3C7', padding: '3px 8px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
                            <Tag size={12} />
                            <span>{biz.offer}</span>
                          </div>
                        ) : (
                          <span style={{ color: '#94A3B8', fontSize: 13 }}>—</span>
                        )}
                      </td>

                      {/* Photos Count */}
                      <td style={{ padding: '14px 16px' }}>
                        {photoCount > 0 ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '3px 8px', borderRadius: 6 }}>
                            <ImageIcon size={13} />
                            {photoCount} {photoCount === 1 ? 'photo' : 'photos'}
                          </span>
                        ) : (
                          <span style={{ color: '#94A3B8', fontSize: 12 }}>No photos</span>
                        )}
                      </td>

                      {/* Distance & Rating */}
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {biz.km && <span style={{ fontSize: 13, color: '#475569' }}>📍 {biz.km}</span>}
                          {biz.rating && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 700, color: '#D97706' }}>
                              <Star size={12} fill="#D97706" />
                              {biz.rating}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Phone / Contact */}
                      <td style={{ padding: '14px 16px' }}>
                        {biz.phone ? (
                          <a href={`tel:${biz.phone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--primary)', textDecoration: 'none', fontSize: 13, fontWeight: 500 }}>
                            <Phone size={13} />
                            <span>{biz.phone}</span>
                          </a>
                        ) : (
                          <span style={{ color: '#94A3B8', fontSize: 13 }}>—</span>
                        )}
                      </td>

                      {/* Active Status Toggle */}
                      <td style={{ padding: '14px 16px' }}>
                        <button
                          onClick={() => handleToggleStatus(biz)}
                          style={{
                            border: 'none',
                            background: biz.isActive ? '#DCFCE7' : '#F1F5F9',
                            color: biz.isActive ? '#15803D' : '#64748B',
                            padding: '4px 10px',
                            borderRadius: 12,
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4
                          }}
                        >
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: biz.isActive ? '#16A34A' : '#94A3B8' }} />
                          {biz.isActive ? 'Active' : 'Hidden'}
                        </button>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 8 }}>
                          <button
                            onClick={() => handleOpenEdit(biz)}
                            style={{ background: '#F8FAFC', border: '1px solid var(--border-color)', borderRadius: 6, padding: '6px 8px', cursor: 'pointer', color: '#334155' }}
                            title="Edit"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            onClick={() => handleDelete(biz._id, biz.name)}
                            style={{ background: '#FEF2F2', border: '1px solid #FEE2E2', borderRadius: 6, padding: '6px 8px', cursor: 'pointer', color: '#EF4444' }}
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: 16
        }}>
          <div style={{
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
                    <span>🌐 Universal (All Areas / All Users)</span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="scope"
                      checked={!isUniversal}
                      onChange={() => setIsUniversal(false)}
                    />
                    <span>📍 Location Specific (One Society)</span>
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
                  Contact Phone / WhatsApp
                </label>
                <input
                  type="text"
                  placeholder="e.g. +91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14 }}
                />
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
