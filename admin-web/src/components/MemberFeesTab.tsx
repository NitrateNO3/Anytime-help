import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { Search, X, Plus, RotateCcw, IndianRupee, Paperclip, FileText, BellRing } from 'lucide-react';
import { API_URL } from '../lib/area';
import { Pagination } from './Pagination';
import { ExportButtons } from './ExportButtons';
import { MemberFeesModal, formatINR } from './MemberFeesModal';
import { FeeReminderModal } from './FeeReminderModal';

// "Fees" tab of the Members page: every fee payment recorded in the area,
// with totals, filters and a quick way to record a new payment for a member.

type Mode = 'ALL' | 'Online' | 'Offline';
type Summary = { total: number; online: number; offline: number; count: number };

const formatDate = (d: string) =>
  new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

interface Props {
  canEdit: boolean;
}

export function MemberFeesTab({ canEdit }: Props) {
  const [records, setRecords] = useState<any[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, online: 0, offline: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mode, setMode] = useState<Mode>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Member whose fee popup is open (and whether to open on the add form)
  const [openMember, setOpenMember] = useState<{ member: any; adding: boolean } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const buildParams = (extra: Record<string, string> = {}) => {
    const params: Record<string, string> = { ...extra };
    if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
    if (mode !== 'ALL') params.mode = mode;
    if (from) params.from = from;
    if (to) params.to = to;
    return params;
  };

  const load = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const res = await axios.get(`${API_URL}/member-fees/all`, { params: buildParams({ page: String(page), limit: '15' }) });
      setRecords(res.data.records || []);
      setSummary(res.data.summary || { total: 0, online: 0, offline: 0, count: 0 });
      setTotalPages(res.data.totalPages || 1);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.response?.data?.message || 'Could not load fee records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [page, debouncedSearch, mode, from, to]);

  const fetchAllData = async () => {
    const res = await axios.get(`${API_URL}/member-fees/all`, { params: buildParams({ all: 'true' }) });
    return res.data.records || [];
  };

  const isFiltered = search !== '' || mode !== 'ALL' || from !== '' || to !== '';
  const resetFilters = () => { setSearch(''); setDebouncedSearch(''); setMode('ALL'); setFrom(''); setTo(''); setPage(1); };

  const tile = (label: string, value: string, color: string) => (
    <div style={{ flex: 1, minWidth: 160, background: 'var(--bg-light)', borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
    </div>
  );

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <h2 className="card-title">Member Fees</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>All fee payments recorded for members, online and offline.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <ExportButtons
            data={records}
            fetchAllData={fetchAllData}
            filename="Member_Fees"
            columns={[
              { header: 'Date', key: (r: any) => formatDate(r.paid_on) },
              { header: 'Member', key: (r: any) => r.member?.name || '' },
              { header: 'Member ID', key: (r: any) => r.member?.member_id || '' },
              { header: 'Phone', key: (r: any) => r.member?.phone_number || '' },
              { header: 'Fee For', key: 'purpose' },
              { header: 'Mode', key: 'mode' },
              { header: 'Method', key: 'method' },
              { header: 'Txn / Ref No.', key: 'transaction_id' },
              { header: 'Amount (INR)', key: (r: any) => String(r.amount) },
              { header: 'Note', key: 'note' },
              { header: 'Receipt', key: 'receipt_url' },
            ]}
          />
          {canEdit && (
            <button className="btn btn-secondary" onClick={() => setReminderOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <BellRing size={16} /> Send Reminder
            </button>
          )}
          {canEdit && (
            <button className="btn btn-primary" onClick={() => setPickerOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Plus size={16} /> Add Payment
            </button>
          )}
        </div>
      </div>

      {/* Totals for the current filters */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        {tile('Total Collected', formatINR(summary.total), 'var(--text-main)')}
        {tile('Online', formatINR(summary.online), 'var(--primary)')}
        {tile('Offline', formatINR(summary.offline), '#B45309')}
        {tile('Payments', String(summary.count), 'var(--text-main)')}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 20 }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
          <Search size={18} color="var(--text-muted)" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            placeholder="Search member by name, ID or phone..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', padding: '11px 40px 11px 42px', borderRadius: 10, border: '1px solid var(--border-color)', background: '#F8FAFC', fontSize: 14, color: 'var(--text-main)', outline: 'none', boxSizing: 'border-box' }}
          />
          {search && (
            <button onClick={() => setSearch('')} title="Clear search" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
              <X size={16} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', background: '#F1F5F9', borderRadius: 8, padding: 4 }}>
          {(['ALL', 'Online', 'Offline'] as Mode[]).map(m => (
            <button key={m} onClick={() => { setMode(m); setPage(1); }} style={{
              padding: '6px 16px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 13,
              background: mode === m ? '#FFFFFF' : 'transparent',
              color: mode === m ? 'var(--primary)' : 'var(--text-muted)',
              fontWeight: mode === m ? 600 : 500,
              boxShadow: mode === m ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
            }}>{m === 'ALL' ? 'All' : m}</button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
          From
          <input type="date" className="form-input" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setPage(1); }} style={{ padding: '8px 10px', width: 'auto' }} />
          To
          <input type="date" className="form-input" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setPage(1); }} style={{ padding: '8px 10px', width: 'auto' }} />
        </div>

        {isFiltered && (
          <button onClick={resetFilters} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: '#FFFFFF', color: 'var(--danger)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            <RotateCcw size={14} /> Reset
          </button>
        )}
      </div>

      {/* List */}
      {loading ? (
        <div style={{ padding: '60px 0', textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
      ) : records.length === 0 ? (
        <div style={{ padding: '60px 0', textAlign: 'center' }}>
          <div style={{ width: 72, height: 72, background: 'var(--bg-light)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
            <IndianRupee size={30} color="var(--text-muted)" />
          </div>
          <h3 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-main)' }}>No payments found</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 14, marginTop: 6 }}>
            {isFiltered ? 'No payments match these filters.' : canEdit ? 'Use "Add Payment" to record the first member fee.' : 'No member fee has been recorded yet.'}
          </p>
        </div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ whiteSpace: 'nowrap' }}>Date</th>
                  <th>Member</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Fee For</th>
                  <th>Mode</th>
                  <th>Method</th>
                  <th style={{ whiteSpace: 'nowrap' }}>Txn / Ref No.</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {records.map(r => (
                  <tr
                    key={r._id}
                    onClick={() => r.member && setOpenMember({ member: r.member, adding: false })}
                    style={{ cursor: r.member ? 'pointer' : 'default' }}
                    title={r.member ? 'Open this member\'s fee records' : undefined}
                  >
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(r.paid_on)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.member ? (
                        <>
                          <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{r.member.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {[r.member.member_id, r.member.phone_number].filter(Boolean).join(' · ')}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Removed member</span>
                      )}
                    </td>
                    <td>{r.purpose || '-'}</td>
                    <td>
                      <span style={{
                        padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
                        background: r.mode === 'Online' ? 'rgba(29, 78, 216, 0.1)' : '#FEF3C7',
                        color: r.mode === 'Online' ? 'var(--primary)' : '#B45309',
                      }}>{r.mode}</span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.method || '-'}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{r.transaction_id || '-'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>{formatINR(r.amount)}</td>
                    <td>
                      {r.receipt_url ? (
                        <a href={r.receipt_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 600, color: 'var(--primary)', textDecoration: 'none' }}>
                          {r.receipt_type === 'pdf' ? <FileText size={15} /> : <Paperclip size={15} />} View
                        </a>
                      ) : <span style={{ color: 'var(--text-muted)' }}>-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={totalPages} setPage={setPage} />
        </>
      )}

      {pickerOpen && (
        <MemberPicker
          onClose={() => setPickerOpen(false)}
          onPick={(m) => { setPickerOpen(false); setOpenMember({ member: m, adding: true }); }}
        />
      )}

      {reminderOpen && <FeeReminderModal onClose={() => setReminderOpen(false)} />}

      {openMember && (
        <MemberFeesModal
          member={openMember.member}
          canEdit={canEdit}
          startAdding={openMember.adding}
          onClose={() => setOpenMember(null)}
          onChanged={() => load(false)}
        />
      )}
    </div>
  );
}

// Small search popup to choose which member a new payment belongs to.
// Loads 20 members at a time; scrolling near the end loads the next 20.
const PICKER_PAGE = 20;

function MemberPicker({ onClose, onPick }: { onClose: () => void; onPick: (member: any) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  // Each new search gets an id so a slow older answer cannot overwrite it
  const searchRef = useRef(0);

  const fetchPage = async (pageNum: number, query: string) => {
    const params: Record<string, string> = { page: String(pageNum), limit: String(PICKER_PAGE) };
    if (query.trim()) params.search = query.trim();
    const res = await axios.get(`${API_URL}/users/members`, { params });
    return {
      members: res.data?.members || (Array.isArray(res.data) ? res.data : []),
      totalPages: res.data?.totalPages || 1,
    };
  };

  // First page whenever the search changes
  useEffect(() => {
    const id = ++searchRef.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await fetchPage(1, q);
        if (id !== searchRef.current) return;
        setList(data.members);
        setPage(1);
        setTotalPages(data.totalPages);
      } catch (err) {
        console.error(err);
        if (id === searchRef.current) toast.error('Could not load members');
      } finally {
        if (id === searchRef.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const loadMore = async () => {
    if (loading || loadingMore || page >= totalPages) return;
    const id = searchRef.current;
    setLoadingMore(true);
    try {
      const data = await fetchPage(page + 1, q);
      if (id !== searchRef.current) return;
      setList((prev) => {
        const seen = new Set(prev.map((m) => m._id));
        return prev.concat(data.members.filter((m: any) => !seen.has(m._id)));
      });
      setPage(page + 1);
      setTotalPages(data.totalPages);
    } catch (err) {
      console.error(err);
      toast.error('Could not load more members');
    } finally {
      setLoadingMore(false);
    }
  };

  const onListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) loadMore();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
      <div className="card" style={{ width: '100%', maxWidth: 520, margin: 20, padding: 0, borderRadius: 16, maxHeight: '80vh', display: 'flex', flexDirection: 'column', background: '#ffffff' }}>
        <div style={{ padding: '20px 24px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 className="card-title" style={{ margin: 0, fontSize: 18 }}>Choose Member</h2>
          <button type="button" onClick={onClose} title="Close" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4, display: 'flex' }}>
            <X size={20} />
          </button>
        </div>
        <div style={{ padding: '16px 24px 8px' }}>
          <div style={{ position: 'relative' }}>
            <Search size={18} color="var(--text-muted)" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              autoFocus
              type="text"
              placeholder="Search by name, member ID or phone..."
              value={q}
              onChange={e => setQ(e.target.value)}
              style={{ width: '100%', padding: '11px 14px 11px 42px', borderRadius: 10, border: '1px solid var(--border-color)', background: '#F8FAFC', fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
        </div>
        <div onScroll={onListScroll} style={{ padding: '8px 16px 16px', overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
          ) : list.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>No members found</div>
          ) : list.map(m => (
            <button
              key={m._id}
              onClick={() => onPick(m)}
              style={{ display: 'flex', width: '100%', textAlign: 'left', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', border: 'none', borderRadius: 10, background: 'transparent', cursor: 'pointer' }}
              onMouseOver={e => (e.currentTarget.style.background = 'var(--bg-light)')}
              onMouseOut={e => (e.currentTarget.style.background = 'transparent')}
            >
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{m.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{[m.member_id, m.phone_number].filter(Boolean).join(' · ')}</div>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.address || ''}</span>
            </button>
          ))}
          {!loading && loadingMore && (
            <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading more...</div>
          )}
          {!loading && !loadingMore && page < totalPages && (
            <button type="button" onClick={loadMore} style={{ display: 'block', margin: '8px auto 0', padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-color)', background: '#FFFFFF', color: 'var(--primary)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              Show more members
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
