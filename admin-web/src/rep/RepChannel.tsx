// My channel: what residents see on the official's page. Quick composer,
// pinned post, tabs, and posts with likes, hearts, views and poll results.
// While the page is open, residents' votes and likes refresh on their own.
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { BadgeCheck, ChartColumn, CircleCheck, Heart, ImagePlus, Pin, PinOff, Radio, Share2, ThumbsUp, Trash2 } from 'lucide-react';
import { confirmDialog } from '../components/ConfirmDialog';
import { canAct, friendlyError, isSignedOut, repApi } from './api';
import ComposeModal, { type PostKind } from './ComposeModal';
import { useRep } from './context';
import { compact, timeAgo } from './format';
import type { Post, PostCounts } from './types';
import { Avatar, PhotoViewer, Spinner } from './ui';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'updates', label: 'Updates' },
  { key: 'photos', label: 'Photos' },
  { key: 'polls', label: 'Polls' },
] as const;
type TabKey = typeof TABS[number]['key'];
type Reaction = 'like' | 'love';

const KIND_LABEL: Record<Post['kind'], string> = { update: 'Update', notice: 'Notice', event: 'Event', poll: 'Poll' };
const REFRESH_MS = 15000;

const typeOf = (p: Post) => (p.kind === 'update' && p.image_url ? 'Photo' : KIND_LABEL[p.kind] || 'Update');

// A click shows at once; these work out the new counts locally
const withReaction = (p: Post, type: Reaction, on: boolean): Post => {
  const mine = p.my_reactions || [];
  if (mine.includes(type) === on) return p;
  const r = p.reactions || { like: p.likes, love: 0 };
  const reactions = { ...r, [type]: Math.max(0, r[type] + (on ? 1 : -1)) };
  return { ...p, reactions, likes: reactions.like + reactions.love, my_reactions: on ? [...mine, type] : mine.filter((x) => x !== type) };
};

const withVote = (p: Post, option: number): Post => {
  if (!p.poll) return p;
  const prev = p.poll.my_vote ?? -1;
  if (prev === option) return p;
  const options = p.poll.options.map((op, i) => ({
    ...op, votes: Math.max(0, op.votes + (i === option ? 1 : 0) - (i === prev ? 1 : 0)),
  }));
  return { ...p, poll: { options, total: p.poll.total + (prev >= 0 ? 0 : 1), my_vote: option } };
};

type PostsPage = { posts: Post[]; has_more: boolean; counts?: PostCounts; pinned?: Post | null };

export default function RepChannel() {
  const { me } = useRep();
  const [tab, setTab] = useState<TabKey>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [pinned, setPinned] = useState<Post | null>(null);
  const [counts, setCounts] = useState<PostCounts | null>(null);
  const [state, setState] = useState<'loading' | 'more' | 'ready' | 'failed'>('loading');
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [composing, setComposing] = useState<{ kind: PostKind; text: string } | null>(null);
  const [viewing, setViewing] = useState('');
  const requestId = useRef(0);
  // A quiet refresh must not undo clicks still being saved, cut off a load in
  // progress, or drop older pages already shown
  const pending = useRef(0);
  const busy = useRef(false);
  const pages = useRef(1);

  const load = useCallback(async (mode: 'first' | 'more' | 'quiet', before?: string) => {
    if (mode === 'quiet' && (busy.current || pending.current > 0 || pages.current > 1 || document.hidden)) return;
    const rid = ++requestId.current;
    if (mode !== 'quiet') busy.current = true;
    if (mode === 'more') setState('more');
    try {
      const res = await repApi.get<PostsPage>('/posts', { params: { type: tab, before } });
      if (rid !== requestId.current || (mode === 'quiet' && pending.current > 0)) return;
      pages.current = mode === 'more' ? pages.current + 1 : 1;
      setPosts((prev) => (mode === 'more' ? [...prev, ...res.data.posts] : res.data.posts));
      setHasMore(res.data.has_more);
      if (mode !== 'more') {
        setCounts(res.data.counts || null);
        setPinned(res.data.pinned || null);
      }
      setState('ready');
    } catch (err) {
      if (rid !== requestId.current || mode === 'quiet' || isSignedOut(err)) return;
      toast.error(friendlyError(err, 'Could not load your posts.'), { id: 'rep-posts' });
      setState((s) => (s === 'loading' ? 'failed' : 'ready'));
    } finally {
      if (rid === requestId.current) busy.current = false;
    }
  }, [tab]);

  useEffect(() => {
    load('first');
    const timer = setInterval(() => load('quiet'), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const showError = (err: unknown, fallback: string) => {
    if (!isSignedOut(err)) toast.error(friendlyError(err, fallback));
  };

  const updatePost = (id: string, fn: (p: Post) => Post) => {
    setPosts((prev) => prev.map((p) => (p._id === id ? fn(p) : p)));
    setPinned((prev) => (prev && prev._id === id ? fn(prev) : prev));
  };

  // Show the change now, save it, undo it if saving fails
  const save = async (p: Post, change: (x: Post) => Post, undo: (x: Post) => Post, url: string, body: object, fallback: string) => {
    updatePost(p._id, change);
    pending.current += 1;
    try {
      const res = await repApi.post<Post>(url, body);
      if (pending.current === 1) updatePost(p._id, (x) => ({ ...res.data, pinned: x.pinned }));
    } catch (err) {
      updatePost(p._id, undo);
      showError(err, fallback);
    } finally {
      pending.current -= 1;
    }
  };

  const react = (p: Post, type: Reaction) => {
    const on = !(p.my_reactions || []).includes(type);
    save(p, (x) => withReaction(x, type, on), (x) => withReaction(x, type, !on), `/posts/${p._id}/react`, { type, on }, 'Could not save. Please try again.');
  };

  const vote = (p: Post, option: number) => {
    if (!p.poll || p.poll.my_vote === option) return;
    save(p, (x) => withVote(x, option), (x) => ({ ...x, poll: p.poll }), `/posts/${p._id}/vote`, { option }, 'Could not save your vote. Please try again.');
  };

  const postDraft = async () => {
    const text = draft.trim();
    if (!text || posting) return;
    setPosting(true);
    try {
      const form = new FormData();
      form.append('text', text);
      form.append('kind', 'update');
      await repApi.post('/posts', form);
      setDraft('');
      toast.success('Update posted');
      load('first');
    } catch (err) {
      showError(err, 'Could not post. Please try again.');
    } finally {
      setPosting(false);
    }
  };

  const remove = async (p: Post) => {
    if (!(await confirmDialog({ title: 'Delete this post?', message: 'Residents will no longer see it.', confirmText: 'Delete', danger: true }))) return;
    try {
      await repApi.delete(`/posts/${p._id}`);
      toast.success('Post deleted');
      load('first');
    } catch (err) {
      showError(err, 'Could not delete the post.');
    }
  };

  const setPin = async (p: Post, on: boolean) => {
    try {
      if (on) await repApi.put(`/posts/${p._id}/pin`);
      else await repApi.delete('/posts/pin');
      toast.success(on ? 'Pinned for residents' : 'Unpinned');
      load('first');
    } catch (err) {
      showError(err, on ? 'Could not pin the post.' : 'Could not unpin the post.');
    }
  };

  const share = async () => {
    const who = [me?.name, me?.designation, me?.ward ? `Ward ${me.ward}` : ''].filter(Boolean).join(', ');
    const text = `Follow ${who} on the AnytimeHelp app for ward updates, notices and polls.`;
    if (navigator.share) {
      navigator.share({ text }).catch(() => { /* closed without sharing */ });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Invite text copied. Paste it anywhere to share.');
    } catch {
      toast.error('Could not copy the invite text.');
    }
  };

  const allowed = canAct(me);
  const total = counts?.all ?? 0;

  return (
    <div className="rp-page narrow">
      <header className="rp-title">
        <Avatar src={me?.photo} name={me?.name} size={52} />
        <div className="rp-grow">
          <h1>My channel{me?.verified ? <BadgeCheck size={20} className="rp-verified" aria-label="Verified" /> : null}</h1>
          <p>Public · {compact(me?.followers_count || 0)} followers · {total} {total === 1 ? 'post' : 'posts'}</p>
        </div>
        <button type="button" className="rp-btn" onClick={share}><Share2 size={16} /> Share</button>
      </header>

      {allowed ? (
        <section className="rp-card rp-pad">
          <textarea
            className="rp-input"
            style={{ minHeight: 76 }}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={3000}
            placeholder={`Share an update with ${me?.ward ? `Ward ${me.ward}` : 'your ward'}...`}
            aria-label="Share an update"
          />
          <div className="rp-actions" style={{ marginTop: 10 }}>
            <button type="button" className="rp-btn" onClick={() => setComposing({ kind: 'update', text: draft })}><ImagePlus size={16} /> Photo</button>
            <button type="button" className="rp-btn" onClick={() => setComposing({ kind: 'poll', text: draft })}><ChartColumn size={16} /> Ask residents</button>
            <button type="button" className="rp-btn primary end" onClick={postDraft} disabled={!draft.trim() || posting}>{posting ? <Spinner size={16} /> : null} Post</button>
          </div>
        </section>
      ) : null}

      {pinned ? (
        <section className="rp-pinned">
          <Pin size={18} />
          <div className="rp-grow">
            <small>Pinned for residents</small>
            <b>{pinned.text || typeOf(pinned)}</b>
            <span>{timeAgo(pinned.createdAt)} · {compact(pinned.seen)} views</span>
          </div>
          {allowed ? <button type="button" className="rp-link" onClick={() => setPin(pinned, false)}>Unpin</button> : null}
        </section>
      ) : null}

      <div className="rp-tabs">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? 'on' : ''} aria-pressed={tab === t.key} onClick={() => { if (tab !== t.key) { setState('loading'); setTab(t.key); } }}>
            {t.label}{counts ? <small>{counts[t.key]}</small> : null}
          </button>
        ))}
      </div>

      {state === 'loading' ? <div className="rp-center"><Spinner size={28} /></div> : state === 'failed' ? (
        <div className="rp-card rp-empty">Could not load your posts.<button type="button" className="rp-btn primary" onClick={() => { setState('loading'); load('first'); }}>Try again</button></div>
      ) : posts.length === 0 ? (
        <div className="rp-card rp-empty"><Radio size={28} />{tab === 'all' ? 'You have not posted anything yet.' : 'Nothing here yet.'}</div>
      ) : posts.map((p) => {
        const poll = p.kind === 'poll' ? p.poll : null;
        const top = poll ? Math.max(...poll.options.map((o) => o.votes)) : 0;
        return (
          <article key={p._id} className="rp-card rp-pad rp-post">
            <header>
              <Avatar src={me?.photo} name={me?.name} size={38} />
              <div className="rp-grow">
                <b>{me?.name}</b>
                <small>{timeAgo(p.createdAt)} · {typeOf(p)}{p.pinned ? ' · Pinned' : ''}</small>
              </div>
              {allowed ? (
                <>
                  <button type="button" className="rp-round" onClick={() => setPin(p, !p.pinned)} title={p.pinned ? 'Unpin' : 'Pin for residents'} aria-label={p.pinned ? 'Unpin' : 'Pin for residents'}>
                    {p.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                  </button>
                  <button type="button" className="rp-round red" onClick={() => remove(p)} title="Delete post" aria-label="Delete post"><Trash2 size={16} /></button>
                </>
              ) : null}
            </header>

            {p.image_url ? <button type="button" className="rp-post-photo" onClick={() => setViewing(p.image_url)} aria-label="Open photo"><img src={p.image_url} alt="" loading="lazy" /></button> : null}
            {p.text ? <p className="rp-post-text">{p.text}</p> : null}

            {poll ? (
              <div className="rp-poll">
                {poll.options.map((op, i) => {
                  const pct = poll.total ? Math.round((op.votes / poll.total) * 100) : 0;
                  const lead = poll.total > 0 && op.votes === top;
                  const mine = poll.my_vote === i;
                  return (
                    <button key={i} type="button" className={`${lead ? 'lead' : ''} ${mine ? 'mine' : ''}`} disabled={!allowed} aria-pressed={mine} onClick={() => vote(p, i)}>
                      <i style={{ width: `${pct}%` }} />
                      {mine ? <CircleCheck size={16} /> : null}
                      <span>{op.text}</span>
                      <b>{pct}%</b>
                    </button>
                  );
                })}
                <small>
                  {poll.total} {poll.total === 1 ? 'vote' : 'votes'}
                  {allowed ? ((poll.my_vote ?? -1) >= 0 ? ' · Choose another answer to change your vote' : ' · Choose an answer to vote') : ''}
                </small>
              </div>
            ) : null}

            {p.media?.type === 'video' ? <video src={p.media.url} controls preload="metadata" /> : p.media ? <audio src={p.media.url} controls preload="none" /> : null}

            <footer>
              <button type="button" className={`rp-react like ${p.my_reactions?.includes('like') ? 'on' : ''}`} disabled={!allowed} aria-pressed={!!p.my_reactions?.includes('like')} aria-label="Like" onClick={() => react(p, 'like')}>
                <ThumbsUp size={15} /> {compact(p.reactions?.like ?? p.likes)}
              </button>
              <button type="button" className={`rp-react love ${p.my_reactions?.includes('love') ? 'on' : ''}`} disabled={!allowed} aria-pressed={!!p.my_reactions?.includes('love')} aria-label="Heart" onClick={() => react(p, 'love')}>
                <Heart size={15} /> {compact(p.reactions?.love ?? 0)}
              </button>
              <small>{compact(p.seen)} seen</small>
            </footer>
          </article>
        );
      })}

      {hasMore && (state === 'ready' || state === 'more') ? (
        <div className="rp-center small">
          <button type="button" className="rp-btn" disabled={state === 'more'} onClick={() => load('more', posts[posts.length - 1]?.createdAt)}>
            {state === 'more' ? <Spinner size={16} /> : null} Show more
          </button>
        </div>
      ) : null}

      {composing ? (
        <ComposeModal kind={composing.kind} text={composing.text} onClose={() => setComposing(null)} onPosted={() => { setDraft(''); load('first'); }} />
      ) : null}
      {viewing ? <PhotoViewer src={viewing} onClose={() => setViewing('')} /> : null}
    </div>
  );
}
