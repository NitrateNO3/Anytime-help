const User = require('../models/User');

// Ids of the people this user blocked. The field is select: false on the User
// model, so it never leaks through the other user routes.
const getBlockedIds = async (userId) => {
  const me = await User.findById(userId).select('blocked_users').lean();
  return (me && me.blocked_users) || [];
};

module.exports = { getBlockedIds };
