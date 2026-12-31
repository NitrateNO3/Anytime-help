// One complaint, in a side panel: the resident's photo, "What's happened so
// far" (oldest first), a box to message the resident, and Escalate.
// Phone numbers are never shown either way.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { ArrowUp, CircleCheck, Image as ImageIcon, MapPin, Send, X } from 'lucide-react';
import { canAct, friendlyError, isSignedOut, repApi } from './api';
import { useRep } from './context';
import EscalateModal from './EscalateModal';
import { categoryStyle, dateTime, firstName, isOpen, timeAgo } from './format';
import type { ComplaintDetails, ComplaintReply, RepEscalation } from './types';
import { ComplaintPills, Drawer, PhotoViewer, Spinner } from './ui';

const ROLE_LABEL: Record<string, string> = {
  Admin: 'Society admin', Staff: 'Staff', Member: 'RWA member', Resident: 'Resident',
};

type Step = {
  key: string;
  at: string;
  dot: string;
  title: string;
  color?: string;
  text?: string;
  image?: string | null;
  video?: string | null;
  voice?: string | null;
};

// Recent things read better as "20m ago"
const when = (iso: string) => (Date.now() - new Date(iso).getTime() < 60 * 60 * 1000 ? timeAgo(iso) : dateTime(iso));

const buildSteps = (c: ComplaintDetails, resident: string): Step[] => {
  const steps: Step[] = [{
    key: 'filed', at: c.created_at, dot: '#94A3B8', title: `Filed by ${c.filed_by || 'a resident'}`,
    text: c.description || c.title, voice: c.voice_note,
  }];
  for (const r of c.replies) {
    const official = r.role === 'Official';
    steps.push({
      key: r._id,
      at: r.created_at,
      dot: official ? '#0F5B52' : r.role === 'Resident' || r.role === 'Member' ? '#94A3B8' : '#2563EB',
      title: r.mine ? `You messaged ${resident}` : official || !ROLE_LABEL[r.role] ? r.name : `${r.name} · ${ROLE_LABEL[r.role]}`,
      text: r.text, image: r.image, video: r.video, voice: r.voice,
    });
  }
  if (c.rep_escalation) {
    steps.push({
      key: 'escalated', at: c.rep_escalation.at, dot: '#F08A2C', color: '#C2410C',
      title: `Escalated to ${c.rep_escalation.department}`,
      text: c.rep_escalation.note || (c.rep_escalation.by_name ? `By ${c.rep_escalation.by_name}.` : ''),
    });
  }
  if (!isOpen(c.status) && c.resolved_at) {
    steps.push({
      key: 'resolved', at: c.resolved_at, dot: '#22C55E', color: '#16A34A',
      title: c.resolved_by_name ? `Resolved by ${c.resolved_by_name}` : 'Resolved',
      text: c.has_after_photo ? 'After-work photo uploaded with location.' : '',
    });
  }
  return steps.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
};

export default function ComplaintPanel({ id, onClose, onEscalated }: {
  id: string;
  onClose: () => void;
  onEscalated: (id: string, escalation: RepEscalation | null) => void;
}) {
  const { me } = useRep();
  const [c, setC] = useState<ComplaintDetails | null>(null);
  const [failed, setFailed] = useState('');
  const [escalating, setEscalating] = useState(false);
  const [viewer, setViewer] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setFailed('');
    try {
      const res = await repApi.get<ComplaintDetails>(`/complaints/${id}`);
      setC(res.data);
    } catch (err) {
      if (!isSignedOut(err)) setFailed(friendlyError(err, 'Could not open this complaint.'));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const resident = firstName(c?.filed_by) || 'resident';
  const steps = useMemo(() => (c ? buildSteps(c, resident) : []), [c, resident]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await repApi.post<ComplaintReply>(`/complaints/${id}/message`, { text });
      setC((prev) => (prev ? { ...prev, replies: [...prev.replies, res.data] } : prev));
      setMessage('');
      toast.success(`Sent to ${resident} in the complaint thread`);
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, 'Could not send. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  const open = c ? isOpen(c.status) : false;
  const allowed = canAct(me);
  const signature = [me?.name, me?.designation].filter(Boolean).join(' · ');
  const place = c ? [c.address || c.location, c.area_name].filter(Boolean).join(', ') : '';
  const look = categoryStyle(c?.category || c?.title);
  const Icon = c?.photo ? ImageIcon : look.icon;

  return (
    <Drawer label="Complaint" onClose={onClose} active={!escalating && !viewer && !message.trim()}>
      <header className="rp-drawer-head">
        <div className="rp-grow">
          <h2>{c?.complaint_id || 'Complaint'}</h2>
          <p>{c ? [c.category, c.area_name].filter(Boolean).join(' · ') : ''}</p>
        </div>
        <button type="button" className="rp-round" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </header>

      {!c ? (
        <div className="rp-center">
          {failed ? <><b>{failed}</b><button type="button" className="rp-btn primary" onClick={load}>Try again</button></> : <Spinner size={28} />}
        </div>
      ) : (
        <div className="rp-drawer-body">
          <button
            type="button"
            className="rp-photo"
            style={{ backgroundColor: look.soft, color: look.color }}
            disabled={!c.photo}
            onClick={() => setViewer(c.photo || '')}
            aria-label={c.photo ? 'Open photo from resident' : undefined}
          >
            {c.photo ? <img src={c.photo} alt="" /> : <Icon size={36} />}
            <span>{c.photo ? 'Photo from resident' : 'No photo from resident'}</span>
          </button>

          <h3 className="rp-c-title">{c.title}</h3>
          {place ? <p className="rp-c-place"><MapPin size={14} /> {place}</p> : null}
          <ComplaintPills item={c} />
          <p className="rp-muted" style={{ marginTop: 8 }}>{c.affected} {c.affected === 1 ? 'resident' : 'residents'} affected</p>

          <section className="rp-card rp-pad">
            <h3>What&apos;s happened so far</h3>
            <ol className="rp-steps">
              {steps.map((s) => (
                <li key={s.key}>
                  <i style={{ backgroundColor: s.dot }} />
                  <div>
                    <b style={s.color ? { color: s.color } : undefined}>{s.title}</b>
                    {s.text ? <p>{s.text}</p> : null}
                    {s.image ? <button type="button" className="rp-step-photo" onClick={() => setViewer(s.image || '')} aria-label="Open photo"><img src={s.image} alt="" loading="lazy" /></button> : null}
                    {s.video ? <video src={s.video} controls preload="metadata" /> : null}
                    {s.voice ? <audio src={s.voice} controls preload="none" /> : null}
                    <small>{when(s.at)}</small>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {allowed ? (
            <form className="rp-card rp-pad" onSubmit={send}>
              <h3>Message {resident}</h3>
              <div className="rp-msg">
                <input
                  className="rp-input"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  placeholder="e.g. I've spoken to the team, fixing today"
                  aria-label={`Message ${resident}`}
                />
                <button type="submit" className="rp-btn primary" disabled={!message.trim() || sending} aria-label="Send message">
                  {sending ? <Spinner size={17} /> : <Send size={17} />}
                </button>
              </div>
              <p className="rp-muted">Shows in the complaint thread as &quot;{signature}&quot;. Phone numbers stay private.</p>
            </form>
          ) : null}

          {!open ? (
            <div className="rp-resolved"><CircleCheck size={19} /> Resolved{c.resolved_at ? ` · ${dateTime(c.resolved_at)}` : ''}</div>
          ) : allowed && !c.rep_escalation ? (
            <button type="button" className="rp-btn primary wide" onClick={() => setEscalating(true)}><ArrowUp size={17} /> Escalate to a department</button>
          ) : null}
        </div>
      )}

      {escalating && c ? (
        <EscalateModal
          complaint={c}
          onClose={() => setEscalating(false)}
          onDone={(cid, esc) => { setC((prev) => (prev ? { ...prev, rep_escalation: esc } : prev)); onEscalated(cid, esc); }}
        />
      ) : null}
      {viewer ? <PhotoViewer src={viewer} onClose={() => setViewer('')} /> : null}
    </Drawer>
  );
}
