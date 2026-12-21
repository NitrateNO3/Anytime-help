// Auth for the Public Representative app.
//
// Rep tokens carry { rep: { official } } instead of { user }, so they never pass
// the normal `auth` middleware (and normal app tokens never pass this one).
// A member of the official's office team signs in with their own number: their
// token also carries { rep: { staff } } (the team entry id), and they get
// req.repRole 'assistant' or 'office'; the official themself is 'owner'.
// Access is re-checked on every request: if the Super Admin turns off the
// official's app access, or hides the official, the app is signed out at once.
const { verifyToken } = require('../utils/verifyToken');
const Official = require('../models/Official');

module.exports = async function repAuth(req, res, next) {
  const token = req.header('x-auth-token');
  if (!token) return res.status(401).json({ msg: 'Please sign in again.', code: 'NO_TOKEN' });

  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (_) {
    return res.status(401).json({ msg: 'Please sign in again.', code: 'BAD_TOKEN' });
  }
  const officialId = decoded && decoded.rep && decoded.rep.official;
  if (!officialId) return res.status(401).json({ msg: 'Please sign in again.', code: 'BAD_TOKEN' });

  try {
    const official = await Official.findById(officialId).populate('areas', 'name').lean();
    if (!official || !official.is_active || !official.app_access) {
      return res.status(401).json({ msg: 'Your access to this app has been turned off. Please contact the admin.', code: 'ACCESS_OFF' });
    }
    const staffId = decoded.rep.staff;
    if (staffId) {
      const member = (official.office_team || []).find(m => String(m._id) === String(staffId));
      if (!member) {
        return res.status(401).json({ msg: 'Your access to this app has been turned off. Please contact the representative.', code: 'ACCESS_OFF' });
      }
      req.repStaff = member;
      req.repRole = member.access === 'assistant' ? 'assistant' : 'office';
    } else {
      req.repRole = 'owner';
    }
    req.official = official;
    next();
  } catch (err) {
    console.error('repAuth error:', err);
    res.status(500).json({ msg: 'Something went wrong. Please try again.' });
  }
};

// Posting, messaging residents and escalating: the official or an assistant
module.exports.canAct = (req, res, next) => {
  if (req.repRole === 'owner' || req.repRole === 'assistant') return next();
  return res.status(403).json({ msg: 'Your office access lets you view complaints only.' });
};

// Office team and office hours: only the official themself
module.exports.ownerOnly = (req, res, next) => {
  if (req.repRole === 'owner') return next();
  return res.status(403).json({ msg: 'Only the representative can change this.' });
};
