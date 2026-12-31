// Complaints in the representative's areas: area cards to focus one place,
// status tabs with counts, search, sort, and the list grouped by place.
// Filters live in the address (?filter=&area=&sort=&category=). Opening a
// complaint (/representative/complaints/:id) shows it in a panel over the list.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowDownUp, RefreshCw, Search, X } from 'lucide-react';
import { friendlyError, isSignedOut, repApi } from './api';
import ComplaintPanel from './ComplaintPanel';
import { useRep } from './context';
import { fullNumber } from './format';
import type { ComplaintItem, ComplaintSummary, RepEscalation } from './types';
import { CategoryIcon, ComplaintPills, Spinner } from './ui';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'escalated', label: 'Escalated' },
  { key: 'resolved', label: 'Resolved' },
] as const;
type TabKey = typeof TABS[number]['key'];

type Group = { key: string; name: string; canFocus: boolean; items: ComplaintItem[] };

export default function RepComplaints() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { setOverdue } = useRep();

  const tab: TabKey = TABS.find((t) => t.key === params.get('filter'))?.key || 'open';
  const area = params.get('area') || '';
  const newest = params.get('sort') === 'newest';
  const category = params.get('category') || '';

  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [summary, setSummary] = useState<ComplaintSummary | null>(null);
  const [items, setItems] = useState<ComplaintItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'loading' | 'more' | 'ready' | 'failed'>('loading');
  const requestId = useRef(0);
  const summaryId = useRef(0);

  const patch = (changes: Record<string, string>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    return next;
  }, { replace: true });

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const loadSummary = useCallback(async () => {
    const rid = ++summaryId.current;
    try {
      const res = await repApi.get<ComplaintSummary>('/complaints/summary', { params: { area: area || undefined } });
      if (rid !== summaryId.current) return;
      setSummary(res.data);
      setOverdue(res.data.whole.overdue);
    } catch {
      // The list shows its own error; the counts stay as they were
    }
  }, [area, setOverdue]);

  const load = useCallback(async (nextPage: number) => {
    const rid = ++requestId.current;
    setState(nextPage === 1 ? 'loading' : 'more');
    try {
      const res = await repApi.get<{ items: ComplaintItem[]; has_more: boolean }>('/complaints', {
        params: {
          filter: tab,
          area: area || undefined,
          sort: newest ? 'newest' : 'oldest',
          category: category || undefined,
          search: debounced || undefined,
          page: nextPage,
          limit: 30,
        },
      });
      if (rid !== requestId.current) return; // a newer filter was picked meanwhile
      setItems((prev) => {
        if (nextPage === 1) return res.data.items;
        const have = new Set(prev.map((c) => c._id));
        return [...prev, ...res.data.items.filter((c) => !have.has(c._id))];
      });
      setPage(nextPage);
      setHasMore(res.data.has_more);
      setState('ready');
    } catch (err) {
      if (rid !== requestId.current || isSignedOut(err)) return;
      toast.error(friendlyError(err, 'Could not load complaints.'), { id: 'rep-complaints' });
      if (nextPage === 1) setItems([]);
      setState(nextPage === 1 ? 'failed' : 'ready');
    }
  }, [tab, area, newest, category, debounced]);

  useEffect(() => { load(1); }, [load]);
  useEffect(() => { loadSummary(); }, [loadSummary]);

  const refresh = () => { load(1); loadSummary(); };

  // Grouped by block / phase, in the order the list comes
  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>();
    for (const c of items) {
      const key = c.locality?.key || c.area_name || 'other';
      let g = map.get(key);
      if (!g) {
        g = { key, name: c.locality?.name || c.area_name || 'Other', canFocus: !!c.locality?.key, items: [] };
        map.set(key, g);
      }
      g.items.push(c);
    }
    return [...map.values()];
  }, [items]);

  const query = params.toString();
  const go = (to: string) => navigate({ pathname: `/representative/complaints${to}`, search: query ? `?${query}` : '' });
  const closePanel = () => go('');

  const onEscalated = (cid: string, rep_escalation: RepEscalation | null) => {
    setItems((prev) => prev.map((c) => (c._id === cid ? { ...c, rep_escalation } : c)));
    loadSummary();
  };

  const whole = summary?.whole;
  const areaCards = [
    { _id: '', name: 'Whole ward', open: whole?.open || 0, overdue: whole?.overdue || 0 },
    ...(summary?.areas || []),
  ];

  return (
    <div className="rp-page">
      <header className="rp-title">
        <div>
          <h1>Complaints</h1>
          <p>{whole ? `${summary?.ward ? `Ward ${summary.ward}` : 'Your ward'} · ${fullNumber(whole.open)} open · ${fullNumber(whole.overdue)} overdue` : 'Complaints in your areas'}</p>
        </div>
        <div className="rp-actions">
          <button type="button" className="rp-btn" onClick={() => patch({ sort: newest ? '' : 'newest' })}><ArrowDownUp size={15} /> {newest ? 'Newest first' : 'Oldest first'}</button>
          <button type="button" className="rp-btn" onClick={refresh} disabled={state === 'loading'} aria-label="Refresh"><RefreshCw size={15} className={state === 'loading' ? 'rp-spin' : ''} /></button>
        </div>
      </header>

      <div className="rp-search">
        <Search size={18} />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search issue, house no. or ID" aria-label="Search complaints" />
        {search ? <button type="button" onClick={() => setSearch('')} aria-label="Clear search"><X size={17} /></button> : null}
      </div>

      <div className="rp-eyebrow">Areas · select to focus</div>
      <div className="rp-areas">
        {areaCards.map((a) => (
          <button key={a._id || 'all'} type="button" className={area === a._id ? 'on' : ''} aria-pressed={area === a._id} onClick={() => patch({ area: a._id })}>
            <span title={a.name}>{a.name}</span>
            <b>{a.open}<small> open</small></b>
            <i className={a.overdue ? 'bad' : 'good'}>{a.overdue ? `${a.overdue} overdue` : a.open ? 'On track' : 'All clear'}</i>
          </button>
        ))}
      </div>

      <div className="rp-tabs">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? 'on' : ''} aria-pressed={tab === t.key} onClick={() => patch({ filter: t.key })}>
            {t.label}{summary ? <small>{summary.tabs[t.key]}</small> : null}
          </button>
        ))}
      </div>

      {category ? (
        <div className="rp-filter">
          <span>Type: {category}</span>
          <button type="button" className="rp-link" onClick={() => patch({ category: '' })}><X size={15} /> Clear</button>
        </div>
      ) : null}

      {state === 'loading' ? <div className="rp-center"><Spinner size={28} /></div> : state === 'failed' ? (
        <div className="rp-card rp-empty">Could not load complaints.<button type="button" className="rp-btn primary" onClick={refresh}>Try again</button></div>
      ) : items.length === 0 ? (
        <div className="rp-card rp-empty">Nothing here. Try another area or status.</div>
      ) : groups.map((g) => (
        <section key={g.key}>
          <div className="rp-group">
            <h2>{g.name}</h2><span>{g.items.length}</span>
            {area
              ? <button type="button" className="rp-link" onClick={() => patch({ area: '' })}>Show all areas</button>
              : g.canFocus ? <button type="button" className="rp-link" onClick={() => patch({ area: g.key })} title={`Only ${g.name}`}>Only this area</button> : null}
          </div>
          <div className="rp-grid">
            {g.items.map((c) => (
              <button key={c._id} type="button" className={`rp-card rp-row ${c._id === id ? 'on' : ''}`} onClick={() => go(`/${c._id}`)}>
                <CategoryIcon category={c.category || c.title} thumb={c.thumb} size={44} />
                <span className="rp-grow">
                  <b>{c.title}</b>
                  <small>{[c.complaint_id, c.filed_by, `${c.affected} affected`].filter(Boolean).join(' · ')}</small>
                  <ComplaintPills item={c} />
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {hasMore && (state === 'ready' || state === 'more') ? (
        <div className="rp-center small">
          <button type="button" className="rp-btn" onClick={() => load(page + 1)} disabled={state === 'more'}>
            {state === 'more' ? <Spinner size={16} /> : null} Show more
          </button>
        </div>
      ) : null}

      {id ? <ComplaintPanel key={id} id={id} onClose={closePanel} onEscalated={onEscalated} /> : null}
    </div>
  );
}
