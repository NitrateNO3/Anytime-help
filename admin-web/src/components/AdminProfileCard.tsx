import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { Camera, ImagePlus, Trash2, X, Loader2 } from 'lucide-react';
import { API_URL } from '../lib/area';
import { confirmDialog } from './ConfirmDialog';

// Same limit as the app (api/users/me/photo)
const MAX_PHOTO_MB = 2;

const authHeaders = () => ({ headers: { 'x-auth-token': localStorage.getItem('adminToken') || '' } });

const initialsOf = (name?: string) =>
  (name || 'A').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'A';

// Keeps the saved login in sync so the photo survives a page reload
const saveStoredPhoto = (url: string | null) => {
  try {
    const stored = JSON.parse(localStorage.getItem('adminUser') || 'null');
    if (!stored) return;
    if (url) stored.profile_pic = url;
    else delete stored.profile_pic;
    localStorage.setItem('adminUser', JSON.stringify(stored));
  } catch {}
};

function Avatar({ name, photo, size }: { name?: string; photo?: string | null; size: number }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', overflow: 'hidden', flexShrink: 0,
      background: 'var(--primary)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontWeight: 800, fontSize: size * 0.36,
    }}>
      {photo ? <img src={photo} alt={name || 'Profile'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initialsOf(name)}
    </div>
  );
}

// Signed-in admin's card in the sidebar. Click it to add, change or remove the profile photo
// (the same photo residents see next to the admin's messages in the app).
export default function AdminProfileCard({ name, roleLabel, initialPhoto }: { name?: string; roleLabel: string; initialPhoto?: string }) {
  const [photo, setPhoto] = useState<string | null>(initialPhoto || null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Pick up a photo changed from the app since this login
  useEffect(() => {
    axios.get(`${API_URL}/users/me`, authHeaders())
      .then(res => {
        const pic = res.data?.profile_pic || null;
        setPhoto(pic);
        saveStoredPhoto(pic);
      })
      .catch(() => {});
  }, []);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      toast.error(`Photo is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Profile photos can be up to ${MAX_PHOTO_MB} MB.`);
      return;
    }
    const reader = new FileReader();
    reader.onloadend = async () => {
      if (typeof reader.result !== 'string') return;
      setBusy(true);
      try {
        const res = await axios.put(`${API_URL}/users/me/photo`, { image: reader.result }, authHeaders());
        const url = res.data?.profile_pic;
        if (!url) throw new Error('Upload failed');
        setPhoto(url);
        saveStoredPhoto(url);
        toast.success('Profile photo updated');
      } catch (err: any) {
        toast.error(err.response?.data?.message || 'Could not upload photo');
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const removePhoto = async () => {
    const ok = await confirmDialog({ title: 'Remove profile photo?', message: 'Your initials will be shown instead.', confirmText: 'Remove', danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await axios.delete(`${API_URL}/users/me/photo`, authHeaders());
      setPhoto(null);
      saveStoredPhoto(null);
      toast.success('Profile photo removed');
    } catch {
      toast.error('Could not remove photo');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setOpen(true); }}
        title="Edit profile photo"
        style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', marginTop: 'auto', marginBottom: 8,
          borderRadius: 12, border: '1px solid var(--border-color)', background: '#FFFFFF', cursor: 'pointer',
        }}
      >
        <div style={{ position: 'relative' }}>
          <Avatar name={name} photo={photo} size={40} />
          <span style={{
            position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: '50%',
            background: '#FFFFFF', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Camera size={11} color="var(--primary)" />
          </span>
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name || 'Admin'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{roleLabel}</div>
        </div>
      </div>

      {open && (
        <div
          onClick={() => !busy && setOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 380, background: '#FFFFFF', borderRadius: 16, padding: 24, position: 'relative', textAlign: 'center' }}
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              disabled={busy}
              style={{ position: 'absolute', top: 12, right: 12, background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
            >
              <X size={20} />
            </button>

            <h3 style={{ margin: '0 0 18px', fontSize: 18 }}>Profile Photo</h3>

            <div style={{ position: 'relative', width: 120, height: 120, margin: '0 auto 12px' }}>
              <Avatar name={name} photo={photo} size={120} />
              {busy && (
                <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: 'rgba(255,255,255,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Loader2 size={28} color="var(--primary)" style={{ animation: 'spin 1s linear infinite' }} />
                </div>
              )}
            </div>

            <div style={{ fontWeight: 700, fontSize: 15 }}>{name || 'Admin'}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>{roleLabel}</div>

            <input ref={fileRef} type="file" accept="image/*" onChange={onPick} style={{ display: 'none' }} />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ImagePlus size={16} /> {photo ? 'Change photo' : 'Upload photo'}
              </button>
              {photo && (
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={removePhoto} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--danger)' }}>
                  <Trash2 size={16} /> Remove
                </button>
              )}
            </div>
            <p style={{ margin: '14px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
              Up to {MAX_PHOTO_MB} MB. Residents see this photo next to your messages in the app.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
