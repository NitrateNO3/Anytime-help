// Numbers on the owner's Analytics tab (admin-web). Read only.
//
// Rows are added up here instead of in the database: one partner has few rows in
// 90 days, and DocumentDB does not support every date operator of MongoDB.
const PartnerBooking = require('../models/PartnerBooking');
const PartnerRecord = require('../models/PartnerRecord');
const { DAYS, dayStart } = require('./partner');

const PERIODS = [7, 30, 90];
const DAY = 24 * 60 * 60 * 1000;
const IST = 5.5 * 60 * 60 * 1000;
const MIN_BUSY = 30; // with fewer visits a "busy day" is only chance
const TOP_SERVICES = 8;

const ist = (date) => new Date(new Date(date).getTime() + IST);
const dateKey = (date) => ist(date).toISOString().slice(0, 10);
const money = (n) => Math.round(n * 100) / 100;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

// `firstSeen`: user id -> first visit before the current period
function totals(records, from, firstSeen) {
  let sales = 0, billed = 0, saved = 0;
  const visitsOf = new Map();
  for (const r of records) {
    sales += r.payable; billed += r.bill; saved += r.saved;
    const user = String(r.user);
    visitsOf.set(user, (visitsOf.get(user) || 0) + 1);
  }
  let returning = 0;
  for (const [user, visits] of visitsOf) {
    const first = firstSeen.get(user);
    if (visits > 1 || (first && first < from)) returning += 1;
  }
  const customers = visitsOf.size;
  return {
    sales: money(sales), billed: money(billed), saved: money(saved),
    visits: records.length, customers,
    avg_bill: records.length ? money(sales / records.length) : 0,
    discount_pct: pct(saved, billed),
    new_customers: customers - returning, returning_customers: returning, returning_pct: pct(returning, customers),
  };
}

function bookingResults(bookings, now) {
  const out = { total: bookings.length, accepted: 0, declined: 0, cancelled: 0, missed: 0, waiting: 0, decline_reasons: [] };
  const reasons = new Map();
  for (const b of bookings) {
    if (b.status === 'confirmed' || b.status === 'completed') out.accepted += 1;
    else if (b.status === 'cancelled') out.cancelled += 1;
    else if (b.status === 'declined') {
      out.declined += 1;
      const reason = b.decline_reason || 'No reason given';
      reasons.set(reason, (reasons.get(reason) || 0) + 1);
    } else if (b.slot <= now) out.missed += 1; // nobody replied before the slot time
    else out.waiting += 1;
  }
  out.decline_reasons = [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
  return out;
}

function topServices(records, bookings) {
  const map = new Map();
  const row = (name) => {
    if (!map.has(name)) map.set(name, { name, visits: 0, sales: 0, avg_bill: 0, bookings: 0 });
    return map.get(name);
  };
  for (const r of records) { const s = row(r.service); s.visits += 1; s.sales += r.payable; }
  for (const b of bookings) row(b.department).bookings += 1;
  return [...map.values()]
    .map((s) => ({ ...s, sales: money(s.sales), avg_bill: s.visits ? money(s.sales / s.visits) : 0 }))
    .sort((a, b) => b.sales - a.sales || b.visits - a.visits || b.bookings - a.bookings)
    .slice(0, TOP_SERVICES);
}

function busyTimes(times, from, days) {
  const perDay = Array(7).fill(0);
  const perHour = Array(24).fill(0);
  const occurs = Array(7).fill(0); // a period can have five Mondays and four Tuesdays
  for (let i = 0; i < days; i++) occurs[ist(from.getTime() + i * DAY).getUTCDay()] += 1;
  for (const t of times) {
    const d = ist(t);
    perDay[d.getUTCDay()] += 1;
    perHour[d.getUTCHours()] += 1;
  }
  return {
    total: times.length, needed: MIN_BUSY, enough: times.length >= MIN_BUSY,
    weekdays: DAYS.map((day, i) => ({ day, count: perDay[i], average: Math.round((perDay[i] / occurs[i]) * 10) / 10 })),
    hours: perHour.map((count, hour) => ({ hour, count })),
  };
}

// The period is `days` Indian calendar days including today. It is compared with the
// same stretch just before, cut at the same time of day, so a half-finished today is fair.
async function partnerAnalytics(business, days, now = new Date()) {
  const from = new Date(dayStart(now).getTime() - (days - 1) * DAY);
  const prevFrom = new Date(from.getTime() - days * DAY);
  const prevTo = new Date(now.getTime() - days * DAY);

  const [rows, bookings, slots, anyRecord, anyBooking] = await Promise.all([
    PartnerRecord.find({ business, createdAt: { $gte: prevFrom, $lte: now } })
      .select('user booking service bill saved payable createdAt').lean(),
    PartnerBooking.find({ business, createdAt: { $gte: from, $lte: now } })
      .select('department slot status decline_reason').lean(),
    PartnerBooking.find({ business, status: { $in: ['confirmed', 'completed'] }, slot: { $gte: from, $lte: now } })
      .select('slot').lean(),
    PartnerRecord.exists({ business }),
    PartnerBooking.exists({ business }),
  ]);
  const current = rows.filter((r) => r.createdAt >= from);
  const previous = rows.filter((r) => r.createdAt <= prevTo);

  const users = [...new Map(rows.map((r) => [String(r.user), r.user])).values()];
  const firsts = users.length ? await PartnerRecord.aggregate([
    { $match: { business, user: { $in: users }, createdAt: { $lt: from } } },
    { $group: { _id: '$user', first: { $min: '$createdAt' } } },
  ]) : [];
  const firstSeen = new Map(firsts.map((f) => [String(f._id), f.first]));

  const daily = Array.from({ length: days }, (_, i) => ({ date: dateKey(from.getTime() + i * DAY), sales: 0, visits: 0 }));
  const byDate = new Map(daily.map((d) => [d.date, d]));
  for (const r of current) {
    const d = byDate.get(dateKey(r.createdAt));
    d.sales = money(d.sales + r.payable);
    d.visits += 1;
  }

  // A visit that came from a booking is counted once, at its slot
  const times = [...slots.map((b) => b.slot), ...current.filter((r) => !r.booking).map((r) => r.createdAt)];

  return {
    days, has_data: Boolean(anyRecord || anyBooking),
    current: totals(current, from, firstSeen), previous: totals(previous, prevFrom, firstSeen),
    daily, bookings: bookingResults(bookings, now), services: topServices(current, bookings),
    busy: busyTimes(times, from, days),
  };
}

module.exports = { PERIODS, partnerAnalytics };
