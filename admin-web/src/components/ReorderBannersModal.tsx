import { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, GripVertical, X, ListOrdered, Image as ImageIcon } from 'lucide-react';

// Pick the order banners slide in the app. Drag a row, or use the arrows.
// onSave gets the ids in their new order (first one shows first).

export type ReorderItem = {
  id: string;
  image?: string;
  label: string;
  sub?: string;
  inactive?: boolean;
};

type Props = {
  open: boolean;
  title: string;
  hint?: string;
  items: ReorderItem[];
  onClose: () => void;
  onSave: (ids: string[]) => Promise<void>;
};

export default function ReorderBannersModal({ open, title, hint, items, onClose, onSave }: Props) {
  const [list, setList] = useState<ReorderItem[]>(items);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Take a fresh copy only when the popup opens, so a parent re-render
  // does not undo the admin's unsaved moves
  useEffect(() => {
    if (open) setList(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    setList((prev) => {
      const next = [...prev];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
  };

  const setPosition = (from: number, value: string) => {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return;
    move(from, Math.max(1, Math.min(list.length, n)) - 1);
  };

  const changed = list.some((row, i) => row.id !== items[i]?.id);

  const save = async () => {
    setSaving(true);
    try {
      await onSave(list.map((r) => r.id));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560, width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
      >
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'rgba(29, 78, 216, 0.1)', color: 'var(--primary)', padding: 8, borderRadius: 10, display: 'flex' }}>
              <ListOrdered size={18} />
            </div>
            <h2 className="modal-title" style={{ margin: 0 }}>{title}</h2>
          </div>
          <button onClick={onClose} disabled={saving} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
            {hint || 'Drag a banner up or down, or use the arrows. Number 1 shows first in the app.'}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {list.map((row, i) => {
              const isOver = overIndex === i && dragIndex !== null && dragIndex !== i;
              return (
                <div
                  key={row.id}
                  draggable={!saving}
                  onDragStart={(e) => {
                    setDragIndex(i);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (overIndex !== i) setOverIndex(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null) move(dragIndex, i);
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 8,
                    borderRadius: 12,
                    background: dragIndex === i ? '#EFF6FF' : '#FFFFFF',
                    border: isOver ? '2px dashed var(--primary)' : '1px solid var(--border-color)',
                    opacity: dragIndex === i ? 0.6 : 1,
                    cursor: saving ? 'default' : 'grab',
                    userSelect: 'none',
                  }}
                >
                  <GripVertical size={18} color="#94A3B8" style={{ flexShrink: 0 }} />

                  <select
                    value={i + 1}
                    onChange={(e) => setPosition(i, e.target.value)}
                    disabled={saving}
                    title="Position"
                    style={{
                      width: 56, padding: '6px 4px', fontWeight: 700, background: '#FFFFFF',
                      border: '1px solid var(--border-color)', borderRadius: 8, fontSize: 14, flexShrink: 0,
                    }}
                  >
                    {list.map((_, n) => (
                      <option key={n} value={n + 1}>{n + 1}</option>
                    ))}
                  </select>

                  <div style={{ width: 84, height: 48, borderRadius: 8, overflow: 'hidden', background: '#0F172A', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {row.image ? (
                      <img src={row.image} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <ImageIcon size={18} color="#64748B" />
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {row.label}
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 2 }}>
                      {row.sub && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.sub}</span>}
                      {row.inactive && (
                        <span style={{ fontSize: 11, fontWeight: 600, background: '#F1F5F9', color: '#64748B', padding: '1px 6px', borderRadius: 6 }}>Hidden</span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
                    <button
                      className="btn btn-icon"
                      onClick={() => move(i, i - 1)}
                      disabled={i === 0 || saving}
                      title="Move up"
                      style={{ padding: 4, opacity: i === 0 ? 0.35 : 1 }}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      className="btn btn-icon"
                      onClick={() => move(i, i + 1)}
                      disabled={i === list.length - 1 || saving}
                      title="Move down"
                      style={{ padding: 4, opacity: i === list.length - 1 ? 0.35 : 1 }}
                    >
                      <ArrowDown size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-outline" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={saving || !changed}>
            {saving ? 'Saving...' : 'Save Order'}
          </button>
        </div>
      </div>
    </div>
  );
}
