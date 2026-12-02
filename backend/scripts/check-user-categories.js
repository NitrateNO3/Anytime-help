// Read-only: why does a user see "No categories available yet"?
// Usage (on EC2): node scripts/check-user-categories.js 9811162739
require('dotenv').config();
const mongoose = require('mongoose');
const { runUnscoped } = require('../utils/areaContext');
const User = require('../models/User');
const Category = require('../models/Category');
const Area = require('../models/Area');

const digits = String(process.argv[2] || '').replace(/\D/g, '').slice(-10);
if (digits.length !== 10) { console.log('Give a 10 digit phone number'); process.exit(1); }

runUnscoped(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = await User.find({ phone_number: { $in: [`+91${digits}`, digits] } })
    .select('name role area phone_number phase block createdAt last_login_at').lean();
  if (!users.length) console.log('No user found with this number');

  for (const u of users) {
    console.log('\nUser:', { id: String(u._id), name: u.name, role: u.role, phone: u.phone_number, area: u.area ? String(u.area) : null, created: u.createdAt, lastLogin: u.last_login_at });
    if (!u.area) { console.log('  PROBLEM: user has no area -> categories list is empty'); continue; }
    const area = await Area.findById(u.area).lean();
    console.log('  Area:', area ? (area.name || area.title || String(area._id)) : 'NOT FOUND (deleted area?)');
    const count = await Category.countDocuments({ area: u.area });
    console.log('  Categories in this area:', count);
    if (!area) console.log('  PROBLEM: user points to an area that does not exist');
    else if (!count) console.log('  PROBLEM: this area has no categories yet (admin must add them)');
    else console.log('  Data looks fine -> app side issue (token / old app version / network)');
  }

  const byArea = await Category.aggregate([{ $group: { _id: '$area', n: { $sum: 1 } } }]);
  console.log('\nCategories per area:', byArea.map((a) => `${a._id}: ${a.n}`).join(', '));
  await mongoose.disconnect();
}).catch((e) => { console.error(e); process.exit(1); });
