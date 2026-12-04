const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');
const MemberFee = require('../models/MemberFee');
const FeeReminder = require('../models/FeeReminder');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const { sendPushMessages } = require('../utils/push');

// Fee records of committee members (admin panel only).
// Admin: view + add/edit/delete. SubAdmin with member access: view only.
// All queries are limited to the request's area by the areaScope plugin.

const canView = (user) =>
  user.role === 'Admin' ||
  (user.role === 'SubAdmin' && Array.isArray(user.permissions) && user.permissions.includes('Committee Members'));

const canEdit = (user) => user.role === 'Admin';

const MODES = ['Online', 'Offline'];
const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));

const fail = (res, err, where) => {
  console.error(`[member-fees] ${where}:`, err);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
};

// Validates and normalises the editable fields. Returns { data } or { error }.
const readBody = (body) => {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Please enter a valid amount.' };
  if (!MODES.includes(body.mode)) return { error: 'Please choose Online or Offline.' };
  const paidOn = body.paid_on ? new Date(body.paid_on) : new Date();
  if (Number.isNaN(paidOn.getTime())) return { error: 'Please choose a valid payment date.' };
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  return {
    data: {
      amount: Math.round(amount * 100) / 100,
      mode: body.mode,
      method: str(body.method, 60),
      transaction_id: str(body.transaction_id, 100),
      purpose: str(body.purpose, 120),
      paid_on: paidOn,
      note: str(body.note, 500),
    },
  };
};

// Receipt sent as a data URI in `receipt`: a payment screenshot or a PDF.
const RECEIPT_MAX_MB = 5;
const RECEIPT_TYPES = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'application/pdf': 'pdf',
};

// Returns { receipt: null } when none was sent, { receipt: { dataUri, mime, type } }
// when a valid one was sent, or { error } when it cannot be accepted.
const readReceipt = (value) => {
  if (!value) return { receipt: null };
  if (typeof value !== 'string') return { error: 'Please attach an image or PDF receipt.' };
  const match = value.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,/i);
  const mime = match ? match[1].toLowerCase() : '';
  if (!RECEIPT_TYPES[mime]) return { error: 'Receipt must be a JPG, PNG, WebP image or a PDF.' };
  const base64Part = value.slice(value.indexOf(',') + 1);
  if ((base64Part.length * 3) / 4 > RECEIPT_MAX_MB * 1024 * 1024) {
    return { error: `Receipt is too large. It can be up to ${RECEIPT_MAX_MB} MB.` };
  }
  return { receipt: { dataUri: value, mime, type: RECEIPT_TYPES[mime] } };
};

const uploadReceipt = async (receipt) => {
  const result = await uploadToS3(receipt.dataUri, 'member-fee-receipts', { mimeType: receipt.mime });
  return { receipt_url: result.secure_url, receipt_type: receipt.type };
};

// @route  GET api/member-fees/summary?members=id1,id2
// @desc   Total paid per member (for the members list)
router.get('/summary', auth, async (req, res) => {
  try {
    if (!canView(req.user)) return res.status(403).json({ message: 'You do not have access to fee records.' });
    const ids = String(req.query.members || '')
      .split(',').filter(isId).slice(0, 200)
      .map((id) => new mongoose.Types.ObjectId(id));
    if (!ids.length) return res.json({});
    const rows = await MemberFee.aggregate([
      { $match: { member: { $in: ids } } },
      { $group: { _id: '$member', total: { $sum: '$amount' }, count: { $sum: 1 }, last_paid_on: { $max: '$paid_on' } } },
    ]);
    const out = {};
    rows.forEach((r) => { out[String(r._id)] = { total: r.total, count: r.count, last_paid_on: r.last_paid_on }; });
    res.json(out);
  } catch (err) { fail(res, err, 'summary'); }
});

// @route  GET api/member-fees/all?page&limit&mode&search&from&to
// @desc   Every fee record of the area (Fees tab), newest first, with totals
//         for the same filters. `search` matches the member's name, ID or phone.
router.get('/all', auth, async (req, res) => {
  try {
    if (!canView(req.user)) return res.status(403).json({ message: 'You do not have access to fee records.' });
    const { mode, search, from, to } = req.query;
    const match = {};

    if (MODES.includes(mode)) match.mode = mode;

    const dateFilter = {};
    if (from && !Number.isNaN(new Date(from).getTime())) dateFilter.$gte = new Date(from);
    if (to && !Number.isNaN(new Date(to).getTime())) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      dateFilter.$lte = end;
    }
    if (Object.keys(dateFilter).length) match.paid_on = dateFilter;

    if (search && String(search).trim()) {
      const s = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const members = await User.find({
        role: 'Member',
        $or: [
          { name: { $regex: s, $options: 'i' } },
          { member_id: { $regex: s, $options: 'i' } },
          { phone_number: { $regex: s, $options: 'i' } },
        ],
      }).select('_id').lean();
      match.member = { $in: members.map((m) => m._id) };
    }

    const pageNum = Math.max(parseInt(req.query.page || '1', 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(req.query.limit || '20', 10) || 20, 1), 50);
    const all = req.query.all === 'true';

    let listQuery = MemberFee.find(match)
      .sort({ paid_on: -1, createdAt: -1 })
      .populate('member', 'name member_id phone_number address');
    if (!all) listQuery = listQuery.skip((pageNum - 1) * limitNum).limit(limitNum);

    const [records, totals] = await Promise.all([
      listQuery.lean(),
      MemberFee.aggregate([
        { $match: match },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' },
            online: { $sum: { $cond: [{ $eq: ['$mode', 'Online'] }, '$amount', 0] } },
            offline: { $sum: { $cond: [{ $eq: ['$mode', 'Offline'] }, '$amount', 0] } },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const summary = totals[0]
      ? { total: totals[0].total, online: totals[0].online, offline: totals[0].offline, count: totals[0].count }
      : { total: 0, online: 0, offline: 0, count: 0 };

    res.json({
      records,
      summary,
      page: pageNum,
      totalPages: Math.ceil(summary.count / limitNum) || 1,
    });
  } catch (err) { fail(res, err, 'all'); }
});

// ---------- Fee reminders ----------
// The admin picks members and sends them a reminder. Every reminder is saved
// and shown on the member's Reminders page in the app (the bell icon); members
// with the app also get it as a push notification. {name} and {member_id} in
// the text are replaced for each member.

const REMINDER_TITLE_MAX = 60;
const REMINDER_MESSAGE_MAX = 500;

const fillReminder = (text, member) => String(text)
  .replace(/\{name\}/gi, member.name || 'Member')
  .replace(/\{member_id\}/gi, member.member_id || '');

// @route  GET api/member-fees/reminder-members
// @desc   Every member of the area with their last payment and whether an app
//         notification can reach them (for the reminder picker)
router.get('/reminder-members', auth, async (req, res) => {
  try {
    if (!canEdit(req.user)) return res.status(403).json({ message: 'Only the admin can send fee reminders.' });
    const members = await User.find({ role: 'Member' })
      .select('name member_id phone_number address expoPushToken fee_reminded_at')
      .sort({ name: 1 })
      .lean();
    const ids = members.map((m) => m._id);
    const paid = ids.length ? await MemberFee.aggregate([
      { $match: { member: { $in: ids } } },
      { $group: { _id: '$member', total: { $sum: '$amount' }, last_paid_on: { $max: '$paid_on' } } },
    ]) : [];
    const paidBy = new Map(paid.map((p) => [String(p._id), p]));
    res.json(members.map((m) => {
      const p = paidBy.get(String(m._id));
      return {
        _id: m._id,
        name: m.name || '',
        member_id: m.member_id || '',
        phone_number: m.phone_number || '',
        address: m.address || '',
        has_app: !!m.expoPushToken,
        last_paid_on: p ? p.last_paid_on : null,
        total_paid: p ? p.total : 0,
        reminded_at: m.fee_reminded_at || null,
      };
    }));
  } catch (err) { fail(res, err, 'reminder-members'); }
});

// @route  POST api/member-fees/remind
// @body   { members: [ids], title, message }
// @desc   Send the reminder as an app notification to the chosen members
router.post('/remind', auth, async (req, res) => {
  try {
    if (!canEdit(req.user)) return res.status(403).json({ message: 'Only the admin can send fee reminders.' });
    const ids = (Array.isArray(req.body.members) ? req.body.members : []).filter(isId).slice(0, 2000);
    if (!ids.length) return res.status(400).json({ message: 'Please choose at least one member.' });
    const title = String(req.body.title ?? '').trim().slice(0, REMINDER_TITLE_MAX) || 'Fee Reminder';
    const message = String(req.body.message ?? '').trim().slice(0, REMINDER_MESSAGE_MAX);
    if (!message) return res.status(400).json({ message: 'Please write the reminder message.' });

    const members = await User.find({ _id: { $in: ids }, role: 'Member' })
      .select('name member_id phone_number expoPushToken')
      .lean();
    if (!members.length) return res.status(404).json({ message: 'Member not found.' });

    // Saved for everyone, so it waits on the Reminders page even without a push
    await FeeReminder.insertMany(members.map((m) => ({
      member: m._id,
      title: fillReminder(title, m),
      message: fillReminder(message, m),
      sent_by: req.user._id,
      sent_by_name: req.user.name || '',
    })));
    await User.updateMany({ _id: { $in: members.map((m) => m._id) } }, { $set: { fee_reminded_at: new Date() } });

    const withApp = members.filter((m) => m.expoPushToken);
    const withoutApp = members.filter((m) => !m.expoPushToken);

    let sent = 0;
    try {
      sent = await sendPushMessages(withApp.map((m) => ({
        to: m.expoPushToken,
        title: fillReminder(title, m),
        body: fillReminder(message, m),
        data: { type: 'fee_reminder' },
      })));
    } catch (pushErr) {
      // The reminders are saved; only the phone notification failed
      console.error('[member-fees] remind push:', pushErr);
    }

    res.json({
      saved: members.length,
      sent,
      total: members.length,
      no_app: withoutApp.map((m) => ({
        _id: m._id,
        name: m.name || '',
        member_id: m.member_id || '',
        phone_number: m.phone_number || '',
      })),
    });
  } catch (err) { fail(res, err, 'remind'); }
});

// ---------- Member app: my reminders (bell icon) ----------

const isMember = (user) => user.role === 'Member';

// @route  GET api/member-fees/my-reminders
// @desc   The signed-in member's fee reminders, newest first
router.get('/my-reminders', auth, async (req, res) => {
  try {
    if (!isMember(req.user)) return res.json({ reminders: [], unread: 0 });
    const reminders = await FeeReminder.find({ member: req.user._id })
      .select('title message read_at createdAt sent_by_name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ reminders, unread: reminders.filter((r) => !r.read_at).length });
  } catch (err) { fail(res, err, 'my-reminders'); }
});

// @route  GET api/member-fees/my-reminders/unread-count
router.get('/my-reminders/unread-count', auth, async (req, res) => {
  try {
    if (!isMember(req.user)) return res.json({ unread: 0 });
    const unread = await FeeReminder.countDocuments({ member: req.user._id, read_at: null });
    res.json({ unread });
  } catch (err) { fail(res, err, 'my-reminders-count'); }
});

// @route  POST api/member-fees/my-reminders/read
// @desc   Mark all of the member's reminders as read (Reminders page opened)
router.post('/my-reminders/read', auth, async (req, res) => {
  try {
    if (!isMember(req.user)) return res.json({ ok: true });
    await FeeReminder.updateMany({ member: req.user._id, read_at: null }, { $set: { read_at: new Date() } });
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'my-reminders-read'); }
});

// @route  GET api/member-fees?member=<id>&mode=Online|Offline
// @desc   All fee records of one member, with totals
router.get('/', auth, async (req, res) => {
  try {
    if (!canView(req.user)) return res.status(403).json({ message: 'You do not have access to fee records.' });
    const { member, mode } = req.query;
    if (!isId(member)) return res.status(400).json({ message: 'Member not found.' });

    const all = await MemberFee.find({ member }).sort({ paid_on: -1, createdAt: -1 }).lean();
    const summary = { total: 0, online: 0, offline: 0, count: all.length };
    all.forEach((r) => {
      summary.total += r.amount;
      if (r.mode === 'Online') summary.online += r.amount; else summary.offline += r.amount;
    });
    const records = MODES.includes(mode) ? all.filter((r) => r.mode === mode) : all;
    res.json({ records, summary });
  } catch (err) { fail(res, err, 'list'); }
});

// @route  POST api/member-fees
router.post('/', auth, async (req, res) => {
  try {
    if (!canEdit(req.user)) return res.status(403).json({ message: 'Only the admin can add fee records.' });
    if (!isId(req.body.member)) return res.status(400).json({ message: 'Member not found.' });
    const member = await User.findOne({ _id: req.body.member, role: 'Member' }).select('_id').lean();
    if (!member) return res.status(404).json({ message: 'Member not found.' });

    const { data, error } = readBody(req.body);
    if (error) return res.status(400).json({ message: error });
    const { receipt, error: receiptError } = readReceipt(req.body.receipt);
    if (receiptError) return res.status(400).json({ message: receiptError });

    const receiptFields = receipt ? await uploadReceipt(receipt) : {};
    const record = await MemberFee.create({
      ...data,
      ...receiptFields,
      member: member._id,
      recorded_by: req.user._id,
      recorded_by_name: req.user.name || '',
    });
    res.status(201).json(record);
  } catch (err) { fail(res, err, 'create'); }
});

// @route  PUT api/member-fees/:id
router.put('/:id', auth, async (req, res) => {
  try {
    if (!canEdit(req.user)) return res.status(403).json({ message: 'Only the admin can edit fee records.' });
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Record not found.' });
    const { data, error } = readBody(req.body);
    if (error) return res.status(400).json({ message: error });
    const { receipt, error: receiptError } = readReceipt(req.body.receipt);
    if (receiptError) return res.status(400).json({ message: receiptError });

    const existing = await MemberFee.findOne({ _id: req.params.id }).select('receipt_url').lean();
    if (!existing) return res.status(404).json({ message: 'Record not found.' });

    // New file replaces the old one; remove_receipt clears it.
    if (receipt) Object.assign(data, await uploadReceipt(receipt));
    else if (req.body.remove_receipt === true) Object.assign(data, { receipt_url: '', receipt_type: '' });

    const record = await MemberFee.findOneAndUpdate({ _id: req.params.id }, { $set: data }, { new: true });
    if (!record) return res.status(404).json({ message: 'Record not found.' });

    if (existing.receipt_url && existing.receipt_url !== record.receipt_url) {
      deleteFromS3(existing.receipt_url).catch(() => {});
    }
    res.json(record);
  } catch (err) { fail(res, err, 'update'); }
});

// @route  DELETE api/member-fees/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!canEdit(req.user)) return res.status(403).json({ message: 'Only the admin can delete fee records.' });
    if (!isId(req.params.id)) return res.status(404).json({ message: 'Record not found.' });
    const record = await MemberFee.findOneAndDelete({ _id: req.params.id });
    if (!record) return res.status(404).json({ message: 'Record not found.' });
    if (record.receipt_url) deleteFromS3(record.receipt_url).catch(() => {});
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'delete'); }
});

module.exports = router;
