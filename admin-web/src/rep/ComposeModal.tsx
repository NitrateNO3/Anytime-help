// Write a post: Update, Notice, Event (all with an optional photo) or a Poll
// with 2-4 answers. Posts show on the official's page in the main app and
// followers get a notification.
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ImagePlus, Plus, X } from 'lucide-react';
import { friendlyError, isSignedOut, repApi } from './api';
import { preparePhoto } from './format';
import type { Post } from './types';
import { Modal, Spinner } from './ui';

export type PostKind = Post['kind'];

const KINDS: { key: PostKind; label: string; hint: string; placeholder: string; done: string }[] = [
  { key: 'update', label: 'Update', hint: 'A post on your channel.', placeholder: 'What would you like to share with your ward?', done: 'Update posted' },
  { key: 'notice', label: 'Notice', hint: 'An announcement, shown with a NOTICE tag.', placeholder: 'For example: Road resurfacing on the main road from Monday', done: 'Announcement posted' },
  { key: 'event', label: 'Event', hint: 'An event, shown with an EVENT tag.', placeholder: 'For example: Free health camp this Saturday, 10 AM at the community centre', done: 'Announcement posted' },
  { key: 'poll', label: 'Poll', hint: 'Ask residents a question. They pick one answer.', placeholder: 'Your question, for example: Should we hold an open ward meeting this Sunday, 11 AM?', done: 'Poll posted' },
];
const MAX_OPTIONS = 4;

export default function ComposeModal({ kind: startKind, text: startText = '', onClose, onPosted }: {
  kind: PostKind;
  text?: string;
  onClose: () => void;
  onPosted: () => void;
}) {
  const [kind, setKind] = useState<PostKind>(startKind);
  const [text, setText] = useState(startText);
  const [options, setOptions] = useState(['', '']);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [posting, setPosting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const isPoll = kind === 'poll';
  const info = KINDS.find((k) => k.key === kind)!;
  const max = isPoll ? 300 : 3000;
  const answers = options.map((o) => o.trim()).filter(Boolean);
  const canPost = !posting && !preparing && text.length <= max
    && (isPoll ? !!text.trim() && answers.length >= 2 : !!(text.trim() || photo));

  const pick = async (file?: File) => {
    if (!file) return;
    setPreparing(true);
    const res = await preparePhoto(file);
    setPreparing(false);
    if ('error' in res) toast.error(res.error);
    else setPhoto({ file: res.file, url: URL.createObjectURL(res.file) });
  };

  const submit = async () => {
    if (!canPost) return;
    if (isPoll && new Set(answers.map((o) => o.toLowerCase())).size < answers.length) {
      toast.error('Please make every answer different.');
      return;
    }
    setPosting(true);
    try {
      const form = new FormData();
      form.append('text', text.trim());
      form.append('kind', kind);
      if (isPoll) form.append('options', JSON.stringify(answers));
      else if (photo) form.append('image', photo.file, photo.file.name);
      await repApi.post('/posts', form, { timeout: 90000 });
      toast.success(info.done);
      onPosted();
      onClose();
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, 'Could not post. Please try again.'));
      setPosting(false);
    }
  };

  return (
    <Modal
      title={kind === 'update' ? 'Post update' : isPoll ? 'Ask residents' : 'Announce'}
      onClose={onClose}
      keepOpen={posting || !!text.trim() || !!photo || answers.length > 0}
      footer={(
        <>
          <button type="button" className="rp-btn" onClick={onClose} disabled={posting}>Cancel</button>
          <button type="button" className="rp-btn primary" onClick={submit} disabled={!canPost}>
            {posting ? <Spinner size={16} /> : null} Post
          </button>
        </>
      )}
    >
      <div className="rp-tabs">
        {KINDS.map((k) => (
          <button key={k.key} type="button" className={kind === k.key ? 'on' : ''} aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>{k.label}</button>
        ))}
      </div>
      <p className="rp-muted" style={{ margin: '10px 0 12px' }}>{info.hint} Your followers get a notification.</p>

      <textarea
        className="rp-input"
        style={{ minHeight: 140 }}
        aria-label={isPoll ? 'Question' : 'Post text'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={max}
        placeholder={info.placeholder}
        autoFocus
      />
      <div className="rp-counter" style={text.length > max ? { color: '#DC2626' } : undefined}>{text.length}/{max}</div>

      {isPoll ? (
        <div className="rp-options">
          {options.map((op, i) => (
            <div key={i} className="rp-option">
              <input
                className="rp-input"
                aria-label={`Answer ${i + 1}`}
                value={op}
                onChange={(e) => setOptions((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={`Answer ${i + 1}${i === 0 ? ', for example: Yes, Sunday works' : ''}`}
                maxLength={80}
              />
              {options.length > 2 ? (
                <button type="button" className="rp-round" aria-label="Remove answer" onClick={() => setOptions((prev) => prev.filter((_, j) => j !== i))}><X size={16} /></button>
              ) : null}
            </div>
          ))}
          {options.length < MAX_OPTIONS ? (
            <button type="button" className="rp-link" onClick={() => setOptions((prev) => [...prev, ''])}><Plus size={16} /> Add answer</button>
          ) : null}
        </div>
      ) : photo ? (
        <div className="rp-preview">
          <img src={photo.url} alt="Selected" />
          <button type="button" className="rp-round" onClick={() => setPhoto(null)} aria-label="Remove photo"><X size={17} /></button>
        </div>
      ) : (
        <button type="button" className="rp-btn soft" onClick={() => fileInput.current?.click()} disabled={preparing}>
          {preparing ? <Spinner size={16} /> : <ImagePlus size={17} />} Add photo
        </button>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
      />
    </Modal>
  );
}
