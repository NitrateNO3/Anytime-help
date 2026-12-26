// Shared access rules for Officials (used by the officials and stories routes).

// Only the platform Super Admin may manage officials (area admins / sub-admins may not)
const isSuperAdmin = (req) => !!req.isSuperAdmin;

// Compare phone numbers on their last 10 digits (ignores +91, spaces, dashes)
const normalizePhone = (v) => String(v || '').replace(/\D/g, '').slice(-10);

// The logged-in user IS this official: their login number matches the phone the
// Super Admin saved on the official. Such a user may post updates and stories as them.
const isOwnOfficial = (req, o) => {
  const target = normalizePhone(o && o.phone);
  if (target.length < 10 || !req.user) return false;
  const mine = [req.user.phone_number, ...(req.user.login_phones || [])].map(normalizePhone);
  return mine.includes(target);
};

const canPostAs = (req, o) => isSuperAdmin(req) || isOwnOfficial(req, o);

// Officials are listed in EVERY area (anyone can find, follow and read them once
// following). Hidden (inactive) officials are visible only to the Super Admin and
// the official themself.
const isVisibleTo = (req, o) => {
  if (!o) return false;
  if (isSuperAdmin(req) || isOwnOfficial(req, o)) return true;
  return !!o.is_active && !o.is_demo;
};

// An official's STATUS is shown only in the areas the official was created for
// (all_areas, or the caller's area is in `areas`).
const isInStatusArea = (req, o) => {
  if (!o) return false;
  if (o.all_areas !== false) return true;
  return !!req.areaId && (o.areas || []).some(a => String(a._id || a) === String(req.areaId));
};

// Profile photos of the app users who ARE these officials (login number matches the
// official's phone): { last10digits: profile_pic }. Lets an official's avatar show their
// own photo when the Super Admin set none. Raw collection query, so the plugin's area
// scope does not apply: the official's account may be in another area.
// Numbers are stored as '+91XXXXXXXXXX' or 'XXXXXXXXXX' (same forms the admin login
// matches). Cached for a minute: the officials list loads every time Community opens.
const PHOTO_CACHE_MS = 60 * 1000;
let photoCache = { key: '', at: 0, byPhone: {} };
const userPhotosFor = async (officials) => {
  const phones = [...new Set((officials || []).map(o => normalizePhone(o && o.phone)).filter(p => p.length === 10))].sort();
  if (!phones.length) return {};
  const key = phones.join(',');
  if (photoCache.key === key && Date.now() - photoCache.at < PHOTO_CACHE_MS) return photoCache.byPhone;
  const User = require('../models/User');
  const forms = phones.flatMap(p => [`+91${p}`, p]);
  const users = await User.collection
    .find(
      { $or: [{ phone_number: { $in: forms } }, { login_phones: { $in: forms } }], profile_pic: { $nin: [null, ''] } },
      { projection: { phone_number: 1, login_phones: 1, profile_pic: 1 } }
    )
    .toArray();
  const byPhone = {};
  for (const u of users) {
    for (const ph of [u.phone_number, ...(u.login_phones || [])]) {
      const d = normalizePhone(ph);
      if (d.length === 10 && phones.includes(d) && !byPhone[d]) byPhone[d] = u.profile_pic;
    }
  }
  photoCache = { key, at: Date.now(), byPhone };
  return byPhone;
};

// The official's photo set by the Super Admin, else their own app profile photo
const officialPhoto = (o, byPhone) => (o && o.photo) || (byPhone || {})[normalizePhone(o && o.phone)] || '';

module.exports = { isSuperAdmin, normalizePhone, isOwnOfficial, canPostAs, isVisibleTo, isInStatusArea, userPhotosFor, officialPhoto };
