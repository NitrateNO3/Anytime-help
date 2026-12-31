// Escalate a complaint to an outside department (list set by the Super Admin
// in Officials > Rep App Settings).
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowUp, Check } from 'lucide-react';
import { friendlyError, isSignedOut, repApi } from './api';
import type { ComplaintItem, RepEscalation } from './types';
import { Modal, Spinner } from './ui';

export default function EscalateModal({ complaint, onClose, onDone }: {
  complaint: ComplaintItem;
  onClose: () => void;
  onDone: (id: string, escalation: RepEscalation | null) => void;
}) {
  const [departments, setDepartments] = useState<string[] | null>(null);
  const [failed, setFailed] = useState('');
  const [picked, setPicked] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    repApi.get('/departments')
      .then((res) => { if (alive) setDepartments(res.data?.departments || []); })
      .catch((err) => { if (alive) setFailed(friendlyError(err, 'Could not load the departments.')); });
    return () => { alive = false; };
  }, []);

  const submit = async () => {
    if (!picked || saving) return;
    setSaving(true);
    try {
      const res = await repApi.post<ComplaintItem>(`/complaints/${complaint._id}/escalate`, { department: picked, note: note.trim() });
      toast.success(`Escalated to ${picked}`);
      onDone(complaint._id, res.data.rep_escalation);
      onClose();
    } catch (err) {
      if (!isSignedOut(err)) toast.error(friendlyError(err, 'Could not escalate. Please try again.'));
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Escalate complaint"
      sub={complaint.title}
      onClose={onClose}
      keepOpen={saving || !!note.trim()}
      footer={(
        <>
          <button type="button" className="rp-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="rp-btn primary" onClick={submit} disabled={!picked || saving}>
            {saving ? <Spinner size={16} /> : <ArrowUp size={16} />} Escalate
          </button>
        </>
      )}
    >
      <div className="rp-label">Send to</div>
      {failed ? <p className="rp-muted">{failed}</p> : !departments ? <div className="rp-center small"><Spinner /></div> : (
        <div className="rp-chips">
          {departments.map((d) => (
            <button key={d} type="button" className={`rp-chip ${picked === d ? 'on' : ''}`} aria-pressed={picked === d} onClick={() => setPicked(d)}>
              {picked === d ? <Check size={14} /> : null}{d}
            </button>
          ))}
        </div>
      )}
      <label className="rp-label" htmlFor="rp-esc-note">Note (optional)</label>
      <textarea
        id="rp-esc-note"
        className="rp-input"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="For example: raised with the JE on phone today"
      />
    </Modal>
  );
}
