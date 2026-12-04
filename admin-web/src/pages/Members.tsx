import { useState, useEffect } from 'react';
import { Pagination } from '../components/Pagination';
import axios from 'axios';
import { UserPlus, Users, Trash2, Edit2, Search, Filter, RotateCcw, X, IndianRupee } from 'lucide-react';
import toast from 'react-hot-toast';
import { ExportButtons } from '../components/ExportButtons';
import { MemberFeesModal, formatINR } from '../components/MemberFeesModal';
import { MemberFeesTab } from '../components/MemberFeesTab';
import { io } from 'socket.io-client';
import { socketAuth } from '../lib/area';

const API_URL = 'https://api.anytimehelp.co.in/api';

export default function Members() {
  const [activeTab, setActiveTab] = useState<'list' | 'create' | 'fees'>('list');
  const [members, setMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const adminUserStr = localStorage.getItem('adminUser');
  const adminUser = adminUserStr ? JSON.parse(adminUserStr) : null;
  const isSubAdmin = adminUser?.role === 'SubAdmin';

  // Filter States
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Form State
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [designation, setDesignation] = useState('Member');
  const [address, setAddress] = useState('');
  const [memberId, setMemberId] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feesMember, setFeesMember] = useState<any>(null);
  const [feeTotals, setFeeTotals] = useState<Record<string, { total: number; count: number }>>({});

  // Total fee paid by each member on the current page (shown in the Fees column)
  const fetchFeeTotals = async (list: any[]) => {
    const ids = list.map(m => m._id).filter(Boolean);
    if (!ids.length) { setFeeTotals({}); return; }
    try {
      const res = await axios.get(`${API_URL}/member-fees/summary`, { params: { members: ids.join(',') } });
      setFeeTotals(res.data || {});
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => { fetchFeeTotals(members); }, [members]);

  const availablePermissions = [
    'All Complaints', 
    'Resident', 
    'Announcements (All)', 
    'Announcements (Residents)', 
    'Announcements (Members)', 
    'All Staff Announcements',
    'Change Complaint Status'
  ];

  useEffect(() => {
    if (activeTab === 'list') {
      fetchMembers(page, debouncedSearch, filterStatus);
    }
  }, [activeTab, page, debouncedSearch, filterStatus]);

  useEffect(() => {
    const socketURL = API_URL.replace('/api', '');
    const socket = io(socketURL, socketAuth());

    socket.on('user_created', (newUser: any) => {
      if (newUser.role === 'Member') {
        fetchMembers(page, debouncedSearch, filterStatus, false);
      }
    });

    socket.on('user_deleted', () => {
      fetchMembers(page, debouncedSearch, filterStatus, false);
    });

    socket.on('user_updated', () => {
      fetchMembers(page, debouncedSearch, filterStatus, false);
    });

    return () => {
      socket.disconnect();
    };
  }, [page, debouncedSearch, filterStatus]);

  const fetchMembers = async (
    currentPage = page, 
    searchFilter = debouncedSearch,
    statusFilter = filterStatus,
    showLoading = true
  ) => {
    try {
      const cacheKey = `members_cache_${currentPage}_${searchFilter}_${statusFilter}`;
      const cachedStr = sessionStorage.getItem(cacheKey);

      if (cachedStr) {
        try {
          const cached = JSON.parse(cachedStr);
          if (cached && cached.members) {
            setMembers(cached.members);
            setTotalCount(cached.total || 0);
            setTotalPages(Math.ceil((cached.total || 0) / 10) || 1);
            showLoading = false;
            setLoading(false);
          }
        } catch(e) {}
      }

      if (showLoading) setLoading(true);
      const token = localStorage.getItem('adminToken');
      
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: '10'
      });
      if (searchFilter.trim()) params.append('search', searchFilter.trim());
      if (statusFilter !== 'ALL') params.append('status', statusFilter);

      const res = await axios.get(`${API_URL}/users/members?${params.toString()}`, {
        headers: { 'x-auth-token': token }
      });

      sessionStorage.setItem(cacheKey, JSON.stringify(res.data));

      if (res.data && res.data.members) {
        setMembers(res.data.members);
        setTotalCount(res.data.total || 0);
        setTotalPages(res.data.totalPages || 1);
      } else if (Array.isArray(res.data)) {
        setMembers(res.data);
        setTotalCount(res.data.length);
        setTotalPages(Math.ceil(res.data.length / 10) || 1);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load members');
    } finally {
      setLoading(false);
    }
  };

  const fetchAllData = async () => {
    const token = localStorage.getItem('adminToken');
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim());
    if (filterStatus !== 'ALL') params.append('status', filterStatus);
    params.append('all', 'true');

    const res = await axios.get(`${API_URL}/users/members?${params.toString()}`, {
      headers: { 'x-auth-token': token }
    });
    return Array.isArray(res.data) ? res.data : (res.data.members || []);
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !phoneNumber || !designation || !memberId) {
      toast.error('Please fill in all required fields');
      return;
    }
    
    setIsCreating(true);
    const loadingToast = toast.loading('Creating member...');

    try {
      const token = localStorage.getItem('adminToken');
      
      await axios.post(`${API_URL}/users/members`, {
        name,
        phone_number: phoneNumber,
        designation,
        address,
        member_id: memberId,
        permissions
      }, {
        headers: { 'x-auth-token': token }
      });
      
      toast.success('Member created successfully!', { id: loadingToast });
      
      // Reset form
      setName('');
      setPhoneNumber('');
      setDesignation('Member');
      setAddress('');
      setMemberId('');
      setPermissions([]);
      
      // Auto switch back to list
      setActiveTab('list');
    } catch (err: any) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || 'Failed to create member', { id: loadingToast });
    } finally {
      setIsCreating(false);
    }
  };

  const handleDelete = (id: string) => {
    toast((t) => (
      <div>
        <p style={{ fontWeight: 600, marginBottom: 12, color: 'var(--text-main)' }}>Are you sure you want to delete this member?</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button 
            onClick={() => toast.dismiss(t.id)} 
            style={{ padding: '6px 16px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'white', cursor: 'pointer', fontWeight: 500, color: 'var(--text-main)' }}
          >
            Cancel
          </button>
          <button 
            onClick={async () => {
              toast.dismiss(t.id);
              const loadingToast = toast.loading('Deleting member...');
              try {
                const token = localStorage.getItem('adminToken');
                await axios.delete(`${API_URL}/users/${id}`, {
                  headers: { 'x-auth-token': token }
                });
                toast.success('Member deleted', { id: loadingToast });
                fetchMembers(page, debouncedSearch, filterStatus, false);
              } catch (err) {
                console.error(err);
                toast.error('Failed to delete member', { id: loadingToast });
              }
            }} 
            style={{ padding: '6px 16px', borderRadius: 8, border: 'none', background: 'var(--danger)', color: 'white', cursor: 'pointer', fontWeight: 600 }}
          >
            Delete
          </button>
        </div>
      </div>
    ), { duration: Infinity, style: { minWidth: '300px' } });
  };

  const isFiltered = search !== '' || filterStatus !== 'ALL';

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setFilterStatus('ALL');
    setPage(1);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    
    setIsSaving(true);
    const loadingToast = toast.loading('Updating member...');

    try {
      const token = localStorage.getItem('adminToken');
      await axios.put(`${API_URL}/users/${editingUser._id}`, {
        name: editingUser.name,
        phone_number: editingUser.phone_number,
        designation: editingUser.designation,
        permissions: editingUser.permissions,
        member_id: editingUser.member_id,
        address: editingUser.address
      }, {
        headers: { 'x-auth-token': token }
      });
      
      toast.success('Member updated successfully!', { id: loadingToast });
      setEditingUser(null);
      fetchMembers(page, debouncedSearch, filterStatus, false);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update member', { id: loadingToast });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div style={{ width: '100%', margin: '0 auto' }}>
      <style>{`
        .members-table th { white-space: nowrap; }
        .members-table td { vertical-align: middle; }
        .members-table .nowrap { white-space: nowrap; }
        .members-table .perm-chip {
          display: inline-block; white-space: nowrap; background: var(--bg-light);
          padding: 2px 8px; border-radius: 4px; font-size: 12px; color: var(--text-main);
          border: 1px solid var(--border-color);
        }
      `}</style>
      <header className="page-header" style={{ marginBottom: 24 }}>
        <div>
          <h1 className="page-title">Members</h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 8 }}>Manage RWA / society members.</p>
        </div>
      </header>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 12, borderBottom: '1px solid var(--border-color)', paddingBottom: 16, marginBottom: 32 }}>
        <button 
          onClick={() => setActiveTab('list')}
          style={{ 
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '10px 16px', 
            background: activeTab === 'list' ? 'var(--primary)' : 'white', 
            color: activeTab === 'list' ? 'white' : 'var(--text-muted)',
            border: activeTab === 'list' ? 'none' : '1px solid var(--border-color)',
            borderRadius: 12, cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s'
          }}
        >
          <Users size={18} /> <span>Active Members</span>
        </button>
        {!isSubAdmin && (
          <button 
            onClick={() => setActiveTab('create')}
            style={{ 
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '10px 16px', 
              background: activeTab === 'create' ? 'var(--primary)' : 'white', 
              color: activeTab === 'create' ? 'white' : 'var(--text-muted)',
              border: activeTab === 'create' ? 'none' : '1px solid var(--border-color)',
              borderRadius: 12, cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s'
            }}
          >
            <UserPlus size={18} /> <span>Add New Member</span>
          </button>
        )}
        <button
          onClick={() => setActiveTab('fees')}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '10px 16px',
            background: activeTab === 'fees' ? 'var(--primary)' : 'white',
            color: activeTab === 'fees' ? 'white' : 'var(--text-muted)',
            border: activeTab === 'fees' ? 'none' : '1px solid var(--border-color)',
            borderRadius: 12, cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s'
          }}
        >
          <IndianRupee size={18} /> <span>Fees</span>
        </button>
      </div>

      {activeTab === 'list' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <h2 className="card-title">Members List</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <ExportButtons 
                data={members}
                fetchAllData={fetchAllData}
                columns={[
                  { header: 'Name', key: 'name' },
                  { header: 'Designation', key: 'designation' },
                  { header: 'Member ID', key: 'member_id' },
                  { header: 'Phone Number', key: 'phone_number' },
                  { header: 'Phase', key: 'phase' },
                  { header: 'Address', key: 'address' },
                  { header: 'Created At', key: (r: any) => new Date(r.createdAt).toLocaleString() }
                ]}
                filename="Committee_Members"
              />
              <div style={{ background: 'var(--bg-light)', padding: '6px 12px', borderRadius: 20, fontSize: 13, fontWeight: 600, color: 'var(--text-main)' }}>
                Total: {totalCount}
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div style={{ marginBottom: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Filter size={20} color="var(--primary)" />
                <h3 style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-main)' }}>Filter Members</h3>
                {isFiltered && (
                  <span style={{ fontSize: 12, background: 'rgba(29, 78, 216, 0.1)', color: 'var(--primary)', padding: '2px 8px', borderRadius: 12, fontWeight: 600 }}>
                    Filters Applied
                  </span>
                )}
              </div>

              {isFiltered && (
                <button
                  onClick={resetFilters}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8,
                    border: '1px solid var(--border-color)', background: '#FFFFFF', color: 'var(--danger)',
                    fontSize: 13, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s ease'
                  }}
                  onMouseOver={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.05)'}
                  onMouseOut={(e) => e.currentTarget.style.background = '#FFFFFF'}
                >
                  <RotateCcw size={14} /> Reset Filters
                </button>
              )}
            </div>

            {/* Search Input Bar */}
            <div style={{ position: 'relative' }}>
              <Search size={18} color="var(--text-muted)" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                placeholder="Search by name, phone number, address, or designation..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  width: '100%', padding: '11px 40px 11px 42px', borderRadius: 10,
                  border: '1px solid var(--border-color)', background: '#F8FAFC',
                  fontSize: 14, color: 'var(--text-main)', outline: 'none', boxSizing: 'border-box'
                }}
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                  title="Clear search"
                >
                  <X size={16} />
                </button>
              )}
            </div>
            
            {/* Status Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)' }}>
                Login Status:
              </label>
              <div style={{ display: 'flex', background: '#F1F5F9', borderRadius: '8px', padding: '4px' }}>
                {['ALL', 'Active', 'Pending'].map(status => (
                  <button
                    key={status}
                    onClick={() => { setFilterStatus(status); setPage(1); }}
                    style={{
                      padding: '6px 16px',
                      borderRadius: '6px',
                      border: 'none',
                      background: filterStatus === status ? '#FFFFFF' : 'transparent',
                      color: filterStatus === status ? 'var(--primary)' : 'var(--text-muted)',
                      fontWeight: filterStatus === status ? 600 : 500,
                      fontSize: 13,
                      cursor: 'pointer',
                      boxShadow: filterStatus === status ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.2s'
                    }}
                  >
                    {status === 'ALL' ? 'All' : status}
                  </button>
                ))}
              </div>
            </div>
          </div>
          
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: '50vh', justifyContent: 'center', alignItems: 'center' }}>
              <style>{`
                @keyframes pulse {
                  0%, 100% { opacity: 1; }
                  50% { opacity: 0.5; }
                }
                .skeleton-row {
                  width: 100%;
                  height: 64px;
                  background-color: #E2E8F0;
                  border-radius: 12px;
                  animation: pulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite;
                }
              `}</style>
              <div style={{ width: '100%', maxWidth: '900px', display: 'flex', flexDirection: 'column', gap: 12, padding: '20px 0' }}>
                {[1, 2, 3, 4, 5].map((item) => (
                  <div key={item} className="skeleton-row"></div>
                ))}
              </div>
            </div>
          ) : members.length === 0 ? (
            <div style={{ padding: '60px 0', textAlign: 'center' }}>
              <div style={{ width: 80, height: 80, background: 'var(--bg-light)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                <Users size={32} color="var(--text-muted)" />
              </div>
              <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-main)', marginBottom: 8 }}>No Members Found</h3>
              <p style={{ color: 'var(--text-muted)', maxWidth: 400, margin: '0 auto' }}>You haven't added any members yet.</p>
              <button 
                onClick={() => setActiveTab('create')}
                style={{ marginTop: 24, padding: '10px 20px', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600, cursor: 'pointer' }}
              >
                Add Member Now
              </button>
            </div>
          ) : (
            <>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table members-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Member ID</th>
                      <th>Phone</th>
                      <th>Designation</th>
                      <th>Permissions</th>
                      <th>Address</th>
                      <th>Status</th>
                      <th>Fees</th>
                      {!isSubAdmin && <th style={{ width: 100, textAlign: 'center' }}>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {members.map(member => (
                      <tr key={member._id}>
                        <td className="nowrap">
                          <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{member.name}</div>
                        </td>
                        <td className="nowrap">{member.member_id || '-'}</td>
                        <td className="nowrap">{member.phone_number}</td>
                        <td className="nowrap">
                          <span style={{ background: 'var(--primary-light)', color: 'var(--primary)', padding: '4px 10px', borderRadius: 12, fontSize: 13, fontWeight: 600 }}>
                            {member.designation || 'Member'}
                          </span>
                        </td>
                        <td>
                          {/* Show 2 permissions, the rest as "+N more" (full list on hover) */}
                          <div
                            style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 200, maxWidth: 280 }}
                            title={(member.permissions || []).join(', ')}
                          >
                            {member.permissions && member.permissions.length > 0 ? (
                              <>
                                {member.permissions.slice(0, 2).map((p: string) => (
                                  <span key={p} className="perm-chip">{p}</span>
                                ))}
                                {member.permissions.length > 2 && (
                                  <span className="perm-chip" style={{ background: 'var(--primary-light)', color: 'var(--primary)', borderColor: 'transparent', fontWeight: 600, cursor: 'help' }}>
                                    +{member.permissions.length - 2} more
                                  </span>
                                )}
                              </>
                            ) : (
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>None</span>
                            )}
                          </div>
                        </td>
                        <td style={{ minWidth: 200, maxWidth: 300, lineHeight: 1.45 }}>{member.address || '-'}</td>
                        <td className="nowrap">
                          {member.has_logged_in ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#10B981', background: '#D1FAE5', padding: '4px 8px', borderRadius: 12, fontSize: 12, fontWeight: 600 }}>
                              <span style={{ width: 6, height: 6, borderRadius: 3, background: '#10B981' }}></span> Active
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#6B7280', background: '#F3F4F6', padding: '4px 8px', borderRadius: 12, fontSize: 12, fontWeight: 600 }}>
                              <span style={{ width: 6, height: 6, borderRadius: 3, background: '#9CA3AF' }}></span> Pending
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            onClick={() => setFeesMember(member)}
                            title="View fee records"
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
                              padding: '5px 10px', borderRadius: 8, border: '1px solid var(--border-color)',
                              background: 'white', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                              color: feeTotals[member._id] ? '#047857' : 'var(--text-muted)'
                            }}
                          >
                            <IndianRupee size={14} />
                            {feeTotals[member._id] ? formatINR(feeTotals[member._id].total).slice(1) : 'Records'}
                          </button>
                        </td>
                        {!isSubAdmin && (
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                              <button 
                                onClick={() => setEditingUser(member)}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 8, borderRadius: 8 }}
                                onMouseOver={(e) => e.currentTarget.style.background = 'rgba(59, 130, 246, 0.1)'}
                                onMouseOut={(e) => e.currentTarget.style.background = 'none'}
                                title="Edit"
                              >
                                <Edit2 size={18} color="var(--primary)" />
                              </button>
                              <button 
                                onClick={() => handleDelete(member._id)}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 8, borderRadius: 8 }}
                                onMouseOver={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                                onMouseOut={(e) => e.currentTarget.style.background = 'none'}
                                title="Delete"
                              >
                                <Trash2 size={18} color="var(--danger)" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination */}
              <Pagination page={page} totalPages={totalPages} setPage={setPage} />
            </>
          )}
        </div>
      )}

      {activeTab === 'create' && (
        <div className="card" style={{ maxWidth: 600 }}>
          <div style={{ marginBottom: 24, borderBottom: '1px solid var(--border-color)', paddingBottom: 16 }}>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserPlus size={20} color="var(--primary)" />
              Add New Member
            </h2>
            <p style={{ color: 'var(--text-muted)', marginTop: 4, fontSize: 14 }}>Create an account for a member to login to the app.</p>
          </div>
          
          <form onSubmit={handleCreateMember}>
            <div className="form-group">
              <label className="form-label">Name *</label>
              <input 
                type="text" 
                className="form-input" 
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Rahul Sharma"
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Member ID *</label>
              <input 
                type="text" 
                className="form-input" 
                value={memberId}
                onChange={e => setMemberId(e.target.value)}
                placeholder="e.g. SLERWA-101"
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Phone Number *</label>
              <div style={{ display: 'flex', alignItems: 'center', background: 'white', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ padding: '0 16px', background: 'var(--bg-light)', borderRight: '1px solid var(--border-color)', fontWeight: 600, color: 'var(--text-muted)' }}>
                  +91
                </div>
                <input 
                  type="tel" 
                  className="form-input" 
                  value={phoneNumber.replace('+91', '')}
                  onChange={e => setPhoneNumber(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="9876543210"
                  style={{ border: 'none', borderRadius: 0 }}
                  maxLength={10}
                  required
                />
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>This will be used for OTP login.</p>
            </div>

            <div className="form-group">
              <label className="form-label">Designation *</label>
              <select 
                className="form-input"
                value={designation}
                onChange={e => setDesignation(e.target.value)}
                required
              >
                <option value="President">President</option>
                <option value="Vice President">Vice President</option>
                <option value="General Secretary">General Secretary</option>
                <option value="Joint Secretary">Joint Secretary</option>
                <option value="Treasurer">Treasurer</option>
                <option value="Executive Member">Executive Member</option>
                <option value="Member">Member</option>
              </select>
            </div>
            
            <div className="form-group">
              <label className="form-label">Address / Flat No (Optional)</label>
              <input 
                type="text" 
                className="form-input" 
                value={address}
                onChange={e => setAddress(e.target.value)}
                placeholder="e.g. Block C, Flat 104"
              />
            </div>

            <div className="form-group">
              <label className="form-label">App Access Permissions</label>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>Select which sections this member can access in the mobile app.</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {availablePermissions.map(p => (
                  <label key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '12px 16px', border: '1px solid ' + (permissions.includes(p) ? 'var(--primary)' : 'var(--border-color)'), borderRadius: 8, background: permissions.includes(p) ? 'rgba(79, 70, 229, 0.05)' : 'white' }}>
                    <input 
                      type="checkbox" 
                      checked={permissions.includes(p)}
                      onChange={(e) => {
                        if (e.target.checked) setPermissions([...permissions, p]);
                        else setPermissions(permissions.filter(perm => perm !== p));
                      }}
                      style={{ width: 18, height: 18, accentColor: 'var(--primary)', cursor: 'pointer' }}
                    />
                    <span style={{ fontWeight: permissions.includes(p) ? 600 : 500, color: permissions.includes(p) ? 'var(--primary)' : 'var(--text-main)' }}>{p}</span>
                  </label>
                ))}
              </div>
            </div>
            
            <div style={{ marginTop: 32, display: 'flex', gap: 12 }}>
              <button 
                type="button" 
                onClick={() => setActiveTab('list')}
                className="btn btn-outline"
                style={{ flex: 1 }}
              >
                Cancel
              </button>
              <button 
                type="submit" 
                className="btn btn-primary"
                disabled={isCreating || !name || !phoneNumber || phoneNumber.length < 10 || !memberId}
                style={{ flex: 2, display: 'flex', justifyContent: 'center', gap: 8 }}
              >
                {isCreating ? (
                  <>
                    <div style={{ width: 16, height: 16, border: '2px solid rgba(255,255,255,0.3)', borderTop: '2px solid white', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                    Creating...
                  </>
                ) : (
                  <>
                    <UserPlus size={18} /> Add Member
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
      {activeTab === 'fees' && <MemberFeesTab canEdit={!isSubAdmin} />}

      {feesMember && (
        <MemberFeesModal
          member={feesMember}
          canEdit={!isSubAdmin}
          onClose={() => setFeesMember(null)}
          onChanged={() => fetchFeeTotals(members)}
        />
      )}

      {/* Edit Modal */}
      {editingUser && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div className="card" style={{ width: '100%', maxWidth: 500, margin: 20, padding: 0, borderRadius: 16, maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: '#ffffff', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
            <div style={{ padding: '24px 24px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="card-title" style={{ margin: 0, fontSize: 20 }}>Edit Member</h2>
              <button type="button" onClick={() => setEditingUser(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 4, borderRadius: 8 }} title="Close">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} style={{ padding: '24px', overflowY: 'auto' }}>
              <div className="form-group">
                <label className="form-label">Name</label>
                <input 
                  type="text" 
                  className="form-input"
                  value={editingUser.name} 
                  onChange={(e) => setEditingUser({...editingUser, name: e.target.value})} 
                  required
                />
              </div>
              
              <div className="form-group">
                <label className="form-label">Phone Number</label>
                <input 
                  type="text" 
                  className="form-input"
                  value={editingUser.phone_number} 
                  onChange={(e) => setEditingUser({...editingUser, phone_number: e.target.value})} 
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Designation</label>
                <select 
                  className="form-input"
                  value={editingUser.designation || 'Member'} 
                  onChange={(e) => setEditingUser({...editingUser, designation: e.target.value})} 
                >
                  <option value="President">President</option>
                  <option value="Vice President">Vice President</option>
                  <option value="General Secretary">General Secretary</option>
                  <option value="Joint Secretary">Joint Secretary</option>
                  <option value="Treasurer">Treasurer</option>
                  <option value="Executive Member">Executive Member</option>
                  <option value="Member">Member</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Address</label>
                <input 
                  type="text" 
                  className="form-input"
                  value={editingUser.address || ''} 
                  onChange={(e) => setEditingUser({...editingUser, address: e.target.value})} 
                />
              </div>

              <div className="form-group">
                <label className="form-label">Member ID</label>
                <input 
                  type="text" 
                  className="form-input"
                  value={editingUser.member_id || ''} 
                  onChange={(e) => setEditingUser({...editingUser, member_id: e.target.value})} 
                />
              </div>
              
              <div className="form-group">
                <label className="form-label">App Access Permissions</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 8 }}>
                  {availablePermissions.map(perm => {
                    const isChecked = (editingUser.permissions || []).includes(perm);
                    return (
                      <label key={perm} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '12px 16px', border: '1px solid ' + (isChecked ? 'var(--primary)' : 'var(--border-color)'), borderRadius: 8, background: isChecked ? 'rgba(79, 70, 229, 0.05)' : 'white' }}>
                        <input 
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const currentPerms = editingUser.permissions || [];
                            if (e.target.checked) {
                              setEditingUser({...editingUser, permissions: [...currentPerms, perm]});
                            } else {
                              setEditingUser({...editingUser, permissions: currentPerms.filter((p: string) => p !== perm)});
                            }
                          }}
                          style={{ width: 18, height: 18, accentColor: 'var(--primary)', cursor: 'pointer' }}
                        />
                        <span style={{ fontWeight: isChecked ? 600 : 500, color: isChecked ? 'var(--primary)' : 'var(--text-main)', fontSize: 14 }}>{perm}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
              
              <div style={{ display: 'flex', gap: 12, marginTop: 32 }}>
                <button type="button" onClick={() => setEditingUser(null)} className="btn btn-outline" style={{ flex: 1 }}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }} disabled={isSaving}>
                  {isSaving ? (
                    <>
                      <div className="spinner" style={{ width: 16, height: 16, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                      Saving...
                    </>
                  ) : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
