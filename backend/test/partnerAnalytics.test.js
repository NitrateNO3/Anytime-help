// Owner-only analytics, against the real server and a throwaway MongoDB (needs `mongod` installed).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { partnerAnalytics } = require('../utils/partnerAnalytics');

const DB_PORT = 27918;
const PORT = 5918;
const DB = `mongodb://127.0.0.1:${DB_PORT}/analytics_test`;
const SECRET = 'test-secret';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-test-'));
const oid = () => new mongoose.Types.ObjectId();
const shop = oid(), other = oid(), empty = oid();
const [asha, bela, chand, dev] = [oid(), oid(), oid(), oid()];
const NOW = new Date('2026-06-15T12:00:00+05:30'); // a Monday
const at = (text) => new Date(`${text}+05:30`);
let mongod, server, log = '', n = 0;

const until = async (fn, what) => {
  for (let i = 0; i < 100; i++) { try { if (await fn()) return; } catch {} await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Timed out: ${what}\n${log}`);
};
const get = async (url, phone) => {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/partner/${url}`, { headers: { 'x-auth-token': jwt.sign({ partner: true, phone }, SECRET) } });
  return { status: res.status, data: await res.json() };
};
const record = (user, createdAt, bill, saved, extra = {}) => ({
  record_no: `RD-${++n}`, code_id: oid(), business: shop, user, booking: null, service: 'Haircut',
  bill, saved, payable: bill - saved, createdAt, ...extra,
});
const booking = (status, createdAt, slot, extra = {}) => ({
  booking_no: `BK-${++n}`, business: shop, user: asha, department: 'Haircut', status, createdAt, slot, decline_reason: '', ...extra,
});

before(async () => {
  mongod = spawn('mongod', ['--dbpath', dir, '--port', String(DB_PORT), '--bind_ip', '127.0.0.1'], { stdio: 'ignore' });
  await until(async () => { await mongoose.connect(DB, { serverSelectionTimeoutMS: 500 }); return true; }, 'mongod');
  const db = mongoose.connection.db;
  const biz = (_id, name) => ({ _id, name, category: 'Salon', isActive: true, isUniversal: true, partner: { enabled: true, type: 'shop', services: [] } });
  await db.collection('businesses').insertMany([biz(shop, 'Shop'), biz(other, 'Other'), biz(empty, 'Empty')]);
  const member = (business, phone, access, isOwner) => ({ business, phone, name: phone, access, isOwner, isActive: true });
  await db.collection('partnermembers').insertMany([
    member(shop, '9800000001', 'admin', true), member(shop, '9800000002', 'admin', false),
    member(shop, '9800000003', 'bookings', false), member(other, '9800000004', 'admin', true),
    member(other, '9800000001', 'admin', false), // owner of Shop, only on the team of Other
  ]);
  const visit = oid();
  await db.collection('partnerrecords').insertMany([
    record(asha, at('2026-01-10T10:00:00'), 100, 10), // long ago: makes Asha a returning customer
    record(bela, at('2026-06-03T10:00:00'), 200, 20), // previous 7 days
    record(chand, at('2026-06-08T18:00:00'), 999, 0), // after the cut of the previous period: in neither
    record(asha, at('2026-06-09T00:00:00'), 1000, 100), // first moment of the period
    record(bela, at('2026-06-14T23:30:00'), 500, 50),
    record(dev, at('2026-06-15T00:30:00'), 300, 0, { service: 'Facial', booking: visit }), // still the 14th in UTC
    record(dev, at('2026-06-15T11:00:00'), 300, 0),
    record(oid(), at('2026-06-15T11:00:00'), 300, 0),
    record(asha, at('2026-06-15T11:00:00'), 7777, 0, { business: other }),
    record(asha, new Date(), 1000, 150),
  ]);
  const made = at('2026-06-10T10:00:00');
  await db.collection('partnerbookings').insertMany([
    booking('completed', made, at('2026-06-15T00:00:00'), { _id: visit, department: 'Facial' }),
    booking('confirmed', made, at('2026-06-20T10:00:00')), // accepted, still to come
    booking('requested', made, at('2026-06-12T10:00:00')), // missed
    booking('requested', made, at('2026-06-16T10:00:00')), // waiting
    booking('declined', made, at('2026-06-12T10:00:00'), { decline_reason: 'Fully booked' }),
    booking('cancelled', made, at('2026-06-12T10:00:00')),
    booking('declined', at('2026-05-01T10:00:00'), at('2026-05-02T10:00:00')), // older
  ]);
  server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), JWT_SECRET: SECRET, FAST2SMS_API_KEY: '' },
  });
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  await until(async () => (await get('workspaces', '9800000001')).status === 200, 'server');
});

after(async () => {
  await mongoose.disconnect();
  if (server) server.kill();
  if (mongod) { const done = new Promise((r) => mongod.on('exit', r)); mongod.kill(); await done; }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sales and customers, by Indian days, against a fair earlier period', async () => {
  const a = await partnerAnalytics(shop, 7, NOW);
  assert.deepEqual(a.current, {
    sales: 2250, billed: 2400, saved: 150, visits: 5, customers: 4, avg_bill: 450, discount_pct: 6,
    new_customers: 1, returning_customers: 3, returning_pct: 75,
  });
  assert.equal(a.previous.sales, 180);
  assert.equal(a.previous.returning_customers, 0);
  assert.equal(a.daily.length, 7);
  assert.deepEqual(a.daily[0], { date: '2026-06-09', sales: 900, visits: 1 });
  assert.deepEqual(a.daily[5], { date: '2026-06-14', sales: 450, visits: 1 });
  assert.deepEqual(a.daily[6], { date: '2026-06-15', sales: 900, visits: 3 });
});

test('booking results, services and busy times', async () => {
  const a = await partnerAnalytics(shop, 7, NOW);
  assert.deepEqual(a.bookings, {
    total: 6, accepted: 2, declined: 1, cancelled: 1, missed: 1, waiting: 1, decline_reasons: [{ reason: 'Fully booked', count: 1 }],
  });
  assert.deepEqual(a.services.map((s) => [s.name, s.visits, s.sales, s.bookings]), [['Haircut', 4, 1950, 5], ['Facial', 1, 300, 1]]);
  assert.equal(a.busy.total, 5, 'a booked visit is counted once');
  assert.equal(a.busy.enough, false);
  assert.equal(a.busy.weekdays[1].count, 3);
  assert.equal(a.busy.hours[0].count, 2, 'booked visit at its slot, plus midnight on the 9th');
});

test('a partner without any visit', async () => {
  const a = await partnerAnalytics(empty, 30, NOW);
  assert.equal(a.has_data, false);
  assert.equal(a.current.avg_bill, 0);
});

test('only the owner of that business gets analytics', async () => {
  for (const days of [7, 30, 90]) assert.equal((await get(`${shop}/analytics?days=${days}`, '9800000001')).data.daily.length, days);
  assert.equal((await get(`${shop}/analytics?days=5`, '9800000001')).status, 400);
  for (const [who, phone] of [['admin', '9800000002'], ['staff', '9800000003']]) {
    const r = await get(`${shop}/analytics`, phone);
    assert.deepEqual([r.status, r.data.code], [403, 'OWNER_ONLY'], who);
  }
  assert.equal((await get(`${shop}/analytics`, '9800000004')).data.code, 'NO_ACCESS', 'another owner');
  assert.equal((await get(`${other}/analytics`, '9800000001')).data.code, 'OWNER_ONLY', 'owner elsewhere, team member here');
});

test('the totals the mobile apps use are the same for the whole team', async () => {
  for (const phone of ['9800000001', '9800000002', '9800000003']) {
    const { stats } = (await get(String(shop), phone)).data;
    assert.deepEqual(stats.month, { customers: 1, billed: 1000, saved: 150 });
    assert.deepEqual(stats.today, { customers: 1, billed: 1000, saved: 150 });
  }
});

test('no unexpected server errors were logged', () => {
  assert.doesNotMatch(log, /failed:|TypeError|ValidationError/i);
});
