// Report content and block users (channel messages and stories).
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const CommunityMessage = require('../models/CommunityMessage');
const ContentReport = require('../models/ContentReport');
const Story = require('../models/Story');
const User = require('../models/User');
const { runUnscoped } = require('../utils/areaContext');
const { getBlockedIds } = require('../utils/blockedUsers');

const REASONS = ['spam', 'abusive', 'false_info', 'other'];
const ADMIN_ROLES = ['Admin', 'SubAdmin', 'SuperAdmin'];
const isId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);

// Same people who may delete channel messages (see canDeleteChannels in community.js)
const canReview = (user) => user.role === 'Admin'
  || (user.role === 'SubAdmin' && (user.permissions || []).some((p) => ['Community', 'Communities'].includes(p)));

// The reported / blocked content in one shape, or null
const loadTarget = async (type, id) => {
  if (!isId(id)) return null;
  if (type === 'message') {
    const m = await CommunityMessage.findOne({ _id: id, is_deleted: false }).lean();
    if (!m) return null;
    const media = (m.attachments || [])[0];
    return { author: m.sender, author_name: m.sender_name, section: m.section_id, text: m.text || '', media_url: media?.url || '', media_type: media?.type || '' };
  }
  if (type === 'story') {
    // Unscoped: an official's story is shown in several areas
    const s = await runUnscoped(async () => Story.findById(id).lean().exec());
    if (!s) return null;
    return { author: s.author, author_name: s.author_name || s.category, section: null, text: s.caption || '', media_url: s.media_url || '', media_type: s.media_type };
  }
  return null;
};

// @route POST /api/moderation/report
// @desc  Report a message or story. Body { type: 'message' | 'story', id, reason }
router.post('/report', auth, async (req, res) => {
  try {
    const { type, id, reason } = req.body || {};
    if (!REASONS.includes(reason)) return res.status(400).json({ msg: 'Please choose a reason' });
    const target = await loadTarget(type, id);
    if (!target) return res.status(404).json({ msg: 'This content is no longer available' });
    if (String(target.author) === String(req.user._id)) return res.status(400).json({ msg: 'You cannot report your own content' });

    try {
      await ContentReport.create({
        reporter: req.user._id,
        reporter_name: req.user.name || '',
        target_type: type,
        target_id: id,
        section: target.section,
        reported_user: target.author,
        reported_name: target.author_name || '',
        text: target.text,
        media_url: target.media_url,
        media_type: target.media_type,
        reason,
      });
    } catch (err) {
      // Already reported by this user: nothing more to save
      if (err.code !== 11000) throw err;
    }
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('Error saving report:', err);
    res.status(500).json({ msg: 'Could not send the report. Please try again.' });
  }
});

// @route GET /api/moderation/blocked
// @desc  People the caller blocked
router.get('/blocked', auth, async (req, res) => {
  try {
    const ids = await getBlockedIds(req.user._id);
    const users = ids.length
      ? await runUnscoped(async () => User.find({ _id: { $in: ids } }).select('name member_id role profile_pic').lean().exec())
      : [];
    res.json(users.map((u) => ({
      _id: u._id,
      // Members show by member id in channels
      name: (u.role === 'Member' && u.member_id) || u.name || 'User',
      role: u.role,
      profile_pic: u.profile_pic || '',
    })));
  } catch (err) {
    console.error('Error loading blocked users:', err);
    res.status(500).json({ msg: 'Could not load blocked users' });
  }
});

// @route POST /api/moderation/block
// @desc  Block the author of a message or story. Body { type, id }
router.post('/block', auth, async (req, res) => {
  try {
    const { type, id } = req.body || {};
    const target = await loadTarget(type, id);
    if (!target) return res.status(404).json({ msg: 'This content is no longer available' });
    if (String(target.author) === String(req.user._id)) return res.status(400).json({ msg: 'You cannot block yourself' });
    const author = await runUnscoped(async () => User.findById(target.author).select('role').lean().exec());
    if (!author) return res.status(404).json({ msg: 'This user is no longer available' });
    if (ADMIN_ROLES.includes(author.role)) {
      return res.status(400).json({ msg: 'Admin accounts cannot be blocked. You can report the content instead.' });
    }
    await User.updateOne({ _id: req.user._id }, { $addToSet: { blocked_users: author._id } });
    res.json({ ok: true, user_id: String(author._id) });
  } catch (err) {
    console.error('Error blocking user:', err);
    res.status(500).json({ msg: 'Could not block this user. Please try again.' });
  }
});

// @route DELETE /api/moderation/block/:userId
// @desc  Unblock
router.delete('/block/:userId', auth, async (req, res) => {
  try {
    if (!isId(req.params.userId)) return res.status(400).json({ msg: 'User not found' });
    await User.updateOne({ _id: req.user._id }, { $pull: { blocked_users: req.params.userId } });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error unblocking user:', err);
    res.status(500).json({ msg: 'Could not unblock this user. Please try again.' });
  }
});

// @route GET /api/moderation/reports?status=open|done
// @desc  Reports of the current area, newest first (area Admin / Sub-Admin with Channels)
router.get('/reports', auth, async (req, res) => {
  try {
    if (!canReview(req.user)) return res.status(403).json({ msg: 'Not allowed' });
    const status = req.query.status === 'done' ? { $ne: 'open' } : 'open';
    res.json(await ContentReport.find({ status }).sort({ createdAt: -1 }).limit(200).lean());
  } catch (err) {
    console.error('Error loading reports:', err);
    res.status(500).json({ msg: 'Could not load reports' });
  }
});

// @route PATCH /api/moderation/reports/:id
// @desc  Close a report. Body { status: 'removed' | 'dismissed' }. Every open
//        report of the same content is closed together.
router.patch('/reports/:id', auth, async (req, res) => {
  try {
    if (!canReview(req.user)) return res.status(403).json({ msg: 'Not allowed' });
    const { status } = req.body || {};
    if (!['removed', 'dismissed'].includes(status)) return res.status(400).json({ msg: 'Invalid status' });
    const report = isId(req.params.id) ? await ContentReport.findById(req.params.id).lean() : null;
    if (!report) return res.status(404).json({ msg: 'Report not found' });
    await ContentReport.updateMany(
      { target_type: report.target_type, target_id: report.target_id, status: 'open' },
      { $set: { status, reviewed_by: req.user._id, reviewed_at: new Date() } }
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Error updating report:', err);
    res.status(500).json({ msg: 'Could not update the report' });
  }
});

module.exports = router;
