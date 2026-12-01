// Guards banner create/edit/delete routes. Banners (login, home top, home
// bottom) are universal: one set shown in every area, so only the platform
// Super Admin may change them. Area admins and sub-admins cannot.
// Reading banners stays public.
const auth = require('./auth');

module.exports = function bannerAdmin() {
  const superAdminOnly = (req, res, next) => {
    if (!req.isSuperAdmin) return res.status(403).json({ msg: 'Only the Super Admin can manage banners' });
    next();
  };
  return [auth, superAdminOnly];
};
