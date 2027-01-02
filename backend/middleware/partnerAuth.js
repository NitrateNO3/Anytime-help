// Auth for partner (hospital / shop) staff.
//
// Access follows the phone number proven by OTP at login, which the login token
// carries as a signed `phone`. The number saved on the account is never used:
// family members share an account, and profile details can be edited.
// Team access is re-checked on every request, so removing someone works at once.
const { verifyToken } = require('../utils/verifyToken');
const PartnerMember = require('../models/PartnerMember');
const { LIVE_PARTNER, Business, fail, validId } = require('../utils/partner');

function partnerLogin(req, res, next) {
  const token = req.header('x-auth-token');
  if (!token) throw fail(401, 'Please sign in again.', 'NO_TOKEN');
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (_) {
    throw fail(401, 'Please sign in again.', 'BAD_TOKEN');
  }
  // Logins from before partner support have no phone. 403, because the app signs
  // the person out completely on a 401.
  if (!decoded.phone) throw fail(403, 'Please log out and log in again to open partner workspaces.', 'LOGIN_AGAIN');
  req.partnerPhone = String(decoded.phone);
  next();
}

// Loads req.business and req.member for routes under /:businessId
async function partnerWorkspace(req, res, next) {
  const id = req.params.businessId;
  const [business, member] = validId(id) ? await Promise.all([
    Business.findOne({ _id: id, ...LIVE_PARTNER }).lean(),
    PartnerMember.findOne({ business: id, phone: req.partnerPhone, isActive: true }),
  ]) : [];
  if (!business || !member) throw fail(403, 'You do not have access to this workspace.', 'NO_ACCESS');
  req.business = business;
  req.member = member;
  next();
}

const need = (...levels) => (req, res, next) => {
  if (!levels.includes(req.member.access)) throw fail(403, 'You do not have permission to do this. Ask your admin.', 'NO_PERMISSION');
  next();
};

// Business numbers are for the owner alone: a team member with `admin` access is refused too
function isPartnerOwner(req, res, next) {
  if (!req.member.isOwner) throw fail(403, 'Only the business owner can see this.', 'OWNER_ONLY');
  next();
}

module.exports = { partnerLogin, partnerWorkspace, canManageBookings: need('bookings', 'admin'), isPartnerAdmin: need('admin'), isPartnerOwner };
