import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { Trash2, Upload, Image as ImageIcon, ListOrdered } from 'lucide-react';
import ReorderBannersModal from '../components/ReorderBannersModal';
import '../index.css';

const API_URL = 'https://api.anytimehelp.co.in/api';

export default function Banners({ embedded = false }: { embedded?: boolean }) {
  const [banners, setBanners] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isReorderOpen, setIsReorderOpen] = useState(false);

  const adminUserStr = localStorage.getItem('adminUser');
  const adminUser = adminUserStr ? JSON.parse(adminUserStr) : null;
  const isSubAdmin = adminUser?.role === 'SubAdmin';

  useEffect(() => {
    fetchBanners();
  }, []);

  const fetchBanners = async () => {
    try {
      const res = await axios.get(`${API_URL}/banners`);
      setBanners(res.data);
    } catch (error) {
      console.error(error);
      toast.error('Failed to fetch banners');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    
    const file = e.target.files[0];
    const formData = new FormData();
    formData.append('image', file);

    setUploading(true);
    const loadingToast = toast.loading('Uploading banner...');

    try {
      await axios.post(`${API_URL}/banners/upload`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      toast.success('Banner uploaded successfully!', { id: loadingToast });
      fetchBanners();
    } catch (error) {
      console.error(error);
      toast.error('Failed to upload banner', { id: loadingToast });
    } finally {
      setUploading(false);
      // Reset file input
      e.target.value = '';
    }
  };

  const saveOrder = async (ids: string[]) => {
    try {
      await axios.put(`${API_URL}/banners/reorder`, { ids });
      toast.success('Banner order saved');
      setIsReorderOpen(false);
      fetchBanners();
    } catch (error) {
      console.error(error);
      toast.error('Could not save the order. Please try again.');
    }
  };

  const confirmDelete = (id: string) => {
    setDeleteId(id);
  };

  const executeDelete = async () => {
    if (!deleteId) return;
    const loadingToast = toast.loading('Deleting banner...');
    try {
      await axios.delete(`${API_URL}/banners/${deleteId}`);
      toast.success('Banner deleted successfully!', { id: loadingToast });
      setDeleteId(null);
      fetchBanners();
    } catch (error) {
      console.error(error);
      toast.error('Failed to delete banner', { id: loadingToast });
    }
  };

  return (
    <div className={embedded ? '' : 'page-container fade-in'}>
      <header className="page-header">
        <div>
          <h1 className="page-title" style={embedded ? { fontSize: 20 } : undefined}>Login Screen Banners</h1>
          <p className="page-subtitle">Upload and manage banners for the app login screen</p>
        </div>
        
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {!isSubAdmin && banners.length > 1 && (
            <button
              className="btn btn-outline"
              onClick={() => setIsReorderOpen(true)}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <ListOrdered size={18} />
              Arrange Order
            </button>
          )}
          {!isSubAdmin && (
            <label className="btn btn-primary" style={{ cursor: uploading ? 'not-allowed' : 'pointer' }}>
              <Upload size={18} />
              {uploading ? 'Uploading...' : 'Upload Banner'}
              <input 
                type="file" 
                accept="image/*" 
                style={{ display: 'none' }} 
                onChange={handleFileChange}
                disabled={uploading}
              />
            </label>
          )}
        </div>
      </header>

      {loading ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {[1, 2, 3].map((idx) => (
            <div key={`skeleton-${idx}`} className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="skeleton" style={{ width: '100%', height: '200px' }}></div>
              <div style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="skeleton skeleton-row" style={{ width: 120 }}></div>
                <div className="skeleton skeleton-row" style={{ width: 24, height: 24, borderRadius: 12 }}></div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {banners.length === 0 ? (
            <div className="card" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px' }}>
              <ImageIcon size={48} color="#cbd5e1" style={{ margin: '0 auto 16px' }} />
              <h3>No banners found</h3>
              <p style={{ color: 'var(--text-secondary)' }}>Upload your first banner to see it on the app.</p>
            </div>
          ) : (
            banners.map((banner) => (
              <div key={banner._id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <img 
                  src={banner.url} 
                  alt="Banner" 
                  style={{ width: '100%', height: '200px', objectFit: 'cover' }} 
                />
                <div style={{ padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    #{banners.indexOf(banner) + 1} &middot; Added on {new Date(banner.createdAt).toLocaleDateString()}
                  </span>
                  {!isSubAdmin && (
                    <button 
                      className="btn btn-icon" 
                      onClick={() => confirmDelete(banner._id)}
                      style={{ color: 'var(--danger)' }}
                      title="Delete Banner"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteId && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h2 className="modal-title">Delete Banner</h2>
            </div>
            <div className="modal-body">
              <p style={{ fontWeight: 600, marginBottom: 12, color: 'var(--text-main)' }}>Are you sure you want to delete this banner?</p>
              <p style={{ color: 'var(--text-secondary)' }}>This action cannot be undone. The image will be permanently removed.</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: 'var(--danger)' }} onClick={executeDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      <ReorderBannersModal
        open={isReorderOpen}
        title="Arrange Login Screen Banners"
        items={banners.map((b, i) => ({
          id: b._id,
          image: b.url,
          label: `Banner ${i + 1}`,
          sub: `Added on ${new Date(b.createdAt).toLocaleDateString()}`,
        }))}
        onClose={() => setIsReorderOpen(false)}
        onSave={saveOrder}
      />
    </div>
  );
}
