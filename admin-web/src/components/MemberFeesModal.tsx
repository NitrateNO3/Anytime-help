import { useEffect, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { X, Plus, Edit2, Trash2, IndianRupee, Receipt, Paperclip, FileText, BellRing } from 'lucide-react';
import { API_URL } from '../lib/area';
import { confirmDialog } from './ConfirmDialog';
import { ExportButtons } from './ExportButtons';
import { FeeReminderModal } from './FeeReminderModal';

// Fee record book of one committee member. Payments are collected by the
// society itself; the admin only records them here (online or offline).

type Mode = 'Online' | 'Offline';

type FeeRecord = {
  _id: string;
  amount: number;
  mode: Mode;
  method: string;
  transaction_id: string;
  purpose: string;
  paid_on: string;
  note: string;
  receipt_url?: string;
  receipt_type?: '' | 'image' | 'pdf';
  recorded_by_name?: string;
};

// Receipt in the form: an existing one (url), a newly picked one (dataUri), or none.
type ReceiptDraft = { url: string; type: 'image' | 'pdf'; dataUri?: string; name?: string } | null;

const RECEIPT_MAX_MB = 5;

const readAsDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

// Shrinks big photos/screenshots before upload (max 1800px, JPEG) so the text
// stays readable but the file is small. Falls back to the original file.
const compressImage = async (file: File): Promise<string> => {
  const original = await readAsDataUrl(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = reject; img.src = original; });
    const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 800 * 1024) return original;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', 0.85);
    return out.length < original.length ? out : original;
  } catch {
    return original;
  }
};

type Summary = { total: number; online: number; offline: number; count: number };

const METHODS: Record<Mode, string[]> = {
  Online: ['UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Bank Transfer', 'Card', 'Other'],
  Offline: ['Cash', 'Cheque', 'Demand Draft', 'Other'],
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const emptyForm = () => ({
  amount: '',
  mode: 'Offline' as Mode,
  method: 'Cash',
  transaction_id: '',
  purpose: '',
  paid_on: today(),
  note: '',
});

export const formatINR = (n: number) =>
  '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const formatDate = (d: string) =>
  new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const errorText = (err: any, fallback: string) => err?.response?.data?.message || fallback;

interface Props {
  member: any;
  canEdit: boolean;
  onClose: () => void;
  onChanged?: () => void;
  // Open with the "Record a Payment" form already showing
  startAdding?: boolean;
}

export function MemberFeesModal({ member, canEdit, onClose, onChanged, startAdding }: Props) {
  const [records, setRecords] = useState<FeeRecord[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, online: 0, offline: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [reminding, setReminding] = useState(false);
  const [filter, setFilter] = useState<'ALL' | Mode>('ALL');
  const [form, setForm] = useState<ReturnType<typeof emptyForm> | null>(startAdding && canEdit ? emptyForm() : null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptDraft>(null);
  const [hadReceipt, setHadReceipt] = useState(false);

  const load = async () => {
    try {
      const res = await axios.get(`${API_URL}/member-fees`, { params: { member: member._id } });
      setRecords(res.data.records || []);
      setSummary(res.data.summary || { total: 0, online: 0, offline: 0, count: 0 });
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, 'Could not load fee records'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [member._id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !form && !reminding) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [form, reminding, onClose]);

  const shown = filter === 'ALL' ? records : records.filter(r => r.mode === filter);

  const openAdd = () => { setEditingId(null); setForm(emptyForm()); setReceipt(null); setHadReceipt(false); };

  const closeForm = () => { setForm(null); setEditingId(null); setReceipt(null); setHadReceipt(false); };

  const pickReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isPdf = file.type === 'application/pdf';
    const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
    if (!isPdf && !isImage) {
      toast.error('Please choose a JPG, PNG, WebP image or a PDF');
      return;
    }
    try {
      const dataUri = isPdf ? await readAsDataUrl(file) : await compressImage(file);
      const base64Part = dataUri.slice(dataUri.indexOf(',') + 1);
      if ((base64Part.length * 3) / 4 > RECEIPT_MAX_MB * 1024 * 1024) {
        toast.error(`Receipt is too large. It can be up to ${RECEIPT_MAX_MB} MB.`);
        return;
      }
      setReceipt({ url: dataUri, dataUri, type: isPdf ? 'pdf' : 'image', name: file.name });
    } catch (err) {
      console.error(err);
      toast.error('Could not read this file');
    }
  };

  const openEdit = (r: FeeRecord) => {
    setEditingId(r._id);
    setForm({
      amount: String(r.amount),
      mode: r.mode,
      method: r.method || '',
      transaction_id: r.transaction_id || '',
      purpose: r.purpose || '',
      paid_on: r.paid_on ? r.paid_on.slice(0, 10) : today(),
      note: r.note || '',
    });
    setReceipt(r.receipt_url ? { url: r.receipt_url, type: r.receipt_type === 'pdf' ? 'pdf' : 'image' } : null);
    setHadReceipt(!!r.receipt_url);
  };

  const setMode = (mode: Mode) => {
    if (!form) return;
    setForm({ ...form, mode, method: METHODS[mode].includes(form.method) ? form.method : METHODS[mode][0] });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, any> = { ...form, amount, member: member._id };
      if (receipt?.dataUri) body.receipt = receipt.dataUri;
      else if (editingId && hadReceipt && !receipt) body.remove_receipt = true;
      if (editingId) await axios.put(`${API_URL}/member-fees/${editingId}`, body);
      else await axios.post(`${API_URL}/member-fees`, body);
      toast.success(editingId ? 'Payment updated' : 'Payment recorded');
      closeForm();
      await load();
      onChanged?.();
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, 'Could not save the payment'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r: FeeRecord) => {
    const ok = await confirmDialog({
      title: 'Delete this payment?',
      message: `${formatINR(r.amount)} paid on ${formatDate(r.paid_on)} will be removed from the record.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await axios.delete(`${API_URL}/member-fees/${r._id}`);
      toast.success('Payment deleted');
      await load();
      onChanged?.();
    } catch (err) {
      console.error(err);
      toast.error(errorText(err, 'Could not delete the payment'));
    }
  };

  const tile = (label: string, value: string, color: string) => (
    <div style={{ flex: 1, minWidth: 120, background: 'var(--bg-light)', borderRadius: 12, padding: '12px 14px' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
    </div>
  );

  const modeBadge = (mode: Mode) => (
    <span style={{
      padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600,
      background: mode === 'Online' ? 'rgba(29, 78, 216, 0.1)' : '#FEF3C7',
      color: mode === 'Online' ? 'var(--primary)' : '#B45309',
    }}>{mode}</span>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
      <div className="card" style={{ width: '100%', maxWidth: 960, margin: 20, padding: 0, borderRadius: 16, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: '#ffffff', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
        {/* Header */}
        <div style={{ padding: '20px 24px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h2 className="card-title" style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Receipt size={20} color="var(--primary)" /> Fee Records
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>
              {member.name}{member.member_id ? ` · ${member.member_id}` : ''}{member.phone_number ? ` · ${member.phone_number}` : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {canEdit && (
              <button type="button" className="btn btn-secondary" onClick={() => setReminding(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', fontSize: 13 }}>
                <BellRing size={15} /> Remind
              </button>
            )}
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4, borderRadius: 8, display: 'flex' }} title="Close">
              <X size={20} />
            </button>
          </div>
        </div>
        {reminding && <FeeReminderModal preselect={[member._id]} onClose={() => setReminding(false)} />}

        <div style={{ padding: 24, overflowY: 'auto' }}>
          {/* Summary */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
            {tile('Total Paid', formatINR(summary.total), 'var(--text-main)')}
            {tile('Online', formatINR(summary.online), 'var(--primary)')}
            {tile('Offline', formatINR(summary.offline), '#B45309')}
            {tile('Payments', String(summary.count), 'var(--text-main)')}
          </div>

          {/* Add / edit form */}
          {form && (
            <form onSubmit={save} style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 16, marginBottom: 20, background: '#F8FAFC' }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-main)', marginBottom: 14 }}>
                {editingId ? 'Edit Payment' : 'Record a Payment'}
              </h3>

              <div style={{ display: 'flex', background: '#E2E8F0', borderRadius: 8, padding: 4, width: 'fit-content', marginBottom: 14 }}>
                {(['Offline', 'Online'] as Mode[]).map(m => (
                  <button key={m} type="button" onClick={() => setMode(m)} style={{
                    padding: '6px 18px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 13,
                    background: form.mode === m ? '#FFFFFF' : 'transparent',
                    color: form.mode === m ? 'var(--primary)' : 'var(--text-muted)',
                    fontWeight: form.mode === m ? 700 : 500,
                    boxShadow: form.mode === m ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  }}>{m}</button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Amount (₹) *</label>
                  <input type="number" min="0" step="0.01" className="form-input" value={form.amount}
                    onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="e.g. 500" required autoFocus />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payment Date *</label>
                  <input type="date" className="form-input" value={form.paid_on} max={today()}
                    onChange={e => setForm({ ...form, paid_on: e.target.value })} required />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Fee For</label>
                  <input type="text" className="form-input" value={form.purpose} maxLength={120}
                    onChange={e => setForm({ ...form, purpose: e.target.value })} placeholder="e.g. Jan 2027 Maintenance" />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Method</label>
                  <select className="form-input" value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}>
                    {METHODS[form.mode].map(m => <option key={m} value={m}>{m}</option>)}
                    {form.method && !METHODS[form.mode].includes(form.method) && <option value={form.method}>{form.method}</option>}
                  </select>
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">
                    {form.mode === 'Online' ? 'Transaction ID / UTR' : form.method === 'Cheque' ? 'Cheque No.' : 'Receipt No.'}
                  </label>
                  <input type="text" className="form-input" value={form.transaction_id} maxLength={100}
                    onChange={e => setForm({ ...form, transaction_id: e.target.value })} placeholder="Optional" />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Note</label>
                  <input type="text" className="form-input" value={form.note} maxLength={500}
                    onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Optional" />
                </div>
              </div>

              <div style={{ marginTop: 14 }}>
                <label className="form-label">Receipt / Screenshot</label>
                {receipt ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10, border: '1px solid var(--border-color)', borderRadius: 10, background: '#FFFFFF' }}>
                    {receipt.type === 'image' ? (
                      <img src={receipt.url} alt="Receipt" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-color)' }} />
                    ) : (
                      <div style={{ width: 56, height: 56, borderRadius: 8, background: '#FEE2E2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FileText size={26} color="#B91C1C" />
                      </div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {receipt.name || (receipt.type === 'pdf' ? 'Receipt (PDF)' : 'Receipt image')}
                      </div>
                      {!receipt.dataUri && (
                        <a href={receipt.url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--primary)' }}>Open</a>
                      )}
                    </div>
                    <label className="btn btn-outline" style={{ cursor: 'pointer', padding: '6px 12px', fontSize: 13 }}>
                      Change
                      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={pickReceipt} style={{ display: 'none' }} />
                    </label>
                    <button type="button" onClick={() => setReceipt(null)} title="Remove receipt" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 8 }}>
                      <Trash2 size={16} color="var(--danger)" />
                    </button>
                  </div>
                ) : (
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '14px 12px', border: '1px dashed var(--border-color)', borderRadius: 10, background: '#FFFFFF', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600 }}>
                    <Paperclip size={16} /> Attach receipt or payment screenshot (image or PDF, up to {RECEIPT_MAX_MB} MB)
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={pickReceipt} style={{ display: 'none' }} />
                  </label>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn btn-outline" onClick={closeForm} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Payment'}
                </button>
              </div>
            </form>
          )}

          {/* Toolbar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', background: '#F1F5F9', borderRadius: 8, padding: 4 }}>
              {(['ALL', 'Online', 'Offline'] as const).map(f => (
                <button key={f} onClick={() => setFilter(f)} style={{
                  padding: '6px 16px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 13,
                  background: filter === f ? '#FFFFFF' : 'transparent',
                  color: filter === f ? 'var(--primary)' : 'var(--text-muted)',
                  fontWeight: filter === f ? 600 : 500,
                  boxShadow: filter === f ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                }}>{f === 'ALL' ? 'All' : f}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <ExportButtons
                data={shown}
                filename={`Fees_${(member.member_id || member.name || 'member').replace(/[^\w-]+/g, '_')}`}
                columns={[
                  { header: 'Date', key: (r: any) => formatDate(r.paid_on) },
                  { header: 'Fee For', key: 'purpose' },
                  { header: 'Mode', key: 'mode' },
                  { header: 'Method', key: 'method' },
                  { header: 'Txn / Ref No.', key: 'transaction_id' },
                  { header: 'Amount (INR)', key: (r: any) => String(r.amount) },
                  { header: 'Note', key: 'note' },
                  { header: 'Receipt', key: 'receipt_url' },
                ]}
              />
              {canEdit && !form && (
                <button className="btn btn-primary" onClick={openAdd} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Plus size={16} /> Add Payment
                </button>
              )}
            </div>
          </div>

          {/* List */}
          {loading ? (
            <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
          ) : shown.length === 0 ? (
            <div style={{ padding: '40px 0', textAlign: 'center' }}>
              <div style={{ width: 64, height: 64, background: 'var(--bg-light)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                <IndianRupee size={28} color="var(--text-muted)" />
              </div>
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>No payments recorded</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>
                {records.length ? 'No payments match this filter.' : canEdit ? 'Use "Add Payment" to record this member\'s first fee.' : 'No fee has been recorded for this member yet.'}
              </p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Fee For</th>
                    <th>Mode</th>
                    <th>Method</th>
                    <th>Txn / Ref No.</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                    <th>Note</th>
                    <th>Receipt</th>
                    {canEdit && <th style={{ width: 90, textAlign: 'center' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => (
                    <tr key={r._id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.paid_on)}</td>
                      <td>{r.purpose || '-'}</td>
                      <td>{modeBadge(r.mode)}</td>
                      <td>{r.method || '-'}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{r.transaction_id || '-'}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>{formatINR(r.amount)}</td>
                      <td style={{ maxWidth: 200, color: 'var(--text-muted)', fontSize: 13 }} title={r.recorded_by_name ? `Recorded by ${r.recorded_by_name}` : undefined}>{r.note || '-'}</td>
                      <td>
                        {r.receipt_url ? (
                          <a href={r.receipt_url} target="_blank" rel="noreferrer" title="Open receipt"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 600, color: 'var(--primary)', textDecoration: 'none' }}>
                            {r.receipt_type === 'pdf' ? <FileText size={15} /> : <Paperclip size={15} />} View
                          </a>
                        ) : <span style={{ color: 'var(--text-muted)' }}>-</span>}
                      </td>
                      {canEdit && (
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                            <button onClick={() => openEdit(r)} title="Edit" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 8 }}>
                              <Edit2 size={16} color="var(--primary)" />
                            </button>
                            <button onClick={() => remove(r)} title="Delete" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 8 }}>
                              <Trash2 size={16} color="var(--danger)" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
