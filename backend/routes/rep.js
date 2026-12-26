// API for the Public Representative app (folder "AnytimeHelp Public Representative").
//
// A representative is an Official (models/Official.js) that the Super Admin
// allowed into the app (`app_access`). They sign in with the Official's phone
// number + OTP. There is no self-registration.
//
// Rep requests run without an area scope (see middleware/areaContext.js), so
// every query here filters by the official's own areas with `areaFilter()`.
//
//   POST /api/rep/auth/send-otp        { phone_number }
//   POST /api/rep/auth/verify-otp      { phone_number, otp } -> { token, official }
//   GET  /api/rep/me
//   GET  /api/rep/dashboard
//   GET  /api/rep/complaints           ?filter=open|overdue|escalated|resolved|all &area= &sort=oldest|newest &category= &search= &page= &limit=
//   GET  /api/rep/complaints/summary   ?area=   counts per status tab and per area
//   GET  /api/rep/complaints/:id
//   POST /api/rep/complaints/:id/escalate   { department, note }
//   POST /api/rep/complaints/:id/message    { text }  message the resident (shows in the complaint thread)
//   GET  /api/rep/departments
//   GET  /api/rep/posts                ?before= &type=all|updates|photos|polls
//   POST /api/rep/posts                multipart: text, kind (update|notice|event|poll), options (poll, JSON array), image (optional)
//   DELETE /api/rep/posts/:id
//   PUT  /api/rep/posts/:id/pin        pin for residents (one at a time)
//   DELETE /api/rep/posts/pin          unpin
//   PUT  /api/rep/me/office-hours      { office_hours }
//   POST /api/rep/me/team              { name, phone, access: assistant|office }
//   DELETE /api/rep/me/team/:memberId
//
// Office team members sign in with their own number (see middleware/repAuth.js):
// 'assistant' can post and message residents, 'office' can only view complaints.
//   PUT/DELETE /api/rep/me/photo       change / remove own profile photo (multipart 'image')
//   PUT/DELETE /api/rep/me/cover       change / remove the background picture (multipart 'image')
//   GET/PUT /api/rep/admin/settings    (Super Admin, normal admin token)
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const multer = require('multer');

const repAuth = require('../middleware/repAuth');
const { canAct, ownerOnly } = repAuth;
const auth = require('../middleware/auth');
const Official = require('../models/Official');
const OfficialPost = require('../models/OfficialPost');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const AppSetting = require('../models/AppSetting');
require('../models/Area');
const { signOptions } = require('../utils/verifyToken');
const { sendOtpSms } = require('../utils/otpSms');
const { smsCooldown } = require('../utils/otpRateLimit');
const { DEMO_OTP, isDemoPhone, getDemoOfficial } = require('../utils/repDemo');
const { normalizePhone, userPhotosFor, officialPhoto } = require('../utils/officialAccess');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const { sendPushNotifications } = require('../utils/push');
const { als, runUnscoped } = require('../utils/areaContext');

// ---------------------------------------------------------------------------
// Settings (platform-wide, edited by the Super Admin)
// ---------------------------------------------------------------------------
const SETTINGS_KEY = 'rep_app';
const DEFAULT_SETTINGS = {
  // An open complaint older than this many days counts as overdue
  overdue_days: 7,
  // Outside authorities a representative can escalate a complaint to
  departments: ['MCG Roads', 'MCG Water Supply', 'MCG Sanitation', 'MCG Horticulture', 'DHBVN (Electricity)', 'GMDA'],
};

const cleanSettings = (v) => {
  const days = Math.round(Number(v && v.overdue_days));
  const deps = Array.isArray(v && v.departments) ? v.departments : DEFAULT_SETTINGS.departments;
  return {
    overdue_days: Number.isFinite(days) && days >= 1 && days <= 365 ? days : DEFAULT_SETTINGS.overdue_days,
    departments: [...new Set(deps.map(d => String(d || '').trim()).filter(Boolean).map(d => d.slice(0, 60)))].slice(0, 50),
  };
};

const getSettings = async () => {
  const doc = await AppSetting.findOne({ key: SETTINGS_KEY }).lean();
  return cleanSettings(doc ? doc.value : DEFAULT_SETTINGS);
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const OPEN = ['PENDING', 'IN_PROGRESS'];
const CLOSED = ['DONE', 'RESOLVED'];
const DAY = 24 * 60 * 60 * 1000;

// The official's areas. all_areas = every area (no filter).
const areaFilter = (o) => {
  if (o.all_areas !== false) return {};
  return { area: { $in: (o.areas || []).map(a => a._id || a) } };
};

const areaNames = (o) => (o.all_areas !== false ? ['All areas'] : (o.areas || []).map(a => a.name).filter(Boolean));

// Monday 00:00 in India, as a Date
const startOfWeekIST = () => {
  const IST = 5.5 * 60 * 60 * 1000;
  const now = new Date(Date.now() + IST);
  const dow = (now.getUTCDay() + 6) % 7; // Monday = 0
  const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dow);
  return new Date(monday - IST);
};

const isRepEscalated = (c) => !!(c.rep_escalation && c.rep_escalation.at);

const toListItem = (c, overdueDays, multiPhase) => {
  const open = OPEN.includes(c.status);
  const daysOpen = Math.max(0, Math.floor((Date.now() - new Date(c.created_at).getTime()) / DAY));
  return {
    _id: c._id,
    complaint_id: c.complaint_id || null,
    title: c.title,
    category: c.category,
    location: c.location || '',
    phase: c.phase || '',
    area_name: (c.area && c.area.name) || '',
    status: c.status,
    priority: c.priority,
    created_at: c.created_at,
    resolved_at: c.resolved_at || null,
    days_open: daysOpen,
    overdue: open && daysOpen >= overdueDays,
    affected: 1 + ((c.upvotes || []).length),
    is_escalated: !!c.is_escalated,
    locality: multiPhase === undefined ? null : localityOf(c, multiPhase),
    // Who raised it (populated user) and a photo for the list thumbnail
    filed_by: (c.user && typeof c.user === 'object' && c.user.name) || '',
    thumb: typeof c.before_image === 'string' && c.before_image.startsWith('http') ? c.before_image : null,
    rep_escalation: isRepEscalated(c) ? {
      department: c.rep_escalation.department,
      note: c.rep_escalation.note || '',
      at: c.rep_escalation.at,
      by_name: c.rep_escalation.official_name || '',
    } : null,
  };
};

const LIST_FIELDS = 'complaint_id title category location phase area user status priority created_at resolved_at upvotes is_escalated rep_escalation';

// ---------------------------------------------------------------------------
// Localities: the "Areas" cards of the Complaints tab are the blocks / phases
// inside the official's areas (e.g. "Block C", "SL-3"), not whole societies.
// A complaint's locality = its area + phase (complaint.phase, else the
// resident's phase) + the resident's registered block.
// Key: "<areaId>|<phase>|<block>" (phase / block may be empty).
// ---------------------------------------------------------------------------
const normBlock = (b) => String(b || '').replace(/^\s*block\s*/i, '').trim().toUpperCase();
const blockRegex = (b) => new RegExp(`^\\s*(block\\s*)?${escapeRegex(b)}\\s*$`, 'i');

const localityName = (phase, block, areaName, multiPhase) => {
  if (block) return multiPhase && phase ? `${phase} · Block ${block}` : `Block ${block}`;
  return phase || areaName || 'Other';
};

// The official's areas with their phases (all active areas for an all-areas official)
const officialAreas = async (o) => {
  const Area = mongoose.model('Area');
  const q = o.all_areas === false ? { _id: { $in: (o.areas || []).map(a => a._id || a) } } : { is_active: { $ne: false } };
  return Area.find(q).select('name phases').lean();
};

// More than one phase in play: block names need the phase in front ("SL-2 · Block C")
const isMultiPhase = (areas) => areas.reduce((n, a) => n + Math.max(1, (a.phases || []).length), 0) > 1;

const localityOf = (c, multiPhase) => {
  const u = c.user && typeof c.user === 'object' ? c.user : {};
  const areaId = String((c.area && c.area._id) || c.area || '');
  const phase = String(c.phase || u.phase || '').trim();
  const block = normBlock(u.block);
  return {
    key: `${areaId}|${phase}|${block}`,
    name: localityName(phase, block, c.area && c.area.name, multiPhase),
  };
};

// Mongo filter for one locality key; null when it is not one of the official's areas
const placeQuery = async (o, key) => {
  if (!key) return {};
  const [areaId, phase = '', block = ''] = String(key).split('|');
  if (!/^[a-f0-9]{24}$/i.test(areaId)) return null;
  if (o.all_areas === false && !(o.areas || []).some(a => String(a._id || a) === areaId)) return null;
  const area = new mongoose.Types.ObjectId(areaId);
  if (!phase && !block) return { area };
  const userQ = { area };
  if (block) userQ.block = blockRegex(block);
  if (phase) userQ.phase = phase;
  const users = await runUnscoped(() => User.find(userQ).distinct('_id'));
  if (block) {
    // Block comes from the resident; the complaint's own phase wins when set
    return phase
      ? { area, user: { $in: users }, phase: { $in: [phase, '', null] } }
      : { area, user: { $in: users } };
  }
  return { area, $or: [{ phase }, { phase: { $in: ['', null] }, user: { $in: users } }] };
};

// Status-tab query on top of a base filter
const tabQuery = (base, filter, overdueDays) => {
  const q = { ...base };
  if (filter === 'open') q.status = { $in: OPEN };
  else if (filter === 'overdue') { q.status = { $in: OPEN }; q.created_at = { $lt: new Date(Date.now() - overdueDays * DAY) }; }
  else if (filter === 'escalated') { q.status = { $in: OPEN }; q.$or = [{ is_escalated: true }, { 'rep_escalation.at': { $ne: null } }]; }
  else if (filter === 'resolved') q.status = { $in: CLOSED };
  return q;
};

// ctx: the request (or { repRole, repStaff }) to say who is signed in
const officialProfile = async (o, ctx = {}) => {
  const role = ctx.repRole || 'owner';
  const [byPhone, residents] = await Promise.all([
    userPhotosFor([o]).catch(() => ({})),
    User.countDocuments({ ...areaFilter(o), role: { $in: ['Resident', 'Member'] } }).catch(() => 0),
  ]);
  return {
    _id: o._id,
    name: o.name,
    designation: o.designation || '',
    ward: o.ward || '',
    bio: o.bio || '',
    photo: officialPhoto(o, byPhone),
    // false when the photo shown comes from their resident account, not set on this profile
    has_own_photo: !!o.photo,
    cover_photo: o.cover_photo || '',
    verified: !!o.verified,
    areas: areaNames(o),
    followers_count: (o.followers || []).length,
    organisation: o.organisation || '',
    rwas: o.rwas || [],
    office_hours: o.office_hours || '',
    residents,
    // Office team; numbers only for the official themself
    office_team: (o.office_team || []).map(m => ({
      _id: m._id,
      name: m.name,
      access: m.access,
      ...(role === 'owner' ? { phone: m.phone } : {}),
    })),
    // Who is signed in: the official ('owner') or a team member
    role,
    signed_in_as: ctx.repStaff ? ctx.repStaff.name : o.name,
  };
};

const fail = (res, err, where) => {
  console.error(`Rep API error (${where}):`, err);
  if (!res.headersSent) res.status(500).json({ msg: 'Something went wrong. Please try again.' });
};

// ---------------------------------------------------------------------------
// Login (phone + OTP). Only officials with app access can sign in.
// ---------------------------------------------------------------------------
const otpStore = new Map(); // phone10 -> { otp, expiresAt, tries }
const MAX_TRIES = 5;

const findRepByPhone = (phone10) => Official.findOne({ phone: { $in: [phone10, `+91${phone10}`] }, is_demo: { $ne: true } });

// The official this number signs in for: their own number, or a member of their
// office team. Returns { official, member } (member null for the official).
const findLogin = async (phone10) => {
  if (isDemoPhone(phone10)) return { official: await getDemoOfficial(), member: null };
  const own = await findRepByPhone(phone10);
  if (own && own.is_active && own.app_access) return { official: own, member: null };
  const viaTeam = await Official.findOne({ 'office_team.phone': phone10, is_active: true, app_access: true, is_demo: { $ne: true } });
  if (viaTeam) return { official: viaTeam, member: viaTeam.office_team.find(m => m.phone === phone10) };
  return { official: own, member: null };
};

const NOT_ALLOWED = 'This number is not registered for the Public Representative app. Please contact the admin.';

router.post('/auth/send-otp', async (req, res) => {
  try {
    const phone10 = normalizePhone(req.body.phone_number);
    if (!/^[6-9]\d{9}$/.test(phone10)) return res.status(400).json({ msg: 'Please enter a valid 10-digit mobile number.' });

    const { official } = await findLogin(phone10);
    if (!official || !official.is_active || !official.app_access) return res.status(403).json({ msg: NOT_ALLOWED });

    // Store review account: fixed OTP, no SMS
    if (isDemoPhone(phone10)) return res.json({ cooldown: 0, msg: 'OTP sent to your mobile number' });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    otpStore.set(phone10, { otp, expiresAt: Date.now() + 5 * 60 * 1000, tries: 0 });

    const sent = await sendOtpSms(phone10, otp, req);
    if (!sent.ok) otpStore.delete(phone10);
    res.status(sent.status).json(sent.body);
  } catch (err) {
    fail(res, err, 'send-otp');
  }
});

router.post('/auth/verify-otp', async (req, res) => {
  try {
    const phone10 = normalizePhone(req.body.phone_number);
    const otp = String(req.body.otp || '').trim();
    if (isDemoPhone(phone10)) {
      if (otp !== DEMO_OTP) return res.status(400).json({ msg: 'Incorrect OTP. Please try again.' });
    } else {
      const stored = otpStore.get(phone10);
      if (!stored || Date.now() > stored.expiresAt) {
        otpStore.delete(phone10);
        return res.status(400).json({ msg: 'OTP has expired. Please request a new one.' });
      }
      if (stored.otp !== otp) {
        stored.tries += 1;
        if (stored.tries >= MAX_TRIES) otpStore.delete(phone10);
        return res.status(400).json({ msg: 'Incorrect OTP. Please try again.' });
      }
      otpStore.delete(phone10);
    }

    const { official, member } = await findLogin(phone10);
    if (!official || !official.is_active || !official.app_access) return res.status(403).json({ msg: NOT_ALLOWED });

    if (!member) {
      official.app_last_login_at = new Date();
      await official.save();
    }

    const claims = { official: String(official._id), ...(member ? { staff: String(member._id) } : {}) };
    const token = jwt.sign({ rep: claims }, process.env.JWT_SECRET, signOptions('Representative'));
    const full = await Official.findById(official._id).populate('areas', 'name').lean();
    const role = member ? (member.access === 'assistant' ? 'assistant' : 'office') : 'owner';
    res.json({ token, official: await officialProfile(full, { repRole: role, repStaff: member }) });
  } catch (err) {
    fail(res, err, 'verify-otp');
  }
});

// Let the app show the resend countdown without sending anything
router.get('/auth/cooldown', (req, res) => {
  const phone10 = normalizePhone(req.query.phone_number);
  res.json({ cooldown: phone10.length === 10 ? smsCooldown(phone10) : 0 });
});

// ---------------------------------------------------------------------------
// Profile and dashboard
// ---------------------------------------------------------------------------
router.get('/me', repAuth, async (req, res) => {
  try {
    res.json(await officialProfile(req.official, req));
  } catch (err) {
    fail(res, err, 'me');
  }
});

router.get('/dashboard', repAuth, async (req, res) => {
  try {
    const o = req.official;
    const settings = await getSettings();
    const scope = areaFilter(o);
    const overdueCutoff = new Date(Date.now() - settings.overdue_days * DAY);
    const openQ = { ...scope, status: { $in: OPEN } };

    const [residents, open, overdue, escalated, resolvedWeek, byType, openList, announcements] = await Promise.all([
      User.countDocuments({ ...scope, role: { $in: ['Resident', 'Member'] } }),
      Complaint.countDocuments(openQ),
      Complaint.countDocuments({ ...openQ, created_at: { $lt: overdueCutoff } }),
      Complaint.countDocuments({ ...openQ, $or: [{ is_escalated: true }, { 'rep_escalation.at': { $ne: null } }] }),
      Complaint.countDocuments({ ...scope, status: { $in: CLOSED }, resolved_at: { $gte: startOfWeekIST() } }),
      Complaint.aggregate([
        { $match: openQ },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
      // Oldest open complaints; the ranking below also weighs how many residents are affected
      Complaint.find(openQ).select(LIST_FIELDS).populate('area', 'name').sort({ created_at: 1 }).limit(300).lean(),
      OfficialPost.aggregate([
        { $match: { official: o._id, kind: { $in: ['notice', 'event'] } } },
        { $sort: { createdAt: -1 } },
        { $limit: 3 },
        { $project: { text: 1, kind: 1, image_url: 1, createdAt: 1, seen: { $size: { $ifNull: ['$seen_by', []] } } } },
      ]),
    ]);

    // "Needs your attention": open the longest, or affecting the most residents.
    // Each extra affected resident counts like two more days open.
    const attention = openList
      .map(c => toListItem(c, settings.overdue_days))
      .sort((a, b) => (b.days_open + 2 * (b.affected - 1)) - (a.days_open + 2 * (a.affected - 1)))
      .slice(0, 5);

    res.json({
      profile: await officialProfile(o, req),
      stats: {
        followers: (o.followers || []).length,
        residents,
        open,
        overdue,
        escalated,
        resolved_this_week: resolvedWeek,
      },
      overdue_days: settings.overdue_days,
      attention,
      by_type: byType.map(t => ({ category: t._id || 'Other', count: t.count })),
      announcements: announcements.map(a => ({
        _id: a._id,
        kind: a.kind,
        text: a.text,
        image_url: a.image_url || '',
        createdAt: a.createdAt,
        seen: a.seen,
        audience: (o.followers || []).length,
      })),
      updated_at: new Date(),
    });
  } catch (err) {
    fail(res, err, 'dashboard');
  }
});

// ---------------------------------------------------------------------------
// Complaints in the official's areas (read only, plus escalation)
// ---------------------------------------------------------------------------
const escapeRegex = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/complaints', repAuth, async (req, res) => {
  try {
    const o = req.official;
    const settings = await getSettings();
    const scope = areaFilter(o);
    const filter = String(req.query.filter || 'open');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const [inPlace, areas] = await Promise.all([placeQuery(o, req.query.area), officialAreas(o)]);
    if (!inPlace) return res.json({ items: [], total: 0, page, has_more: false, overdue_days: settings.overdue_days });
    const multiPhase = isMultiPhase(areas);

    // The place filter may carry its own $or; keep it apart from the tab's $or
    const q = tabQuery({ ...scope }, filter, settings.overdue_days);
    if (Object.keys(inPlace).length) q.$and = [...(q.$and || []), inPlace];

    if (req.query.category) q.category = String(req.query.category);
    const search = String(req.query.search || '').trim().slice(0, 60);
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      q.$and = [...(q.$and || []), { $or: [{ title: rx }, { location: rx }, { complaint_id: rx }] }];
    }

    // Default: resolved newest first, everything else oldest (longest waiting) first.
    // sort=oldest|newest overrides it.
    const newest = req.query.sort === 'newest' || (req.query.sort !== 'oldest' && filter === 'resolved');
    const sort = filter === 'resolved'
      ? (newest ? { resolved_at: -1, created_at: -1 } : { resolved_at: 1, created_at: 1 })
      : { created_at: newest ? -1 : 1 };
    const [items, total] = await Promise.all([
      Complaint.find(q).select(`${LIST_FIELDS} before_image`).populate('area', 'name').populate('user', 'name phase block')
        .sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      Complaint.countDocuments(q),
    ]);
    res.json({
      items: items.map(c => toListItem(c, settings.overdue_days, multiPhase)),
      total,
      page,
      has_more: page * limit < total,
      overdue_days: settings.overdue_days,
    });
  } catch (err) {
    fail(res, err, 'complaints');
  }
});

// Counts for the Complaints tab: each status tab (for the focused area, or all),
// and open / overdue per area for the "Areas" cards
router.get('/complaints/summary', repAuth, async (req, res) => {
  try {
    const o = req.official;
    const settings = await getSettings();
    const scope = areaFilter(o);
    const overdueCutoff = new Date(Date.now() - settings.overdue_days * DAY);
    const [inPlace, areas, openList] = await Promise.all([
      placeQuery(o, req.query.area),
      officialAreas(o),
      Complaint.find({ ...scope, status: { $in: OPEN } }).select('area phase user created_at')
        .populate('area', 'name').populate('user', 'phase block').limit(5000).lean(),
    ]);
    const multiPhase = isMultiPhase(areas);

    const tabCount = (filter) => {
      const q = tabQuery({ ...scope }, filter, settings.overdue_days);
      if (!inPlace) return 0;
      if (Object.keys(inPlace).length) q.$and = [inPlace];
      return Complaint.countDocuments(q);
    };
    const [open, overdue, escalated, resolved] = await Promise.all(['open', 'overdue', 'escalated', 'resolved'].map(tabCount));

    // Open / overdue per locality
    const counts = new Map();
    for (const c of openList) {
      const l = localityOf(c, multiPhase);
      const n = counts.get(l.key) || { _id: l.key, name: l.name, open: 0, overdue: 0 };
      n.open += 1;
      if (new Date(c.created_at) < overdueCutoff) n.overdue += 1;
      counts.set(l.key, n);
    }

    // Cards: every block / phase set up for the official's own areas (0 open
    // shows "All clear"), then any other place that has open complaints.
    // An all-areas official only gets places that have open complaints.
    // Where the admin set no blocks for a phase, the blocks residents
    // registered with are used instead.
    const residentBlocks = async (areaId, phase) => {
      const q = { area: areaId, role: { $in: ['Resident', 'Member'] }, block: { $nin: [null, ''] } };
      if (phase) q.phase = phase;
      const raw = await runUnscoped(() => User.distinct('block', q));
      return [...new Set(raw.map(normBlock).filter(Boolean))]
        .sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
    };

    const cards = [];
    if (o.all_areas === false) {
      for (const a of areas) {
        const phases = (a.phases || []).length ? a.phases : [{ name: '', blocks: [] }];
        for (const ph of phases) {
          let blocks = (ph.blocks || []).map(normBlock).filter(Boolean);
          if (!blocks.length) blocks = await residentBlocks(a._id, ph.name);
          if (!blocks.length) {
            cards.push({ _id: `${a._id}|${ph.name}|`, name: localityName(ph.name, '', a.name, multiPhase) });
          }
          for (const b of blocks) cards.push({ _id: `${a._id}|${ph.name}|${b}`, name: localityName(ph.name, b, a.name, multiPhase) });
        }
      }
    }
    const seen = new Set(cards.map(c => c._id));
    const extra = [...counts.values()].filter(c => !seen.has(c._id)).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
    const list = [...cards, ...extra].map(c => {
      const n = counts.get(c._id);
      return { _id: c._id, name: c.name, open: n ? n.open : 0, overdue: n ? n.overdue : 0 };
    });

    res.json({
      ward: o.ward || '',
      whole: { open: openList.length, overdue: openList.filter(c => new Date(c.created_at) < overdueCutoff).length },
      tabs: { open, overdue, escalated, resolved },
      areas: list,
      overdue_days: settings.overdue_days,
    });
  } catch (err) {
    fail(res, err, 'complaints-summary');
  }
});

const findOwnComplaint = (o, id) => {
  if (!/^[a-f0-9]{24}$/i.test(String(id))) return null;
  return Complaint.findOne({ _id: id, ...areaFilter(o) });
};

router.get('/complaints/:id', repAuth, async (req, res) => {
  try {
    const settings = await getSettings();
    const q = findOwnComplaint(req.official, req.params.id);
    const c = q && await q.select('-after_image').populate('area', 'name').populate('user', 'name')
      .populate('replies.user', 'name role designation').lean();
    if (!c) return res.status(404).json({ msg: 'Complaint not found' });

    // Old complaints may hold the photo as base64; only send real URLs
    const photo = typeof c.before_image === 'string' && c.before_image.startsWith('http') ? c.before_image : null;
    res.json({
      ...toListItem(c, settings.overdue_days),
      description: c.description || '',
      address: c.address || '',
      voice_note: c.voice_note || null,
      voice_duration: c.voice_duration || null,
      photo,
      resolved_by_name: c.resolved_by_name || '',
      // The staff uploaded an after-work photo when closing it (the photo itself is not sent)
      has_after_photo: !!(await Complaint.exists({ _id: c._id, after_image: { $nin: [null, ''] } })),
      replies: (c.replies || []).map(r => ({
        _id: r._id,
        role: r.role,
        name: r.author_name || (r.user && r.user.name) || r.role,
        // Sent from this app (by the official or their team)
        mine: r.role === 'Official' && String(r.official) === String(req.official._id),
        text: r.text || '',
        image: typeof r.image === 'string' && r.image.startsWith('http') ? r.image : null,
        video: r.video || null,
        voice: r.voice || null,
        created_at: r.created_at,
      })),
    });
  } catch (err) {
    fail(res, err, 'complaint-details');
  }
});

router.post('/complaints/:id/escalate', repAuth, canAct, async (req, res) => {
  try {
    const settings = await getSettings();
    const department = String(req.body.department || '').trim();
    if (!settings.departments.includes(department)) {
      return res.status(400).json({ msg: 'Please choose a department from the list.' });
    }
    const note = String(req.body.note || '').trim().slice(0, 500);

    const q = findOwnComplaint(req.official, req.params.id);
    const c = q && await q;
    if (!c) return res.status(404).json({ msg: 'Complaint not found' });
    if (!OPEN.includes(c.status)) return res.status(400).json({ msg: 'This complaint is already resolved.' });

    c.rep_escalation = {
      official: req.official._id,
      official_name: req.official.name,
      department,
      note,
      at: new Date(),
    };
    // Rep requests have no area context; keep the complaint in its own area
    await runUnscoped(() => c.save());

    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('complaint_changed', { action: 'rep_escalate', data: { _id: c._id } });

    const fresh = await Complaint.findById(c._id).select(LIST_FIELDS).populate('area', 'name').lean();
    res.json(toListItem(fresh, settings.overdue_days));
  } catch (err) {
    fail(res, err, 'escalate');
  }
});

// Message the resident: added to the complaint thread as
// "<Official name> · <designation>". The resident gets a notification.
router.post('/complaints/:id/message', repAuth, canAct, async (req, res) => {
  try {
    const o = req.official;
    const text = String(req.body.text || '').trim().slice(0, 1000);
    if (!text) return res.status(400).json({ msg: 'Please write a message.' });

    const q = findOwnComplaint(o, req.params.id);
    const c = q && await q;
    if (!c) return res.status(404).json({ msg: 'Complaint not found' });

    const authorName = [o.name, o.designation].filter(Boolean).join(' · ');
    c.replies.push({ role: 'Official', official: o._id, author_name: authorName, text, created_at: new Date() });
    await runUnscoped(() => c.save());

    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('complaint_changed', { action: 'reply', data: { _id: c._id } });

    const saved = c.replies[c.replies.length - 1];
    res.json({
      _id: saved._id, role: 'Official', name: authorName, text, mine: true,
      image: null, video: null, voice: null, created_at: saved.created_at,
    });

    // Tell the resident who raised it (never the message itself on the lock screen)
    runUnscoped(async () => {
      try {
        const owner = await User.findById(c.user).select('expoPushToken').lean();
        if (owner && owner.expoPushToken) {
          const ref = c.complaint_id ? ` #${c.complaint_id}` : '';
          await sendPushNotifications([owner.expoPushToken], 'Reply on your complaint',
            `${authorName} replied on your complaint${ref}. Tap to view it.`,
            { type: 'complaint', id: String(c._id) });
        }
      } catch (e) {
        console.error('Rep message push failed:', e.message);
      }
    });
  } catch (err) {
    fail(res, err, 'complaint-message');
  }
});

router.get('/departments', repAuth, async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({ departments: settings.departments });
  } catch (err) {
    fail(res, err, 'departments');
  }
});

// ---------------------------------------------------------------------------
// My channel: updates and announcements (stored as OfficialPost, so residents
// see them on the official's page in the main app)
// ---------------------------------------------------------------------------
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });
const postUpload = (req, res, next) => {
  const store = als.getStore();
  imageUpload.single('image')(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'Photo is too large (max 15 MB).' });
    return res.status(400).json({ msg: 'Could not read the photo.' });
  });
};

// ---------------------------------------------------------------------------
// Profile photo and background (cover) picture: the official changes or
// removes their own (residents see the profile photo in the main app)
// ---------------------------------------------------------------------------
const PICTURES = {
  photo: { field: 'photo', folder: 'official_photos' },
  cover: { field: 'cover_photo', folder: 'official_covers' },
};
// Only delete pictures uploaded through these routes, never one the Super Admin linked from elsewhere
const isOwnUpload = (url, folder) => typeof url === 'string' && url.includes(`/${folder}/`);

const setPicture = async (req, which, url) => {
  const { field, folder } = PICTURES[which];
  const o = req.official;
  const old = o[field];
  await runUnscoped(() => Official.updateOne({ _id: o._id }, { $set: { [field]: url } }));
  if (isOwnUpload(old, folder) && old !== url) deleteFromS3(old).catch(() => {});
  if (which === 'photo') {
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('officials_updated');
  }
  const fresh = await runUnscoped(() => Official.findById(o._id).populate('areas', 'name').lean());
  return officialProfile(fresh, req);
};

for (const which of Object.keys(PICTURES)) {
  router.put(`/me/${which}`, repAuth, ownerOnly, postUpload, async (req, res) => {
    try {
      const file = req.file;
      if (!file) return res.status(400).json({ msg: 'Please choose a photo.' });
      if (!String(file.mimetype || '').startsWith('image/')) return res.status(400).json({ msg: 'Only photos can be used.' });
      const img = await uploadToS3(file.buffer, PICTURES[which].folder);
      res.json(await setPicture(req, which, img.secure_url));
    } catch (err) {
      fail(res, err, `update-${which}`);
    }
  });

  router.delete(`/me/${which}`, repAuth, ownerOnly, async (req, res) => {
    try {
      res.json(await setPicture(req, which, ''));
    } catch (err) {
      fail(res, err, `remove-${which}`);
    }
  });
}

// The representative reacts and votes from this app too. Their Official id
// goes into the same arrays as residents' User ids, so every count (here and
// in the main app) includes them.
const hasId = (arr, id) => (arr || []).some(x => String(x) === String(id));

const pollOut = (p, me) => {
  if (p.kind !== 'poll') return null;
  let myVote = -1;
  const options = ((p.poll && p.poll.options) || []).map((op, i) => {
    if (me && hasId(op.votes, me)) myVote = i;
    return { text: op.text, votes: (op.votes || []).length };
  });
  return { options, total: options.reduce((t, op) => t + op.votes, 0), my_vote: myVote };
};

const postOut = (p, audience, pinnedId, me) => {
  const like = ((p.reactions && p.reactions.like) || []).length;
  const love = ((p.reactions && p.reactions.love) || []).length;
  return {
    _id: p._id,
    kind: p.kind || 'update',
    text: p.text,
    image_url: p.image_url || '',
    media: p.media && p.media.url ? { url: p.media.url, type: p.media.type, duration: p.media.duration } : null,
    poll: pollOut(p, me),
    my_reactions: ['like', 'love'].filter(r => me && hasId(p.reactions && p.reactions[r], me)),
    createdAt: p.createdAt,
    likes: like + love,
    reactions: { like, love },
    seen: p.seen || 0,
    audience,
    pinned: !!pinnedId && String(pinnedId) === String(p._id),
  };
};

// Channel tabs: Updates = text posts, notices and events; Photos = posts with a photo
const TYPE_MATCH = {
  updates: { kind: { $ne: 'poll' }, $or: [{ image_url: '' }, { image_url: null }, { image_url: { $exists: false } }] },
  photos: { kind: { $ne: 'poll' }, image_url: { $nin: ['', null] } },
  polls: { kind: 'poll' },
};

const withSeen = [
  { $addFields: { seen: { $size: { $ifNull: ['$seen_by', []] } } } },
  { $project: { seen_by: 0 } },
];

router.get('/posts', repAuth, async (req, res) => {
  try {
    const o = req.official;
    const limit = 20;
    const type = String(req.query.type || 'all');
    const match = { official: o._id, ...(TYPE_MATCH[type] || {}) };
    if (req.query.before) {
      const d = new Date(req.query.before);
      if (!isNaN(d.getTime())) match.createdAt = { $lt: d };
    }
    const first = !req.query.before;
    const [posts, counts, pinned] = await Promise.all([
      OfficialPost.aggregate([
        { $match: match },
        { $sort: { createdAt: -1 } },
        { $limit: limit },
        // Vote counts only; who voted stays private
        { $addFields: { 'poll.options': { $map: { input: { $ifNull: ['$poll.options', []] }, as: 'op', in: { text: '$$op.text', votes: { $ifNull: ['$$op.votes', []] } } } } } },
        { $addFields: { seen: { $size: { $ifNull: ['$seen_by', []] } } } },
        { $project: { seen_by: 0 } },
      ]),
      first ? Promise.all([
        OfficialPost.countDocuments({ official: o._id }),
        OfficialPost.countDocuments({ official: o._id, ...TYPE_MATCH.updates }),
        OfficialPost.countDocuments({ official: o._id, ...TYPE_MATCH.photos }),
        OfficialPost.countDocuments({ official: o._id, ...TYPE_MATCH.polls }),
      ]) : null,
      first && o.pinned_post
        ? OfficialPost.aggregate([{ $match: { _id: o.pinned_post, official: o._id } }, ...withSeen])
        : [],
    ]);
    const audience = (o.followers || []).length;
    res.json({
      posts: posts.map(p => postOut(p, audience, o.pinned_post, o._id)),
      has_more: posts.length === limit,
      ...(first ? {
        counts: { all: counts[0], updates: counts[1], photos: counts[2], polls: counts[3] },
        pinned: pinned[0] ? postOut(pinned[0], audience, o.pinned_post, o._id) : null,
      } : {}),
    });
  } catch (err) {
    fail(res, err, 'posts');
  }
});

const pollOptions = (raw) => {
  let arr = raw;
  if (typeof raw === 'string') { try { arr = JSON.parse(raw); } catch { arr = []; } }
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.map(t => String(t || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 4);
};

router.post('/posts', repAuth, canAct, postUpload, async (req, res) => {
  try {
    const o = req.official;
    const text = String(req.body.text || '').trim().slice(0, 3000);
    const kind = ['update', 'notice', 'event', 'poll'].includes(req.body.kind) ? req.body.kind : 'update';
    const file = req.file;
    if (file && !String(file.mimetype || '').startsWith('image/')) return res.status(400).json({ msg: 'Only photos can be attached.' });
    const options = kind === 'poll' ? pollOptions(req.body.options) : [];
    if (kind === 'poll') {
      if (!text) return res.status(400).json({ msg: 'Please write the question.' });
      if (options.length < 2) return res.status(400).json({ msg: 'Please add at least two different answers.' });
    } else if (!text && !file) return res.status(400).json({ msg: 'Please write something or add a photo.' });

    const img = file ? await uploadToS3(file.buffer, 'official_posts') : null;
    const post = await new OfficialPost({
      official: o._id,
      text,
      kind,
      image_url: img ? img.secure_url : '',
      public_id: img ? img.public_id : '',
      ...(kind === 'poll' ? { poll: { options: options.map(t => ({ text: t, votes: [] })) } } : {}),
    }).save();

    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(o._id) });
    res.json(postOut(post.toObject(), (o.followers || []).length));

    // Tell the followers (any area). Never put the post itself on the lock screen.
    if ((o.followers || []).length) {
      runUnscoped(async () => {
        try {
          const users = await User.find({ _id: { $in: o.followers }, expoPushToken: { $exists: true, $ne: '' } }).select('expoPushToken').lean();
          const tokens = users.map(u => u.expoPushToken);
          const body = kind === 'update'
            ? `${o.name} has shared a new update. Tap to view it.`
            : kind === 'poll'
              ? `${o.name} wants to hear from you. Tap to answer.`
              : `${o.name} has posted a new ${kind === 'event' ? 'event' : 'announcement'}. Tap to view it.`;
          await sendPushNotifications(tokens, o.name, body, { type: 'official_post', officialId: String(o._id) });
        } catch (e) {
          console.error('Rep post push failed:', e.message);
        }
      });
    }
  } catch (err) {
    fail(res, err, 'create-post');
  }
});

// Like / heart a post as the representative: { type: 'like'|'love', on: true|false }
router.post('/posts/:id/react', repAuth, canAct, async (req, res) => {
  try {
    const type = String(req.body.type || '');
    if (!['like', 'love'].includes(type)) return res.status(400).json({ msg: 'Please try again.' });
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ msg: 'Post not found' });
    const on = req.body.on === true || req.body.on === 'true';
    const me = req.official._id;
    const field = `reactions.${type}`;
    const post = await OfficialPost.findOneAndUpdate(
      { _id: req.params.id, official: me },
      on ? { $addToSet: { [field]: me } } : { $pull: { [field]: me } },
      { returnDocument: 'after' },
    ).select('-seen_by').lean();
    if (!post) return res.status(404).json({ msg: 'Post not found' });
    const out = postOut(post, (req.official.followers || []).length, req.official.pinned_post, me);
    // Live counts on residents' screens (same event as the main app sends)
    const io = req.app.get('io');
    if (io && io.sockets) {
      io.sockets.emit('official_post_reacted', { officialId: String(me), postId: String(post._id), counts: out.reactions });
    }
    res.json(out);
  } catch (err) {
    fail(res, err, 'react-post');
  }
});

// Vote on your own poll: { option: index } (voting again moves the vote)
router.post('/posts/:id/vote', repAuth, canAct, async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ msg: 'Poll not found' });
    const post = await OfficialPost.findOne({ _id: req.params.id, official: req.official._id, kind: 'poll' });
    if (!post) return res.status(404).json({ msg: 'Poll not found' });
    const option = parseInt(req.body.option, 10);
    const options = (post.poll && post.poll.options) || [];
    if (!Number.isInteger(option) || option < 0 || option >= options.length) return res.status(400).json({ msg: 'Please choose an answer.' });
    const me = String(req.official._id);
    options.forEach((op, i) => {
      op.votes = (op.votes || []).filter(v => String(v) !== me);
      if (i === option) op.votes.push(req.official._id);
    });
    post.markModified('poll');
    await runUnscoped(() => post.save());
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: me });
    res.json(postOut(post.toObject(), (req.official.followers || []).length, req.official.pinned_post, req.official._id));
  } catch (err) {
    fail(res, err, 'vote-post');
  }
});

// Pin one post for residents (shown on top of the channel); unpin
router.delete('/posts/pin', repAuth, canAct, async (req, res) => {
  try {
    await runUnscoped(() => Official.updateOne({ _id: req.official._id }, { $set: { pinned_post: null } }));
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(req.official._id) });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, 'unpin-post');
  }
});

router.put('/posts/:id/pin', repAuth, canAct, async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ msg: 'Post not found' });
    const post = await OfficialPost.findOne({ _id: req.params.id, official: req.official._id }).select('_id').lean();
    if (!post) return res.status(404).json({ msg: 'Post not found' });
    await runUnscoped(() => Official.updateOne({ _id: req.official._id }, { $set: { pinned_post: post._id } }));
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(req.official._id) });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, 'pin-post');
  }
});

router.delete('/posts/:id', repAuth, canAct, async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ msg: 'Post not found' });
    const deleted = await OfficialPost.findOneAndDelete({ _id: req.params.id, official: req.official._id });
    if (!deleted) return res.status(404).json({ msg: 'Post not found' });
    if (String(req.official.pinned_post) === String(deleted._id)) {
      await runUnscoped(() => Official.updateOne({ _id: req.official._id }, { $set: { pinned_post: null } }));
    }
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(req.official._id) });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, 'delete-post');
  }
});

// ---------------------------------------------------------------------------
// Office hours and office team (the official themself)
// ---------------------------------------------------------------------------
const freshProfile = async (req) => {
  const fresh = await runUnscoped(() => Official.findById(req.official._id).populate('areas', 'name').lean());
  return officialProfile(fresh, req);
};

router.put('/me/office-hours', repAuth, ownerOnly, async (req, res) => {
  try {
    const hours = String(req.body.office_hours || '').trim().slice(0, 60);
    await runUnscoped(() => Official.updateOne({ _id: req.official._id }, { $set: { office_hours: hours } }));
    res.json(await freshProfile(req));
  } catch (err) {
    fail(res, err, 'office-hours');
  }
});

const MAX_TEAM = 10;

router.post('/me/team', repAuth, ownerOnly, async (req, res) => {
  try {
    const o = req.official;
    const name = String(req.body.name || '').trim().slice(0, 60);
    const phone = normalizePhone(req.body.phone);
    const access = req.body.access === 'assistant' ? 'assistant' : 'office';
    if (!name) return res.status(400).json({ msg: 'Please enter the name.' });
    if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ msg: 'Please enter a valid 10-digit mobile number.' });
    if ((o.office_team || []).length >= MAX_TEAM) return res.status(400).json({ msg: `You can add up to ${MAX_TEAM} people.` });
    if (normalizePhone(o.phone) === phone) return res.status(400).json({ msg: 'This is your own number.' });

    // One number signs in for one official only
    const [asOfficial, inTeam] = await Promise.all([
      findRepByPhone(phone),
      Official.findOne({ 'office_team.phone': phone, is_demo: { $ne: true } }).select('_id').lean(),
    ]);
    if (asOfficial || inTeam) return res.status(400).json({ msg: 'This number is already used in the Representative app.' });

    await runUnscoped(() => Official.updateOne({ _id: o._id }, { $push: { office_team: { name, phone, access } } }));
    res.json(await freshProfile(req));
  } catch (err) {
    fail(res, err, 'team-add');
  }
});

router.delete('/me/team/:memberId', repAuth, ownerOnly, async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.memberId)) return res.status(404).json({ msg: 'Not found' });
    // Removing someone signs them out at once (repAuth checks the team on every request)
    await runUnscoped(() => Official.updateOne({ _id: req.official._id }, { $pull: { office_team: { _id: req.params.memberId } } }));
    res.json(await freshProfile(req));
  } catch (err) {
    fail(res, err, 'team-remove');
  }
});

// ---------------------------------------------------------------------------
// Super Admin: app settings (overdue days, escalation departments)
// ---------------------------------------------------------------------------
router.get('/admin/settings', auth, async (req, res) => {
  if (!req.isSuperAdmin) return res.status(403).json({ msg: 'Only Super Admin can change this' });
  try {
    res.json(await getSettings());
  } catch (err) {
    fail(res, err, 'admin-settings');
  }
});

router.put('/admin/settings', auth, async (req, res) => {
  if (!req.isSuperAdmin) return res.status(403).json({ msg: 'Only Super Admin can change this' });
  try {
    const value = cleanSettings(req.body);
    if (!value.departments.length) return res.status(400).json({ msg: 'Add at least one department.' });
    await AppSetting.findOneAndUpdate(
      { key: SETTINGS_KEY },
      { $set: { value, updated_by: req.user._id } },
      { upsert: true }
    );
    res.json(value);
  } catch (err) {
    fail(res, err, 'admin-settings-save');
  }
});

module.exports = router;
