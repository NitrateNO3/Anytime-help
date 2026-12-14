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
//   GET  /api/rep/complaints           ?filter=open|overdue|escalated|resolved|all &category= &search= &page= &limit=
//   GET  /api/rep/complaints/:id
//   POST /api/rep/complaints/:id/escalate   { department, note }
//   GET  /api/rep/departments
//   GET  /api/rep/posts                ?before=
//   POST /api/rep/posts                multipart: text, kind (update|notice|event), image (optional)
//   DELETE /api/rep/posts/:id
//   PUT/DELETE /api/rep/me/photo       change / remove own profile photo (multipart 'image')
//   PUT/DELETE /api/rep/me/cover       change / remove the background picture (multipart 'image')
//   GET/PUT /api/rep/admin/settings    (Super Admin, normal admin token)
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const multer = require('multer');

const repAuth = require('../middleware/repAuth');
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

const toListItem = (c, overdueDays) => {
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
    rep_escalation: isRepEscalated(c) ? {
      department: c.rep_escalation.department,
      note: c.rep_escalation.note || '',
      at: c.rep_escalation.at,
      by_name: c.rep_escalation.official_name || '',
    } : null,
  };
};

const LIST_FIELDS = 'complaint_id title category location phase area status priority created_at resolved_at upvotes is_escalated rep_escalation';

const officialProfile = async (o) => {
  const byPhone = await userPhotosFor([o]).catch(() => ({}));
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

const findRepByPhone = (phone10) => Official.findOne({ phone: { $in: [phone10, `+91${phone10}`] } });

const NOT_ALLOWED = 'This number is not registered for the Public Representative app. Please contact the admin.';

router.post('/auth/send-otp', async (req, res) => {
  try {
    const phone10 = normalizePhone(req.body.phone_number);
    if (!/^[6-9]\d{9}$/.test(phone10)) return res.status(400).json({ msg: 'Please enter a valid 10-digit mobile number.' });

    const official = await findRepByPhone(phone10);
    if (!official || !official.is_active || !official.app_access) return res.status(403).json({ msg: NOT_ALLOWED });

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

    const official = await findRepByPhone(phone10);
    if (!official || !official.is_active || !official.app_access) return res.status(403).json({ msg: NOT_ALLOWED });

    official.app_last_login_at = new Date();
    await official.save();

    const token = jwt.sign({ rep: { official: String(official._id) } }, process.env.JWT_SECRET, signOptions('Representative'));
    const full = await Official.findById(official._id).populate('areas', 'name').lean();
    res.json({ token, official: await officialProfile(full) });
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
    res.json(await officialProfile(req.official));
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
      profile: await officialProfile(o),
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

    const q = { ...scope };
    if (filter === 'open') q.status = { $in: OPEN };
    else if (filter === 'overdue') { q.status = { $in: OPEN }; q.created_at = { $lt: new Date(Date.now() - settings.overdue_days * DAY) }; }
    else if (filter === 'escalated') { q.status = { $in: OPEN }; q.$or = [{ is_escalated: true }, { 'rep_escalation.at': { $ne: null } }]; }
    else if (filter === 'resolved') q.status = { $in: CLOSED };

    if (req.query.category) q.category = String(req.query.category);
    const search = String(req.query.search || '').trim().slice(0, 60);
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      q.$and = [{ $or: [{ title: rx }, { location: rx }, { complaint_id: rx }] }];
    }

    // Resolved: newest first. Everything else: oldest (longest waiting) first.
    const sort = filter === 'resolved' ? { resolved_at: -1, created_at: -1 } : { created_at: 1 };
    const [items, total] = await Promise.all([
      Complaint.find(q).select(LIST_FIELDS).populate('area', 'name').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      Complaint.countDocuments(q),
    ]);
    res.json({
      items: items.map(c => toListItem(c, settings.overdue_days)),
      total,
      page,
      has_more: page * limit < total,
      overdue_days: settings.overdue_days,
    });
  } catch (err) {
    fail(res, err, 'complaints');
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
    const c = q && await q.select('-after_image').populate('area', 'name').populate('replies.user', 'name role designation').lean();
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
      replies: (c.replies || []).map(r => ({
        _id: r._id,
        role: r.role,
        name: (r.user && r.user.name) || r.role,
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

router.post('/complaints/:id/escalate', repAuth, async (req, res) => {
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
  return officialProfile(fresh);
};

for (const which of Object.keys(PICTURES)) {
  router.put(`/me/${which}`, repAuth, postUpload, async (req, res) => {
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

  router.delete(`/me/${which}`, repAuth, async (req, res) => {
    try {
      res.json(await setPicture(req, which, ''));
    } catch (err) {
      fail(res, err, `remove-${which}`);
    }
  });
}

const postOut = (p, audience) => ({
  _id: p._id,
  kind: p.kind || 'update',
  text: p.text,
  image_url: p.image_url || '',
  media: p.media && p.media.url ? { url: p.media.url, type: p.media.type, duration: p.media.duration } : null,
  createdAt: p.createdAt,
  likes: ((p.reactions && p.reactions.like) || []).length + ((p.reactions && p.reactions.love) || []).length,
  seen: p.seen || 0,
  audience,
});

router.get('/posts', repAuth, async (req, res) => {
  try {
    const o = req.official;
    const limit = 20;
    const match = { official: o._id };
    if (req.query.before) {
      const d = new Date(req.query.before);
      if (!isNaN(d.getTime())) match.createdAt = { $lt: d };
    }
    const posts = await OfficialPost.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $limit: limit },
      { $addFields: { seen: { $size: { $ifNull: ['$seen_by', []] } } } },
      { $project: { seen_by: 0 } },
    ]);
    const audience = (o.followers || []).length;
    res.json({ posts: posts.map(p => postOut(p, audience)), has_more: posts.length === limit });
  } catch (err) {
    fail(res, err, 'posts');
  }
});

router.post('/posts', repAuth, postUpload, async (req, res) => {
  try {
    const o = req.official;
    const text = String(req.body.text || '').trim().slice(0, 3000);
    const kind = ['update', 'notice', 'event'].includes(req.body.kind) ? req.body.kind : 'update';
    const file = req.file;
    if (file && !String(file.mimetype || '').startsWith('image/')) return res.status(400).json({ msg: 'Only photos can be attached.' });
    if (!text && !file) return res.status(400).json({ msg: 'Please write something or add a photo.' });

    const img = file ? await uploadToS3(file.buffer, 'official_posts') : null;
    const post = await new OfficialPost({
      official: o._id,
      text,
      kind,
      image_url: img ? img.secure_url : '',
      public_id: img ? img.public_id : '',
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

router.delete('/posts/:id', repAuth, async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ msg: 'Post not found' });
    const deleted = await OfficialPost.findOneAndDelete({ _id: req.params.id, official: req.official._id });
    if (!deleted) return res.status(404).json({ msg: 'Post not found' });
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(req.official._id) });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, 'delete-post');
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
