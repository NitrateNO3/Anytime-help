// Small building blocks for the Representative pages.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Loader2, X } from 'lucide-react';
import { initials } from '../lib/avatar';
import { categoryStyle } from './format';
import type { ComplaintItem } from './types';

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="rp-spin" aria-label="Loading" />;
}

export function Avatar({ src, name, size = 40 }: { src?: string; name?: string; size?: number }) {
  // Remember which picture failed, so a new one is tried again
  const [broken, setBroken] = useState('');
  return (
    <span className="rp-avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {src && broken !== src
        ? <img src={src} alt="" onError={() => setBroken(src)} />
        : initials(name || '')}
    </span>
  );
}

export function CategoryIcon({ category, size = 40, thumb }: { category?: string; size?: number; thumb?: string | null }) {
  const cs = categoryStyle(category);
  const Icon = cs.icon;
  return (
    <span className="rp-cat" style={{ width: size, height: size, backgroundColor: cs.soft, color: cs.color }}>
      {thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon size={Math.round(size * 0.48)} />}
    </span>
  );
}

// Status chips of a complaint: days open / overdue, status, escalated
export function ComplaintPills({ item }: { item: ComplaintItem }) {
  if (item.status !== 'PENDING' && item.status !== 'IN_PROGRESS') {
    return <div className="rp-pills"><span className="rp-pill">Closed</span><span className="rp-pill green">Resolved</span></div>;
  }
  const days = `${item.days_open} ${item.days_open === 1 ? 'day' : 'days'}`;
  return (
    <div className="rp-pills">
      {item.overdue
        ? <span className="rp-pill red">{days} · overdue</span>
        : <span className="rp-pill">{item.days_open === 0 ? 'Today' : `${days} open`}</span>}
      {item.status === 'IN_PROGRESS'
        ? <span className="rp-pill blue">In progress</span>
        : <span className="rp-pill amber">Pending</span>}
      {item.rep_escalation || item.is_escalated
        ? <span className="rp-pill orange"><ArrowUp size={11} />Escalated</span>
        : null}
    </div>
  );
}

const useEscape = (fn: () => void, active: boolean) => {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') fn(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fn, active]);
};

// The page behind an open window does not scroll
const useScrollLock = () => {
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = before; };
  }, []);
};

export function Modal({ title, sub, onClose, children, footer, keepOpen = false }: {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  // true while something typed would be lost: only the buttons close it
  keepOpen?: boolean;
}) {
  useEscape(onClose, !keepOpen);
  useScrollLock();
  return createPortal(
    <div className="rp-vars rp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !keepOpen) onClose(); }}>
      <div className="rp-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="rp-modal-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>{title}</h2>
            {sub ? <p>{sub}</p> : null}
          </div>
          <button type="button" className="rp-round" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="rp-modal-body">{children}</div>
        {footer ? <div className="rp-modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

// Panel from the right side (full screen on phones)
export function Drawer({ label, onClose, active, children }: {
  label: string; onClose: () => void; active: boolean; children: ReactNode;
}) {
  useEscape(onClose, active);
  useScrollLock();
  return createPortal(
    <div className="rp-vars rp-overlay side" onMouseDown={(e) => { if (e.target === e.currentTarget && active) onClose(); }}>
      <aside className="rp-drawer" role="dialog" aria-modal="true" aria-label={label}>{children}</aside>
    </div>,
    document.body,
  );
}

export function PhotoViewer({ src, onClose }: { src: string; onClose: () => void }) {
  useEscape(onClose, true);
  useScrollLock();
  return createPortal(
    <div className="rp-vars rp-viewer" onClick={onClose} role="dialog" aria-modal="true" aria-label="Photo">
      <img src={src} alt="" />
      <button type="button" className="rp-round" onClick={onClose} aria-label="Close"><X size={20} /></button>
    </div>,
    document.body,
  );
}
