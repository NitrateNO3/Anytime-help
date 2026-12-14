// Shapes returned by /api/rep (see backend/routes/rep.js)
import type { RepProfile } from './session';

export type RepEscalation = { department: string; note: string; at: string; by_name: string };

export type ComplaintItem = {
  _id: string;
  complaint_id: string | null;
  title: string;
  category: string;
  location: string;
  phase: string;
  area_name: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'RESOLVED';
  priority?: string;
  created_at: string;
  resolved_at: string | null;
  days_open: number;
  overdue: boolean;
  affected: number;
  is_escalated: boolean;
  rep_escalation: RepEscalation | null;
};

export type ComplaintDetails = ComplaintItem & {
  description: string;
  address: string;
  voice_note: string | null;
  voice_duration: number | null;
  photo: string | null;
  replies: {
    _id: string;
    role: string;
    name: string;
    text: string;
    image: string | null;
    video: string | null;
    voice: string | null;
    created_at: string;
  }[];
};

export type Announcement = {
  _id: string;
  kind: 'update' | 'notice' | 'event';
  text: string;
  image_url: string;
  createdAt: string;
  seen: number;
  audience: number;
};

export type Post = Announcement & {
  media: { url: string; type: 'video' | 'audio'; duration?: number } | null;
  likes: number;
};

export type Dashboard = {
  profile: RepProfile;
  stats: {
    followers: number;
    residents: number;
    open: number;
    overdue: number;
    escalated: number;
    resolved_this_week: number;
  };
  overdue_days: number;
  attention: ComplaintItem[];
  by_type: { category: string; count: number }[];
  announcements: Announcement[];
  updated_at: string;
};
