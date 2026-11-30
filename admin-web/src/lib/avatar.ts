// 'RWA Sector 57' -> 'RS'
export const initials = (name: string) =>
  (name || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'A';

// A stable colour pair per name, so each card's badge keeps its colour
const AVATAR_COLORS: [string, string][] = [
  ['#3B82F6', '#1D4ED8'], ['#8B5CF6', '#6D28D9'], ['#14B8A6', '#0F766E'],
  ['#F59E0B', '#D97706'], ['#EC4899', '#BE185D'], ['#6366F1', '#4338CA'],
];
export const avatarColors = (name: string) =>
  AVATAR_COLORS[[...(name || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % AVATAR_COLORS.length];
