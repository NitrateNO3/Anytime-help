import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { X, Search, BellRing, Send, CheckCircle2, MessageCircle, Smartphone } from 'lucide-react';
import { API_URL } from '../lib/area';
import { confirmDialog } from './ConfirmDialog';

// Fee reminder: the admin picks members, writes a message and sends it as an
// app notification. {name} / {member_id} are filled in for each member.
// Members who cannot get an app notification are listed afterwards with a
// WhatsApp button that opens a chat with the same message ready to send.

type ReminderMember = {
  _id: string;
  name: string;
  member_id: string;
  phone_number: string;
  address: string;
  has_app: boolean;
  last_paid_on: string | null;
  total_paid: number;
  reminded_at: string | null;
};

type NoAppMember = { _id: string; name: string; member_id: string; phone_number: string };
type Result = { sent: number; total: number; no_app: NoAppMember[] };
type Filter = 'all' | 'due30' | 'never';

const DEFAULT_TITLE = 'Fee Reminder';
const DEFAULT_MESSAGE = 'Dear {name}, this is a gentle reminder that your RWA fee is due. Please pay at the earliest and share the receipt with the committee. Thank you.';
const TITLE_MAX = 60;
const MESSAGE_MAX = 500;
const DAY = 24 * 60 * 60 * 1000;

const formatDate = (d: string) =>
  new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const fill = (text: string, m: { name: string; member_id: string }) =>
  text.replace(/\{name\}/gi, m.name || 'Member').replace(/\{member_id\}/gi, m.member_id || '');

export const whatsappLink = (phone: string, text: string) => {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};

const errorText = (err: any, fallback: string) => {
  const msg = err?.response?.data?.message;
  return typeof msg === 'string' && msg.length < 140 ? msg : fallback;
};

interface Props {
  onClose: () => void;
  // Open with these members already ticked (e.g. from one member's fee popup)
  preselect?: string[];
}

export function FeeReminderModal({ onClose, preselect }: Props) {
  const [members, setMembers] = useState<ReminderMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(preselect || []));
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${API_URL}/member-fees/reminder-members`);
        setMembers(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        console.error(err);
        toast.error(errorText(err, 'Could not load members'));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !sending) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sending]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    return members.filter((m) => {
      if (filter === 'never' && m.last_paid_on) return false;
      if (filter === 'due30' && m.last_paid_on && now - new Date(m.last_paid_on).getTime() < 30 * DAY) return false;
      if (!q) return true;
      return [m.name, m.member_id, m.phone_number, m.address].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [members, search, filter]);

  const allShownSelected = shown.length > 0 && shown.every((m) => selected.has(m._id));
  const selectedMembers = members.filter((m) => selected.has(m._id));
  const reachable = selectedMembers.filter((m) => m.has_app).length;

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleAllShown = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allShownSelected) shown.forEach((m) => next.delete(m._id));
    else shown.forEach((m) => next.add(m._id));
    return next;
  });

  const previewMember = selectedMembers[0] || { name: 'Rahul Sharma', member_id: 'LM-101' };

  const send = async () => {
    if (!selected.size) { toast.error('Please choose at least one member'); return; }
    if (!message.trim()) { toast.error('Please write the reminder message'); return; }
    const count = selected.size;
    const ok = await confirmDialog({
      title: `Send reminder to ${count} member${count === 1 ? '' : 's'}?`,
      message: reachable === count
        ? 'Each of them will get an app notification.'
        : `${reachable} will get an app notification. The other ${count - reachable} do not have the app or notifications on; you can remind them on WhatsApp next.`,
      confirmText: 'Send Reminder',
    });
    if (!ok) return;

    setSending(true);
    try {
      const res = await axios.post(`${API_URL}/member-fees/remind`, {
        members: Array.from(selected),
        title: title.trim(),
        message: message.trim(),
      });
      setResult(res.data);
      const now = new Date().toISOString();
      setMembers((prev) => prev.map((m) => (selected.has(m._id) && m.has_app ? { ...m, reminded_at: now } : m)));
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, 'Could not send the reminder'));
    } finally {
      setSending(false);
    }
  };

  const chip = (key: Filter, label: string) => (
    <button key={key} type="button" onClick={() => setFilter(key)} style={{
      padding: '6px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 13,
      background: filter === key ? '#FFFFFF' : 'transparent',
      color: filter === key ? 'var(--primary)' : 'var(--text-muted)',
      fontWeight: filter === key ? 600 : 500,
      boxShadow: filter === key ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
      whiteSpace: 'nowrap',
    }}>{label}</button>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
      <div className="card" style={{ width: '100%', maxWidth: 1000, margin: 20, padding: 0, borderRadius: 16, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: '#ffffff', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
        {/* Header */}
        <div style={{ padding: '20px 24px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 className="card-title" style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
              <BellRing size={20} color="var(--primary)" /> Send Fee Reminder
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>
              Choose members and write your message. It reaches them as a notification in the app.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={sending} title="Close" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4, borderRadius: 8, display: 'flex' }}>
            <X size={20} />
          </button>
        </div>

        {result ? (
          /* After sending */
          <div style={{ padding: 24, overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 12, padding: '14px 16px' }}>
              <CheckCircle2 size={24} color="#059669" />
              <div>
                <div style={{ fontWeight: 700, color: '#065F46' }}>
                  {result.sent > 0
                    ? `Reminder sent to ${result.sent} member${result.sent === 1 ? '' : 's'} on the app.`
                    : 'No app notification could be sent.'}
                </div>
                {result.no_app.length > 0 && (
                  <div style={{ fontSize: 13, color: '#047857', marginTop: 2 }}>
                    {result.no_app.length} member{result.no_app.length === 1 ? ' does' : 's do'} not have the app or notifications on. Remind them on WhatsApp below.
                  </div>
                )}
              </div>
            </div>

            {result.no_app.length > 0 && (
              <div style={{ marginTop: 18, border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden' }}>
                {result.no_app.map((m) => (
                  <div key={m._id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px', borderBottom: '1px solid var(--border-color)' }}>
                    <div>
                      <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{m.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{[m.member_id, m.phone_number].filter(Boolean).join(' · ')}</div>
                    </div>
                    {m.phone_number ? (
                      <a
                        href={whatsappLink(m.phone_number, `${fill(title, m)}\n\n${fill(message, m)}`)}
                        target="_blank"
                        rel="noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, background: '#16A34A', color: '#FFFFFF', fontSize: 13, fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}
                      >
                        <MessageCircle size={15} /> WhatsApp
                      </a>
                    ) : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No phone number</span>}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn btn-secondary" onClick={() => { setResult(null); setSelected(new Set()); }}>Send Another</button>
              <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, padding: 24, overflowY: 'auto', flex: 1, minHeight: 0 }}>
              {/* Members */}
              <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)', marginBottom: 10 }}>1. Choose members</div>
                <div style={{ position: 'relative', marginBottom: 10 }}>
                  <Search size={17} color="var(--text-muted)" style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    placeholder="Search by name, ID, phone or address..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ width: '100%', padding: '10px 14px 10px 40px', borderRadius: 10, border: '1px solid var(--border-color)', background: '#F8FAFC', fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div style={{ display: 'flex', background: '#F1F5F9', borderRadius: 8, padding: 4, marginBottom: 10, alignSelf: 'flex-start', flexWrap: 'wrap' }}>
                  {chip('all', 'All')}
                  {chip('due30', 'No payment in 30 days')}
                  {chip('never', 'Never paid')}
                </div>

                <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 260, maxHeight: '48vh' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#F8FAFC', borderBottom: '1px solid var(--border-color)', fontSize: 13, fontWeight: 600, color: 'var(--text-main)', cursor: shown.length ? 'pointer' : 'default' }}>
                    <input type="checkbox" checked={allShownSelected} disabled={!shown.length} onChange={toggleAllShown} style={{ width: 16, height: 16 }} />
                    Select all shown ({shown.length})
                    <span style={{ marginLeft: 'auto', color: 'var(--primary)' }}>{selected.size} selected</span>
                  </label>
                  <div style={{ overflowY: 'auto', flex: 1 }}>
                    {loading ? (
                      <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
                    ) : shown.length === 0 ? (
                      <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)' }}>No members found</div>
                    ) : shown.map((m) => (
                      <label key={m._id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderBottom: '1px solid #F1F5F9', cursor: 'pointer', background: selected.has(m._id) ? 'rgba(29, 78, 216, 0.05)' : 'transparent' }}>
                        <input type="checkbox" checked={selected.has(m._id)} onChange={() => toggle(m._id)} style={{ width: 16, height: 16, flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
                            {!m.has_app && (
                              <span title="Cannot get app notifications" style={{ fontSize: 11, fontWeight: 600, color: '#B45309', background: '#FEF3C7', padding: '1px 7px', borderRadius: 10, whiteSpace: 'nowrap' }}>No app</span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{[m.member_id, m.phone_number].filter(Boolean).join(' · ')}</div>
                        </div>
                        <div style={{ textAlign: 'right', fontSize: 12, flexShrink: 0 }}>
                          <div style={{ color: m.last_paid_on ? 'var(--text-muted)' : '#DC2626', fontWeight: m.last_paid_on ? 500 : 600 }}>
                            {m.last_paid_on ? `Paid ${formatDate(m.last_paid_on)}` : 'No payment yet'}
                          </div>
                          {m.reminded_at && <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>Reminded {formatDate(m.reminded_at)}</div>}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* Message */}
              <div style={{ flex: '1 1 340px', minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)', marginBottom: 10 }}>2. Write the message</div>
                <label className="form-label" style={{ fontSize: 13 }}>Title</label>
                <input
                  className="form-input"
                  value={title}
                  maxLength={TITLE_MAX}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={DEFAULT_TITLE}
                  style={{ marginBottom: 12 }}
                />
                <label className="form-label" style={{ fontSize: 13 }}>Message</label>
                <textarea
                  className="form-input"
                  value={message}
                  maxLength={MESSAGE_MAX}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={6}
                  style={{ resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  <span>Use {'{name}'} for the member's name, {'{member_id}'} for their ID.</span>
                  <span>{message.length}/{MESSAGE_MAX}</span>
                </div>

                {/* How the notification will look */}
                <div style={{ marginTop: 16, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>Preview</div>
                <div style={{ display: 'flex', gap: 10, background: '#F1F5F9', borderRadius: 14, padding: 12 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Smartphone size={17} color="#FFFFFF" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-main)' }}>{fill(title.trim() || DEFAULT_TITLE, previewMember)}</div>
                    <div style={{ fontSize: 13, color: '#334155', marginTop: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{fill(message, previewMember) || ' '}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div style={{ padding: '14px 24px', borderTop: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {selected.size === 0
                  ? 'No member selected'
                  : `${selected.size} selected · ${reachable} will get an app notification`}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose} disabled={sending}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={send} disabled={sending || selected.size === 0 || !message.trim()} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Send size={15} /> {sending ? 'Sending...' : 'Send Reminder'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
