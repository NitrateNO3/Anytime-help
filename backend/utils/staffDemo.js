// Demo login for the Staff app, for Play Store / App Store review.
//
// The reviewer cannot receive an SMS in India, so one number signs in with a
// fixed OTP. The login is public knowledge once shared, so it only ever opens a
// demo staff account in its own area with made-up residents and complaints:
//   - every staff request is scoped to the account's area, so real residents'
//     data is never reachable and announcements reach only the sample residents
//   - the demo area is inactive, so nobody can register in it
//   - no sample resident has a phone number or a push token
//
// Everything is created on the first demo login, and the sample complaints go
// back to their first state on every login, so each reviewer finds open tasks.
// If the reviewer deletes the account in the app, the next login creates it again.
//
// To switch the login off, set STAFF_DEMO_LOGIN=off in backend/.env and restart.
const Announcement = require('../models/Announcement');
const Area = require('../models/Area');
const Category = require('../models/Category');
const Community = require('../models/Community');
const CommunityMessage = require('../models/CommunityMessage');
const CommunitySection = require('../models/CommunitySection');
const Complaint = require('../models/Complaint');
const Department = require('../models/Department');
const User = require('../models/User');
const { runUnscoped } = require('./areaContext');

const DEMO_PHONE = '6666666666';
const DEMO_OTP = '246810';
const AREA_NAME = 'Demo Society (Staff App Review)';
const PHASE = 'Demo Sector';
const DAY = 24 * 60 * 60 * 1000;

const isStaffDemoPhone = (phone) => String(phone || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') === DEMO_PHONE;
const isStaffDemoOn = () => String(process.env.STAFF_DEMO_LOGIN || '').trim().toLowerCase() !== 'off';

const CATEGORIES = [
  { title: 'Electrical', title_hi: 'बिजली', title_hinglish: 'Bijli', subCategories: ['Street light not working', 'Loose wire', 'Power cut'] },
  { title: 'Plumbing', title_hi: 'प्लंबिंग', title_hinglish: 'Plumbing', subCategories: ['Water leakage', 'Low water pressure', 'Blocked drain'] },
  { title: 'Sanitation', title_hi: 'सफाई', title_hinglish: 'Safai', subCategories: ['Garbage not collected', 'Area not cleaned'] },
];

const RESIDENTS = [
  { name: 'Demo Resident One', block: 'A', house_no: '101' },
  { name: 'Demo Resident Two', block: 'B', house_no: '207' },
  { name: 'Demo Resident Three', block: 'C', house_no: '305' },
];

// by: position in RESIDENTS
const COMPLAINTS = [
  { title: 'Street light not working', category: 'Electrical', location: 'Block A, main gate', by: 0, days: 1, priority: 'High', description: 'The street light near the main gate has been off since last night.' },
  { title: 'Water leakage', category: 'Plumbing', location: 'Block B, lane 2', by: 1, days: 2, priority: 'High', description: 'Water is leaking from the pipeline and collecting on the road.' },
  { title: 'Garbage not collected', category: 'Sanitation', location: 'Block C, park side', by: 2, days: 2, description: 'Garbage has not been collected from the park side for two days.' },
  { title: 'Loose wire', category: 'Electrical', location: 'Block B, near the lift', by: 1, days: 3, status: 'IN_PROGRESS', description: 'A wire is hanging loose near the lift. Please fix it soon.' },
  { title: 'Blocked drain', category: 'Plumbing', location: 'Block A, lane 1', by: 0, days: 6, status: 'DONE', description: 'The drain in lane 1 is blocked and water is standing.' },
];

// Status order used by the complaint list (see PATCH /api/complaints/:id)
const STATUS_PRIORITY = { PENDING: 1, IN_PROGRESS: 2, DONE: 3 };

const findOrCreate = async (Model, filter, extra = {}) =>
  await Model.findOne(filter) || await Model.create({ ...filter, ...extra });

const prepare = async () => {
  const area = await findOrCreate(Area, { name: AREA_NAME }, { is_active: false, phases: [{ name: PHASE, blocks: ['A', 'B', 'C'] }] });
  const inArea = { area: area._id };
  const department = await findOrCreate(Department, { name: 'Demo Department', ...inArea });
  for (const [order, { title, ...c }] of CATEGORIES.entries()) {
    await findOrCreate(Category, { title, ...inArea }, { ...c, order });
  }

  const residents = [];
  for (const { name, ...r } of RESIDENTS) {
    residents.push(await findOrCreate(User, { name, role: 'Resident', ...inArea }, {
      ...r, phase: PHASE, address: `House ${r.house_no}, Block ${r.block}, ${PHASE}`,
    }));
  }

  const titles = CATEGORIES.map(c => c.title);
  const staff = await findOrCreate(User, { phone_number: `+91${DEMO_PHONE}`, role: 'Staff', ...inArea }, {
    name: 'Demo Staff',
    assigned_category: titles.join(', '),
    assigned_categories: titles,
    assigned_locations: [{ phase: PHASE, blocks: ['ALL'] }],
    phase: `${PHASE}: All Blocks`,
  });

  for (const [i, c] of COMPLAINTS.entries()) {
    const status = c.status || 'PENDING';
    const resident = residents[c.by];
    const done = status === 'DONE';
    // Own ids, so the real AH- numbering is not used up
    const complaint_id = `STAFF-DEMO-${i + 1}`;
    const complaint = await Complaint.findOne({ complaint_id }) || new Complaint({ complaint_id });
    complaint.set({
      title: c.title,
      description: c.description,
      category: c.category,
      location: c.location,
      address: resident.address,
      phase: PHASE,
      priority: c.priority || 'Medium',
      status,
      status_priority: STATUS_PRIORITY[status],
      user: resident._id,
      department: department._id,
      ...inArea,
      created_at: new Date(Date.now() - c.days * DAY),
      replies: [],
      after_image: undefined,
      assigned_staff: status === 'PENDING' ? null : staff._id,
      resolved_by: done ? staff._id : null,
      resolved_by_name: done ? staff.name : null,
      resolved_at: done ? new Date(Date.now() - DAY) : null,
    });
    await complaint.save();
  }

  // Posts from the society office. This account has no number, so it cannot sign in.
  const office = await findOrCreate(User, { name: 'Demo Society Office', role: 'Member', ...inArea }, { designation: 'Society Office', phase: PHASE });
  await findOrCreate(Announcement, { title: 'Water supply update', ...inArea }, {
    message: 'Water supply will be off on Sunday from 10 am to 1 pm for tank cleaning.',
    createdBy: office._id, creatorName: office.name, phases: ['All'],
  });
  const community = await findOrCreate(Community, { name: 'Demo Community', ...inArea }, {
    description: 'Sample community for app review', target_roles: ['All'], created_by: office._id,
  });
  const text = 'Welcome to the staff channel. Work updates are shared here.';
  const section = await findOrCreate(CommunitySection, { name: 'Staff Updates', community_id: community._id, ...inArea }, {
    description: 'Sample channel', section_type: 'discussion',
    last_message: { text, sender_id: office._id, sender_name: office.name, sender_role: office.role, timestamp: new Date() },
  });
  await findOrCreate(CommunityMessage, { section_id: section._id, sender: office._id, ...inArea }, {
    community_id: community._id, sender_name: office.name, sender_role: office.role, text,
  });
  // Each reviewer starts with nobody blocked, so the channel is never empty
  await User.updateOne({ _id: staff._id }, { $unset: { blocked_users: 1 } });
  // staff_only_posting makes this the staff chat, the only channel the app's Community tab opens.
  // A new account (first login, or after the reviewer deleted it) can post here too
  await CommunitySection.updateOne({ _id: section._id }, { $set: { assigned_members: [staff._id], staff_only_posting: true, section_type: 'announcement' } });

  return staff;
};

// The demo staff account, with the sample data ready. Two logins at once share one run.
let running = null;
const getDemoStaff = () => {
  if (!running) running = runUnscoped(prepare).finally(() => { running = null; });
  return running;
};

module.exports = { DEMO_OTP, isStaffDemoPhone, isStaffDemoOn, getDemoStaff };
