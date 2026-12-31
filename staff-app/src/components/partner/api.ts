import axios from 'axios';
import * as SecureStore from 'expo-secure-store';

export const API_URL = 'https://api.anytimehelp.co.in/api';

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

export async function authHeaders() {
  const token = await SecureStore.getItemAsync('userToken');
  return token ? { 'x-auth-token': token } : {};
}

export async function partnerRequest<T = any>(
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  data?: any
): Promise<T> {
  const headers = await authHeaders();
  const res = await axios.request<T>({
    method,
    url: `${API_URL}/partner${path}`,
    data,
    headers,
  });
  return res.data;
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
  const v = Number(n || 0);
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
}
