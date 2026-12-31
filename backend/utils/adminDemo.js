// Dummy login for the admin panel, so testing does not use up OTP SMS.
//
// One number (7777777777, the same one utils/repDemo.js uses for Representative)
// signs in with a fixed OTP. It opens only a demo Admin / demo Sub-Admin of an
// own area with made-up data:
//   - every admin request is scoped to the account's area, so real residents'
//     data is not reachable and pushes reach nobody
//   - the demo area is inactive, so nobody can register in it
//   - Super Admin has no dummy login on purpose: it sees every real area
//
// The OTP is never in the code. Set ADMIN_DEMO_OTP (6 digits) in backend/.env and
// restart; remove it to switch the login off. Do not reuse the public app review OTP.
// Accounts and sample data are created on first login. Changes made while testing stay.
const Area = require('../models/Area');
const Category = require('../models/Category');
const Complaint = require('../models/Complaint');
const Department = require('../models/Department');
const User = require('../models/User');
const { runUnscoped } = require('./areaContext');

const DEMO_PHONE = '7777777777';
const AREA_NAME = 'Demo Area (Admin Panel Testing)';
const PHASE = 'Demo Sector';
const DAY = 24 * 60 * 60 * 1000;

// Portal picked on the login page -> demo account. The accounts have no phone
// number, so they are found by email and never match a real login.
const ADMIN = { role: 'Admin', email: 'demo-admin@anytimehelp.invalid', name: 'Demo Admin' };
const ACCOUNTS = {
  AreaAdmin: ADMIN,
  Admin: ADMIN, // older admin panel builds
  SubAdmin: {
    role: 'SubAdmin', email: 'demo-subadmin@anytimehelp.invalid', name: 'Demo Sub-Admin',
    permissions: ['Overview', 'Residents', 'Staff Team', 'Categories', 'Committee Members', 'Chat Groups', 'Community', 'Announcements', 'Area Story', 'Directory'],
  },
};

const RESIDENTS = [
  { name: 'Demo Resident One', block: 'A', house_no: '101' },
  { name: 'Demo Resident Two', block: 'B', house_no: '207' },
  { name: 'Demo Resident Three', block: 'C', house_no: '305' },
];
const CATEGORIES = ['Electrical', 'Plumbing', 'Sanitation'];

// by: position in RESIDENTS
const COMPLAINTS = [
  { title: 'Street light not working', category: 'Electrical', location: 'Block A, main gate', by: 0, days: 1, priority: 'High', description: 'The street light near the main gate has been off since last night.' },
  { title: 'Water leakage', category: 'Plumbing', location: 'Block B, lane 2', by: 1, days: 2, status: 'IN_PROGRESS', description: 'Water is leaking from the pipeline and collecting on the road.' },
  { title: 'Garbage not collected', category: 'Sanitation', location: 'Block C, park side', by: 2, days: 5, status: 'DONE', description: 'Garbage has not been collected from the park side for two days.' },
];
const STATUS_PRIORITY = { PENDING: 1, IN_PROGRESS: 2, DONE: 3 };

// The configured OTP, or null when the dummy login is off
const demoOtp = () => {
  const otp = String(process.env.ADMIN_DEMO_OTP || '').trim();
  return /^\d{6}$/.test(otp) ? otp : null;
};

const isAdminDemo = (phone10, portal) => phone10 === DEMO_PHONE && !!demoOtp() && Object.hasOwn(ACCOUNTS, portal);
const isAdminDemoOtp = (otp) => !!demoOtp() && otp === demoOtp();

const findOrCreate = async (Model, filter, extra = {}) =>
  await Model.findOne(filter) || await Model.create({ ...filter, ...extra });

const addSampleData = async (area) => {
  const inArea = { area: area._id };
  const department = await findOrCreate(Department, { name: 'Demo Department', ...inArea });
  for (const [order, title] of CATEGORIES.entries()) await findOrCreate(Category, { title, ...inArea }, { order });

  const residents = [];
  for (const { name, ...r } of RESIDENTS) {
    residents.push(await findOrCreate(User, { name, role: 'Resident', ...inArea }, {
      ...r, phase: PHASE, address: `House ${r.house_no}, Block ${r.block}, ${PHASE}`,
    }));
  }

  for (const [i, { by, days, status = 'PENDING', priority = 'Medium', ...c }] of COMPLAINTS.entries()) {
    // Own ids, so the real AH- numbering is not used up
    await findOrCreate(Complaint, { complaint_id: `ADMIN-DEMO-${i + 1}` }, {
      ...c, ...inArea, status, priority, phase: PHASE,
      status_priority: STATUS_PRIORITY[status],
      address: residents[by].address,
      user: residents[by]._id,
      department: department._id,
      created_at: new Date(Date.now() - days * DAY),
      ...(status === 'DONE' ? { resolved_at: new Date(), resolved_by_name: 'Demo Staff' } : {}),
    });
  }
};

const prepare = async (portal) => {
  const area = await findOrCreate(Area, { name: AREA_NAME }, { is_active: false, phases: [{ name: PHASE, blocks: ['A', 'B', 'C'] }] });
  // Sample data only once, so things deleted while testing do not come back
  if (!await User.exists({ area: area._id, role: { $in: ['Admin', 'SubAdmin'] } })) await addSampleData(area);
  const { role, email, ...extra } = ACCOUNTS[portal];
  return findOrCreate(User, { role, email, area: area._id }, extra);
};

// The demo account of this portal. Logins at the same time run one after another.
let last = Promise.resolve();
const getDemoAdmin = (portal) => {
  const run = last.then(() => runUnscoped(() => prepare(portal)));
  last = run.catch(() => {});
  return run;
};

module.exports = { isAdminDemo, isAdminDemoOtp, getDemoAdmin };
