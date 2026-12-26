const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');
const Complaint = require('../models/Complaint');
const FeeReminder = require('../models/FeeReminder');

// Updates page (bell icon in the app) for Members, Residents and Staff:
// replies other people left on complaints, newest first. Members also see
// the fee reminders the area admin sent them. Opening the page marks
// everything as seen.
//   Member / Resident: replies on the complaints they raised
//   Staff: replies on complaints assigned to them or in their categories
//          and phases
// All queries are limited to the request's area by the areaScope plugin.

// Before someone first opens the page, only replies from the last week
// count as new, so old replies do not light up the bell
const FIRST_SEEN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// Staff can see many complaints: only recent replies are listed for them
const STAFF_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 100;

const ROLES = ['Member', 'Resident', 'Staff'];
const canUse = (user) => user && ROLES.includes(user.role);
const isMember = (user) => user && user.role === 'Member';

const fail = (res, err, where) => {
  console.error(`[updates] ${where}:`, err);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
};

const seenCutoff = (user) =>
  user.updates_seen_at ? new Date(user.updates_seen_at) : new Date(Date.now() - FIRST_SEEN_WINDOW_MS);

// Same reach as the reply push notification for staff: category and phase
const staffScope = (user) => {
  let cats = Array.isArray(user.assigned_categories) && user.assigned_categories.length
    ? user.assigned_categories
    : String(user.assigned_category || '').split(',');
  cats = cats.map((c) => String(c).trim()).filter(Boolean);

  const phases = [user.phase, ...(user.assigned_locations || []).map((l) => l && l.phase)]
    .map((p) => String(p || '').trim())
    .filter(Boolean);

  const scope = {};
  if (cats.length && !cats.includes('All')) scope.category = { $in: cats };
  if (phases.length && !phases.includes('Universal') && !phases.includes('All')) scope.phase = { $in: phases };
  return { $or: [{ assigned_staff: user._id }, scope] };
};

// Complaints whose replies this person should hear about
const complaintQuery = (user) => {
  if (user.role === 'Staff') {
    return { ...staffScope(user), 'replies.created_at': { $gt: new Date(Date.now() - STAFF_WINDOW_MS) } };
  }
  return { user: user._id, 'replies.0': { $exists: true } };
};

const isSelf = (reply, me) => {
  const id = reply.user && typeof reply.user === 'object' ? reply.user._id : reply.user;
  return String(id) === me;
};

// Who the reply is from, as the person should see it
const senderLabel = (reply, category, viewerRole) => {
  const u = reply.user && typeof reply.user === 'object' ? reply.user : null;
  if (reply.role === 'Official') return reply.author_name || 'Public Representative';
  if (viewerRole !== 'Staff' && (reply.role === 'Staff' || reply.role === 'Admin')) {
    return category ? `${category} department` : 'Support team';
  }
  const name = (u && u.name) || reply.role || 'Someone';
  return u && u.designation ? `${name} (${u.designation})` : name;
};

const replyPreview = (reply) => {
  const text = String(reply.text || '').trim();
  if (text) return text.length > 140 ? `${text.slice(0, 140)}...` : text;
  if (reply.voice) return 'Sent a voice note';
  if (reply.image) return 'Sent a photo';
  return 'Sent a reply';
};

const countNewReplies = async (user, seenAt) => {
  // Staff only get recent replies listed, so only those can count as new
  const cutoff = user.role === 'Staff'
    ? new Date(Math.max(seenAt.getTime(), Date.now() - STAFF_WINDOW_MS))
    : seenAt;
  const query = { ...complaintQuery(user), 'replies.created_at': { $gt: cutoff } };
  const complaints = await Complaint.find(query).select('replies.user replies.created_at').lean();
  const me = String(user._id);
  let n = 0;
  complaints.forEach((c) => {
    (c.replies || []).forEach((r) => {
      if (!isSelf(r, me) && r.created_at && new Date(r.created_at) > cutoff) n += 1;
    });
  });
  return n;
};

// @route  GET api/updates
// @desc   The signed-in user's updates (complaint replies, plus fee reminders for members)
router.get('/', auth, async (req, res) => {
  try {
    if (!canUse(req.user)) return res.json({ updates: [], unread: 0 });
    const me = String(req.user._id);
    const cutoff = seenCutoff(req.user);
    const ownComplaints = req.user.role !== 'Staff';

    const [reminders, complaints] = await Promise.all([
      isMember(req.user)
        ? FeeReminder.find({ member: req.user._id })
          .select('title message read_at createdAt')
          .sort({ createdAt: -1 })
          .limit(MAX_ITEMS)
          .lean()
        : [],
      Complaint.find(complaintQuery(req.user))
        .select('complaint_id title category replies')
        .populate('replies.user', 'name designation')
        .lean(),
    ]);

    const updates = reminders.map((r) => ({
      _id: `reminder_${r._id}`,
      kind: 'reminder',
      title: r.title,
      message: r.message,
      at: r.createdAt,
      unread: !r.read_at,
    }));

    complaints.forEach((c) => {
      const ref = c.complaint_id ? `#${c.complaint_id}` : '';
      const title = ownComplaints ? `Reply on your complaint ${ref}` : `New reply on complaint ${ref}`;
      (c.replies || []).forEach((r) => {
        if (isSelf(r, me) || !r.created_at) return;
        updates.push({
          _id: `reply_${r._id}`,
          kind: 'complaint_reply',
          title: title.trim(),
          message: replyPreview(r),
          from: senderLabel(r, c.category, req.user.role),
          complaintId: String(c._id),
          complaintTitle: c.title || '',
          at: r.created_at,
          unread: new Date(r.created_at) > cutoff,
        });
      });
    });

    updates.sort((a, b) => new Date(b.at) - new Date(a.at));
    const list = updates.slice(0, MAX_ITEMS);
    res.json({ updates: list, unread: list.filter((u) => u.unread).length });
  } catch (err) { fail(res, err, 'list'); }
});

// @route  GET api/updates/unread-count
router.get('/unread-count', auth, async (req, res) => {
  try {
    if (!canUse(req.user)) return res.json({ unread: 0 });
    const [reminders, replies] = await Promise.all([
      isMember(req.user) ? FeeReminder.countDocuments({ member: req.user._id, read_at: null }) : 0,
      countNewReplies(req.user, seenCutoff(req.user)),
    ]);
    res.json({ unread: reminders + replies });
  } catch (err) { fail(res, err, 'unread-count'); }
});

// @route  POST api/updates/read
// @desc   Mark all updates as seen (Updates page opened)
router.post('/read', auth, async (req, res) => {
  try {
    if (!canUse(req.user)) return res.json({ ok: true });
    const now = new Date();
    await Promise.all([
      isMember(req.user)
        ? FeeReminder.updateMany({ member: req.user._id, read_at: null }, { $set: { read_at: now } })
        : null,
      User.updateOne({ _id: req.user._id }, { $set: { updates_seen_at: now } }),
    ]);
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'read'); }
});

module.exports = router;
