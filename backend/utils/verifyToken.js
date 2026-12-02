const jwt = require('jsonwebtoken');

// Admin panel accounts still get a session that ends (7 days). Mobile app users
// (Resident, Member, Staff) stay signed in until they log out themselves, like
// any other app.
const EXPIRING_ROLES = ['Admin', 'SubAdmin', 'SuperAdmin'];

// Options for signing a login token. App logins get no expiry at all.
const signOptions = (role) => (EXPIRING_ROLES.includes(role) ? { expiresIn: '7d' } : {});

// Verify a login token. The signature is always checked. An expired token is
// still accepted for app users: older app logins were given 7 day tokens, and
// those users must stay signed in without being asked to log in again.
const verifyToken = (token) => {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true });
  const role = decoded && decoded.user && decoded.user.role;
  const expired = decoded && decoded.exp && decoded.exp * 1000 < Date.now();
  if (expired && EXPIRING_ROLES.includes(role)) {
    const err = new Error('jwt expired');
    err.name = 'TokenExpiredError';
    throw err;
  }
  return decoded;
};

module.exports = { verifyToken, signOptions };
