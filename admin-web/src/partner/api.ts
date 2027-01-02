import axios from 'axios';
import { API_URL } from '../lib/area';

export const PARTNER_TOKEN_KEY = 'partnerToken';
export const PARTNER_USER_KEY = 'partnerUser';
export const PARTNER_WORKSPACES_KEY = 'partnerWorkspaces';

export type PartnerService = {
  id?: string;
  _id?: string;
  name: string;
  amount: number;
  duration_min: number;
  pct: number;
  min_bill: number;
};

export type PartnerWorkingHours = {
  open: string;
  close: string;
  closedDays: string[];
};

export type PartnerBusiness = {
  id: string;
  name: string;
  category: string;
  meta: string;
  km: string;
  phone: string;
  whatsapp: string;
  image: string;
  images: string[];
  offer: string;
  // Read-only Super Admin fields
  rating: string;
  area: string;
  isUniversal: boolean;
  isActive: boolean;
  sortOrder: number;
  partner_id: string;
  // Self-serve config
  type: string;
  acceptingBookings: boolean;
  supportsCodeVerify: boolean;
  bookingMode: 'time_slot' | 'time_window';
  slotDurationMin: 15 | 30 | 45 | 60;
  workingHours: PartnerWorkingHours;
  branch: string;
  hours: string;
  departments: string[];
  services: PartnerService[];
};

export type PartnerStats = {
  bookings: { requested: number; confirmed: number; past: number };
  today_visits: number;
  today: { customers: number; billed: number; saved: number };
  month: { customers: number; billed: number; saved: number };
};

export type PartnerTotals = {
  sales: number;
  billed: number;
  saved: number;
  visits: number;
  customers: number;
  avg_bill: number;
  discount_pct: number;
  new_customers: number;
  returning_customers: number;
  returning_pct: number;
};

export type PartnerAnalyticsData = {
  days: number;
  has_data: boolean;
  current: PartnerTotals;
  previous: PartnerTotals;
  daily: { date: string; sales: number; visits: number }[];
  bookings: {
    total: number;
    accepted: number;
    declined: number;
    cancelled: number;
    missed: number;
    waiting: number;
    decline_reasons: { reason: string; count: number }[];
  };
  services: { name: string; visits: number; sales: number; avg_bill: number; bookings: number }[];
  busy: {
    total: number;
    needed: number;
    enough: boolean;
    weekdays: { day: string; count: number; average: number }[];
    hours: { hour: number; count: number }[];
  };
};

export type PartnerBooking = {
  id: string;
  booking_no: string;
  patient: {
    name: string;
    age?: number | null;
    gender?: string;
    phone?: string;
    address?: string;
    resident_code?: string;
  };
  department: string;
  slot: string;
  note?: string;
  status: 'requested' | 'confirmed' | 'completed' | 'declined' | 'cancelled';
  rescheduled?: boolean;
  decline_reason?: string;
  saved?: number | null;
  requested_at?: string;
};

export type PartnerRecord = {
  id: string;
  record_no: string;
  customer: { name: string; resident_code?: string; address?: string; phone?: string };
  code: string;
  service: string;
  bill: number;
  pct: number;
  saved: number;
  payable: number;
  by: string;
  at: string;
  booking_no?: string | null;
};

export type PartnerTeamMember = {
  id: string;
  name: string;
  title: string;
  access: 'verify' | 'bookings' | 'admin';
  is_active: boolean;
  is_owner?: boolean;
  phone: string;
  is_me?: boolean;
};

// Dedicated axios instance so partner requests never mix with adminToken
export const partnerApi = axios.create({
  baseURL: `${API_URL}/partner`,
});

partnerApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(PARTNER_TOKEN_KEY);
  if (token) config.headers.set('x-auth-token', token);
  return config;
});

export function savePartnerSession(token: string, user: any, workspaces: any[]) {
  localStorage.setItem(PARTNER_TOKEN_KEY, token);
  localStorage.setItem(PARTNER_USER_KEY, JSON.stringify(user || {}));
  localStorage.setItem(PARTNER_WORKSPACES_KEY, JSON.stringify(workspaces || []));
}

export function clearPartnerSession() {
  localStorage.removeItem(PARTNER_TOKEN_KEY);
  localStorage.removeItem(PARTNER_USER_KEY);
  localStorage.removeItem(PARTNER_WORKSPACES_KEY);
}

export function getPartnerToken() {
  return localStorage.getItem(PARTNER_TOKEN_KEY);
}

export function formatSlot(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatInr(n?: number | null) {
  return `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
}
