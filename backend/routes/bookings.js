// Resident side of partner hospitals / shops: appointments, discount codes and
// savings. Mounted at /api/bookings. Partner staff use routes/partner.js.
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const PartnerBooking = require('../models/PartnerBooking');
const PartnerCode = require('../models/PartnerCode');
const PartnerRecord = require('../models/PartnerRecord');
const P = require('../utils/partner');

const { fail, str, validId } = P;
const MAX_OPEN_BOOKINGS = 5;

router.use(auth, (req, res, next) => {
  if (!['Resident', 'Member'].includes(req.user.role)) throw fail(403, 'Only residents can use partner offers');
  next();
});

// A live partner that serves this resident's area
async function partnerFor(req, id) {
  const business = validId(id) && await P.Business.findOne({ _id: id, ...P.LIVE_PARTNER }).lean();
  const inArea = business && (business.isUniversal || (business.area && String(business.area) === String(req.user.area)));
  if (!inArea) throw fail(404, 'This partner is not available');
  return business;
}

const withPartner = (b) => ({
  ...P.bookingView(b),
  partner: b.business && b.business.name ? { id: String(b.business._id), name: b.business.name, branch: (b.business.partner && b.business.partner.branch) || '', phone: b.business.phone || '' } : null,
});
const PARTNER_FIELDS = 'name phone partner.branch';

// @route   GET /api/bookings/partners?type=hospital
// @desc    Partners the resident can use
router.get('/partners', async (req, res) => {
  const filter = { ...P.LIVE_PARTNER, $or: [{ isUniversal: true }, ...(req.user.area ? [{ area: req.user.area }] : [])] };
  if (['hospital', 'shop'].includes(req.query.type)) filter['partner.type'] = req.query.type;
  const list = await P.Business.find(filter).sort({ sortOrder: 1, createdAt: -1 }).lean();
  res.json(list.map(P.partnerView));
});

// @route   GET /api/bookings
router.get('/', async (req, res) => {
  const list = await PartnerBooking.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).populate('business', PARTNER_FIELDS).lean();
  res.json(list.map(withPartner));
});

// @route   POST /api/bookings
// @body    { business_id, department, slot: ISO date, note?, patient_name?, age?, gender? }
router.post('/', async (req, res) => {
  const body = req.body || {};
  const business = await partnerFor(req, body.business_id);
  const p = business.partner || {};
  const accepts = Boolean(p.acceptingBookings) || p.type === 'hospital';
  if (!accepts) throw fail(400, 'This business is not accepting bookings right now');
  const department = str(body.service || body.department, 80);
  const validServices = (p.services || []).map((s) => s.name);
  const validDepts = p.departments || [];
  if (!department || (!validServices.includes(department) && !validDepts.includes(department))) {
    throw fail(400, 'Choose a valid service');
  }
  const slot = P.parseSlot(body.slot);
  P.validateSlotForBusiness(business, slot);
  const age = body.age === undefined || body.age === null || body.age === '' ? null : Number(body.age);
  if (age !== null && !(Number.isInteger(age) && age >= 0 && age <= 120)) throw fail(400, 'Enter a valid age');
  const gender = str(body.gender, 10);
  if (gender && !['Male', 'Female', 'Other'].includes(gender)) throw fail(400, 'Choose a valid gender');

  const open = await PartnerBooking.find({ user: req.user._id, status: { $in: ['requested', 'confirmed'] }, slot: { $gt: new Date() } }).lean();
  if (open.some((b) => String(b.business) === String(business._id) && b.department === department && b.slot.getTime() === slot.getTime())) {
    throw fail(409, 'You have already booked this appointment', 'DUPLICATE');
  }
  if (open.length >= MAX_OPEN_BOOKINGS) throw fail(400, `You can have up to ${MAX_OPEN_BOOKINGS} open appointments. Cancel one to book another.`);

  const customer = await P.customerDetails(req.user, req.loginPhone);
  const booking = await PartnerBooking.create({
    booking_no: await P.nextNumber('BK'),
    business: business._id, user: req.user._id,
    patient: {
      name: str(body.patient_name, 60) || customer.name, age, gender,
      phone: customer.phone, address: customer.address, resident_code: customer.resident_code,
    },
    department, slot, note: str(body.note, 500),
  });
  P.notifyPartner(business._id, 'New booking request', `${booking.patient.name}: ${department}, ${P.formatSlot(slot)}`,
    { type: 'partner_new_booking', businessId: String(business._id), bookingId: String(booking._id) });
  res.status(201).json(withPartner({ ...booking.toObject(), business }));
});

// @route   POST /api/bookings/:id/cancel
router.post('/:id/cancel', async (req, res) => {
  const booking = validId(req.params.id) && await PartnerBooking.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id, status: { $in: ['requested', 'confirmed'] } },
    { $set: { status: 'cancelled' } }, { returnDocument: 'after' }
  ).populate('business', PARTNER_FIELDS).lean();
  if (!booking) throw fail(409, 'This appointment can no longer be cancelled');
  await P.dropCodesOfBooking(booking._id);
  if (booking.business) {
    P.notifyPartner(booking.business._id, 'Booking cancelled', `${booking.patient.name}: ${booking.department}, ${P.formatSlot(booking.slot)}`,
      { type: 'partner_booking_cancelled', businessId: String(booking.business._id), bookingId: String(booking._id) });
  }
  res.json(withPartner(booking));
});

// @route   POST /api/bookings/codes   { business_id, booking_id? }
// @desc    6-digit code to show at the partner, valid for 24 hours. Asking again returns the same code.
router.post('/codes', async (req, res) => {
  const { business_id, booking_id } = req.body || {};
  const business = await partnerFor(req, business_id);
  let booking = null;
  if (booking_id) {
    booking = validId(booking_id) && await PartnerBooking.findOne({
      _id: booking_id, user: req.user._id, business: business._id, status: 'confirmed',
    }).lean();
    if (!booking) throw fail(400, 'You can get a code once the hospital confirms your appointment');
  }
  const customer = await P.customerDetails(req.user, req.loginPhone);
  if (booking) customer.name = booking.patient.name; // may be booked for a family member
  const code = await P.issueCode({ business, user: req.user, booking, customer });
  res.status(201).json({ id: String(code._id), code: code.code, expires_at: code.expiresAt });
});

// @route   GET /api/bookings/codes/:id
// @desc    Lets the resident's code screen show "discount applied"
router.get('/codes/:id', async (req, res) => {
  const own = validId(req.params.id) && { user: req.user._id };
  const record = own && await PartnerRecord.findOne({ code_id: req.params.id, ...own }).lean();
  if (record) return res.json({ status: 'used', record: P.recordView(record) });
  const code = own && await PartnerCode.findOne({ _id: req.params.id, ...own }).lean();
  res.json({ status: code && code.status === 'active' && code.expiresAt > new Date() ? 'active' : 'expired' });
});

// @route   GET /api/bookings/savings
router.get('/savings', async (req, res) => {
  const user = req.user._id;
  const [list, [total]] = await Promise.all([
    PartnerRecord.find({ user }).sort({ createdAt: -1 }).limit(100).populate('business', PARTNER_FIELDS).lean(),
    PartnerRecord.aggregate([{ $match: { user } }, { $group: { _id: null, saved: { $sum: '$saved' } } }]),
  ]);
  res.json({ total_saved: total ? total.saved : 0, records: list.map((r) => ({ ...P.recordView(r), partner_name: (r.business && r.business.name) || '' })) });
});

router.use(P.sendError);

module.exports = router;
