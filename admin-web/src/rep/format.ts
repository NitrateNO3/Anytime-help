// Display helpers, same wording and colours as the Representative app.
import { Brush, CircleAlert, Droplets, Lightbulb, TrafficCone, Trash2, TreePine, Waves, Zap, type LucideIcon } from 'lucide-react';

type CategoryStyle = { icon: LucideIcon; color: string; soft: string; bar: string };

// Matched by keyword, so new categories still get a sensible look
const CATEGORY_STYLES: (CategoryStyle & { match: RegExp })[] = [
  { match: /road|pothole|footpath/i, icon: TrafficCone, color: '#DC2626', soft: '#FDECEC', bar: '#C2410C' },
  { match: /street\s*light|light/i, icon: Lightbulb, color: '#CA8A04', soft: '#FEF7DC', bar: '#A16207' },
  { match: /electric|power/i, icon: Zap, color: '#CA8A04', soft: '#FEF7DC', bar: '#8B5A0B' },
  { match: /water/i, icon: Droplets, color: '#2563EB', soft: '#E8EFFE', bar: '#2563EB' },
  { match: /sewage|drain|sewer/i, icon: Waves, color: '#0F766E', soft: '#E3F5F1', bar: '#0F766E' },
  { match: /sweep|clean/i, icon: Brush, color: '#7C3AED', soft: '#F1EBFE', bar: '#6D28D9' },
  { match: /garbage|waste|trash/i, icon: Trash2, color: '#15803D', soft: '#E3F7E9', bar: '#15803D' },
  { match: /tree|horti|park/i, icon: TreePine, color: '#15803D', soft: '#E3F7E9', bar: '#166534' },
];
const DEFAULT_STYLE: CategoryStyle = { icon: CircleAlert, color: '#475569', soft: '#EEF2F6', bar: '#475569' };

export const categoryStyle = (category?: string): CategoryStyle =>
  CATEGORY_STYLES.find((c) => c.match.test(category || '')) || DEFAULT_STYLE;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const shortDate = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
};

export const timeOfDay = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export const dateTime = (iso?: string | null) => (iso ? `${shortDate(iso)}, ${timeOfDay(iso)}` : '');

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

// 950 -> "950", 2800 -> "2.8K", 150000 -> "1.5L"
export const compact = (n: number) => {
  const v = n || 0;
  if (v >= 100000) return `${(v / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(v);
};

export const fullNumber = (n: number) => (n || 0).toLocaleString('en-IN');

export const firstName = (name?: string) => String(name || '').trim().split(/\s+/)[0] || '';

export const isOpen = (status: string) => status === 'PENDING' || status === 'IN_PROGRESS';

const MAX_PHOTO_MB = 15;

// Checks a picked photo and makes it smaller before upload (phone photos are
// often 5-10 MB). Returns the file to send, or a message for the user.
export const preparePhoto = async (file: File): Promise<{ file: File } | { error: string }> => {
  if (!file.type.startsWith('image/')) return { error: 'Please choose a photo.' };
  let out = file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      if (blob && blob.size < file.size) out = new File([blob], 'photo.jpg', { type: 'image/jpeg' });
    }
    bmp.close();
  } catch {
    return { error: 'This photo could not be opened. Please try a JPG or PNG photo.' };
  }
  if (out.size > MAX_PHOTO_MB * 1024 * 1024) return { error: `Photo is too large (max ${MAX_PHOTO_MB} MB).` };
  return { file: out };
};
