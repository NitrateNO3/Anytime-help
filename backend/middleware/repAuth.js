// Auth for the Public Representative app.
//
// Rep tokens carry { rep: { official } } instead of { user }, so they never pass
// the normal `auth` middleware (and normal app tokens never pass this one).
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
    req.official = official;
    next();
  } catch (err) {
    console.error('repAuth error:', err);
    res.status(500).json({ msg: 'Something went wrong. Please try again.' });
  }
};
