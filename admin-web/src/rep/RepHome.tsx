// Representative Home: profile header, "Ward today" numbers, complaints that
// need attention, open complaints by type and recent announcements.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowUp, BadgeCheck, Camera, CheckCheck, CloudOff, Megaphone, Radio } from 'lucide-react';
import { canAct, friendlyError, isOwner, isSignedOut, repApi } from './api';
import ComposeModal, { type PostKind } from './ComposeModal';
import { useRep } from './context';
import EscalateModal from './EscalateModal';
import { categoryStyle, compact, dateTime, fullNumber, isOpen, shortDate, timeOfDay } from './format';
import type { ComplaintItem, Dashboard, RepEscalation } from './types';
import { Avatar, CategoryIcon, Spinner } from './ui';
import { usePictureEditor } from './usePictureEditor';

const REFRESH_MS = 60000;
const LIST = '/representative/complaints';

// Last dashboard, so coming back to Home shows it at once while it refreshes
let last: { rep: string; data: Dashboard } | null = null;

export default function RepHome() {
  const navigate = useNavigate();
  const { me, setMe, setOverdue } = useRep();
  const [data, setData] = useState<Dashboard | null>(() => (last && last.rep === me?._id ? last.data : null));
  const [failed, setFailed] = useState(false);
  const [escalating, setEscalating] = useState<ComplaintItem | null>(null);
  const [composing, setComposing] = useState<PostKind | null>(null);
  const pics = usePictureEditor();

  const load = useCallback(async (quiet = false) => {
    try {
      const res = await repApi.get<Dashboard>('/dashboard');
      last = { rep: res.data.profile._id, data: res.data };
      setData(res.data);
      setFailed(false);
      setMe(res.data.profile);
      setOverdue(res.data.stats.overdue);
    } catch (err) {
      if (isSignedOut(err) || quiet) return;
      setFailed(true);
      if (last) toast.error(friendlyError(err, 'Could not refresh. Please try again.'), { id: 'rep-home' });
    }
  }, [setMe, setOverdue]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(true); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const onEscalated = (id: string, rep_escalation: RepEscalation | null) => {
    setData((d) => (d ? { ...d, attention: d.attention.map((c) => (c._id === id ? { ...c, rep_escalation } : c)) } : d));
    load(true);
  };

  const s = data?.stats;
  const allowed = canAct(me);
  const subtitle = [
    [me?.designation, me?.ward ? `Ward ${me.ward}` : ''].filter(Boolean).join(', '),
    (me?.areas || []).join(' & '),
  ].filter(Boolean).join(' · ');
  const maxType = Math.max(1, ...(data?.by_type || []).map((t) => t.count));

  return (
    <div className="rp-page">
      <section className="rp-card rp-hero">
        <div className="rp-cover">
          {me?.cover_photo ? <img src={me.cover_photo} alt="" /> : null}
          {pics.busy === 'cover' ? <div className="rp-busy"><Spinner size={24} /></div> : null}
          {isOwner(me) ? (
            <button type="button" className="rp-cover-btn" onClick={() => pics.open('cover')}><Camera size={15} /> Edit cover</button>
          ) : null}
        </div>
        <div className="rp-hero-body">
          <div className="rp-hero-photo">
            <Avatar src={me?.photo} name={me?.name} size={96} />
            {pics.busy === 'photo' ? <div className="rp-busy round"><Spinner size={22} /></div> : null}
            {isOwner(me) ? (
              <button type="button" className="rp-round" onClick={() => pics.open('photo')} aria-label="Change profile photo"><Camera size={15} /></button>
            ) : null}
          </div>
          <div className="rp-hero-text">
            <h1>{me?.name}{me?.verified ? <BadgeCheck size={21} className="rp-verified" aria-label="Verified" /> : null}</h1>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <div className="rp-hero-stats">
            <div><b>{s ? compact(s.followers) : '-'}</b><span>Followers</span></div>
            <div><b>{s ? fullNumber(s.residents) : '-'}</b><span>Residents</span></div>
            <Link to={`${LIST}?filter=open`}><b>{s ? fullNumber(s.open) : '-'}</b><span>Open issues</span></Link>
          </div>
          {allowed ? (
            <div className="rp-actions">
              <button type="button" className="rp-btn" onClick={() => setComposing('update')}><Radio size={17} /> Post update</button>
              <button type="button" className="rp-btn orange" onClick={() => setComposing('notice')}><Megaphone size={17} /> Announce</button>
            </div>
          ) : null}
        </div>
      </section>

      {!data || !s ? (
        <div className="rp-center">
          {failed ? (
            <>
              <CloudOff size={38} />
              <b>Could not load your dashboard</b>
              <button type="button" className="rp-btn primary" onClick={() => { setFailed(false); load(); }}>Try again</button>
            </>
          ) : <Spinner size={30} />}
        </div>
      ) : (
        <>
          <section className="rp-today">
            <header>
              <h2>{me?.ward ? `Ward ${me.ward} today` : 'Your area today'}</h2>
              <span className="rp-live"><i /> Live · {timeOfDay(data.updated_at)}</span>
            </header>
            <div className="rp-today-grid">
              {[
                { n: s.open, label: 'Open', bar: '#FFFFFF', filter: 'open' },
                { n: s.overdue, label: 'Overdue', bar: '#F87171', filter: 'overdue' },
                { n: s.escalated, label: 'Escalated', bar: '#F59E0B', filter: 'escalated' },
                { n: s.resolved_this_week, label: 'Resolved this week', bar: '#4ADE80', filter: 'resolved' },
              ].map((t) => (
                <Link key={t.label} to={`${LIST}?filter=${t.filter}`}>
                  <b>{fullNumber(t.n)}</b>
                  <i style={{ backgroundColor: t.bar }} />
                  <span>{t.label}</span>
                </Link>
              ))}
            </div>
          </section>

          <div className="rp-cols">
            <section>
              <div className="rp-head">
                <div>
                  <h2>Needs your attention</h2>
                  <p>Open the longest, or affecting the most residents</p>
                </div>
                <Link to={`${LIST}?filter=open`} className="rp-link">See all</Link>
              </div>
              {data.attention.length === 0 ? (
                <div className="rp-card rp-empty"><CheckCheck size={28} color="#16A34A" />No open complaints right now.</div>
              ) : data.attention.map((c) => (
                <article key={c._id} className="rp-card rp-attn">
                  <button type="button" className="rp-attn-main" onClick={() => navigate(`${LIST}/${c._id}`)}>
                    <CategoryIcon category={c.category || c.title} size={42} />
                    <span className="rp-grow">
                      <b>{c.title}</b>
                      <small>{[c.location, c.area_name].filter(Boolean).join(', ')}</small>
                      <span className="rp-pills">
                        <span className={`rp-pill ${c.overdue ? 'red' : ''}`}>
                          {c.days_open} {c.days_open === 1 ? 'day' : 'days'}{c.overdue ? ' · overdue' : ' open'}
                        </span>
                        <span className="rp-pill">{c.affected} {c.affected === 1 ? 'resident' : 'residents'} affected</span>
                      </span>
                    </span>
                  </button>
                  {c.rep_escalation ? (
                    <div className="rp-escalated"><ArrowUp size={14} /> Escalated to {c.rep_escalation.department} · {dateTime(c.rep_escalation.at)}</div>
                  ) : allowed && isOpen(c.status) ? (
                    <button type="button" className="rp-btn soft" onClick={() => setEscalating(c)}><ArrowUp size={15} /> Escalate</button>
                  ) : null}
                </article>
              ))}
            </section>

            <div>
              {data.by_type.length > 0 ? (
                <section>
                  <div className="rp-head"><h2>Open complaints by type</h2></div>
                  <div className="rp-card rp-types">
                    {data.by_type.map((t) => (
                      <Link key={t.category} to={`${LIST}?filter=open&category=${encodeURIComponent(t.category)}`}>
                        <CategoryIcon category={t.category} size={30} />
                        <span className="rp-type-name">{t.category}</span>
                        <span className="rp-track"><i style={{ width: `${(t.count / maxType) * 100}%`, backgroundColor: categoryStyle(t.category).bar }} /></span>
                        <b>{t.count}</b>
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}

              <section>
                <div className="rp-head">
                  <h2>Your recent announcements</h2>
                  <Link to="/representative/channel" className="rp-link">See all</Link>
                </div>
                {data.announcements.length === 0 ? (
                  <div className="rp-card rp-empty">
                    <Megaphone size={26} color="#E0701A" />No announcements yet.
                    {allowed ? <button type="button" className="rp-link" onClick={() => setComposing('notice')}>Post your first one</button> : null}
                  </div>
                ) : data.announcements.map((a) => (
                  <article key={a._id} className="rp-card rp-ann">
                    <div><span className={`rp-pill ${a.kind === 'event' ? 'blue' : 'orange'}`}>{a.kind === 'event' ? 'EVENT' : 'NOTICE'}</span><small>{shortDate(a.createdAt)}</small></div>
                    <p>{a.text || 'Photo'}</p>
                    <small>Seen by {fullNumber(a.seen)} of {fullNumber(a.audience)} followers</small>
                  </article>
                ))}
              </section>
            </div>
          </div>
        </>
      )}

      {pics.node}
      {escalating ? <EscalateModal complaint={escalating} onClose={() => setEscalating(null)} onDone={onEscalated} /> : null}
      {composing ? <ComposeModal kind={composing} onClose={() => setComposing(null)} onPosted={() => load(true)} /> : null}
    </div>
  );
}
