// Shapes returned by /api/rep (see backend/routes/rep.js)

// Who is signed in: the official ('owner'), or someone on their office team
export type TeamMember = { _id: string; name: string; access: 'assistant' | 'office'; phone?: string };

export type RepProfile = {
  _id: string;
  name: string;
  designation: string;
  ward: string;
  bio: string;
  photo: string;
  has_own_photo?: boolean;
  cover_photo?: string;
  verified: boolean;
  areas: string[];
  followers_count: number;
  organisation?: string;
  rwas?: string[];
  office_hours?: string;
  residents?: number;
  office_team?: TeamMember[];
  role?: 'owner' | 'assistant' | 'office';
  signed_in_as?: string;
};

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
  filed_by?: string;
  thumb?: string | null;
  // Block / phase it belongs to (same keys as the Complaints tab area cards)
  locality?: { key: string; name: string } | null;
};

export type ComplaintReply = {
  _id: string;
  role: string;
  name: string;
  text: string;
  image: string | null;
  video: string | null;
  voice: string | null;
  created_at: string;
  mine?: boolean;
};

export type ComplaintDetails = ComplaintItem & {
  description: string;
  address: string;
  voice_note: string | null;
  voice_duration: number | null;
  photo: string | null;
  resolved_by_name?: string;
  has_after_photo?: boolean;
  replies: ComplaintReply[];
};

export type AreaCount = { _id: string; name: string; open: number; overdue: number };

export type ComplaintSummary = {
  ward: string;
  whole: { open: number; overdue: number };
  tabs: { open: number; overdue: number; escalated: number; resolved: number };
  areas: AreaCount[];
  overdue_days: number;
};

export type Announcement = {
  _id: string;
  kind: 'update' | 'notice' | 'event' | 'poll';
  text: string;
  image_url: string;
  createdAt: string;
  seen: number;
  audience: number;
};

export type Post = Announcement & {
  media: { url: string; type: 'video' | 'audio'; duration?: number } | null;
  likes: number;
  reactions?: { like: number; love: number };
  poll?: { options: { text: string; votes: number }[]; total: number; my_vote?: number } | null;
  // What the representative themself liked / hearted
  my_reactions?: ('like' | 'love')[];
  pinned?: boolean;
};

export type PostCounts = { all: number; updates: number; photos: number; polls: number };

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
