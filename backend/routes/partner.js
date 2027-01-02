// Partner app: staff of a partner hospital / shop. Mounted at /api/partner.
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const PartnerMember = require('../models/PartnerMember');
const PartnerBooking = require('../models/PartnerBooking');
const PartnerCode = require('../models/PartnerCode');
const PartnerRecord = require('../models/PartnerRecord');
const { runUnscoped } = require('../utils/areaContext');
const { partnerLogin, partnerWorkspace, canManageBookings, isPartnerAdmin, isPartnerOwner } = require('../middleware/partnerAuth');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const { sendOtpSms } = require('../utils/otpSms');
const P = require('../utils/partner');
const { PERIODS, partnerAnalytics } = require('../utils/partnerAnalytics');

const { fail, str, validId } = P;
const MAX_WRONG_CODES = 5;
const LOCK_MS = 15 * 60 * 1000;
const PAGE = 30;
const PAST = ['completed', 'declined', 'cancelled'];

// Partners serve residents of every area; each query below filters by business instead
router.use((req, res, next) => runUnscoped(() => next()));
router.use(partnerLogin);

const pageOf = (req) => Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1));
// Fetches one extra row to know whether there is another page
const paged = async (query, page, view) => {
  const rows = await query.skip((page - 1) * PAGE).limit(PAGE + 1).lean();
  return { items: rows.slice(0, PAGE).map(view), page, has_more: rows.length > PAGE };
};

// @route   GET /api/partner/workspaces
// @desc    Partners this phone number works for
router.get('/workspaces', async (req, res) => {
  res.json({ workspaces: await P.workspacesFor(req.partnerPhone) });
});

// @route   PUT /api/partner/push-token   { token }   ('' on logout)
router.put('/push-token', async (req, res) => {
  const token = str(req.body && req.body.token, 200);
  // One phone = one person: take the token away from whoever used it before
  if (token) await PartnerMember.updateMany({ expoPushToken: token, phone: { $ne: req.partnerPhone } }, { $set: { expoPushToken: '' } });
  await PartnerMember.updateMany({ phone: req.partnerPhone }, { $set: { expoPushToken: token } });
  res.json({ msg: 'Saved' });
});

router.use('/:businessId', partnerWorkspace);

// @route   GET /api/partner/:businessId
// @desc    Workspace details and the numbers on Home / Customers
router.get('/:businessId', async (req, res) => {
  const business = req.business._id;
  const today = P.dayStart();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const totals = async (from) => {
    const [t] = await PartnerRecord.aggregate([
      { $match: { business, createdAt: { $gte: from } } },
      { $group: { _id: null, customers: { $sum: 1 }, billed: { $sum: '$bill' }, saved: { $sum: '$saved' } } },
    ]);
    return { customers: t ? t.customers : 0, billed: t ? t.billed : 0, saved: t ? t.saved : 0 };
  };
  const [byStatus, todayVisits, todayTotals, monthTotals] = await Promise.all([
    PartnerBooking.aggregate([{ $match: { business } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    PartnerBooking.countDocuments({ business, status: { $in: ['confirmed', 'completed'] }, slot: { $gte: today, $lt: tomorrow } }),
    totals(today),
    totals(P.monthStart()),
  ]);
  const count = (...statuses) => byStatus.reduce((sum, s) => sum + (statuses.includes(s._id) ? s.n : 0), 0);
  res.json({
    business: P.partnerView(req.business),
    me: P.memberView(req.member, { fullPhone: true }),
    stats: {
      bookings: { requested: count('requested'), confirmed: count('confirmed'), past: count(...PAST) },
      today_visits: todayVisits, today: todayTotals, month: monthTotals,
    },
  });
});

// @route   GET /api/partner/:businessId/analytics?days=7|30|90
// @desc    Sales, customers, bookings and busy times. Owner only, shown in admin-web.
router.get('/:businessId/analytics', isPartnerOwner, async (req, res) => {
  const days = Number(req.query.days || 30);
  if (!PERIODS.includes(days)) throw fail(400, 'Choose 7, 30 or 90 days');
  res.json(await partnerAnalytics(req.business._id, days));
});

/* ------------------------------ Bookings ------------------------------ */

// @route   GET /api/partner/:businessId/bookings?status=requested|confirmed|past&day=today&page=1
router.get('/:businessId/bookings', canManageBookings, async (req, res) => {
  const filter = { business: req.business._id };
  const status = str(req.query.status, 20);
  if (status) filter.status = status === 'past' ? { $in: PAST } : status;
  if (req.query.day === 'today') {
    const today = P.dayStart();
    filter.slot = { $gte: today, $lt: new Date(today.getTime() + 24 * 60 * 60 * 1000) };
    if (!status) filter.status = { $in: ['requested', 'confirmed', 'completed'] };
  }
  const upcoming = ['requested', 'confirmed'].includes(status) || req.query.day === 'today';
  const query = PartnerBooking.find(filter).sort({ slot: upcoming ? 1 : -1, _id: 1 });
  res.json(await paged(query, pageOf(req), P.bookingView));
});

router.get('/:businessId/bookings/:id', canManageBookings, async (req, res) => {
  const booking = validId(req.params.id) && await PartnerBooking.findOne({ _id: req.params.id, business: req.business._id }).lean();
  if (!booking) throw fail(404, 'Booking not found');
  res.json(P.bookingView(booking));
});

// Changes a booking only if it is still in one of the `from` states, so two
// staff (or the resident cancelling) can't overwrite each other
async function moveBooking(req, from, change, extra = {}) {
  if (!validId(req.params.id)) throw fail(404, 'Booking not found');
  const own = { _id: req.params.id, business: req.business._id };
  const booking = await PartnerBooking.findOneAndUpdate(
    { ...own, status: { $in: from }, ...extra },
    { $set: { ...change, handled_by: req.member.name } }, { returnDocument: 'after' }
  );
  if (booking) return booking;
  const current = await PartnerBooking.findOne(own).lean();
  if (!current) throw fail(404, 'Booking not found');
  if (from.includes(current.status)) throw fail(400, 'This time has already passed. Please reschedule the booking.', 'SLOT_PASSED');
  throw fail(409, `This booking is already ${current.status}.`, 'BOOKING_CHANGED');
}

const tellPatient = (req, booking, title, body) =>
  P.notifyResident(booking.user, title, body, { type: 'partner_booking', bookingId: String(booking._id) });

router.post('/:businessId/bookings/:id/confirm', canManageBookings, async (req, res) => {
  const booking = await moveBooking(req, ['requested'], { status: 'confirmed' }, { slot: { $gt: new Date() } });
  tellPatient(req, booking, 'Appointment confirmed', `${req.business.name}: ${booking.department}, ${P.formatSlot(booking.slot)}`);
  res.json(P.bookingView(booking));
});

// { reason }
router.post('/:businessId/bookings/:id/decline', canManageBookings, async (req, res) => {
  const reason = str(req.body && req.body.reason, 200);
  if (!reason) throw fail(400, 'Choose a reason');
  const booking = await moveBooking(req, ['requested', 'confirmed'], { status: 'declined', decline_reason: reason });
  await P.dropCodesOfBooking(booking._id);
  tellPatient(req, booking, 'Appointment declined', `${req.business.name}: ${reason}`);
  res.json(P.bookingView(booking));
});

// { slot: ISO date }  Also confirms the booking.
router.post('/:businessId/bookings/:id/reschedule', canManageBookings, async (req, res) => {
  const slot = P.parseSlot(req.body && req.body.slot);
  const booking = await moveBooking(req, ['requested', 'confirmed'], { status: 'confirmed', slot, rescheduled: true });
  tellPatient(req, booking, 'Appointment rescheduled', `${req.business.name}: new time ${P.formatSlot(slot)}`);
  res.json(P.bookingView(booking));
});

/* ------------------------------ Codes and discounts ------------------------------ */

// Finds a live code of this partner. Wrong codes are counted per staff member.
async function findCode(req) {
  const member = req.member;
  if (member.codeLockedUntil && member.codeLockedUntil > new Date()) {
    const min = Math.ceil((member.codeLockedUntil - Date.now()) / 60000);
    throw fail(429, `Too many wrong codes. Try again in ${min} min.`, 'CODE_LOCKED');
  }
  const code = str(req.body && req.body.code, 20).replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw fail(400, 'Enter the 6-digit code');

  const found = await PartnerCode.findOne({
    business: req.business._id, code, status: 'active', expiresAt: { $gt: new Date() },
  }).lean();
  if (found) return found;
  // Double tap, or a retry on a slow network: not a guess, so not counted
  if (await PartnerCode.exists({ business: req.business._id, code, status: 'used' })) {
    throw fail(409, 'This code has already been used.', 'CODE_USED');
  }

  const after = await PartnerMember.findOneAndUpdate({ _id: member._id }, { $inc: { wrongCodes: 1 } }, { returnDocument: 'after' });
  if (after && after.wrongCodes >= MAX_WRONG_CODES) {
    await PartnerMember.updateOne({ _id: member._id }, { $set: { wrongCodes: 0, codeLockedUntil: new Date(Date.now() + LOCK_MS) } });
  }
  throw fail(404, 'Code not found or expired. Ask the customer to refresh it.', 'CODE_INVALID');
}

const bookingOfCode = (code) => (code.booking
  ? PartnerBooking.findOne({ _id: code.booking, status: 'confirmed' }).lean()
  : null);

// @route   POST /api/partner/:businessId/verify   { code }
// @desc    Shows whose code it is. The code stays valid until the discount is applied.
router.post('/:businessId/verify', async (req, res) => {
  const code = await findCode(req);
  const booking = await bookingOfCode(code);
  res.json({
    code: code.code, expires_at: code.expiresAt, customer: code.customer,
    booking: booking ? P.bookingView(booking) : null,
    services: P.partnerView(req.business).services,
  });
});

// @route   POST /api/partner/:businessId/verify/mismatch   { code }
// @desc    The person at the counter is not the one shown: cancel the code
router.post('/:businessId/verify/mismatch', async (req, res) => {
  const code = await findCode(req);
  await PartnerCode.deleteOne({ _id: code._id, status: 'active' });
  console.warn(`Partner code mismatch reported: business ${req.business._id}, member ${req.member._id}, user ${code.user}`);
  res.json({ msg: 'Not applied. Ask the customer to contact AnytimeHelp support.' });
});

// @route   POST /api/partner/:businessId/discounts   { code, service_id, bill }
// @desc    Uses the code and records the discount. The amount is worked out here.
router.post('/:businessId/discounts', async (req, res) => {
  const { service_id, bill: rawBill } = req.body || {};
  const service = (req.business.partner.services || []).find((s) => String(s._id) === String(service_id));
  if (!service) throw fail(400, 'Choose a service');
  const bill = Math.round(Number(rawBill) * 100) / 100;
  if (!(bill > 0 && bill <= 10000000)) throw fail(400, 'Enter the bill amount');
  if (bill < (service.min_bill || 0)) throw fail(400, `This offer is for bills of ₹${service.min_bill} or more`);

  const code = await findCode(req);
  const booking = await bookingOfCode(code);

  // Only one request can turn the code from active to used
  const claimed = await PartnerCode.findOneAndUpdate(
    { _id: code._id, status: 'active', expiresAt: { $gt: new Date() } }, { $set: { status: 'used' } }
  );
  if (!claimed) throw fail(409, 'This code was just used.', 'CODE_USED');

  const saved = Math.round((bill * service.pct) / 100);
  let record;
  try {
    record = await PartnerRecord.create({
      record_no: await P.nextNumber('RD'),
      business: req.business._id, user: code.user, code_id: code._id, code: code.code, customer: code.customer,
      booking: booking ? booking._id : null, booking_no: booking ? booking.booking_no : '',
      service: service.name, bill, pct: service.pct, saved, payable: Math.round((bill - saved) * 100) / 100,
      by: req.member.name, by_phone: req.member.phone,
    });
  } catch (err) {
    // Nothing was recorded, so let the staff try the same code again
    await PartnerCode.updateOne({ _id: code._id }, { $set: { status: 'active' } });
    throw err;
  }
  // Reset only after a real discount: a correct code alone would let someone keep
  // guessing by entering their own code in between
  if (req.member.wrongCodes) {
    await PartnerMember.updateOne({ _id: req.member._id }, { $set: { wrongCodes: 0 } }).catch(() => {});
  }
  if (booking) {
    // The discount is already saved: a problem here must not look like a failure
    await PartnerBooking.updateOne({ _id: booking._id, status: 'confirmed' }, { $set: { status: 'completed', saved } })
      .catch((err) => console.error(`Booking ${booking.booking_no} not marked completed:`, err.message));
  }
  P.notifyResident(code.user, `You saved ₹${saved}`, `${service.name} at ${req.business.name}`, { type: 'partner_discount', recordId: String(record._id) });
  res.status(201).json(P.recordView(record));
});

// @route   GET /api/partner/:businessId/discounts?q=neha&page=1
// @desc    Discount records, newest first. q searches name, address and code.
router.get('/:businessId/discounts', async (req, res) => {
  const filter = { business: req.business._id };
  const q = str(req.query.q, 60);
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ 'customer.name': rx }, { 'customer.address': rx }];
    const digits = q.replace(/\s/g, '');
    if (/^\d{1,6}$/.test(digits)) filter.$or.push({ code: new RegExp(`^${digits}`) });
  }
  res.json(await paged(PartnerRecord.find(filter).sort({ createdAt: -1, _id: -1 }), pageOf(req), P.recordView));
});

router.get('/:businessId/discounts/:id', async (req, res) => {
  const record = validId(req.params.id) && await PartnerRecord.findOne({ _id: req.params.id, business: req.business._id }).lean();
  if (!record) throw fail(404, 'Record not found');
  res.json(P.recordView(record));
});

/* ------------------------------ Self-Serve Settings & Profile ------------------------------ */

// Explicit allowlist: business owners can NEVER modify rating, area, isUniversal,
// isActive, sortOrder, or partner.partner_id (controlled strictly by Super Admin).
// Partner team members (`bookings` access) can ONLY update booking settings & services;
// storefront profile & images remain strictly Owner (`admin`) only.
router.put('/:businessId/settings', canManageBookings, async (req, res) => {
  const business = await P.Business.findById(req.business._id);
  if (!business) throw fail(404, 'Business not found');
  const body = req.body || {};
  const isAdmin = req.member.access === 'admin';

  if (isAdmin) {
    // Storefront fields editable by business owner only
    if (body.category !== undefined && str(body.category, 60)) business.category = str(body.category, 60);
    if (body.offer !== undefined) business.offer = str(body.offer, 200);
    if (body.meta !== undefined) business.meta = str(body.meta, 200);
    if (body.km !== undefined) business.km = str(body.km, 80);
    if (body.whatsapp !== undefined) business.whatsapp = str(body.whatsapp, 20);

    // Banner & gallery photos (max 5 total: 1 cover + up to 4 gallery)
    if (Array.isArray(body.images)) {
      const oldImages = Array.isArray(business.images) ? business.images : [];
      const nextImages = [];
      for (const item of body.images.slice(0, 5)) {
        if (typeof item === 'string' && item.startsWith('data:image')) {
          const s3Res = await uploadToS3(item, 'businesses');
          nextImages.push(s3Res.secure_url);
        } else if (typeof item === 'string' && item.trim()) {
          nextImages.push(item.trim());
        }
      }
      business.images = nextImages;
      business.image = nextImages[0] || '';
      // Clean up removed S3 images in the background
      oldImages
        .filter((url) => url && !nextImages.includes(url))
        .forEach((url) => deleteFromS3(url).catch(() => {}));
    } else if (typeof body.image === 'string') {
      const prevCover = business.image;
      if (body.image.startsWith('data:image')) {
        const s3Res = await uploadToS3(body.image, 'businesses');
        business.image = s3Res.secure_url;
        const rest = (business.images || []).filter((u) => u !== prevCover);
        business.images = [s3Res.secure_url, ...rest].slice(0, 5);
        if (prevCover && prevCover !== s3Res.secure_url) deleteFromS3(prevCover).catch(() => {});
      } else if (body.image === '') {
        business.image = '';
        business.images = (business.images || []).filter((u) => u !== prevCover);
        if (prevCover) deleteFromS3(prevCover).catch(() => {});
      }
    }
  }

  // Partner booking config & services (editable by Owner and Partner Team Members)
  const allowedPartnerKeys = isAdmin
    ? ['acceptingBookings', 'supportsCodeVerify', 'bookingMode', 'slotDurationMin', 'workingHours', 'services', 'branch', 'hours']
    : ['acceptingBookings', 'supportsCodeVerify', 'bookingMode', 'slotDurationMin', 'workingHours', 'services'];
  const partnerPatch = {};
  for (const key of allowedPartnerKeys) {
    if (body[key] !== undefined) partnerPatch[key] = body[key];
  }
  await P.applyPartnerConfig(business, partnerPatch);

  await business.save();
  res.json({ business: P.partnerView(business) });
});

/* ------------------------------ Login Phone Change (SMS OTP) ------------------------------ */

const PHONE_OTP_TTL_MS = 5 * 60 * 1000;
const MAX_PHONE_OTP_ATTEMPTS = 5;

// @route   POST /api/partner/:businessId/phone/send-otp   { new_phone }
router.post('/:businessId/phone/send-otp', isPartnerAdmin, async (req, res) => {
  const newPhone = await P.assertUniqueBusinessPhone(req.body && req.body.new_phone, {
    excludeBusinessId: req.business._id,
    excludeMemberId: req.member._id,
  });
  const otp = String(crypto.randomInt(100000, 1000000));
  const result = await sendOtpSms(newPhone, otp, req);
  if (!result.ok) return res.status(result.status).json(result.body);

  await PartnerMember.updateOne(
    { _id: req.member._id },
    {
      $set: {
        pendingPhone: newPhone,
        pendingOtp: otp,
        pendingOtpExpires: new Date(Date.now() + PHONE_OTP_TTL_MS),
        pendingOtpAttempts: 0,
      },
    }
  );
  res.json(result.body);
});

// @route   POST /api/partner/:businessId/phone/verify-otp   { new_phone, otp }
router.post('/:businessId/phone/verify-otp', isPartnerAdmin, async (req, res) => {
  const newPhone = P.phone10(req.body && req.body.new_phone);
  const otp = str(req.body && req.body.otp, 10).replace(/\s/g, '');
  if (!/^\d{6}$/.test(otp)) throw fail(400, 'Enter the 6-digit OTP');

  const member = await PartnerMember.findById(req.member._id);
  if (!member || !member.pendingPhone || member.pendingPhone !== newPhone) {
    throw fail(400, 'Please request a new OTP for this phone number');
  }
  if (!member.pendingOtpExpires || member.pendingOtpExpires < new Date()) {
    throw fail(400, 'OTP expired. Please request a new OTP.');
  }
  if (member.pendingOtpAttempts >= MAX_PHONE_OTP_ATTEMPTS) {
    throw fail(429, 'Too many wrong attempts. Please request a new OTP.');
  }
  if (member.pendingOtp !== otp) {
    await PartnerMember.updateOne({ _id: member._id }, { $inc: { pendingOtpAttempts: 1 } });
    throw fail(400, 'Incorrect OTP. Please try again.');
  }

  // Re-verify uniqueness right before committing
  await P.assertUniqueBusinessPhone(newPhone, {
    excludeBusinessId: req.business._id,
    excludeMemberId: member._id,
  });

  await P.Business.updateOne({ _id: req.business._id }, { $set: { phone: newPhone } });
  member.phone = newPhone;
  member.pendingPhone = '';
  member.pendingOtp = '';
  member.pendingOtpExpires = null;
  member.pendingOtpAttempts = 0;
  await member.save();

  // Issue a fresh partner session token bound to the new phone number
  const workspaces = await P.workspacesFor(newPhone);
  const token = jwt.sign({ partner: true, phone: newPhone }, process.env.JWT_SECRET);
  res.json({
    msg: 'Phone number updated successfully',
    token,
    partner_workspaces: workspaces,
    user: { name: member.name, role: 'Partner', phone_number: `+91${newPhone}` },
  });
});

/* ------------------------------ Team ------------------------------ */

router.get('/:businessId/team', async (req, res) => {
  const team = await PartnerMember.find({ business: req.business._id }).sort({ createdAt: 1 }).lean();
  const fullPhone = req.member.access === 'admin';
  res.json(team.map((m) => ({ ...P.memberView(m, { fullPhone }), is_me: String(m._id) === String(req.member._id) })));
});

// { name, phone, title, access }
router.post('/:businessId/team', isPartnerAdmin, async (req, res) => {
  res.status(201).json(P.memberView(await P.addMember(req.business._id, req.body || {}), { fullPhone: true }));
});

// { name, title, access, is_active }
router.put('/:businessId/team/:memberId', isPartnerAdmin, async (req, res) => {
  const member = await P.findMember(req.business._id, req.params.memberId);
  if (member.isOwner && req.body && req.body.phone !== undefined && P.phone10(req.body.phone) !== member.phone) {
    throw fail(400, 'Change the owner login phone from Edit Business Profile with OTP verification.');
  }
  const { access, is_active } = req.body || {};
  const losesAdmin = (access !== undefined && access !== 'admin') || (is_active !== undefined && is_active !== true);
  if (member.access === 'admin' && member.isActive && losesAdmin) await P.assertOtherAdmin(member);
  res.json(P.memberView(await P.updateMember(member, req.body || {}), { fullPhone: true }));
});

router.delete('/:businessId/team/:memberId', isPartnerAdmin, async (req, res) => {
  const member = await P.findMember(req.business._id, req.params.memberId);
  if (member.isOwner) {
    throw fail(400, 'Cannot remove the business owner.');
  }
  if (member.access === 'admin' && member.isActive) await P.assertOtherAdmin(member);
  await member.deleteOne();
  res.json({ msg: 'Removed from the team' });
});

router.use(P.sendError);

module.exports = router;
