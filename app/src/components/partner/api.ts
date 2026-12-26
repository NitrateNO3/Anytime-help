// Partner API (backend/routes/partner.js): requests, and the server's answers
// turned into what the partner screens show. All times are Indian time.
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import type { PartnerIconName } from './PartnerIcon';

const API_URL = 'https://api.anytimehelp.co.in/api';

export type PartnerType = 'hospital' | 'shop';
export type Access = 'verify' | 'bookings' | 'admin';
export type BookingStatus = 'req' | 'up' | 'done' | 'declined' | 'cancelled';

export type Service = { id: string; name: string; amount: number; pct: number; minBill: number };

export type Workspace = {
  id: string; type: PartnerType; name: string; branch: string; partnerId: string; hours: string;
  offer: string; services: Service[];
  kind: string; icon: PartnerIconName; iconBg: string;
  me: { name: string; init: string; title: string; access: Access };
};

export type Stats = {
  bookings: { requested: number; confirmed: number; past: number };
  today_visits: number;
  today: { customers: number; billed: number; saved: number };
  month: { customers: number; billed: number; saved: number };
};

export type Booking = {
  id: string; no: string; name: string; init: string; about: string; phone: string; ahId: string; addr: string;
  dept: string; slotAt: Date; slot: string; requestedAt: string; note: string; status: BookingStatus; saved: number;
  rescheduled: boolean; reason: string;
};

export type Customer = { name: string; init: string; ahId: string; since: string; addr: string; society: string; phone: string };

export type DiscountRecord = {
  id: string; no: string; name: string; init: string; ahId: string; addr: string; phone: string; code: string;
  service: string; bill: number; pct: number; saved: number; payable: number; when: string; by: string; via: string;
};

export type TeamMember = { id: string; name: string; init: string; title: string; access: Access; isMe: boolean };

// A verified code, until the discount is applied
export type Match = { code: string; customer: Customer; booking: Booking | null; services: Service[] };

export const ACCESS: Record<Access, { label: string; can: string }> = {
  verify: { label: 'Verify codes only', can: 'Verifies codes only' },
  bookings: { label: 'Verify codes + confirm bookings', can: 'Confirms bookings · verifies codes' },
  admin: { label: 'Admin · manage staff and reports', can: 'Manages staff and bookings' },
};
// Shops take no bookings
export const accessLevels = (type: PartnerType): Access[] => (type === 'hospital' ? ['verify', 'bookings', 'admin'] : ['verify', 'admin']);

export const DECLINE_REASONS = ['Doctor not available on this day', 'Department fully booked', 'Needs emergency care instead', 'Duplicate booking'];

/* ------------------------------ Requests ------------------------------ */

export type ApiError = { message: string; code?: string; status?: number };

export async function partnerApi<T = any>(method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object): Promise<T> {
  try {
    const token = await SecureStore.getItemAsync('userToken');
    const res = await axios.request({ method, url: `${API_URL}/partner${path}`, data: body, headers: { 'x-auth-token': token || '' }, timeout: 15000 });
    return res.data;
  } catch (e: any) {
    const data = e?.response?.data;
    const error: ApiError = {
      message: data?.msg || (e?.response ? 'Something went wrong. Please try again.' : 'Could not connect. Check your internet and try again.'),
      code: data?.code, status: e?.response?.status,
    };
    throw error;
  }
}

export const fetchWorkspaces = async (): Promise<Workspace[]> => {
  const data = await partnerApi('get', '/workspaces');
  return (data.workspaces || []).map((w: any) => toWorkspace(w.business, w.me));
};

/* ------------------------------ Dates (IST) ------------------------------ */

const IST = 5.5 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayNumber = (d: Date) => Math.floor((d.getTime() + IST) / DAY);
export const timeText = (d: Date) => {
  const t = new Date(d.getTime() + IST);
  const h = t.getUTCHours();
  return `${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const dayText = (d: Date) => {
  const diff = dayNumber(d) - dayNumber(new Date());
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const t = new Date(d.getTime() + IST);
  return `${diff > 0 ? `${DAYS[t.getUTCDay()]}, ` : ''}${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`;
};
const agoText = (d: Date) => {
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (dayNumber(d) === dayNumber(new Date())) return `${Math.floor(min / 60)} h ago`;
  return dayText(d);
};
// The moment `minutes` after midnight, `days` from today
export const slotAt = (days: number, minutes: number) => new Date((dayNumber(new Date()) + days) * DAY - IST + minutes * 60000);
export const slotText = (d: Date) => `${dayText(d)} · ${timeText(d)}`;

/* ------------------------------ Server -> screens ------------------------------ */

const initials = (name: string) => name.replace(/^(dr|mr|mrs|ms)\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

const toService = (s: any): Service => ({ id: s.id, name: s.name, amount: s.amount || 0, pct: s.pct, minBill: s.min_bill || 0 });

export const toWorkspace = (b: any, me: any): Workspace => {
  const hospital = b.type === 'hospital';
  const services: Service[] = (b.services || []).map(toService);
  return {
    id: b.id, type: b.type, name: b.name, branch: b.branch, partnerId: b.partner_id, hours: b.hours, services,
    offer: b.offer || services.map((s) => `${s.pct}% off ${s.name}`).join(' · '),
    kind: hospital ? 'Hospital partner' : 'Business near you',
    icon: hospital ? 'hospital' : 'basket',
    iconBg: hospital ? '#0E8C99' : '#16A34A',
    me: { name: me.name, init: initials(me.name), title: me.title || (me.access === 'admin' ? 'Admin' : 'Staff'), access: me.access },
  };
};

const STATUS: Record<string, BookingStatus> = { requested: 'req', confirmed: 'up', completed: 'done', declined: 'declined', cancelled: 'cancelled' };

export const toBooking = (b: any): Booking => {
  const at = new Date(b.slot);
  return {
    id: b.id, no: b.booking_no, name: b.patient.name, init: initials(b.patient.name),
    about: [b.patient.age ?? '', b.patient.gender].filter((x) => x !== '' && x != null).join(' · '),
    phone: b.patient.phone, ahId: b.patient.resident_code, addr: b.patient.address || 'Address not added',
    dept: b.department, slotAt: at, slot: slotText(at), requestedAt: agoText(new Date(b.requested_at)),
    note: b.note, status: STATUS[b.status] || 'req', saved: b.saved || 0, rescheduled: !!b.rescheduled, reason: b.decline_reason,
  };
};

export const toRecord = (r: any): DiscountRecord => {
  const at = new Date(r.at);
  return {
    id: r.id, no: r.record_no, name: r.customer.name, init: initials(r.customer.name), ahId: r.customer.resident_code,
    addr: r.customer.address || 'Address not added', phone: r.customer.phone, code: `${r.code.slice(0, 3)} ${r.code.slice(3)}`,
    service: r.service, bill: r.bill, pct: r.pct, saved: r.saved, payable: r.payable,
    when: `${dayText(at)}, ${timeText(at)}`, by: r.by, via: r.booking_no ? `Appointment ${r.booking_no}` : 'Offer code',
  };
};

export const toMatch = (m: any): Match => ({
  code: m.code,
  customer: {
    name: m.customer.name, init: initials(m.customer.name), ahId: m.customer.resident_code,
    since: m.customer.since ? `Resident since ${m.customer.since}` : '', addr: m.customer.address || 'Address not added',
    society: m.customer.society, phone: m.customer.phone,
  },
  booking: m.booking ? toBooking(m.booking) : null,
  services: (m.services || []).map(toService),
});

export const toTeamMember = (m: any): TeamMember => ({
  id: m.id, name: m.name, init: initials(m.name), title: m.title || (m.access === 'admin' ? 'Admin' : 'Staff'), access: m.access, isMe: !!m.is_me,
});
