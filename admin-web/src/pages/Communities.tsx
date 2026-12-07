import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { 
  Plus, Edit2, Trash2, Search, X, Eye, 
  Send, Users, RefreshCw, Check, ArrowLeft,
  Megaphone, Zap, Shield, Droplets, Home,
  MessageCircle, Building2, Layers, CheckCircle2, BadgeCheck, CircleDashed, ImagePlus
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { socketAuth } from '../lib/area';
import '../index.css';
import './Communities.css';
import { confirmDialog } from '../components/ConfirmDialog';
import ChannelStoriesModal from '../components/ChannelStoriesModal';

const getInitialApiUrl = () => {
  return import.meta.env.VITE_API_URL || (window.location.hostname === 'localhost' ? 'http://localhost:5000/api' : 'https://api.anytimehelp.co.in/api');
};

let API_URL = getInitialApiUrl();
let SOCKET_URL = API_URL.replace('/api', '');

interface UserItem {
  _id: string;
  name: string;
  phone_number: string;
  designation?: string;
  member_id?: string;
  role: string;
}

interface CommunitySectionItem {
  _id: string;
  community_id: string;
  name: string;
  description: string;
  icon: string;
  logo?: string;
  section_type: 'announcement' | 'discussion';
  followers_can_post?: boolean;
  verified?: boolean;
  staff_only_posting?: boolean;
  assigned_members: UserItem[];
  followers: string[];
  followers_count?: number;
  assigned_count?: number;
  last_message?: {
    text: string;
    sender_name: string;
    timestamp: string;
  };
  createdAt: string;
  is_active: boolean;
}

interface CommunityItem {
  _id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  target_roles: string[];
  sections_count?: number;
  total_followers?: number;
  sections?: CommunitySectionItem[];
  createdAt: string;
  is_active: boolean;
}

// Older channels have no `verified` field: they showed the tick when they were announcement channels.
const isSectionVerified = (sec: CommunitySectionItem) =>
  sec.verified !== undefined && sec.verified !== null ? !!sec.verified : sec.section_type === 'announcement';

interface MessageItem {
  _id: string;
  community_id: string;
  section_id: string;
  sender: any;
  sender_name: string;
  sender_role: string;
  sender_designation?: string;
  text: string;
  attachments?: any[];
  createdAt: string;
}

// Avatar Initials & Color Helpers
const AVATAR_PALETTES = [
  { bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Blue
  { bg: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Purple
  { bg: 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Pink
  { bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Emerald
  { bg: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Amber
  { bg: 'linear-gradient(135deg, #06b6d4 0%, #0e7490 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Cyan
  { bg: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Indigo
  { bg: 'linear-gradient(135deg, #f97316 0%, #c2410c 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Orange
  { bg: 'linear-gradient(135deg, #14b8a6 0%, #0f766e 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Teal
  { bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', text: '#ffffff', border: '1.5px solid rgba(255, 255, 255, 0.85)' }, // Slate
];

const getSenderInitials = (name?: string, fallback = 'U'): string => {
  if (!name || typeof name !== 'string') return fallback;
  const trimmed = name.trim();
  if (!trimmed) return fallback;

  const clean = trimmed.replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;

  if (parts.length === 1) {
    const word = parts[0];
    if (word.includes('-')) {
      const sub = word.split('-').filter(Boolean);
      if (sub[0].length >= 2 && /^[A-Za-z]+$/.test(sub[0])) {
        return sub[0].slice(0, 2).toUpperCase();
      }
      return word.slice(0, 2).toUpperCase();
    }
    return word.charAt(0).toUpperCase();
  }

  const first = parts[0].charAt(0);
  const last = parts[parts.length - 1].charAt(0);
  return (first + last).toUpperCase();
};

const getAvatarColor = (name?: string, isAdmin = false) => {
  if (isAdmin) {
    return { 
      bg: 'linear-gradient(135deg, #452b14 0%, #221307 100%)', 
      text: '#fbbf24',
      border: '1.5px solid rgba(245, 158, 11, 0.5)',
      boxShadow: '0 2px 8px rgba(245, 158, 11, 0.25)'
    };
  }
  if (!name) return { 
    bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', 
    text: '#ffffff', 
    border: '1.5px solid rgba(255, 255, 255, 0.85)',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)'
  };
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const idx = Math.abs(hash) % AVATAR_PALETTES.length;
  return {
    ...AVATAR_PALETTES[idx],
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)'
  };
};

export default function Communities() {
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [allUsers, setAllUsers] = useState<UserItem[]>([]);

  // Navigation: currently viewed community (null = list view)
  const [selectedCommunity, setSelectedCommunity] = useState<CommunityItem | null>(null);
  const [sections, setSections] = useState<CommunitySectionItem[]>([]);
  const [loadingSections, setLoadingSections] = useState(false);

  // Modals
  const [isCommModalOpen, setIsCommModalOpen] = useState(false);
  const [editingComm, setEditingComm] = useState<CommunityItem | null>(null);
  const [isSavingComm, setIsSavingComm] = useState(false);

  const [isSectionModalOpen, setIsSectionModalOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<CommunitySectionItem | null>(null);
  const [isSavingSection, setIsSavingSection] = useState(false);

  // Assigned Members Modal for a Section
  const [assigningSection, setAssigningSection] = useState<CommunitySectionItem | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');

  // Followers view Modal for a Section
  // Channel whose stories modal is open
  const [storiesSection, setStoriesSection] = useState<CommunitySectionItem | null>(null);
  const [viewFollowersSection, setViewFollowersSection] = useState<CommunitySectionItem | null>(null);

  // Messenger / Live Channel State
  const [activeSection, setActiveSection] = useState<CommunitySectionItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [msgInput, setMsgInput] = useState('');
  // Photo / video being uploaded from the channel chat
  const [mediaUploading, setMediaUploading] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // Form states - Community
  const [commName, setCommName] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [commIcon, setCommIcon] = useState('building');
  const [commColor, setCommColor] = useState('#2563EB');
  const [commRoles, setCommRoles] = useState<string[]>(['All']);

  // Form states - Section
  const [secName, setSecName] = useState('');
  const [secDesc, setSecDesc] = useState('');
  // Discussion mode: followers can post too (off = only admins + assigned people)
  const [secFollowersCanPost, setSecFollowersCanPost] = useState(false);
  const [secIcon, setSecIcon] = useState('megaphone');
  const [secVerified, setSecVerified] = useState(true);
  const [secStaffOnly, setSecStaffOnly] = useState(false);
  // Channel logo: '' none, an S3 URL (saved), or a data URI (new pick, uploaded on save)
  const [secLogo, setSecLogo] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<Socket | null>(null);
  const activeSectionRef = useRef<CommunitySectionItem | null>(null);

  // Live typing state
  const [communityTypingUsers, setCommunityTypingUsers] = useState<string[]>([]);
  const isTypingRef = useRef(false);
  const typingTimeoutRef = useRef<any>(null);

  const availableRoles = ['All', 'Resident', 'Member', 'Staff'];

  const getHeaders = () => {
    const token = localStorage.getItem('adminToken');
    return { headers: { 'x-auth-token': token } };
  };

  useEffect(() => {
    fetchCommunities();
    fetchUsers();

    const socket = io(SOCKET_URL, { ...socketAuth(), 
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true
    });
    socketRef.current = socket;

    socket.on('community_created', () => fetchCommunities(false));
    socket.on('community_updated', () => fetchCommunities(false));
    socket.on('community_deleted', () => fetchCommunities(false));

    socket.on('community_section_created', () => {
      if (selectedCommunity) fetchSections(selectedCommunity._id, false);
      fetchCommunities(false);
    });
    socket.on('community_section_updated', () => {
      if (selectedCommunity) fetchSections(selectedCommunity._id, false);
      fetchCommunities(false);
    });
    socket.on('community_section_deleted', () => {
      if (selectedCommunity) fetchSections(selectedCommunity._id, false);
      fetchCommunities(false);
    });

    socket.on('new_community_message', (newMsg: MessageItem) => {
      const currentActiveId = activeSectionRef.current?._id;
      if (currentActiveId && newMsg.section_id === currentActiveId) {
        setMessages(prev => {
          if (prev.some(m => m._id === newMsg._id)) return prev;
          const optIdx = prev.findIndex(m => m._id.startsWith('temp_') && m.text === newMsg.text);
          if (optIdx !== -1) {
            const copy = [...prev];
            copy[optIdx] = newMsg;
            return copy;
          }
          return [...prev, newMsg];
        });

        // Clear typing indicator for the sender who just sent the message
        if (newMsg.sender_name) {
          setCommunityTypingUsers(prev => prev.filter(u => u !== newMsg.sender_name));
        }

        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 50);
      }
    });

    socket.on('community_message_deleted', ({ message_id, section_id }: any) => {
      if (activeSectionRef.current?._id === String(section_id)) {
        setMessages(prev => prev.filter(m => m._id !== String(message_id)));
      }
    });

    socket.on('community_user_typing', ({ sectionId, userName, isTyping }: any) => {
      if (userName === 'Admin') return;
      const currentActiveId = activeSectionRef.current?._id;
      if (currentActiveId && currentActiveId === sectionId) {
        if (isTyping) {
          setCommunityTypingUsers(prev => prev.includes(userName) ? prev : [...prev, userName]);
        } else {
          setCommunityTypingUsers(prev => prev.filter(u => u !== userName));
        }
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    activeSectionRef.current = activeSection;
    if (activeSection && socketRef.current) {
      socketRef.current.emit('join_community_section', activeSection._id);
    }
    return () => {
      if (activeSection && socketRef.current) {
        socketRef.current.emit('leave_community_section', activeSection._id);
      }
    };
  }, [activeSection]);

  const fetchCommunities = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      let res;
      try {
        res = await axios.get(`${API_URL}/community?include_sections=true`, getHeaders());
      } catch (err: any) {
        if (err.response?.status === 404 || !err.response) {
          const altUrl = API_URL.includes('localhost') 
            ? 'https://api.anytimehelp.co.in/api' 
            : 'http://localhost:5000/api';
          res = await axios.get(`${altUrl}/community?include_sections=true`, getHeaders());
          API_URL = altUrl;
          SOCKET_URL = altUrl.replace('/api', '');
        } else {
          throw err;
        }
      }
      if (Array.isArray(res.data)) {
        setCommunities(res.data);
      }
    } catch (err) {
      console.error('Error fetching communities:', err);
      toast.error('Failed to load communities');
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const fetchUsers = async () => {
    try {
      let res;
      try {
        res = await axios.get(`${API_URL}/users/members?all=true`, getHeaders());
      } catch (err: any) {
        if (err.response?.status === 404 || !err.response) {
          const altUrl = API_URL.includes('localhost') 
            ? 'https://api.anytimehelp.co.in/api' 
            : 'http://localhost:5000/api';
          res = await axios.get(`${altUrl}/users/members?all=true`, getHeaders());
          API_URL = altUrl;
          SOCKET_URL = altUrl.replace('/api', '');
        } else {
          throw err;
        }
      }
      const members: UserItem[] = (res.data.members || (Array.isArray(res.data) ? res.data : []))
        .map((u: any) => ({ ...u, role: u.role || 'Member' }));
      // Staff can be assigned to post in a channel too (e.g. Electricity staff)
      let staff: UserItem[] = [];
      try {
        const sRes = await axios.get(`${API_URL}/users/staff?all=true`, getHeaders());
        const list = Array.isArray(sRes.data) ? sRes.data : (sRes.data.staff || []);
        staff = list.map((u: any) => ({
          ...u,
          role: 'Staff',
          designation: u.designation || u.assigned_category || (u.assigned_categories || []).join(', ') || 'Staff',
        }));
      } catch (e) {
        console.error('Error fetching staff for channel assignment:', e);
      }
      // Residents can be Channel Admins too
      let residents: UserItem[] = [];
      try {
        const rRes = await axios.get(`${API_URL}/users/residents?all=true&role=Resident`, getHeaders());
        const list = Array.isArray(rRes.data) ? rRes.data : (rRes.data.residents || []);
        residents = list.map((u: any) => ({ ...u, role: 'Resident' }));
      } catch (e) {
        console.error('Error fetching residents for channel assignment:', e);
      }
      setAllUsers([...members, ...residents, ...staff]);
    } catch (err) {
      console.error('Error fetching members:', err);
    }
  };

  const fetchSections = async (communityId: string, showLoading = true) => {
    if (showLoading) setLoadingSections(true);
    try {
      let res;
      try {
        res = await axios.get(`${API_URL}/community/${communityId}/sections`, getHeaders());
      } catch (err: any) {
        if (err.response?.status === 404 || !err.response) {
          const altUrl = API_URL.includes('localhost') 
            ? 'https://api.anytimehelp.co.in/api' 
            : 'http://localhost:5000/api';
          res = await axios.get(`${altUrl}/community/${communityId}/sections`, getHeaders());
          API_URL = altUrl;
          SOCKET_URL = altUrl.replace('/api', '');
        } else {
          throw err;
        }
      }
      if (Array.isArray(res.data)) {
        setSections(res.data);
      }
    } catch (err) {
      console.error('Error fetching sections:', err);
      toast.error('Failed to load channels');
    } finally {
      if (showLoading) setLoadingSections(false);
    }
  };

  const handleSelectCommunity = (comm: CommunityItem) => {
    setSelectedCommunity(comm);
    fetchSections(comm._id, true);
  };

  // Save Community (Create/Edit)
  const handleSaveCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commName.trim()) {
      toast.error('Please enter a community name');
      return;
    }

    setIsSavingComm(true);
    try {
      const payload = {
        name: commName.trim(),
        description: commDesc.trim(),
        icon: commIcon,
        color: commColor,
        target_roles: commRoles
      };

      if (editingComm) {
        await axios.put(`${API_URL}/community/${editingComm._id}`, payload, getHeaders());
        toast.success('Community updated successfully');
      } else {
        await axios.post(`${API_URL}/community`, payload, getHeaders());
        toast.success('Community created successfully');
      }

      setIsCommModalOpen(false);
      setEditingComm(null);
      fetchCommunities(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Error saving community');
    } finally {
      setIsSavingComm(false);
    }
  };

  // Delete Community
  const handleDeleteCommunity = async (id: string, name: string) => {
    if (!(await confirmDialog({ title: `Delete community "${name}"?`, message: 'All its channels and messages will be deleted too.', confirmText: 'Delete', danger: true }))) {
      return;
    }
    try {
      await axios.delete(`${API_URL}/community/${id}`, getHeaders());
      toast.success('Community deleted');
      if (selectedCommunity?._id === id) {
        setSelectedCommunity(null);
      }
      fetchCommunities(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to delete community');
    }
  };

  // Open Section Modal
  const openCreateSectionModal = () => {
    setEditingSection(null);
    setSecName('');
    setSecDesc('');
    setSecFollowersCanPost(false);
    setSecVerified(true);
    setSecStaffOnly(false);
    setSecIcon('megaphone');
    setSecLogo('');
    setIsSectionModalOpen(true);
  };

  const openEditSectionModal = (sec: CommunitySectionItem) => {
    setEditingSection(sec);
    setSecName(sec.name);
    setSecDesc(sec.description);
    setSecFollowersCanPost(!!sec.followers_can_post);
    setSecVerified(isSectionVerified(sec));
    setSecStaffOnly(!!sec.staff_only_posting);
    setSecIcon(sec.icon || 'megaphone');
    setSecLogo(sec.logo || '');
    setIsSectionModalOpen(true);
  };

  const handleLogoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo must be 2 MB or smaller');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') setSecLogo(reader.result);
    };
    reader.readAsDataURL(file);
  };

  // Save Section
  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secName.trim() || !selectedCommunity) {
      toast.error('Please enter channel name');
      return;
    }

    setIsSavingSection(true);
    try {
      const payload = {
        name: secName.trim(),
        description: secDesc.trim(),
        section_type: secFollowersCanPost && !secStaffOnly ? 'discussion' : 'announcement',
        followers_can_post: secFollowersCanPost && !secStaffOnly,
        staff_only_posting: secStaffOnly,
        verified: secVerified,
        icon: secIcon,
        logo: secLogo
      };

      if (editingSection) {
        await axios.put(`${API_URL}/community/sections/${editingSection._id}`, payload, getHeaders());
        toast.success('Channel updated successfully');
      } else {
        await axios.post(`${API_URL}/community/${selectedCommunity._id}/sections`, payload, getHeaders());
        toast.success('New channel created');
      }

      setIsSectionModalOpen(false);
      setEditingSection(null);
      fetchSections(selectedCommunity._id, false);
      fetchCommunities(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Error saving channel');
    } finally {
      setIsSavingSection(false);
    }
  };

  // Delete Section
  const handleDeleteSection = async (secId: string, name: string) => {
    if (!(await confirmDialog({ title: `Delete channel "${name}"?`, message: 'All messages in this channel will be removed.', confirmText: 'Delete', danger: true }))) return;
    try {
      await axios.delete(`${API_URL}/community/sections/${secId}`, getHeaders());
      toast.success('Channel deleted');
      if (selectedCommunity) {
        fetchSections(selectedCommunity._id, false);
      }
      fetchCommunities(false);
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Failed to delete channel');
    }
  };

  // Staff channels only list staff in the Channel Admins picker
  const pickerUsers = assigningSection?.staff_only_posting
    ? allUsers.filter(u => u.role === 'Staff')
    : allUsers;

  // Open Assign Members Modal for Section
  const openAssignMembersModal = (sec: CommunitySectionItem) => {
    setAssigningSection(sec);
    const currentAssigned = (sec.assigned_members || []).map((m: any) => m._id || m);
    setSelectedMemberIds(currentAssigned);
    setMemberSearch('');
  };

  const handleSaveAssignedMembers = async () => {
    if (!assigningSection) return;
    try {
      await axios.put(`${API_URL}/community/sections/${assigningSection._id}`, {
        assigned_members: selectedMemberIds
      }, getHeaders());
      toast.success('Channel members updated successfully');
      setAssigningSection(null);
      if (selectedCommunity) {
        fetchSections(selectedCommunity._id, false);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.msg || 'Error updating members');
    }
  };

  // Open Live Messenger / Broadcast view
  const openMessenger = async (sec: CommunitySectionItem) => {
    setActiveSection(sec);
    setMessages([]);
    setLoadingMessages(true);
    setMsgInput('');

    try {
      const res = await axios.get(`${API_URL}/community/sections/${sec._id}/messages`, getHeaders());
      if (res.data?.messages) {
        setMessages(res.data.messages);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 100);
      }
    } catch (err: any) {
      toast.error('Failed to load messages');
    } finally {
      setLoadingMessages(false);
    }
  };

  // Admin continuous typing handler
  const handleAdminTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setMsgInput(val);
    if (!socketRef.current || !activeSection) return;

    if (val.trim().length > 0) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        socketRef.current.emit('community_typing_start', {
          sectionId: activeSection._id,
          userName: 'Admin'
        });
      }
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        isTypingRef.current = false;
        socketRef.current?.emit('community_typing_stop', {
          sectionId: activeSection._id,
          userName: 'Admin'
        });
      }, 2000);
    } else {
      if (isTypingRef.current) {
        isTypingRef.current = false;
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        socketRef.current.emit('community_typing_stop', {
          sectionId: activeSection._id,
          userName: 'Admin'
        });
      }
    }
  };

  // Send Message / Broadcast Update - WhatsApp-style instant optimistic send
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgInput.trim() || !activeSection) return;

    const textToSend = msgInput.trim();
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

    // Immediately stop typing
    if (isTypingRef.current) {
      isTypingRef.current = false;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socketRef.current?.emit('community_typing_stop', {
        sectionId: activeSection._id,
        userName: 'Admin'
      });
    }

    // 1. Instant optimistic message on screen (0ms delay)
    const optimisticMsg: MessageItem = {
      _id: tempId,
      community_id: activeSection.community_id,
      section_id: activeSection._id,
      sender: null,
      sender_name: 'Admin',
      sender_role: 'Admin',
      text: textToSend,
      createdAt: new Date().toISOString()
    };

    setMessages(prev => [...prev, optimisticMsg]);
    setMsgInput('');
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);

    // 2. Background HTTP request
    try {
      const res = await axios.post(`${API_URL}/community/sections/${activeSection._id}/messages`, {
        text: textToSend
      }, getHeaders());
      // API returns { success, message }
      const saved: MessageItem | undefined = res.data?.message || (res.data?._id ? res.data : undefined);
      if (saved) {
        setMessages(prev => {
          if (prev.some(m => m._id === saved._id)) {
            return prev.filter(m => m._id !== tempId);
          }
          const hasTemp = prev.some(m => m._id === tempId);
          if (hasTemp) {
            return prev.map(m => m._id === tempId ? saved : m);
          }
          return [...prev, saved];
        });
      }
    } catch (err: any) {
      setMessages(prev => prev.filter(m => m._id !== tempId));
      toast.error(err.response?.data?.msg || 'Failed to post update');
    }
  };

  // Send a photo or a short video (up to 15 s, like the app). The text in the box goes as its caption.
  const MEDIA_MAX_IMAGE = 15 * 1024 * 1024;
  const MEDIA_MAX_VIDEO = 50 * 1024 * 1024;
  const MEDIA_MAX_VIDEO_SECONDS = 15;

  const readMediaInfo = (file: File, kind: 'image' | 'video') => new Promise<{ width?: number; height?: number; duration?: number }>((resolve) => {
    const url = URL.createObjectURL(file);
    const done = (info: { width?: number; height?: number; duration?: number }) => { URL.revokeObjectURL(url); resolve(info); };
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => done({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => done({});
      img.src = url;
    } else {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => done({ duration: Number.isFinite(video.duration) ? video.duration : undefined });
      video.onerror = () => done({});
      video.src = url;
    }
  });

  const handleMediaPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be picked again later
    if (!file || !activeSection || mediaUploading) return;
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : null;
    if (!kind) { toast.error('Only photos and videos can be sent'); return; }
    if (kind === 'image' && file.size > MEDIA_MAX_IMAGE) { toast.error('Photo is too large (max 15 MB)'); return; }
    if (kind === 'video' && file.size > MEDIA_MAX_VIDEO) { toast.error('Video is too large (max 50 MB)'); return; }

    const info = await readMediaInfo(file, kind);
    if (kind === 'video' && info.duration && info.duration > MEDIA_MAX_VIDEO_SECONDS + 0.5) {
      toast.error(`Videos can be up to ${MEDIA_MAX_VIDEO_SECONDS} seconds. This one is ${Math.round(info.duration)} seconds.`);
      return;
    }

    const sectionId = activeSection._id;
    const caption = msgInput.trim();
    const form = new FormData();
    form.append('file', file, file.name);
    if (info.duration) form.append('duration', String(Math.min(info.duration, MEDIA_MAX_VIDEO_SECONDS)));
    if (info.width) form.append('width', String(info.width));
    if (info.height) form.append('height', String(info.height));
    if (caption) form.append('text', caption);
    form.append('send', '1');

    setMediaUploading(true);
    try {
      const res = await axios.post(`${API_URL}/community/sections/${sectionId}/upload`, form, getHeaders());
      let saved: MessageItem | undefined = res.data?.message;
      if (!saved && res.data?.attachment) {
        // Uploaded but not posted: post it now
        const r2 = await axios.post(`${API_URL}/community/sections/${sectionId}/messages`, {
          text: caption,
          attachments: [res.data.attachment],
        }, getHeaders());
        saved = r2.data?.message;
      }
      if (caption) setMsgInput('');
      if (saved) {
        const msg = saved;
        setMessages(prev => (prev.some(m => m._id === msg._id) ? prev : [...prev, msg]));
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.msg || (kind === 'image' ? 'Could not send the photo' : 'Could not send the video'));
    } finally {
      setMediaUploading(false);
    }
  };

  // Delete a message (admins can delete any message in the channel)
  const handleDeleteMessage = async (msg: MessageItem) => {
    if (!activeSection || msg._id.startsWith('temp_')) return;
    if (!(await confirmDialog({ title: 'Delete this message?', message: 'It will be deleted for everyone.', confirmText: 'Delete', danger: true }))) return;
    const before = messages;
    setMessages(prev => prev.filter(m => m._id !== msg._id));
    try {
      await axios.delete(`${API_URL}/community/sections/${activeSection._id}/messages/${msg._id}`, getHeaders());
      toast.success('Message deleted');
    } catch (err: any) {
      setMessages(before);
      toast.error(err.response?.data?.msg || 'Failed to delete message');
    }
  };

  const renderIcon = (iconName: string, color = '#2563EB', size = 24) => {
    switch (iconName) {
      case 'building':
      case 'society':
      case 'default':
      case 'flash':
      case 'zap':
        return <Building2 size={size} color={color} />;
      case 'users':
        return <Users size={size} color={color} />;
      case 'shield':
        return <Shield size={size} color={color} />;
      case 'water':
      case 'droplets':
        return <Droplets size={size} color={color} />;
      case 'home':
        return <Home size={size} color={color} />;
      case 'chatbubbles':
        return <MessageCircle size={size} color={color} />;
      case 'megaphone':
        return <Megaphone size={size} color={color} />;
      default:
        return <Building2 size={size} color={color} />;
    }
  };

  const filteredCommunities = communities.filter(c => 
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.description.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="communities-container">
      {/* View 1: Communities List */}
      {!selectedCommunity ? (
        <>
          {/* Header */}
          <div className="comm-header-row">
            <div className="comm-header-title">
              <h1>
                <Building2 size={26} color="#2563EB" />
                Communities
              </h1>
              <p>
                Manage society communities and channels.
              </p>
            </div>

            <div className="comm-top-actions">
              <button 
                className="btn btn-secondary" 
                onClick={() => fetchCommunities()}
                title="Refresh"
              >
                <RefreshCw size={16} />
              </button>

              <button 
                className="btn btn-primary"
                onClick={() => {
                  setEditingComm(null);
                  setCommName('');
                  setCommDesc('');
                  setCommIcon('building');
                  setCommColor('#2563EB');
                  setCommRoles(['All']);
                  setIsCommModalOpen(true);
                }}
              >
                <Plus size={18} />
                Create Community
              </button>
            </div>
          </div>

          {/* Search Card */}
          <div className="comm-search-card">
            <div className="comm-search-input-wrap">
              <Search size={18} style={{ position: 'absolute', left: 14, top: 12, color: '#94a3b8' }} />
              <input 
                type="text" 
                className="form-input" 
                placeholder="Search communities by name or description..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ paddingLeft: 42 }}
              />
            </div>
            <div style={{ fontSize: 13, color: '#64748b' }}>
              Showing <strong>{filteredCommunities.length}</strong> communities
            </div>
          </div>

          {/* Grid */}
          {loading ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}>
              <RefreshCw className="spin" size={32} style={{ margin: '0 auto 12px' }} />
              <p>Loading communities...</p>
            </div>
          ) : filteredCommunities.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '80px 20px', background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0' }}>
              <div style={{ width: 64, height: 64, borderRadius: 32, background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                <Zap size={32} color="#D97706" />
              </div>
              <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px 0', color: '#0f172a' }}>No Communities Yet</h3>
              <p style={{ color: '#64748b', maxWidth: 460, margin: '0 auto 20px', fontSize: 14 }}>
                Click below to create a new community (e.g. "Electricity") and start adding sections.
              </p>
              <button 
                className="btn btn-primary"
                onClick={() => {
                  setEditingComm(null);
                  setCommName('Electricity');
                  setCommDesc('Official electricity announcements, DG backup, and meter updates.');
                  setCommIcon('flash');
                  setCommColor('#F59E0B');
                  setCommRoles(['All']);
                  setIsCommModalOpen(true);
                }}
              >
                <Plus size={16} />
                Create Community
              </button>
            </div>
          ) : (
            <div className="comm-grid">
              {filteredCommunities.map(comm => (
                <div key={comm._id} className="comm-card">
                  <div className="comm-card-accent-bar" style={{ background: '#2563EB' }} />
                  <div>
                    <div className="comm-card-header">
                      <div className="comm-icon-box" style={{ background: '#EFF6FF' }}>
                        {renderIcon(comm.icon || 'building', '#2563EB', 24)}
                      </div>
                      <div className="comm-info">
                        <h3 className="comm-name">{comm.name}</h3>
                        <p className="comm-desc">{comm.description || 'No description provided'}</p>
                      </div>
                    </div>

                    {/* Stats pills */}
                    <div className="comm-stats-row">
                      <div className="comm-stat-pill">
                        <Layers size={14} color="#2563EB" />
                        <span>{comm.sections_count || (comm.sections ? comm.sections.length : 0)} Channels</span>
                      </div>
                      <div className="comm-stat-pill">
                        <Eye size={14} color="#16A34A" />
                        <span>{comm.total_followers || 0} Followers</span>
                      </div>
                    </div>

                    {/* Target Roles */}
                    <div className="comm-roles-wrap">
                      <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>Visible to:</span>
                      {comm.target_roles?.map((r, i) => (
                        <span key={i} className="comm-role-badge">
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="comm-card-footer">
                    <button 
                      className="btn btn-primary"
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => handleSelectCommunity(comm)}
                    >
                      <Layers size={16} />
                      Manage Channels ({comm.sections_count || 0})
                    </button>
                    
                    <button 
                      className="btn btn-secondary" 
                      style={{ padding: '8px 10px' }}
                      title="Edit Community"
                      onClick={() => {
                        setEditingComm(comm);
                        setCommName(comm.name);
                        setCommDesc(comm.description);
                        setCommIcon(comm.icon || 'flash');
                        setCommColor(comm.color || '#F59E0B');
                        setCommRoles(comm.target_roles || ['All']);
                        setIsCommModalOpen(true);
                      }}
                    >
                      <Edit2 size={16} />
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', color: '#ef4444' }}
                      title="Delete Community"
                      onClick={() => handleDeleteCommunity(comm._id, comm.name)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* View 2: Inside a Selected Community (Sections / Channels List) */
        <div>
          {/* Back breadcrumb */}
          <div className="sections-header-banner">
            <div>
              <div className="sections-breadcrumb">
                <span 
                  className="sections-breadcrumb-link"
                  onClick={() => setSelectedCommunity(null)}
                >
                  <ArrowLeft size={14} style={{ display: 'inline', marginRight: 4 }} />
                  All Communities
                </span>
                <span>/</span>
                <span style={{ color: '#0f172a', fontWeight: 600 }}>{selectedCommunity.name}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div className="comm-icon-box" style={{ background: '#EFF6FF' }}>
                  {renderIcon(selectedCommunity.icon || 'building', '#2563EB', 26)}
                </div>
                <div>
                  <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0', color: '#0f172a' }}>
                    {selectedCommunity.name}
                  </h1>
                  <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
                    {selectedCommunity.description}
                  </p>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button 
                className="btn btn-secondary"
                onClick={() => fetchSections(selectedCommunity._id)}
              >
                <RefreshCw size={16} />
              </button>

              <button 
                className="btn btn-primary"
                onClick={openCreateSectionModal}
              >
                <Plus size={18} />
                New Channel
              </button>
            </div>
          </div>

          {/* Sections List */}
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', margin: '0 0 4px 0' }}>
              Channels
            </h3>
            <p style={{ fontSize: 13, color: '#64748b', margin: 0 }}>
              Announcement: only admins and Channel Admins can post. Discussion: every follower can post too.
            </p>
          </div>

          {loadingSections ? (
            <div style={{ textAlign: 'center', padding: '50px 0', color: '#64748b' }}>
              <RefreshCw className="spin" size={28} style={{ margin: '0 auto 10px' }} />
              <p>Loading channels...</p>
            </div>
          ) : sections.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0' }}>
              <Megaphone size={32} color="#94A3B8" style={{ margin: '0 auto 12px' }} />
              <h4 style={{ fontSize: 16, fontWeight: 600, color: '#0f172a', margin: '0 0 6px 0' }}>No Channels In This Community Yet</h4>
              <p style={{ fontSize: 13, color: '#64748b', maxWidth: 440, margin: '0 auto 16px' }}>
                Add your first channel (e.g. "DHBVN Power Outage Alerts" or "DG Set Status") to broadcast updates to residents and members.
              </p>
              <button className="btn btn-primary" onClick={openCreateSectionModal}>
                <Plus size={16} />
                Create Channel Now
              </button>
            </div>
          ) : (
            <div className="section-grid">
              {sections.map(sec => (
                <div key={sec._id} className="section-card">
                  <div>
                    <div className="section-card-header">
                      <div className="section-icon-box" style={{ background: '#EFF6FF', overflow: 'hidden', borderRadius: '50%' }}>
                        {sec.logo ? (
                          <img src={sec.logo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Megaphone size={20} color="#2563EB" />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h4 className="section-name" style={{ margin: '0 0 4px 0', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {sec.name}
                          {isSectionVerified(sec) && <BadgeCheck size={16} color="#2563EB" />}
                          <span style={{
                            fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 10,
                            background: sec.staff_only_posting ? '#FEF3C7' : sec.followers_can_post ? '#DCFCE7' : '#EFF6FF',
                            color: sec.staff_only_posting ? '#B45309' : sec.followers_can_post ? '#15803D' : '#1D4ED8',
                          }}>
                            {sec.staff_only_posting ? 'STAFF CHANNEL' : sec.followers_can_post ? 'DISCUSSION' : 'ANNOUNCEMENT'}
                          </span>
                        </h4>
                        <p className="section-desc">{sec.description || 'No description'}</p>
                      </div>
                    </div>

                    {/* Stats */}
                    <div className="section-stats-bar">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Eye size={14} color="#16A34A" />
                        <span><strong>{sec.followers_count || 0}</strong> Followers {sec.followers_can_post ? '(Can Post)' : '(Read-Only)'}</span>
                      </div>
                      <div style={{ width: 4, height: 4, borderRadius: 2, background: '#cbd5e1' }} />
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Users size={14} color="#2563EB" />
                        <span><strong>{sec.assigned_count || 0}</strong> Channel Admins</span>
                      </div>
                    </div>

                    {/* Last message preview */}
                    {sec.last_message?.text && (
                      <div style={{ padding: '8px 12px', background: '#F8FAFC', borderRadius: 8, fontSize: 12, color: '#475569', marginBottom: 14 }}>
                        <span style={{ fontWeight: 600, color: '#0F172A' }}>{sec.last_message.sender_name}: </span>
                        {sec.last_message.text}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="section-actions-row">
                    <button 
                      className="btn btn-primary"
                      style={{ padding: '8px 14px', fontSize: 13, flex: 1, justifyContent: 'center' }}
                      onClick={() => openMessenger(sec)}
                    >
                      <Send size={14} />
                      Open Messenger
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', fontSize: 13 }}
                      title="Add or manage 24-hour stories on this channel"
                      onClick={() => setStoriesSection(sec)}
                    >
                      <CircleDashed size={15} />
                      Story
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', fontSize: 13 }}
                      title="Channel Admins: members, residents or staff who can send messages in this channel (staff add stories only with the Post Stories permission)"
                      onClick={() => openAssignMembersModal(sec)}
                    >
                      <Users size={15} />
                      Channel Admins
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', fontSize: 13 }}
                      title="View Followers"
                      onClick={() => setViewFollowersSection(sec)}
                    >
                      <Eye size={15} />
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', fontSize: 13 }}
                      title="Edit Channel"
                      onClick={() => openEditSectionModal(sec)}
                    >
                      <Edit2 size={15} />
                    </button>

                    <button 
                      className="btn btn-secondary"
                      style={{ padding: '8px 10px', fontSize: 13, color: '#EF4444' }}
                      title="Delete Channel"
                      onClick={() => handleDeleteSection(sec._id, sec.name)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: Create / Edit Community */}
      {isCommModalOpen && (
        <div className="comm-modal-overlay">
          <div className="comm-modal-box">
            <div className="comm-modal-header">
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {editingComm ? 'Edit Community' : 'Create New Community'}
              </h3>
              <button 
                onClick={() => setIsCommModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveCommunity}>
              <div className="comm-modal-body">
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Community Name * (e.g. Electricity)
                  </label>
                  <input 
                    type="text" 
                    className="form-input"
                    placeholder="e.g. Electricity, Water Supply, Security Hub..."
                    value={commName}
                    onChange={e => setCommName(e.target.value)}
                    required
                  />
                </div>

                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Description
                  </label>
                  <textarea 
                    className="form-input"
                    rows={3}
                    placeholder="Briefly describe what this community covers..."
                    value={commDesc}
                    onChange={e => setCommDesc(e.target.value)}
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Role-Based Visibility (Visible to)
                  </label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {availableRoles.map(role => {
                      const isSelected = commRoles.includes(role);
                      return (
                        <button
                          key={role}
                          type="button"
                          className="btn"
                          style={{
                            padding: '6px 12px',
                            fontSize: 12,
                            borderRadius: 20,
                            background: isSelected ? '#2563EB' : '#F1F5F9',
                            color: isSelected ? '#ffffff' : '#334155',
                            border: '1px solid',
                            borderColor: isSelected ? '#2563EB' : '#E2E8F0'
                          }}
                          onClick={() => {
                            if (role === 'All') {
                              setCommRoles(['All']);
                            } else {
                              const withoutAll = commRoles.filter(r => r !== 'All');
                              if (isSelected) {
                                const next = withoutAll.filter(r => r !== role);
                                setCommRoles(next.length === 0 ? ['All'] : next);
                              } else {
                                setCommRoles([...withoutAll, role]);
                              }
                            }
                          }}
                        >
                          {isSelected && <Check size={12} style={{ marginRight: 4, display: 'inline' }} />}
                          {role}
                        </button>
                      );
                    })}
                  </div>
                  <small style={{ color: '#64748b', fontSize: 11, marginTop: 4, display: 'block' }}>
                    Visible to all members/residents matching selected roles.
                  </small>
                </div>
              </div>

              <div className="comm-modal-footer">
                <button 
                  type="button" 
                  className="btn btn-secondary"
                  onClick={() => setIsCommModalOpen(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  disabled={isSavingComm}
                >
                  {isSavingComm ? 'Saving...' : (editingComm ? 'Update Community' : 'Create Community')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Create / Edit Community Section (Channel/Group) */}
      {isSectionModalOpen && (
        <div className="comm-modal-overlay">
          <div className="comm-modal-box">
            <div className="comm-modal-header">
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {editingSection ? 'Edit Channel' : `New Channel for "${selectedCommunity?.name}"`}
              </h3>
              <button 
                onClick={() => setIsSectionModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveSection}>
              <div className="comm-modal-body">
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Section / Channel Name *
                  </label>
                  <input 
                    type="text" 
                    className="form-input"
                    placeholder="e.g. DHBVN Power Outage Updates, DG Backup Alerts..."
                    value={secName}
                    onChange={e => setSecName(e.target.value)}
                    required
                  />
                </div>

                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Description
                  </label>
                  <textarea 
                    className="form-input"
                    rows={3}
                    placeholder="Purpose of this channel..."
                    value={secDesc}
                    onChange={e => setSecDesc(e.target.value)}
                  />
                </div>

                <div style={{ marginBottom: 16 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 6, display: 'block' }}>
                    Channel Logo
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ width: 64, height: 64, borderRadius: '50%', overflow: 'hidden', background: '#EFF6FF', border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {secLogo ? (
                        <img src={secLogo} alt="Channel logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <span style={{ fontWeight: 800, fontSize: 20, color: '#2563EB' }}>
                          {(secName.trim().charAt(0) || 'C').toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <label className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, fontWeight: 600 }}>
                          <ImagePlus size={15} /> {secLogo ? 'Change logo' : 'Upload logo'}
                          <input type="file" accept="image/*" onChange={handleLogoPick} style={{ display: 'none' }} />
                        </label>
                        {secLogo && (
                          <button type="button" onClick={() => setSecLogo('')} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                            Remove
                          </button>
                        )}
                      </div>
                      <span style={{ fontSize: 12, color: '#64748B' }}>Square image, up to 2 MB. Shown as the channel photo in the app.</span>
                    </div>
                  </div>
                </div>

                <label
                  style={{
                    display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '10px 12px', marginBottom: 10,
                    borderRadius: 8, border: secStaffOnly ? '1.5px solid #B45309' : '1px solid #E2E8F0',
                    background: secStaffOnly ? '#FFFBEB' : '#FFFFFF',
                  }}
                >
                  <input
                    type="checkbox"
                    style={{ width: 'auto', marginTop: 3 }}
                    checked={secStaffOnly}
                    onChange={e => {
                      setSecStaffOnly(e.target.checked);
                      if (e.target.checked) setSecFollowersCanPost(false);
                    }}
                  />
                  <span>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>Staff channel (only staff post)</strong>
                    <span style={{ display: 'block', fontSize: 12, color: '#64748B', marginTop: 2 }}>
                      Only the staff you pick in Channel Admins can send messages. Members and residents can only read. Staff add stories only with the Post Stories permission (Staff page).
                    </span>
                  </span>
                </label>

                {!secStaffOnly && (
                <div style={{ marginBottom: 8 }}>
                  <label className="form-label" style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, display: 'block' }}>
                    Who can post?
                  </label>
                  {[
                    { value: false, title: 'Announcement', desc: 'Only admins and the people you assign can post. Followers can only read.' },
                    { value: true, title: 'Discussion', desc: 'Everyone who follows this channel can also post and reply.' },
                  ].map(opt => (
                    <label
                      key={String(opt.value)}
                      style={{
                        display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '10px 12px', marginBottom: 8,
                        borderRadius: 8, border: secFollowersCanPost === opt.value ? '1.5px solid #2563EB' : '1px solid #E2E8F0',
                        background: secFollowersCanPost === opt.value ? '#EFF6FF' : '#FFFFFF',
                      }}
                    >
                      <input
                        type="radio"
                        name="followers_can_post"
                        style={{ width: 'auto', marginTop: 3 }}
                        checked={secFollowersCanPost === opt.value}
                        onChange={() => setSecFollowersCanPost(opt.value)}
                      />
                      <span>
                        <strong style={{ fontSize: 13, color: '#0F172A' }}>{opt.title}</strong>
                        <span style={{ display: 'block', fontSize: 12, color: '#64748B', marginTop: 2 }}>{opt.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', margin: '8px 0 4px', fontSize: 13, fontWeight: 600, color: '#0F172A' }}>
                  <input type="checkbox" style={{ width: 'auto' }} checked={secVerified} onChange={e => setSecVerified(e.target.checked)} />
                  <BadgeCheck size={16} color="#2563EB" /> Verified badge (blue tick)
                </label>

                <div style={{ marginTop: 8, padding: '12px 16px', background: '#EFF6FF', borderRadius: 8, fontSize: 12, color: '#1E40AF', border: '1px solid #DBEAFE' }}>
                  <strong>How it works:</strong> Everyone in this area (in the selected roles) can read the channel right away, no follow needed. After creating it, use <strong>Channel Admins</strong> on the channel card to choose members, residents or staff who can send messages. Members and residents also get to add stories; staff need the Post Stories permission for that. These rights apply in this channel only.
                </div>
              </div>

              <div className="comm-modal-footer">
                <button 
                  type="button" 
                  className="btn btn-secondary"
                  onClick={() => setIsSectionModalOpen(false)}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  disabled={isSavingSection}
                >
                  {isSavingSection ? 'Saving...' : (editingSection ? 'Update Channel' : 'Create Channel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {storiesSection && (
        <ChannelStoriesModal
          section={storiesSection}
          apiUrl={API_URL}
          headers={getHeaders}
          onClose={() => setStoriesSection(null)}
        />
      )}

      {/* MODAL 3: Assign Members to Particular Section */}
      {assigningSection && (
        <div className="comm-modal-overlay">
          <div className="comm-modal-box" style={{ maxWidth: 640 }}>
            <div className="comm-modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                  Channel Admins · {assigningSection.name}
                </h3>
                <small style={{ color: '#64748b' }}>
                  Members, residents and staff you select can send messages in THIS channel only. Members and residents can also add stories; staff need the Post Stories permission. They don't need to follow it.
                </small>
              </div>
              <button 
                onClick={() => setAssigningSection(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="comm-modal-body">
              {assigningSection.staff_only_posting ? (
                <div style={{ marginBottom: 14, padding: '10px 12px', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, fontSize: 12.5, color: '#92400E' }}>
                  <strong>Staff channel.</strong> Only staff are listed. The staff you select can post; members and residents can only read.
                </div>
              ) : assigningSection.followers_can_post ? (
                <div style={{ marginBottom: 14, padding: '10px 12px', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, fontSize: 12.5, color: '#166534' }}>
                  <strong>This is a Discussion channel.</strong> Every resident who follows it can already send messages. Make someone a Channel Admin only if they should also add stories, or post without following.
                </div>
              ) : (
                <div style={{ marginBottom: 14, padding: '10px 12px', background: '#EFF6FF', border: '1px solid #DBEAFE', borderRadius: 8, fontSize: 12.5, color: '#1E40AF' }}>
                  <strong>Announcement channel.</strong> Only admins and the Channel Admins you select below can post. To let every follower post, edit the channel and choose <strong>Discussion</strong>.
                </div>
              )}
              {/* Search */}
              <div style={{ position: 'relative', marginBottom: 14 }}>
                <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: '#94a3b8' }} />
                <input 
                  type="text" 
                  className="form-input" 
                  placeholder="Search members, residents or staff by name, phone, or ID..."
                  value={memberSearch}
                  onChange={e => setMemberSearch(e.target.value)}
                  style={{ paddingLeft: 36, fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#64748b', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <span>Selected: <strong>{selectedMemberIds.length}</strong></span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button 
                    type="button" 
                    onClick={() => {
                      const filtered = pickerUsers.filter(u => {
                        const q = memberSearch.toLowerCase();
                        return (
                          (u.name || '').toLowerCase().includes(q) ||
                          (u.phone_number || '').includes(q) ||
                          (u.member_id || '').toLowerCase().includes(q)
                        );
                      });
                      setSelectedMemberIds(Array.from(new Set([...selectedMemberIds, ...filtered.map(u => u._id)])));
                    }}
                    style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1D4ED8', cursor: 'pointer', fontSize: 12, padding: '4px 10px', borderRadius: 6, fontWeight: 600 }}
                  >
                    Select All ({pickerUsers.length})
                  </button>
                  {selectedMemberIds.length > 0 && (
                    <button 
                      type="button" 
                      onClick={() => setSelectedMemberIds([])}
                      style={{ background: 'none', border: '1px solid #FCA5A5', color: '#EF4444', cursor: 'pointer', fontSize: 12, padding: '4px 10px', borderRadius: 6 }}
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              <div style={{ maxHeight: 340, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8 }}>
                {pickerUsers
                  .filter(u => {
                    const q = memberSearch.toLowerCase();
                    return (
                      (u.name || '').toLowerCase().includes(q) ||
                      (u.phone_number || '').includes(q) ||
                      (u.member_id || '').toLowerCase().includes(q)
                    );
                  })
                  .map(user => {
                    const isChecked = selectedMemberIds.includes(user._id);
                    return (
                      <div 
                        key={user._id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderBottom: '1px solid #F1F5F9',
                          cursor: 'pointer',
                          background: isChecked ? '#EFF6FF' : '#ffffff'
                        }}
                        onClick={() => {
                          if (isChecked) {
                            setSelectedMemberIds(selectedMemberIds.filter(id => id !== user._id));
                          } else {
                            setSelectedMemberIds([...selectedMemberIds, user._id]);
                          }
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13, color: '#0F172A' }}>
                            {user.name || 'Unnamed'}
                            {user.designation && <span style={{ color: '#2563EB', marginLeft: 6, fontWeight: 500 }}>({user.designation})</span>}
                            <span style={{
                              marginLeft: 8, fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 10,
                              background: user.role === 'Staff' ? '#FEF3C7' : user.role === 'Resident' ? '#DCFCE7' : '#E0E7FF',
                              color: user.role === 'Staff' ? '#B45309' : user.role === 'Resident' ? '#15803D' : '#4338CA',
                            }}>
                              {user.role === 'Staff' ? 'STAFF' : user.role === 'Resident' ? 'RESIDENT' : 'MEMBER'}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            {user.phone_number} {user.member_id ? `• ID: ${user.member_id}` : ''}{user.role === 'Resident' && (user as any).house_no ? ` • House ${(user as any).house_no}` : ''}
                          </div>
                        </div>

                        <input 
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          style={{ width: 18, height: 18, cursor: 'pointer' }}
                        />
                      </div>
                    );
                  })}
              </div>
            </div>

            <div className="comm-modal-footer">
              <button 
                type="button" 
                className="btn btn-secondary"
                onClick={() => setAssigningSection(null)}
              >
                Cancel
              </button>
              <button 
                type="button" 
                className="btn btn-primary"
                onClick={handleSaveAssignedMembers}
              >
                Save Channel Admins ({selectedMemberIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Followers List Modal */}
      {viewFollowersSection && (
        <div className="comm-modal-overlay">
          <div className="comm-modal-box" style={{ maxWidth: 540 }}>
            <div className="comm-modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                  Channel Followers ({viewFollowersSection.followers_count || (viewFollowersSection.followers?.length || 0)})
                </h3>
                <small style={{ color: '#64748b' }}>
                  Members & residents who followed this channel for read-only access.
                </small>
              </div>
              <button 
                onClick={() => setViewFollowersSection(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={20} />
              </button>
            </div>

            <div className="comm-modal-body">
              <div style={{ padding: '12px 16px', background: '#F8FAFC', borderRadius: 8, fontSize: 13, color: '#475569', marginBottom: 16 }}>
                <Eye size={16} color="#16A34A" style={{ display: 'inline', marginRight: 6 }} />
                Followers have <strong>read-only access</strong>. They can read messages and receive real-time updates as soon as an admin or assigned member posts.
              </div>

              <div style={{ textAlign: 'center', padding: '24px 0', color: '#64748b' }}>
                <CheckCircle2 size={36} color="#16A34A" style={{ margin: '0 auto 8px' }} />
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
                  {viewFollowersSection.followers_count || 0} Total Active Followers
                </p>
                <p style={{ fontSize: 12, margin: '4px 0 0 0', color: '#94a3b8' }}>
                  Users can follow or unfollow instantly from the mobile app.
                </p>
              </div>
            </div>

            <div className="comm-modal-footer">
              <button 
                type="button" 
                className="btn btn-primary"
                onClick={() => setViewFollowersSection(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Live Messenger / Broadcast Modal */}
      {activeSection && (
        <div className="comm-modal-overlay">
          <div className="messenger-modal-box">
            {/* Header */}
            <div className="messenger-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: '#1E293B', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {renderIcon(activeSection.icon || 'megaphone', '#F59E0B', 20)}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                    {activeSection.name}
                  </h3>
                  <small style={{ color: '#94A3B8' }}>
                    {activeSection.followers_can_post ? 'Discussion Channel' : 'Announcement Channel'} • {activeSection.followers_count || 0} Followers
                  </small>
                </div>
              </div>

              <button 
                onClick={() => setActiveSection(null)}
                style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <X size={22} />
              </button>
            </div>

            {/* Messages Area */}
            <div className="messenger-messages-area">
              {loadingMessages ? (
                <div style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
                  <RefreshCw className="spin" size={24} style={{ margin: '0 auto 8px' }} />
                  <p>Loading messages...</p>
                </div>
              ) : messages.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
                  <Megaphone size={36} color="#CBD5E1" style={{ margin: '0 auto 12px' }} />
                  <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>No Updates Posted Yet</p>
                  <p style={{ margin: '4px 0 0 0', fontSize: 13 }}>
                    Send an official broadcast message or alert below. All {activeSection.followers_count || 0} followers will see it immediately!
                  </p>
                </div>
              ) : (
                messages.map(msg => {
                  const isMine = msg.sender_role === 'Admin' || msg.sender_role === 'SubAdmin';
                  const senderName = msg.sender_name || (isMine ? 'Admin' : 'Member');
                  const initials = getSenderInitials(senderName);
                  const avatarColor = getAvatarColor(senderName, isMine);

                  return (
                    <div 
                      key={msg._id} 
                      className={`comm-msg-row ${isMine ? 'mine' : 'theirs'}`}
                    >
                      {/* Left Avatar for other members */}
                      {!isMine && (
                        <div 
                          className="comm-msg-avatar"
                          style={{ 
                            background: avatarColor.bg, 
                            color: avatarColor.text,
                            border: avatarColor.border,
                            boxShadow: avatarColor.boxShadow
                          }}
                          title={`${senderName}${msg.sender_role ? ` (${msg.sender_role})` : ''}`}
                        >
                          {initials}
                        </div>
                      )}

                      <div className={`msg-bubble-wrap ${isMine ? 'mine' : 'theirs'}`}>
                        <div className={`msg-sender-info ${isMine ? 'mine' : 'theirs'}`}>
                          {msg.sender_name} {msg.sender_role ? `(${msg.sender_role})` : ''}
                        </div>

                        <div className={`msg-bubble-line ${isMine ? 'mine' : 'theirs'}`}>
                          <div className={`msg-bubble ${isMine ? 'mine' : 'theirs'}`}>
                            {/* Photo / video / voice note sent from the app */}
                            {(msg.attachments || []).map((a: any, i: number) => (
                              a.type === 'image' ? (
                                <a key={i} href={a.url} target="_blank" rel="noreferrer" style={{ display: 'block', margin: '4px 0' }}>
                                  <img src={a.url} alt="Photo" loading="lazy" style={{ display: 'block', width: 240, maxWidth: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 10, background: '#E2E8F0' }} />
                                </a>
                              ) : a.type === 'video' ? (
                                <video key={i} src={a.url} controls preload="metadata" style={{ display: 'block', width: 240, maxWidth: '100%', borderRadius: 10, background: '#000', margin: '4px 0' }} />
                              ) : a.type === 'audio' ? (
                                <audio key={i} src={a.url} controls preload="none" style={{ display: 'block', width: 240, maxWidth: '100%', margin: '4px 0' }} />
                              ) : null
                            ))}
                            {msg.text}
                            <div className="msg-time">
                              {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </div>
                          {!msg._id.startsWith('temp_') && (
                            <button
                              type="button"
                              className="msg-delete-btn"
                              title="Delete message"
                              onClick={() => handleDeleteMessage(msg)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Right Avatar for Admin (You) */}
                      {isMine && (
                        <div 
                          className="comm-msg-avatar mine"
                          style={{ 
                            background: avatarColor.bg, 
                            color: avatarColor.text,
                            border: avatarColor.border,
                            boxShadow: avatarColor.boxShadow
                          }}
                          title={`${senderName} (You)`}
                        >
                          {initials}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Live Typing Indicator */}
            {communityTypingUsers.length > 0 && (
              <div 
                style={{ 
                  padding: '6px 16px', 
                  fontSize: 12, 
                  color: 'var(--text-muted)', 
                  fontStyle: 'italic', 
                  background: '#F8FAFC', 
                  borderTop: '1px solid var(--border-color)', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 6 
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--primary)', display: 'inline-block' }} />
                {communityTypingUsers.join(', ')} {communityTypingUsers.length > 1 ? 'are' : 'is'} typing...
              </div>
            )}

            {/* Input Bar */}
            <form onSubmit={handleSendMessage} className="messenger-input-bar">
              {/* Photo or short video; the typed text goes as its caption */}
              <input
                ref={mediaInputRef}
                type="file"
                accept="image/*,video/*"
                style={{ display: 'none' }}
                onChange={handleMediaPicked}
              />
              <button
                type="button"
                className="messenger-send-btn"
                style={{ background: '#F1F5F9', color: '#334155', marginRight: 8, flexShrink: 0 }}
                onClick={() => mediaInputRef.current?.click()}
                disabled={mediaUploading}
                title={mediaUploading ? 'Uploading...' : 'Send a photo or video (up to 15 seconds)'}
              >
                {mediaUploading
                  ? <RefreshCw size={16} strokeWidth={2.2} style={{ animation: 'spin 1s linear infinite' }} />
                  : <ImagePlus size={17} strokeWidth={2.2} />}
              </button>
              <input
                type="text"
                className="messenger-input"
                placeholder={`Post update in ${activeSection.name}...`}
                value={msgInput}
                onChange={handleAdminTextChange}
              />
              <button 
                type="submit" 
                className="messenger-send-btn"
                disabled={!msgInput.trim()}
                title="Send update (Enter)"
              >
                <Send size={16} strokeWidth={2.2} style={{ transform: 'translate(1px, -0.5px)' }} />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
