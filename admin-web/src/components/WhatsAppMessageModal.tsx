import { useEffect, useState } from 'react';
import { X, MessageCircle, Send } from 'lucide-react';
import { whatsappLink } from './FeeReminderModal';

// Small message box for one member: the admin types a message and it opens
// that member's WhatsApp chat with the message already written (wa.me link),
// in WhatsApp Web or the WhatsApp desktop app. The admin presses send there.

const MESSAGE_MAX = 1000;

interface Props {
  member: { name?: string; member_id?: string; phone_number?: string };
  onClose: () => void;
}

export function WhatsAppMessageModal({ member, onClose }: Props) {
  const [text, setText] = useState(`Dear ${member.name || 'Member'}, `);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = () => {
    if (!member.phone_number || !text.trim()) return;
    window.open(whatsappLink(member.phone_number, text.trim()), '_blank', 'noopener,noreferrer');
    onClose();
  };

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}
    >
      <div className="card" style={{ width: '100%', maxWidth: 480, margin: 20, padding: 0, borderRadius: 16, background: '#ffffff', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
        <div style={{ padding: '18px 20px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#DCFCE7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <MessageCircle size={19} color="#16A34A" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: 16 }}>Message on WhatsApp</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {[member.name, member.member_id, member.phone_number].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} title="Close" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4, display: 'flex' }}>
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: 20 }}>
          {member.phone_number ? (
            <>
              <textarea
                autoFocus
                className="form-input"
                value={text}
                maxLength={MESSAGE_MAX}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); }}
                rows={6}
                placeholder="Type your message..."
                style={{ resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                <span>WhatsApp opens with this message ready. Press send there.</span>
                <span>{text.length}/{MESSAGE_MAX}</span>
              </div>
            </>
          ) : (
            <div style={{ padding: '16px 0', textAlign: 'center', color: 'var(--text-muted)' }}>This member does not have a phone number saved.</div>
          )}
        </div>

        <div style={{ padding: '0 20px 18px', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            type="button"
            onClick={send}
            disabled={!member.phone_number || !text.trim()}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 10, border: 'none', background: '#16A34A', color: '#FFFFFF', fontWeight: 600, fontSize: 14, cursor: member.phone_number && text.trim() ? 'pointer' : 'not-allowed', opacity: member.phone_number && text.trim() ? 1 : 0.6 }}
          >
            <Send size={15} /> Send on WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
