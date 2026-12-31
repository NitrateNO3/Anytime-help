// Shared logic for partner hospitals / shops (routes/partner.js for the partner
// staff, routes/bookings.js for residents, routes/businesses.js for the Super Admin).
const crypto = require('crypto');
const mongoose = require('mongoose');
const Business = require('../models/Business');
const Counter = require('../models/Counter');
const User = require('../models/User');
const PartnerMember = require('../models/PartnerMember');
const PartnerBooking = require('../models/PartnerBooking');
const PartnerCode = require('../models/PartnerCode');
const { runUnscoped } = require('./areaContext');
const { sendPushNotifications } = require('./push');

const CODE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours from when the code was made
const ACCESS_LEVELS = ['verify', 'bookings', 'admin'];
// Review logins with a public fixed OTP: must never open a real partner
const TEST_PHONES = ['9999999999', '8888888888'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_DURATIONS = [15, 30, 45, 60];
const BOOKING_MODES = ['time_slot', 'time_window'];

// An error whose message is safe to show to the person using the app
const fail = (status, msg, code) => Object.assign(new Error(msg), { status, code, expose: true });

const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const validId = (id) => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const phone10 = (p) => str(p, 20).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
const maskPhone = (p) => {
  const d = phone10(p);
  return d.length === 10 ? `+91 ${d.slice(0, 2)}•• ••• ${d.slice(-3)}` : '';
};

// Days and months are counted in Indian time, wherever the server runs
const IST = 5.5 * 60 * 60 * 1000;
const dayStart = (date = new Date()) => {
  const d = new Date(date.getTime() + IST);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST);
};
const monthStart = (date = new Date()) => {
  const d = new Date(date.getTime() + IST);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST);
};
const formatSlot = (date) => new Date(date).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});

async function nextNumber(prefix) {
  const counter = await Counter.findByIdAndUpdate(
    `partner_${prefix}`, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: false }
  );
  return `${prefix}-${1000 + counter.seq}`;
}

/* ------------------------------ Partners ------------------------------ */

const LIVE_PARTNER = { isActive: true, 'partner.enabled': true };

// Checks a 10-digit Indian mobile number is valid, not a test number, and not
// already used by another business, partner member, or society Staff account.
async function assertUniqueBusinessPhone(rawPhone, { excludeBusinessId = null, excludeMemberId = null } = {}) {
  const phone = phone10(rawPhone);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw fail(400, 'Enter a valid 10-digit mobile number');
  }
  if (TEST_PHONES.includes(phone)) {
    throw fail(400, 'Reserved test phone numbers cannot be used for a business');
  }

  const memberFilter = { phone };
  if (excludeBusinessId) memberFilter.business = { $ne: excludeBusinessId };
  if (excludeMemberId) memberFilter._id = { $ne: excludeMemberId };
  const existingMember = await PartnerMember.findOne(memberFilter).select('business').lean();
  if (existingMember) {
    throw fail(409, 'This phone number is already registered with another business', 'PHONE_EXISTS');
  }

  const businessFilter = {
    $or: [{ phone }, { phone: `+91${phone}` }, { phone: `91${phone}` }],
  };
  if (excludeBusinessId) businessFilter._id = { $ne: excludeBusinessId };
  const existingBusiness = await Business.findOne(businessFilter).select('_id').lean();
  if (existingBusiness) {
    throw fail(409, 'This phone number is already registered with another business', 'PHONE_EXISTS');
  }

  // Prevent colliding with a society Staff account on the shared staff-app login screen
  const existingStaff = await runUnscoped(() => User.findOne({
    role: 'Staff',
    $or: [{ phone_number: phone }, { phone_number: `+91${phone}` }, { phone_number: `91${phone}` }],
  }).select('_id').lean());
  if (existingStaff) {
    throw fail(409, 'This phone number is already registered to a staff account', 'PHONE_IS_STAFF');
  }

  return phone;
}

// Checks the partner settings sent by the admin panel or business owner and applies them
async function applyPartnerConfig(business, input) {
  const p = business.partner || (business.partner = {});
  if (input.type !== undefined) {
    p.type = str(input.type, 40) || 'shop';
  }
  if (input.branch !== undefined) p.branch = str(input.branch, 120);
  if (input.hours !== undefined) p.hours = str(input.hours, 120);
  if (input.acceptingBookings !== undefined) {
    p.acceptingBookings = input.acceptingBookings === true || input.acceptingBookings === 'true';
  }
  if (input.supportsCodeVerify !== undefined) {
    p.supportsCodeVerify = input.supportsCodeVerify === true || input.supportsCodeVerify === 'true';
  }
  if (input.bookingMode !== undefined) {
    if (!BOOKING_MODES.includes(input.bookingMode)) {
      throw fail(400, 'Booking mode must be time_slot or time_window');
    }
    p.bookingMode = input.bookingMode;
  }
  if (input.slotDurationMin !== undefined) {
    const dur = Number(input.slotDurationMin);
    if (!SLOT_DURATIONS.includes(dur)) {
      throw fail(400, 'Slot duration must be 15, 30, 45, or 60 minutes');
    }
    p.slotDurationMin = dur;
  }
  if (input.workingHours !== undefined && input.workingHours && typeof input.workingHours === 'object') {
    const wh = input.workingHours;
    const current = p.workingHours || { open: '09:00', close: '21:00', closedDays: [] };
    const open = wh.open !== undefined ? str(wh.open, 5) : (current.open || '09:00');
    const close = wh.close !== undefined ? str(wh.close, 5) : (current.close || '21:00');
    if (!TIME_RE.test(open) || !TIME_RE.test(close)) {
      throw fail(400, 'Opening and closing times must be in HH:MM format');
    }
    if (open >= close) {
      throw fail(400, 'Closing time must be after opening time');
    }
    const closedDays = Array.isArray(wh.closedDays)
      ? [...new Set(wh.closedDays.map((d) => str(d, 10)).filter((d) => DAYS.includes(d)))]
      : (current.closedDays || []);
    p.workingHours = { open, close, closedDays };
  }
  if (input.departments !== undefined) {
    if (!Array.isArray(input.departments)) throw fail(400, 'Departments must be a list');
    p.departments = [...new Set(input.departments.map((d) => str(d, 80)).filter(Boolean))];
  }
  if (input.services !== undefined) {
    if (!Array.isArray(input.services)) throw fail(400, 'Services must be a list');
    p.services = input.services.map((s) => {
      const name = str(s && s.name, 80);
      const pct = s && s.pct !== undefined && s.pct !== '' ? Number(s.pct) : 0;
      const amount = Number((s && s.amount) || 0);
      const min_bill = Number((s && s.min_bill) || 0);
      const duration_min = s && s.duration_min !== undefined && s.duration_min !== '' ? Number(s.duration_min) : 30;
      if (!name) throw fail(400, 'Every service needs a name');
      if (!(pct >= 0 && pct <= 100)) throw fail(400, `${name}: discount must be between 0 and 100%`);
      if (!(amount >= 0) || !(min_bill >= 0)) throw fail(400, `${name}: amounts cannot be negative`);
      if (!(duration_min >= 5 && duration_min <= 480)) throw fail(400, `${name}: duration must be between 5 and 480 minutes`);
      return { ...(validId(s._id) ? { _id: s._id } : {}), name, pct, amount, min_bill, duration_min };
    });
  }
  if (input.enabled !== undefined) p.enabled = input.enabled === true || input.enabled === 'true';
  if (p.enabled && !p.partner_id) {
    p.partner_id = await nextNumber('AHP');
  }
}

const partnerView = (b) => {
  const p = b.partner || {};
  const wh = p.workingHours || {};
  return {
    id: String(b._id),
    name: b.name,
    category: b.category || 'Services',
    meta: b.meta || '',
    km: b.km || '',
    phone: b.phone || '',
    whatsapp: b.whatsapp || '',
    image: b.image || '',
    images: Array.isArray(b.images) ? b.images : (b.image ? [b.image] : []),
    offer: b.offer || '',
    // Read-only Super Admin fields returned for display only
    rating: b.rating || '4.5',
    area: b.area && b.area.name ? b.area.name : '',
    isUniversal: Boolean(b.isUniversal),
    isActive: b.isActive !== false,
    sortOrder: Number(b.sortOrder) || 0,
    // Partner config
    type: p.type || 'shop',
    partner_id: p.partner_id || '',
    acceptingBookings: Boolean(p.acceptingBookings),
    supportsCodeVerify: p.supportsCodeVerify !== false,
    bookingMode: p.bookingMode || 'time_slot',
    slotDurationMin: p.slotDurationMin || 30,
    workingHours: {
      open: wh.open || '09:00',
      close: wh.close || '21:00',
      closedDays: Array.isArray(wh.closedDays) ? wh.closedDays : [],
    },
    branch: p.branch || '',
    hours: p.hours || '',
    departments: p.departments || [],
    services: (p.services || []).map((s) => ({
      id: String(s._id),
      name: s.name,
      amount: s.amount || 0,
      duration_min: s.duration_min || 30,
      pct: s.pct || 0,
      min_bill: s.min_bill || 0,
    })),
  };
};

/* ------------------------------ Members ------------------------------ */

const memberView = (m, { fullPhone = false } = {}) => ({
  id: String(m._id), name: m.name, title: m.title, access: m.access, is_active: m.isActive,
  is_owner: Boolean(m.isOwner),
  phone: fullPhone ? `+91${m.phone}` : maskPhone(m.phone),
});

// Workspaces of a phone number that was proven by OTP
async function workspacesFor(phone) {
  if (!phone) return [];
  const members = await PartnerMember.find({ phone: String(phone), isActive: true })
    .populate({ path: 'business', match: LIVE_PARTNER }).lean();
  return members.filter((m) => m.business).map((m) => ({
    business: partnerView(m.business),
    me: { name: m.name, title: m.title, access: m.access },
  }));
}

async function addMember(businessId, input) {
  const name = str(input.name, 60);
  const access = input.access === undefined ? 'bookings' : input.access;
  if (!name) throw fail(400, 'Team member name is required');
  if (!ACCESS_LEVELS.includes(access)) throw fail(400, 'Choose what this person can do');
  // Enforce global uniqueness across all businesses, members, and society Staff
  const phone = await assertUniqueBusinessPhone(input.phone);
  try {
    return await PartnerMember.create({ business: businessId, phone, name, title: str(input.title, 40), access });
  } catch (err) {
    if (err.code === 11000) throw fail(409, 'This phone number is already registered with another business');
    throw err;
  }
}

async function findMember(businessId, memberId) {
  const member = validId(memberId) && await PartnerMember.findOne({ _id: memberId, business: businessId });
  if (!member) throw fail(404, 'Team member not found');
  return member;
}

async function updateMember(member, input) {
  if (input.name !== undefined) {
    if (!str(input.name, 60)) throw fail(400, 'Name is required');
    member.name = str(input.name, 60);
  }
  if (input.phone !== undefined) {
    const incoming = phone10(input.phone);
    if (incoming !== member.phone) {
      const clean = await assertUniqueBusinessPhone(input.phone, { excludeMemberId: member._id });
      member.phone = clean;
      member.pendingPhone = '';
      member.pendingOtp = '';
      member.pendingOtpExpires = null;
      member.pendingOtpAttempts = 0;
    }
  }
  if (input.title !== undefined) member.title = str(input.title, 40);
  if (input.access !== undefined) {
    if (!ACCESS_LEVELS.includes(input.access)) throw fail(400, 'Choose what this person can do');
    member.access = input.access;
  }
  if (input.is_active !== undefined) member.isActive = input.is_active === true || input.is_active === 'true';
  return member.save();
}

// A partner must not lock itself out (the Super Admin can still do it)
async function assertOtherAdmin(member) {
  const others = await PartnerMember.countDocuments({
    business: member.business, _id: { $ne: member._id }, access: 'admin', isActive: true,
  });
  if (!others) throw fail(400, 'The team needs at least one admin. Make someone else admin first.');
}

/* ------------------------------ Residents ------------------------------ */

// Permanent AnytimeHelp ID shown to partners (AH-R-1001), given on first use
async function ensureResidentCode(user) {
  if (user.resident_code) return user.resident_code;
  return runUnscoped(async () => {
    const resident_code = await nextNumber('AH-R');
    await User.updateOne({ _id: user._id, resident_code: { $exists: false } }, { $set: { resident_code } });
    return (await User.findById(user._id).select('resident_code').lean()).resident_code;
  });
}

// What partner staff see about a resident. The phone is stored masked.
async function customerDetails(user, loginPhone) {
  // Family members share the head's account but log in with their own number
  const family = (user.family_members || []).find((f) => loginPhone && phone10(f.phone_number) === loginPhone);
  const area = user.area ? await mongoose.model('Area').findById(user.area).select('name').lean() : null;
  return {
    name: (family && family.name) || user.name || 'Resident',
    resident_code: await ensureResidentCode(user),
    since: user.createdAt ? String(new Date(user.createdAt.getTime() + IST).getUTCFullYear()) : '',
    address: user.address || [user.house_no, user.block && `Block ${user.block}`, user.phase].filter(Boolean).join(', '),
    society: [area && area.name, user.property_type].filter(Boolean).join(' · '),
    phone: maskPhone(loginPhone || user.phone_number),
  };
}

// The live code of this resident for this booking (or walk-in) at this partner.
// Opening it again gives the same code with its original expiry; a new one is
// made only when there is none, or when it was made for another family member.
async function issueCode({ business, user, booking, customer }) {
  const own = { business: business._id, user: user._id, booking: booking ? booking._id : null, status: 'active' };
  const live = await PartnerCode.findOne({ ...own, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean();
  if (live && live.customer.name === customer.name && live.customer.phone === customer.phone) return live;
  await PartnerCode.deleteMany(own);
  for (let i = 0; i < 5; i++) {
    try {
      return await PartnerCode.create({
        business: business._id, user: user._id, booking: booking ? booking._id : null, customer,
        code: String(crypto.randomInt(100000, 1000000)),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      });
    } catch (err) {
      if (err.code !== 11000) throw err; // someone else holds this code: draw again
    }
  }
  throw fail(503, 'Could not create a code. Please try again.');
}

const dropCodesOfBooking = (bookingId) => PartnerCode.deleteMany({ booking: bookingId, status: 'active' });

// A deleted account must not leave open appointments or working codes behind.
// Past records stay: they are the partner's billing history.
async function closeResidentAccount(userId) {
  try {
    await PartnerCode.deleteMany({ user: userId, status: 'active' });
    await PartnerBooking.updateMany(
      { user: userId, status: { $in: ['requested', 'confirmed'] } }, { $set: { status: 'cancelled' } }
    );
  } catch (err) {
    console.error('Partner cleanup after account deletion failed:', err.message);
  }
}

/* ------------------------------ Notifications ------------------------------ */

// Never awaited by the routes: a push problem must not fail the action itself
async function notifyResident(userId, title, body, data) {
  try {
    const user = await runUnscoped(async () => await User.findById(userId).select('expoPushToken').lean());
    if (user && user.expoPushToken) await sendPushNotifications([user.expoPushToken], title, body, data, null);
  } catch (err) {
    console.error('Partner push to resident failed:', err.message);
  }
}

async function notifyPartner(businessId, title, body, data) {
  try {
    const members = await PartnerMember.find({
      business: businessId, isActive: true, access: { $in: ['bookings', 'admin'] }, expoPushToken: { $ne: '' },
    }).select('expoPushToken').lean();
    await sendPushNotifications(members.map((m) => m.expoPushToken), title, body, data, null);
  } catch (err) {
    console.error('Partner push failed:', err.message);
  }
}

/* ------------------------------ Views ------------------------------ */

const bookingView = (b) => ({
  id: String(b._id), booking_no: b.booking_no, patient: b.patient, department: b.department, slot: b.slot,
  note: b.note, status: b.status, rescheduled: b.rescheduled, decline_reason: b.decline_reason,
  saved: b.saved, requested_at: b.createdAt,
});

const recordView = (r) => ({
  id: String(r._id), record_no: r.record_no, customer: r.customer, code: r.code, service: r.service,
  bill: r.bill, pct: r.pct, saved: r.saved, payable: r.payable, by: r.by, at: r.createdAt,
  booking_no: r.booking_no || null,
});

// Slot chosen for an appointment: a real future time, at most 60 days ahead
function parseSlot(value) {
  const slot = typeof value === 'string' ? new Date(value) : new Date(NaN);
  if (Number.isNaN(slot.getTime())) throw fail(400, 'Choose a date and time');
  if (slot.getTime() <= Date.now()) throw fail(400, 'Choose a time in the future');
  if (slot.getTime() > Date.now() + 60 * 24 * 60 * 60 * 1000) throw fail(400, 'Appointments can be booked up to 60 days ahead');
  return slot;
}

// Validates a slot against the business's configured workingHours and closedDays (in IST)
function validateSlotForBusiness(business, slot) {
  const p = business && business.partner;
  if (!p || !p.workingHours) return;
  const { open = '09:00', close = '21:00', closedDays = [] } = p.workingHours;
  const ist = new Date(slot.getTime() + IST);
  const dayName = DAYS[ist.getUTCDay()];
  if (Array.isArray(closedDays) && closedDays.includes(dayName)) {
    throw fail(400, `${business.name} is closed on ${dayName}s. Please pick another day.`);
  }
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const hhmm = `${hh}:${mm}`;
  if (hhmm < open || hhmm >= close) {
    throw fail(400, `Please choose a time between ${open} and ${close}`);
  }
}

// Last handler of the partner routers
function sendError(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.expose && err.status) return res.status(err.status).json({ msg: err.message, code: err.code });
  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ msg: 'Something went wrong. Please try again.' });
}

module.exports = {
  LIVE_PARTNER, TEST_PHONES, DAYS, SLOT_DURATIONS, BOOKING_MODES, Business, fail, str, validId, phone10, dayStart, monthStart, formatSlot, nextNumber, parseSlot, validateSlotForBusiness,
  assertUniqueBusinessPhone, applyPartnerConfig, partnerView, memberView, workspacesFor, addMember, findMember, updateMember, assertOtherAdmin,
  customerDetails, issueCode, dropCodesOfBooking, closeResidentAccount, notifyResident, notifyPartner,
  bookingView, recordView, sendError,
};
