// Change / remove the profile photo or the cover photo. Used by Home and
// Profile; only the official themself can do this (not the office team).
//
//   const pics = usePictureEditor();
//   pics.open('cover');   pics.busy === 'cover';   {pics.node} once in the page
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Image as ImageIcon, Trash2 } from 'lucide-react';
import { confirmDialog } from '../components/ConfirmDialog';
import { friendlyError, isSignedOut, repApi } from './api';
import { useRep } from './context';
import { preparePhoto } from './format';
import type { RepProfile } from './types';
import { Modal } from './ui';

type Kind = 'photo' | 'cover';

const TEXT: Record<Kind, { title: string; done: string; removed: string; ask: string }> = {
  photo: { title: 'Profile photo', done: 'Profile photo updated', removed: 'Profile photo removed', ask: 'This photo will be removed from your profile.' },
  cover: { title: 'Cover photo', done: 'Cover photo updated', removed: 'Cover photo removed', ask: 'The default background will be shown instead.' },
};

export function usePictureEditor() {
  const { me, setMe } = useRep();
  const [kind, setKind] = useState<Kind | null>(null);
  const [busy, setBusy] = useState<Kind | null>(null);
  const target = useRef<Kind>('photo');
  const fileInput = useRef<HTMLInputElement>(null);

  const upload = async (file?: File) => {
    if (!file) return;
    const k = target.current;
    setBusy(k);
    try {
      const res = await preparePhoto(file);
      if ('error' in res) { toast.error(res.error); return; }
      const form = new FormData();
      form.append('image', res.file, res.file.name);
      const up = await repApi.put<RepProfile>(`/me/${k}`, form, { timeout: 90000 });
      setMe(up.data);
      toast.success(TEXT[k].done);
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, 'Could not update the picture. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (k: Kind) => {
    setKind(null);
    if (!(await confirmDialog({ title: 'Remove picture?', message: TEXT[k].ask, confirmText: 'Remove', danger: true }))) return;
    setBusy(k);
    try {
      const res = await repApi.delete<RepProfile>(`/me/${k}`);
      setMe(res.data);
      toast.success(TEXT[k].removed);
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, 'Could not remove the picture. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const current = kind === 'photo' ? me?.photo : me?.cover_photo;
  const canRemove = kind === 'photo' ? !!me?.has_own_photo : !!me?.cover_photo;

  const node = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }}
      />
      {kind ? (
        <Modal title={TEXT[kind].title} sub="Residents see this on your page." onClose={() => setKind(null)}>
          {current ? <div className={`rp-current ${kind}`}><img src={current} alt={TEXT[kind].title} /></div> : null}
          <div className="rp-actions">
            <button type="button" className="rp-btn primary" onClick={() => { target.current = kind; setKind(null); fileInput.current?.click(); }}>
              <ImageIcon size={16} /> Choose photo
            </button>
            {canRemove ? (
              <button type="button" className="rp-btn danger" onClick={() => remove(kind)}><Trash2 size={16} /> Remove</button>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </>
  );

  return { open: (k: Kind) => { if (!busy) setKind(k); }, busy, node };
}
