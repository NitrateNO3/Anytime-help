// Runs the real server against a throwaway MongoDB (needs `mongod` installed).
//   npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const DB_PORT = 27917;
const PORT = 5917;
const DB = `mongodb://127.0.0.1:${DB_PORT}/partner_test`;
const SECRET = 'test-secret';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partner-test-'));
let mongod, server, area, area2, log = '';
const T = {}; // tokens
const id = {};

const api = async (method, url, { token, body, ip } = {}) => {
  const res = await fetch(`http://127.0.0.1:${PORT}/api${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-auth-token': token } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
const ok = async (...args) => {
  const r = await api(...args);
  assert.ok(r.status < 300, `${args[0]} ${args[1]} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const login = async (phone, role, partner_login) => {
  const sent = await ok('POST', '/auth/send-otp', { body: { phone_number: phone, role, partner_login } });
  return ok('POST', '/auth/verify-otp', { body: { phone_number: phone, role, partner_login, otp: sent.dev_otp } });
};
const slotIn = (days) => new Date(Date.now() + days * 864e5).toISOString();
const until = async (fn, what) => {
  for (let i = 0; i < 100; i++) { try { if (await fn()) return; } catch {} await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Timed out: ${what}\n${log}`);
};

before(async () => {
  mongod = spawn('mongod', ['--dbpath', dir, '--port', String(DB_PORT), '--bind_ip', '127.0.0.1'], { stdio: 'ignore' });
  await until(async () => { await mongoose.connect(DB, { serverSelectionTimeoutMS: 500 }); return true; }, 'mongod');
  const db = mongoose.connection.db;
  area = (await db.collection('areas').insertOne({ name: 'Sushant Lok', isActive: true, createdAt: new Date(2020, 1, 1) })).insertedId;
  area2 = (await db.collection('areas').insertOne({ name: 'Other Area', isActive: true, createdAt: new Date() })).insertedId;
  const user = (o) => ({ createdAt: new Date('2025-03-01'), area, ...o });
  await db.collection('users').insertMany([
    user({ name: 'Neha Kapoor', role: 'Resident', phone_number: '+919811111111', address: 'C-118, Block C', property_type: 'Owned', family_members: [{ name: 'Ravi Kapoor', relation: 'Son', phone_number: '9822222222' }] }),
    user({ name: 'Far Away', role: 'Resident', phone_number: '+919833333333', area: area2 }),
    user({ name: 'Society Guard', role: 'Staff', phone_number: '+919844444444' }),
    { name: 'Super', role: 'SuperAdmin' },
  ]);
  const sup = await db.collection('users').findOne({ role: 'SuperAdmin' });
  T.super = jwt.sign({ user: { id: String(sup._id), role: 'SuperAdmin' } }, SECRET);
  server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    // Empty SMS key: OTPs come back in the response and nothing is sent
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), JWT_SECRET: SECRET, FAST2SMS_API_KEY: '' },
  });
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  await until(async () => (await api('GET', '/businesses')).status === 200, 'server');
});

after(async () => {
  await mongoose.disconnect();
  if (server) server.kill();
  if (mongod) { const done = new Promise((r) => mongod.on('exit', r)); mongod.kill(); await done; }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Super Admin sets up partners and their teams', async () => {
  const shop = { name: 'Fresh Basket', area: String(area), partner: { enabled: true, type: 'shop', services: [{ name: 'Grocery bill', amount: 1450, pct: 15, min_bill: 500 }] } };
  const bad = await api('POST', '/businesses', { token: T.super, body: { ...shop, partner: { enabled: true, type: 'shop', services: [{ name: 'X', pct: 150 }] } } });
  assert.equal(bad.status, 400);
  const s = await ok('POST', '/businesses', { token: T.super, body: shop });
  const h = await ok('POST', '/businesses', { token: T.super, body: { name: 'Artemis', isUniversal: true, partner: { enabled: true, type: 'hospital', departments: ['General OPD'], services: [{ name: 'OPD consultation', amount: 1200, pct: 15 }] } } });
  const plain = await ok('POST', '/businesses', { token: T.super, body: { name: 'Plain listing', isUniversal: true } });
  assert.match(h.partner.partner_id, /^AHP-\d+$/);
  Object.assign(id, { shop: s._id, hosp: h._id, plain: plain._id, grocery: s.partner.services[0]._id, opd: h.partner.services[0]._id });

  const add = (biz, body) => ok('POST', `/businesses/${biz}/members`, { token: T.super, body });
  id.owner = (await add(id.hosp, { name: 'Dr Meera', phone: '+91 9855555555', title: 'Admin', access: 'admin' })).id;
  await add(id.hosp, { name: 'Guard Too', phone: '9844444444', access: 'verify' });
  await add(id.shop, { name: 'Manoj', phone: '9866666666', title: 'Owner', access: 'admin' });
  await add(id.shop, { name: 'Neha at shop', phone: '9811111111', access: 'verify' });
  assert.equal((await api('POST', `/businesses/${id.shop}/members`, { token: T.super, body: { name: 'Dup', phone: '9866666666' } })).status, 400);
  assert.equal((await api('POST', `/businesses/${id.shop}/members`, { token: T.super, body: { name: 'Review', phone: '9999999999' } })).status, 400);

  // Shops of an area: seen by its own people, also by app versions that send no area
  const names = async (url, token) => (await ok('GET', url, { token })).map((b) => b.name);
  const residentOf = async (phone) => jwt.sign({ user: { id: String((await mongoose.connection.db.collection('users').findOne({ phone_number: phone }))._id), role: 'Resident' } }, SECRET);
  assert.ok((await names('/businesses', await residentOf('+919811111111'))).includes('Fresh Basket'));
  assert.ok(!(await names('/businesses', await residentOf('+919833333333'))).includes('Fresh Basket'));

  // An ordinary edit keeps the partner settings and service ids
  const edited = await ok('PUT', `/businesses/${id.shop}`, { token: T.super, body: { offer: '15% off', area: String(area) } });
  assert.equal(edited.partner.services[0]._id, id.grocery);
});

test('login: partner-only, society staff, resident and family member', async () => {
  assert.equal((await api('POST', '/auth/send-otp', { body: { phone_number: '9855555555', role: 'Staff' } })).status, 400, 'old app versions behave as before');
  const doc = await login('9855555555', 'Staff', true);
  assert.equal(doc.user.role, 'Partner');
  T.doc = doc.token;
  T.manoj = (await login('9866666666', 'Staff', true)).token;

  const guard = await login('9844444444', 'Staff', true);
  assert.equal(guard.user.role, 'Staff');
  assert.equal(guard.partner_workspaces.length, 1);
  T.guard = guard.token;

  const neha = await login('9811111111', 'Resident');
  assert.equal(neha.user.role, 'Resident');
  T.neha = neha.token;
  T.far = (await login('9833333333', 'Resident')).token;
  T.ravi = (await login('9822222222', 'Resident')).token;

  // Same account, different number: the family member gets no partner access
  assert.equal((await ok('GET', '/partner/workspaces', { token: T.neha })).workspaces.length, 1);
  assert.equal((await ok('GET', '/partner/workspaces', { token: T.ravi })).workspaces.length, 0);
});

test('tokens and workspaces are kept apart', async () => {
  assert.equal((await api('GET', '/partner/workspaces')).status, 401);
  assert.equal((await api('GET', '/users/me', { token: T.doc })).status, 401, 'partner token is not a user token');
  assert.equal((await api('GET', '/bookings', { token: T.doc })).status, 401);
  assert.equal((await api('GET', `/partner/${id.hosp}`, { token: T.manoj })).status, 403);
  assert.equal((await api('GET', `/partner/${id.hosp}/bookings`, { token: T.guard })).status, 403, 'verify-only staff');
  assert.equal((await api('POST', `/partner/${id.hosp}/team`, { token: T.guard, body: { name: 'A', phone: '9877777777' } })).status, 403);
  const noPhone = jwt.sign({ user: { id: jwt.decode(T.neha).user.id, role: 'Resident' } }, SECRET);
  assert.equal((await api('GET', '/partner/workspaces', { token: noPhone })).data.code, 'LOGIN_AGAIN');
});

test('OTP stops working after 5 wrong tries', async () => {
  const sent = await ok('POST', '/auth/send-otp', { body: { phone_number: '9833333333', role: 'Resident' } });
  const wrong = sent.dev_otp === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await api('POST', '/auth/verify-otp', { body: { phone_number: '9833333333', otp: wrong } });
  assert.equal((await api('POST', '/auth/verify-otp', { body: { phone_number: '9833333333', otp: sent.dev_otp } })).status, 400);
});

test('shop: code, server-side discount, one use only', async () => {
  assert.equal((await api('POST', '/bookings/codes', { token: T.far, body: { business_id: id.shop } })).status, 404, 'other area');
  assert.equal((await api('POST', '/bookings/codes', { token: T.neha, body: { business_id: id.plain } })).status, 404, 'not a partner');
  const first = await ok('POST', '/bookings/codes', { token: T.neha, body: { business_id: id.shop } });
  const c = await ok('POST', '/bookings/codes', { token: T.neha, body: { business_id: id.shop } });
  assert.deepEqual(c, first, 'opening the code again shows the same one, with the same expiry');
  assert.ok(Math.abs(new Date(c.expires_at) - Date.now() - 24 * 36e5) < 60000, 'valid for 24 hours');
  assert.equal((await api('POST', `/partner/${id.hosp}/verify`, { token: T.doc, body: { code: c.code } })).status, 404, 'code of another partner');

  const v = await ok('POST', `/partner/${id.shop}/verify`, { token: T.manoj, body: { code: `${c.code.slice(0, 3)} ${c.code.slice(3)}` } });
  assert.equal(v.customer.name, 'Neha Kapoor');
  assert.match(v.customer.resident_code, /^AH-R-\d+$/);
  assert.equal(v.customer.society, 'Sushant Lok · Owned');
  assert.ok(!JSON.stringify(v).includes('9811111111'), 'phone is masked');

  const apply = (body) => api('POST', `/partner/${id.shop}/discounts`, { token: T.manoj, body: { code: c.code, service_id: id.grocery, ...body } });
  assert.equal((await apply({ bill: 499 })).status, 400, 'below minimum bill');
  assert.equal((await apply({ bill: -5 })).status, 400);
  const tries = await Promise.all(Array.from({ length: 6 }, () => apply({ bill: 1000, pct: 90, saved: 900 })));
  const won = tries.filter((t) => t.status === 201);
  assert.equal(won.length, 1, 'six taps at once give one discount');
  assert.equal(won[0].data.saved, 150);
  assert.equal(won[0].data.payable, 850);
  assert.ok(tries.every((t) => t.status === 201 || t.data.code === 'CODE_USED'));
  assert.equal((await api('POST', `/partner/${id.shop}/verify`, { token: T.manoj, body: { code: c.code } })).data.code, 'CODE_USED');

  assert.equal((await ok('GET', `/bookings/codes/${c.id}`, { token: T.neha })).status, 'used');
  assert.equal((await ok('GET', `/bookings/codes/${c.id}`, { token: T.far })).status, 'expired', 'not theirs');
  assert.equal((await ok('GET', '/bookings/savings', { token: T.neha })).total_saved, 150);
  assert.equal((await ok('GET', `/partner/${id.shop}/discounts?q=neha`, { token: T.manoj })).items.length, 1);
  assert.equal((await ok('GET', `/partner/${id.shop}/discounts?q=${c.code}`, { token: T.manoj })).items.length, 1);
  assert.equal((await ok('GET', `/partner/${id.shop}/discounts?q=(zzz`, { token: T.manoj })).items.length, 0);
  assert.deepEqual((await ok('GET', `/partner/${id.shop}`, { token: T.manoj })).stats.month, { customers: 1, billed: 1000, saved: 150 });
  assert.equal((await api('GET', `/partner/${id.hosp}/discounts/${won[0].data.id}`, { token: T.doc })).status, 404, 'record of another partner');
});

test('expired codes, mismatch and guessing', async () => {
  const get = () => ok('POST', '/bookings/codes', { token: T.neha, body: { business_id: id.shop } });
  const verify = (code) => api('POST', `/partner/${id.shop}/verify`, { token: T.manoj, body: { code } });
  let c = await get();
  await mongoose.connection.db.collection('partnercodes').updateOne({ _id: new mongoose.Types.ObjectId(c.id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await verify(c.code)).status, 404);
  const expiredId = c.id;
  c = await get();
  assert.notEqual(c.id, expiredId, 'a new code after the old one expires');
  await ok('POST', `/partner/${id.shop}/verify/mismatch`, { token: T.manoj, body: { code: c.code } });
  assert.equal((await verify(c.code)).status, 404);
  assert.equal((await verify({ $gt: '' })).status, 400, 'query injection');
  c = await get();
  for (let i = 0; i < 3; i++) await verify('000000');
  assert.equal((await verify(c.code)).status, 429, 'locked after 5 wrong codes, even for a right one');
});

test('hospital: booking to completed visit', async () => {
  const book = (body, token = T.ravi) => api('POST', '/bookings', { token, body: { business_id: id.hosp, department: 'General OPD', slot: slotIn(2), ...body } });
  assert.equal((await book({ department: 'Nope' })).status, 400);
  assert.equal((await book({ slot: slotIn(-1) })).status, 400);
  assert.equal((await book({ business_id: id.shop })).status, 400, 'shops take no appointments');
  const slot = slotIn(2);
  const b = (await book({ slot, age: 24, gender: 'Male', note: 'Fever' })).data;
  assert.equal(b.status, 'requested');
  assert.equal(b.patient.name, 'Ravi Kapoor', 'family member books in their own name');
  assert.equal((await book({ slot })).status, 409);
  assert.equal((await api('POST', '/bookings/codes', { token: T.ravi, body: { business_id: id.hosp, booking_id: b.id } })).status, 400, 'no code before confirmation');

  const act = (bid, action, body) => api('POST', `/partner/${id.hosp}/bookings/${bid}/${action}`, { token: T.doc, body: body || {} });
  assert.equal((await ok('GET', `/partner/${id.hosp}/bookings?status=requested`, { token: T.doc })).items.length, 1);
  const twice = await Promise.all([act(b.id, 'confirm'), act(b.id, 'confirm')]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  const moved = await act(b.id, 'reschedule', { slot: slotIn(3) });
  assert.equal(moved.data.rescheduled, true);

  const c = await ok('POST', '/bookings/codes', { token: T.ravi, body: { business_id: id.hosp, booking_id: b.id } });
  const v = await ok('POST', `/partner/${id.hosp}/verify`, { token: T.guard, body: { code: c.code } });
  assert.equal(v.booking.booking_no, b.booking_no);
  const r = await ok('POST', `/partner/${id.hosp}/discounts`, { token: T.guard, body: { code: c.code, service_id: id.opd, bill: 1200 } });
  assert.equal(r.saved, 180);
  assert.equal(r.booking_no, b.booking_no);
  const done = await ok('GET', `/partner/${id.hosp}/bookings/${b.id}`, { token: T.doc });
  assert.equal(done.status, 'completed');
  assert.equal(done.saved, 180);
  assert.equal((await act(b.id, 'decline', { reason: 'x' })).status, 409);

  // Declining and cancelling kill the code
  const b2 = (await book({ slot: slotIn(5) })).data;
  await act(b2.id, 'confirm');
  const c2 = await ok('POST', '/bookings/codes', { token: T.ravi, body: { business_id: id.hosp, booking_id: b2.id } });
  assert.equal((await api('POST', `/bookings/${b2.id}/cancel`, { token: T.far })).status, 409, 'someone else cannot cancel');
  await ok('POST', `/bookings/${b2.id}/cancel`, { token: T.ravi });
  assert.equal((await api('POST', `/partner/${id.hosp}/verify`, { token: T.doc, body: { code: c2.code } })).status, 404);

  assert.equal((await ok('GET', `/partner/${id.hosp}/bookings?status=past`, { token: T.doc })).items.length, 2);
  assert.deepEqual((await ok('GET', `/partner/${id.hosp}`, { token: T.doc })).stats.bookings, { requested: 0, confirmed: 0, past: 2 });

  // A request whose time has passed can't be confirmed as it is
  const b3 = (await book({ slot: slotIn(6) })).data;
  await mongoose.connection.db.collection('partnerbookings').updateOne({ booking_no: b3.booking_no }, { $set: { slot: new Date(Date.now() - 1000) } });
  assert.equal((await act(b3.id, 'confirm')).data.code, 'SLOT_PASSED');
  assert.equal((await api('GET', `/partner/${id.shop}/bookings/${b3.id}`, { token: T.manoj })).status, 404, 'booking of another partner');
});

test('team management', async () => {
  const team = `/partner/${id.hosp}/team`;
  assert.equal((await api('DELETE', `${team}/${id.owner}`, { token: T.doc })).status, 400, 'last admin');
  assert.equal((await api('PUT', `${team}/${id.owner}`, { token: T.doc, body: { access: 'verify' } })).status, 400);
  const m = await ok('POST', team, { token: T.doc, body: { name: 'Rakesh', phone: '9877777777', title: 'Front desk' } });
  assert.equal(m.access, 'verify');
  assert.ok((await ok('GET', team, { token: T.guard })).every((x) => x.phone.includes('•')), 'non-admins see masked numbers');
  const guard = (await ok('GET', team, { token: T.doc })).find((x) => x.name === 'Guard Too');
  await ok('DELETE', `${team}/${guard.id}`, { token: T.doc });
  assert.equal((await api('GET', `/partner/${id.hosp}`, { token: T.guard })).status, 403, 'removed at once');
  await ok('PUT', `/businesses/${id.hosp}`, { token: T.super, body: { partner: { enabled: false } } });
  assert.equal((await api('GET', `/partner/${id.hosp}`, { token: T.doc })).status, 403, 'partner switched off');
  await ok('PUT', `/businesses/${id.hosp}`, { token: T.super, body: { partner: { enabled: true } } });
});

test('deleting an account closes its open bookings', async () => {
  const b = await ok('POST', '/bookings', { token: T.far, body: { business_id: id.hosp, department: 'General OPD', slot: slotIn(1) } });
  await ok('DELETE', '/users/me', { token: T.far });
  assert.equal((await ok('GET', `/partner/${id.hosp}/bookings/${b.id}`, { token: T.doc })).status, 'cancelled');
});

test('no unexpected server errors were logged', () => {
  assert.doesNotMatch(log, /failed:|TypeError|ValidationError|deprecat/i);
});

test('a partner login on a user route is refused without ending the session', async () => {
  const partner = jwt.sign({ partner: true, phone: '9800000000' }, SECRET);
  const wrong = await api('PUT', '/users/clear-badge', { token: partner });
  assert.deepEqual([wrong.status, wrong.data.code], [401, 'WRONG_LOGIN']);
  const bad = await api('PUT', '/users/clear-badge', { token: 'not-a-token' });
  assert.deepEqual([bad.status, bad.data.code], [401, 'BAD_TOKEN']);
  const gone = await api('PUT', '/users/clear-badge', { token: jwt.sign({ user: { id: String(new mongoose.Types.ObjectId()), role: 'Staff' } }, SECRET) });
  assert.deepEqual([gone.status, gone.data.code], [401, 'USER_GONE']);
});
