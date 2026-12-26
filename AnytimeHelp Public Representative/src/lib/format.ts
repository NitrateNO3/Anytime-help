// Small display helpers shared by the screens.
import { MaterialCommunityIcons } from '@expo/vector-icons';

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

// Icon and colours for a complaint category (matched by keyword, so new
// categories still get a sensible look)
const CATEGORY_STYLES: { match: RegExp; icon: IconName; color: string; soft: string; bar: string }[] = [
  { match: /road|pothole|footpath/i, icon: 'traffic-cone', color: '#DC2626', soft: '#FDECEC', bar: '#C2410C' },
  { match: /street\s*light|light/i, icon: 'lightbulb-on-outline', color: '#CA8A04', soft: '#FEF7DC', bar: '#A16207' },
  { match: /electric|power/i, icon: 'lightning-bolt-outline', color: '#CA8A04', soft: '#FEF7DC', bar: '#8B5A0B' },
  { match: /water/i, icon: 'water-outline', color: '#2563EB', soft: '#E8EFFE', bar: '#2563EB' },
  { match: /sewage|drain|sewer/i, icon: 'pipe', color: '#0F766E', soft: '#E3F5F1', bar: '#0F766E' },
  { match: /sweep|clean/i, icon: 'broom', color: '#7C3AED', soft: '#F1EBFE', bar: '#6D28D9' },
  { match: /garbage|waste|trash/i, icon: 'trash-can-outline', color: '#15803D', soft: '#E3F7E9', bar: '#15803D' },
  { match: /tree|horti|park/i, icon: 'tree-outline', color: '#15803D', soft: '#E3F7E9', bar: '#166534' },
];
const DEFAULT_STYLE = { icon: 'alert-circle-outline' as IconName, color: '#475569', soft: '#EEF2F6', bar: '#475569' };

export const categoryStyle = (category?: string) => {
  const s = CATEGORY_STYLES.find(c => c.match.test(category || ''));
  return s ? { icon: s.icon, color: s.color, soft: s.soft, bar: s.bar } : DEFAULT_STYLE;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const shortDate = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export const timeOfDay = (d: Date) => {
  let h = d.getHours();
  const m = d.getMinutes();
  const am = h < 12;
  h = h % 12 || 12;
  return `${h}:${m < 10 ? '0' : ''}${m} ${am ? 'AM' : 'PM'}`;
};

export const dateTime = (iso?: string | null) => (iso ? `${shortDate(iso)}, ${timeOfDay(new Date(iso))}` : '');

// Short form for followers: 950 -> "950", 2800 -> "2.8K", 150000 -> "1.5L"
export const compact = (n: number) => {
  const v = n || 0;
  if (v >= 100000) return `${(v / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(v);
};

export const fullNumber = (n: number) => (n || 0).toLocaleString('en-IN');

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In progress',
  DONE: 'Resolved',
  RESOLVED: 'Resolved',
};

// "Just now", "3h ago", "Yesterday", "3 days ago", then the date
export const timeAgo = (iso?: string | null) => {
  if (!iso) return '';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return shortDate(iso);
};

// First name, for "Message Sunil"
export const firstName = (name?: string) => String(name || '').trim().split(/\s+/)[0] || '';
