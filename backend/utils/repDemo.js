// Demo login for the Public Representative app, for Play Store / App Store review.
//
// The reviewer cannot receive an SMS in India, so one number signs in with a
// fixed OTP. The login is public knowledge once shared, so it only ever opens
// a demo official whose single area holds made-up residents and complaints:
//   - the demo area is inactive, so nobody can register in it
//   - the demo official (is_demo) is hidden from residents in the main app
//   - no demo resident has a phone number or a push token
//
// Everything is created on the first demo login. To switch the login off, turn
// off app access for "Demo Representative" in admin panel > Officials.
const Area = require('../models/Area');
const Complaint = require('../models/Complaint');
const Department = require('../models/Department');
const Official = require('../models/Official');
const OfficialPost = require('../models/OfficialPost');
const User = require('../models/User');
const { runUnscoped } = require('./areaContext');

const DEMO_PHONE = '7777777777';
const DEMO_OTP = '246810';
const AREA_NAME = 'Demo Ward (App Review)';
const PHASE = 'Demo Sector';
const DAY = 24 * 60 * 60 * 1000;

const isDemoPhone = (phone10) => phone10 === DEMO_PHONE;

const RESIDENTS = [
  { name: 'Demo Resident One', block: 'A', house_no: '101' },
  { name: 'Demo Resident Two', block: 'A', house_no: '114' },
  { name: 'Demo Resident Three', block: 'B', house_no: '207' },
  { name: 'Demo Resident Four', block: 'B', house_no: '219' },
  { name: 'Demo Resident Five', block: 'C', house_no: '305' },
];

// by / upvotes: positions in RESIDENTS
const COMPLAINTS = [
  { title: 'Street light not working', category: 'Electrical', location: 'Block A, main gate', by: 0, upvotes: [1, 2], days: 12, priority: 'High', description: 'The street light near the main gate has been off for several nights.' },
  { title: 'Water leaking from pipeline', category: 'Plumbing', location: 'Block B, lane 2', by: 2, upvotes: [3], days: 9, status: 'IN_PROGRESS', priority: 'High', description: 'Water is leaking from the pipeline and collecting on the road.' },
  { title: 'Garbage not collected', category: 'Sanitation', location: 'Block C, park side', by: 4, upvotes: [], days: 3, description: 'Garbage has not been collected from the park side for three days.' },
  { title: 'Pothole on inner road', category: 'Roads', location: 'Block A, inner road', by: 1, upvotes: [0], days: 2, description: 'There is a deep pothole on the inner road. Please get it repaired.' },
  { title: 'Park bench broken', category: 'Horticulture', location: 'Block B, central park', by: 3, upvotes: [], days: 1, priority: 'Low', description: 'One bench in the central park is broken.' },
  { title: 'Drain cover missing', category: 'Sanitation', location: 'Block C, lane 1', by: 4, upvotes: [2], days: 8, status: 'DONE', description: 'The drain cover in lane 1 is missing.' },
];

const create = async () => {
  const area = await Area.findOne({ name: AREA_NAME })
    || await Area.create({ name: AREA_NAME, is_active: false, phases: [{ name: PHASE, blocks: ['A', 'B', 'C'] }] });
  const department = await Department.findOne({ area: area._id }) || await Department.create({ name: 'Demo Department', area: area._id });

  const residents = [];
  for (const r of RESIDENTS) {
    residents.push(await User.findOne({ area: area._id, name: r.name })
      || await User.create({ ...r, role: 'Resident', phase: PHASE, area: area._id }));
  }

  for (const [i, c] of COMPLAINTS.entries()) {
    // Own ids, so the real AH- numbering is not used up
    const complaint_id = `DEMO-${i + 1}`;
    if (await Complaint.exists({ complaint_id })) continue;
    await Complaint.create({
      complaint_id,
      title: c.title,
      description: c.description,
      category: c.category,
      location: c.location,
      phase: PHASE,
      priority: c.priority || 'Medium',
      status: c.status || 'PENDING',
      user: residents[c.by]._id,
      upvotes: c.upvotes.map(n => residents[n]._id),
      department: department._id,
      area: area._id,
      created_at: new Date(Date.now() - c.days * DAY),
      ...(c.status === 'DONE' ? { resolved_at: new Date(), resolved_by_name: 'Demo Staff' } : {}),
    });
  }

  // Created last: once the official exists, the demo data is complete
  const followers = residents.map(r => r._id);
  const official = await Official.create({
    name: 'Demo Representative',
    designation: 'Parshad',
    ward: 'Demo',
    bio: 'Demo account for app review. All residents and complaints shown here are samples.',
    phone: DEMO_PHONE,
    all_areas: false,
    areas: [area._id],
    followers,
    office_hours: 'Mon-Sat, 10-1',
    order: 9999,
    app_access: true,
    is_demo: true,
  });
  await OfficialPost.create([
    { official: official._id, kind: 'update', text: 'Repair work on the inner road starts this week.', seen_by: followers.slice(0, 3) },
    { official: official._id, kind: 'notice', text: 'Water supply will be off on Sunday from 10 am to 1 pm for maintenance.', seen_by: followers.slice(0, 4) },
    { official: official._id, kind: 'event', text: 'Residents meeting at the community centre on Saturday at 5 pm.', seen_by: followers.slice(0, 2) },
  ]);
  return official;
};

// The demo official, created on first use. Two logins at once share one creation.
let creating = null;
const getDemoOfficial = async () => {
  const existing = await runUnscoped(async () => Official.findOne({ is_demo: true }));
  if (existing) return existing;
  if (!creating) creating = runUnscoped(create).finally(() => { creating = null; });
  return creating;
};

module.exports = { DEMO_OTP, isDemoPhone, getDemoOfficial };
