const jwt = require('jsonwebtoken');
const { verifyToken } = require('../utils/verifyToken');
const User = require('../models/User');

module.exports = async function (req, res, next) {
  const token = req.header('x-auth-token');
  if (!token) {
    return res.status(401).json({ msg: 'No token, authorization denied' });
  }

  // The apps sign the person out on USER_GONE and BAD_TOKEN only, so nothing else
  // may use those codes.
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (err) {
    return res.status(401).json({ msg: 'Token is not valid', code: 'BAD_TOKEN' });
  }
  // A partner or representative login: valid, but not for this route
  if (!decoded.user || !decoded.user.id) {
    return res.status(401).json({ msg: 'Token is not valid', code: 'WRONG_LOGIN' });
  }

  try {
    // Validate if the user still exists in the database
    const user = await User.findById(decoded.user.id);
    if (!user) {
      return res.status(401).json({ msg: 'User no longer exists, authorization denied', code: 'USER_GONE' });
    }

    // A SuperAdmin acts as a full Admin inside whichever area it selected
    // (x-area-id header, resolved by areaContext middleware). Present it to
    // routes as role 'Admin' so every existing admin check passes; the User
    // model's pre-save hook makes sure this in-memory role is never persisted.
    if (user.role === 'SuperAdmin') {
      user.$locals.isSuperAdmin = true;
      user.role = 'Admin';
      req.isSuperAdmin = true;
    }

    req.user = user;
    req.loginPhone = decoded.phone; // number proven by OTP (missing on older logins)
    next();
  } catch (err) {
    // Database trouble is not a bad login: never answer 401 here
    console.error('auth error:', err);
    res.status(503).json({ msg: 'Something went wrong. Please try again.' });
  }
};
