const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { signOptions } = require('../utils/verifyToken');
const axios = require('axios');
const mongoose = require('mongoose');
const { takeSmsSlot, smsCooldown } = require('../utils/otpRateLimit');
const User = require('../models/User');
const Area = require('../models/Area');
const { setCurrentArea, getDefaultArea, runUnscoped } = require('../utils/areaContext');
const auth = require('../middleware/auth');
const { workspacesFor } = require('../utils/partner');
const { DEMO_OTP, isStaffDemoPhone, isStaffDemoOn, getDemoStaff } = require('../utils/staffDemo');
const { isAdminDemo, isAdminDemoOtp, getDemoAdmin } = require('../utils/adminDemo');

// ---------- staff working in several areas ----------
// One phone number can hold a Staff account in each area. The app signs in to
// one of them at a time (every request is scoped to the signed-in account's
// area), and the staff can switch between them.

const numberForms = (p) => {
  const d = String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  return d.length === 10 ? [`+91${d}`, d] : [p].filter(Boolean);
};

// Every Staff account of this number, across all areas
const staffAccountsFor = (phone) => runUnscoped(async () => {
  // The store review account never leaves its sample area
  if (!phone || isStaffDemoPhone(phone)) return [];
  return await User.find({ role: 'Staff', phone_number: { $in: numberForms(phone) } })
    .select('_id name area last_selected_at')
    .populate('area', 'name')
    .lean();
});

// For the app: one entry per area, sorted by area name
const toStaffAreas = (accounts) => accounts
  .filter((a) => a.area && a.area._id)
  .map((a) => ({ account_id: String(a._id), area_id: String(a.area._id), area_name: a.area.name || 'Area' }))
  .sort((x, y) => x.area_name.localeCompare(y.area_name));

// Signed token + the user details the app keeps
const buildSession = (user, { familyMember = null, displayPhone, staffAreas = [], areaName = '', loginPhone, workspaces = [] } = {}) => new Promise((resolve, reject) => {
  const payload = { user: { id: user.id, role: user.role, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, member_id: user.member_id, permissions: user.permissions || [] } };
  if (loginPhone) payload.phone = loginPhone; // proven by OTP: opens partner workspaces
  jwt.sign(payload, process.env.JWT_SECRET, signOptions(user.role), (err, token) => {
    if (err) return reject(err);
    resolve({
      token,
      partner_workspaces: workspaces.length ? workspaces : undefined,
      user: {
        id: user.id,
        name: familyMember ? familyMember.name : user.name,
        role: user.role,
        phone_number: displayPhone || user.phone_number,
        is_family_member: !!familyMember,
        family_relation: familyMember ? familyMember.relation : undefined,
        assigned_category: user.assigned_category,
        assigned_categories: user.assigned_categories,
        assigned_locations: user.assigned_locations || [],
        member_id: user.member_id,
        permissions: user.permissions || [],
        phase: user.phase,
        block: user.block,
        house_no: user.house_no,
        property_type: user.property_type,
        address: user.address,
        gender: user.gender,
        // Which area this account belongs to, and (staff in several areas) the others
        area_id: user.area ? String(user.area._id || user.area) : undefined,
        area_name: areaName || undefined,
        staff_areas: staffAreas.length > 1 ? staffAreas : undefined,
      },
    });
  });
});

// ---------- partner hospitals / shops ----------
// Partner staff log in on the same screen. Someone who already has a Staff
// account gets the normal session (plus their partner workspaces). Anyone else
// gets a partner-only session. The app asks for this with `partner_login: true`,
// so app versions without partner screens behave as before.
const isPartnerOnly = (req, workspaces, users, dbPhone) =>
  req.body.partner_login === true && workspaces.length > 0
  && !users.some((u) => u.role === 'Staff' && u.phone_number === dbPhone);

// No `user` in the token, so it only works on the partner routes
const partnerSession = (phone, workspaces) => ({
  token: jwt.sign({ partner: true, phone }, process.env.JWT_SECRET),
  partner_workspaces: workspaces,
  user: { name: workspaces[0].me.name, role: 'Partner', phone_number: `+91${phone}` },
});

const MAX_OTP_FAILS = 5;

// In-memory store for OTPs (Key: phone_number, Value: { otp, expiresAt })
// Note: In production, consider using Redis or a Database for scalability.
const otpStore = new Map();

// @route   POST api/auth/register
// @desc    Register user (Resident or Staff)
// @access  Public
router.post('/register', async (req, res) => {
  const { name, phone_number, firebase_uid, role, department, address, relation, phase, block, house_no, property_type, family_members, gender, otp, area: areaId, terms_accepted, terms_version } = req.body;

  try {
    if (!phone_number) return res.status(400).json({ msg: 'Phone number is required' });
    const cleanPhone = phone_number.replace(/^\+91/, '').trim();
    const isTestAccount = ['9999999999', '8888888888'].includes(cleanPhone);

    // Verify OTP - STRICT: Account cannot be created without valid OTP
    if (!otp) {
      return res.status(400).json({ msg: 'OTP is required for registration' });
    }

    if (isTestAccount && otp === '123456') {
      // Test account OTP bypass
    } else {
      const regKey = `reg_${cleanPhone}`;
      const storedData = otpStore.get(regKey) || otpStore.get(cleanPhone);

      if (!storedData) {
        return res.status(400).json({ msg: 'OTP not found or expired. Please request a new one.' });
      }

      if (Date.now() > storedData.expiresAt) {
        otpStore.delete(regKey);
        otpStore.delete(cleanPhone);
        return res.status(400).json({ msg: 'OTP expired. Please request a new one.' });
      }

      if (storedData.otp !== otp.trim()) {
        return res.status(400).json({ msg: 'Invalid OTP' });
      }

      // OTP verified successfully, clear from store
      otpStore.delete(regKey);
      otpStore.delete(cleanPhone);
    }

    const dbPhoneNumber = phone_number.startsWith('+91') ? phone_number : `+91${cleanPhone}`;
    // The SuperAdmin account lives only in the admin panel, so its number can
    // also register as an app user (login already ignores SuperAdmin the same way)
    let user = await User.findOne({ 
      role: { $ne: 'SuperAdmin' },
      $or: [{ phone_number: dbPhoneNumber }, { phone_number: cleanPhone }] 
    });
    if (user) return res.status(400).json({ msg: 'User already exists with this phone number' });

    // Area the resident is registering into. Older app builds don't send one,
    // so they fall back to the original area.
    let area = null;
    // App builds from the reverted location feature send the phase name
    // (e.g. "Sushant Lok 3") as `area`; treat anything that isn't an id as legacy.
    if (areaId && mongoose.Types.ObjectId.isValid(String(areaId))) {
      area = await Area.findOne({ _id: areaId, is_active: true }).catch(() => null);
      if (!area) return res.status(400).json({ msg: 'Please select a valid area' });
    } else {
      area = getDefaultArea() ? { _id: getDefaultArea() } : null;
    }
    // From here on (address checks, save, live events) work inside that area
    if (area) setCurrentArea(area._id);

    // Handle address logic for Residents.
    // Village addresses may have no house number; those can't identify one
    // home, so they are never treated as duplicates. (Old app builds don't
    // send house_no at all and keep the check.)
    const hasHouseNo = house_no === undefined || String(house_no).trim() !== '';
    if (role === 'Resident' && address && hasHouseNo) {
      // Normalize address to keep only alphanumeric characters for comparison
      const normalizeAddress = (str) => (str || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const normalizedInputAddress = normalizeAddress(address);

      // Fetch all residents that have an address
      const allResidents = await User.find({ role: 'Resident', address: { $exists: true, $ne: null } });
      
      // Filter residents who have the same normalized address
      const existingAddressUsers = allResidents.filter(u => normalizeAddress(u.address) === normalizedInputAddress);

      if (existingAddressUsers.length > 0) {
        // If relation is not provided, prompt the user
        if (!relation) {
          return res.status(400).json({ 
            error_code: 'DUPLICATE_ADDRESS', 
            msg: 'This address is already registered. Please specify your relation (e.g., Tenant, Family).' 
          });
        }

        // If relation IS provided, prevent multiple "Owner" accounts
        const isNewRelationOwner = relation.trim().toLowerCase() === 'owner';
        if (isNewRelationOwner) {
          const hasExistingOwner = existingAddressUsers.some(u => {
            if (!u.relation) return true; // Default relation is considered 'Owner'
            return u.relation.trim().toLowerCase() === 'owner';
          });
          
          if (hasExistingOwner) {
            return res.status(400).json({ 
              msg: 'An Owner is already registered for this address. Please register as Tenant or Family member, or contact admin.' 
            });
          }
        }
      }
    }

    user = new User({ 
      name, 
      phone_number: dbPhoneNumber, 
      firebase_uid, 
      role: role || 'Resident', 
      department, 
      address, 
      relation, 
      phase, 
      block,
      house_no,
      property_type,
      family_members: family_members || [], 
      gender,
      area: area ? area._id : undefined,
      // Consent given on the registration screen (newer app builds only)
      ...(terms_accepted === true ? { terms_accepted_at: new Date(), terms_version: String(terms_version || '').slice(0, 32) || undefined } : {})
    });

    await user.save();

    // Emit live event to admin dashboard
    const io = req.app.get('io');
    if (io) {
      io.emit('user_created', user);
    }

    // Do NOT return JWT token so user is NOT automatically logged in!
    // User must be redirected to the login page and login themselves.
    res.json({ 
      success: true, 
      msg: 'Registration successful! Please login.', 
      user: { id: user.id, name: user.name, role: user.role, phone_number: user.phone_number } 
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// @route   POST api/auth/login
// @desc    Authenticate user & get token
// @access  Public
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  try {
    let user = await User.findOne({ email });
    if (!user) return res.status(400).json({ msg: 'Invalid Credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: 'Invalid Credentials' });

    user.has_logged_in = true;
    user.last_login_at = new Date();
    await user.save();

    const payload = { user: { id: user.id, role: user.role, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, permissions: user.permissions } };
    
    jwt.sign(payload, process.env.JWT_SECRET, signOptions(user.role), (err, token) => {
      if (err) throw err;
      res.json({ token, user: { id: user.id, name: user.name, role: user.role, email: user.email, area: user.area || null, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, assigned_locations: user.assigned_locations || [], permissions: user.permissions } });
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// ---------------------------------------------------------------------------
// Admin panel login by phone OTP (replaces email + password)
//
// portal 'SuperAdmin' -> SuperAdmin accounts
// portal 'AreaAdmin'  -> area Admin accounts
// portal 'SubAdmin'   -> SubAdmin accounts
// portal 'Admin'      -> SuperAdmin or area Admin (older admin panel builds)
// The OTP goes to the number saved on that account; whoever holds that phone
// shares the code. One number may be set on both an Admin and a SubAdmin; the
// portal ("Login as" on the login page) decides which account is signed in. Every real
// account needs the OTP sent by SMS. Only the demo area's Admin / Sub-Admin can
// use a fixed OTP, when ADMIN_DEMO_OTP is set (utils/adminDemo.js).
// ---------------------------------------------------------------------------
const ADMIN_PORTALS = {
  SuperAdmin: { roles: ['SuperAdmin'], label: 'Super Admin' },
  AreaAdmin: { roles: ['Admin'], label: 'Admin' },
  SubAdmin: { roles: ['SubAdmin'], label: 'Sub-Admin' },
  Admin: { roles: ['SuperAdmin', 'Admin'], label: 'Admin' },
};
const adminPortal = (p) => (typeof p === 'string' && Object.hasOwn(ADMIN_PORTALS, p) ? p : 'Admin');
const adminOtpFailures = new Map(); // phone -> { count, lockedUntil }
const ADMIN_MAX_FAILS = 5;
const ADMIN_LOCK_MS = 15 * 60 * 1000;

const toLocal10 = (p) => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').slice(-10);

const findAdminByPhone = async (phone10, portal) => {
  const { roles } = ADMIN_PORTALS[portal];
  const forms = [`+91${phone10}`, phone10];
  const users = await User.find({
    role: { $in: roles },
    $or: [{ phone_number: { $in: forms } }, { login_phones: { $in: forms } }],
  });
  // Older 'Admin' portal: a SuperAdmin wins over an area Admin with the same number
  return users.find((u) => u.role === 'SuperAdmin') || users[0] || null;
};

const adminLockedFor = (phone10) => {
  const f = adminOtpFailures.get(phone10);
  return f && f.lockedUntil > Date.now() ? Math.ceil((f.lockedUntil - Date.now()) / 60000) : 0;
};

// @route   POST api/auth/admin/send-otp
// @body    { phone_number, portal: 'SuperAdmin' | 'AreaAdmin' | 'SubAdmin' }
router.post('/admin/send-otp', async (req, res) => {
  try {
    const portal = adminPortal(req.body.portal);
    const phone10 = toLocal10(req.body.phone_number);
    if (phone10.length !== 10) return res.status(400).json({ msg: 'Please enter a valid 10-digit mobile number' });

    const locked = adminLockedFor(phone10);
    if (locked) return res.status(429).json({ msg: `Too many wrong attempts. Try again in ${locked} min.` });

    // Dummy login: fixed OTP, no SMS
    if (isAdminDemo(phone10, portal)) return res.json({ cooldown: 0, msg: 'Demo login: enter your fixed OTP' });

    const user = await findAdminByPhone(phone10, portal);
    if (!user) {
      return res.status(400).json({ msg: `This number is not registered as ${ADMIN_PORTALS[portal].label}. Please check the role you selected.` });
    }

    const limitMsg = takeSmsSlot(phone10, req);
    if (limitMsg) return res.status(429).json({ msg: limitMsg, cooldown: smsCooldown(phone10) });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    otpStore.set(`admin_${portal}_${phone10}`, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    const fast2smsKey = process.env.FAST2SMS_API_KEY;
    if (!fast2smsKey) {
      console.warn('[admin-otp] FAST2SMS_API_KEY not set; OTP not sent');
      return res.status(503).json({ msg: 'SMS service is not configured. Please contact support.' });
    }
    try {
      const response = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        { route: 'dlt', sender_id: 'ANTHLP', message: '225661', variables_values: otp, flash: 0, numbers: phone10 },
        { headers: { authorization: fast2smsKey } }
      );
      if (response.data && response.data.return === false) throw new Error(JSON.stringify(response.data));
    } catch (smsErr) {
      // Never reveal the OTP when SMS fails: this login controls the admin panel
      console.error('[admin-otp] SMS failed:', smsErr.message);
      return res.status(502).json({ msg: 'Could not send the OTP right now. Please try again.' });
    }

    res.json({ cooldown: smsCooldown(phone10), msg: `OTP sent to +91 ${phone10.slice(0, 2)}XXXXX${phone10.slice(-3)}` });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/auth/admin/verify-otp
// @body    { phone_number, otp, portal: 'SuperAdmin' | 'AreaAdmin' | 'SubAdmin' }
router.post('/admin/verify-otp', async (req, res) => {
  try {
    const portal = adminPortal(req.body.portal);
    const phone10 = toLocal10(req.body.phone_number);
    const otp = String(req.body.otp || '').trim();
    if (phone10.length !== 10 || !otp) return res.status(400).json({ msg: 'Phone number and OTP are required' });

    const locked = adminLockedFor(phone10);
    if (locked) return res.status(429).json({ msg: `Too many wrong attempts. Try again in ${locked} min.` });

    const key = `admin_${portal}_${phone10}`;
    const stored = otpStore.get(key);
    const demo = isAdminDemo(phone10, portal);
    const validOtp = demo ? isAdminDemoOtp(otp) : stored && Date.now() <= stored.expiresAt && stored.otp === otp;

    if (!validOtp) {
      const f = adminOtpFailures.get(phone10) || { count: 0, lockedUntil: 0 };
      f.count += 1;
      if (f.count >= ADMIN_MAX_FAILS) {
        f.count = 0;
        f.lockedUntil = Date.now() + ADMIN_LOCK_MS;
        otpStore.delete(key);
      }
      adminOtpFailures.set(phone10, f);
      const expired = stored && Date.now() > stored.expiresAt;
      return res.status(400).json({ msg: expired ? 'OTP expired. Please request a new one.' : 'Invalid OTP' });
    }

    otpStore.delete(key);
    adminOtpFailures.delete(phone10);

    const user = demo ? await getDemoAdmin(portal) : await findAdminByPhone(phone10, portal);
    if (!user) return res.status(400).json({ msg: 'This number is no longer registered for this portal.' });

    user.has_logged_in = true;
    user.last_login_at = new Date();
    await user.save();

    const payload = { user: { id: user.id, role: user.role, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, permissions: user.permissions } };
    jwt.sign(payload, process.env.JWT_SECRET, signOptions(user.role), (err, token) => {
      if (err) return res.status(500).json({ msg: 'Server error' });
      res.json({ token, user: { id: user.id, name: user.name, role: user.role, email: user.email, phone_number: user.phone_number, area: user.area || null, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, assigned_locations: user.assigned_locations || [], permissions: user.permissions } });
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ---------- Unified Phone-Only Web Portal Login ----------
// Auto-detects SuperAdmin, Admin, SubAdmin, Representative, or Partner Owner
// from just the 10-digit mobile number (no role dropdown needed).
const findWebRep = async (phone10) => {
  const Official = require('../models/Official');
  const own = await Official.findOne({ phone: { $in: [phone10, `+91${phone10}`] }, is_demo: { $ne: true }, is_active: true, app_access: true });
  if (own) return { official: own, member: null };
  const viaTeam = await Official.findOne({ 'office_team.phone': phone10, is_active: true, app_access: true, is_demo: { $ne: true } });
  if (viaTeam) return { official: viaTeam, member: viaTeam.office_team.find((m) => m.phone === phone10) };
  return null;
};

const findWebMatches = async (phone10) => {
  const PartnerMember = require('../models/PartnerMember');
  const matches = [];

  for (const portal of ['SuperAdmin', 'AreaAdmin', 'SubAdmin']) {
    const demo = isAdminDemo(phone10, portal);
    const user = demo ? await getDemoAdmin(portal) : await findAdminByPhone(phone10, portal);
    if (user) matches.push({ portal, demo, user });
  }

  const rep = await findWebRep(phone10);
  if (rep) matches.push({ portal: 'Representative', demo: false, ...rep });

  const workspaces = await workspacesFor(phone10);
  if (workspaces.length > 0) {
    const isOwner = await PartnerMember.exists({ phone: phone10, isActive: true, isOwner: true });
    if (isOwner) matches.push({ portal: 'Partner', demo: false, workspaces });
  }

  return matches;
};

// @route   POST api/auth/web/send-otp
// @body    { phone_number }
router.post('/web/send-otp', async (req, res) => {
  try {
    const phone10 = toLocal10(req.body.phone_number);
    if (phone10.length !== 10) return res.status(400).json({ msg: 'Please enter a valid 10-digit mobile number' });

    const locked = adminLockedFor(phone10);
    if (locked) return res.status(429).json({ msg: `Too many wrong attempts. Try again in ${locked} min.` });

    const matches = await findWebMatches(phone10);
    if (matches.length === 0) {
      const PartnerMember = require('../models/PartnerMember');
      const isTeamMember = await PartnerMember.exists({ phone: phone10, isActive: true, isOwner: { $ne: true } });
      if (isTeamMember) {
        return res.status(403).json({
          msg: 'Only the business owner can log in on the web portal. Team members should use the Staff App.',
        });
      }
      return res.status(400).json({ msg: 'This number is not registered for the web portal.' });
    }

    if (matches.some((m) => m.demo)) return res.json({ cooldown: 0, msg: 'Demo login: enter your fixed OTP' });

    const limitMsg = takeSmsSlot(phone10, req);
    if (limitMsg) return res.status(429).json({ msg: limitMsg, cooldown: smsCooldown(phone10) });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    otpStore.set(`web_${phone10}`, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    const fast2smsKey = process.env.FAST2SMS_API_KEY;
    if (!fast2smsKey) {
      console.warn('[web-otp] FAST2SMS_API_KEY not set; OTP not sent');
      return res.status(503).json({ msg: 'SMS service is not configured. Please contact support.' });
    }
    try {
      const response = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        { route: 'dlt', sender_id: 'ANTHLP', message: '225661', variables_values: otp, flash: 0, numbers: phone10 },
        { headers: { authorization: fast2smsKey } }
      );
      if (response.data && response.data.return === false) throw new Error(JSON.stringify(response.data));
    } catch (smsErr) {
      console.error('[web-otp] SMS failed:', smsErr.message);
      return res.status(502).json({ msg: 'Could not send the OTP right now. Please try again.' });
    }

    res.json({ cooldown: smsCooldown(phone10), msg: `OTP sent to +91 ${phone10.slice(0, 2)}XXXXX${phone10.slice(-3)}` });
  } catch (err) {
    console.error('[web/send-otp]', err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/auth/web/verify-otp
// @body    { phone_number, otp }
router.post('/web/verify-otp', async (req, res) => {
  try {
    const phone10 = toLocal10(req.body.phone_number);
    const otp = String(req.body.otp || '').trim();
    if (phone10.length !== 10 || !otp) return res.status(400).json({ msg: 'Phone number and OTP are required' });

    const locked = adminLockedFor(phone10);
    if (locked) return res.status(429).json({ msg: `Too many wrong attempts. Try again in ${locked} min.` });

    const matches = await findWebMatches(phone10);
    if (matches.length === 0) return res.status(400).json({ msg: 'This number is not registered for the web portal.' });

    const key = `web_${phone10}`;
    const stored = otpStore.get(key);
    const hasDemo = matches.some((m) => m.demo);
    const validOtp = (hasDemo && isAdminDemoOtp(otp)) || (stored && Date.now() <= stored.expiresAt && stored.otp === otp);

    if (!validOtp) {
      const f = adminOtpFailures.get(phone10) || { count: 0, lockedUntil: 0 };
      f.count += 1;
      if (f.count >= ADMIN_MAX_FAILS) {
        f.count = 0;
        f.lockedUntil = Date.now() + ADMIN_LOCK_MS;
        otpStore.delete(key);
      }
      adminOtpFailures.set(phone10, f);
      const expired = stored && Date.now() > stored.expiresAt;
      return res.status(400).json({ msg: expired ? 'OTP expired. Please request a new one.' : 'Invalid OTP' });
    }

    otpStore.delete(key);
    adminOtpFailures.delete(phone10);

    const sessions = [];
    for (const m of matches) {
      if (m.portal === 'Representative') {
        const official = m.official;
        const member = m.member;
        if (!member) {
          official.app_last_login_at = new Date();
          await official.save();
        }
        const claims = { official: String(official._id), ...(member ? { staff: String(member._id) } : {}) };
        const token = jwt.sign({ rep: claims }, process.env.JWT_SECRET, signOptions('Representative'));
        const Official = require('../models/Official');
        const full = await Official.findById(official._id).populate('areas', 'name').lean();
        sessions.push({
          portal: 'Representative',
          label: 'Representative',
          token,
          official: {
            ...full,
            id: String(full._id),
            repRole: member ? (member.access === 'assistant' ? 'assistant' : 'office') : 'owner',
          },
        });
      } else if (m.portal === 'Partner') {
        const ps = partnerSession(phone10, m.workspaces);
        sessions.push({
          portal: 'Partner',
          label: 'Partner',
          businessName: m.workspaces[0]?.business?.name || 'Business Dashboard',
          token: ps.token,
          user: ps.user,
          partner_workspaces: ps.partner_workspaces,
        });
      } else {
        const user = m.user;
        user.has_logged_in = true;
        user.last_login_at = new Date();
        await user.save();
        const payload = { user: { id: user.id, role: user.role, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, permissions: user.permissions } };
        const token = jwt.sign(payload, process.env.JWT_SECRET, signOptions(user.role));
        sessions.push({
          portal: m.portal,
          label: ADMIN_PORTALS[m.portal].label,
          token,
          user: {
            id: user.id,
            name: user.name,
            role: user.role,
            email: user.email,
            phone_number: user.phone_number,
            area: user.area || null,
            assigned_category: user.assigned_category,
            assigned_categories: user.assigned_categories,
            assigned_locations: user.assigned_locations || [],
            permissions: user.permissions,
          },
        });
      }
    }

    res.json({ sessions });
  } catch (err) {
    console.error('[web/verify-otp]', err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/auth/firebase-login
// @desc    Authenticate or Register user via Firebase Phone Auth
// @access  Public
router.post('/firebase-login', async (req, res) => {
  const { phone_number, firebase_uid } = req.body;

  try {
    if (!phone_number) return res.status(400).json({ msg: 'Phone number is required' });

    let users = await User.find({ phone_number });
    let user;
    
    // If user does not exist, auto-register as Resident
    if (users.length === 0) {
      user = new User({ 
        phone_number, 
        firebase_uid, 
        role: 'Resident',
        name: 'User ' + phone_number.slice(-4)
      });
      await user.save();
      
      // Emit live event to admin dashboard
      const io = req.app.get('io');
      if (io) {
        io.emit('user_created', user);
      }
    } else {
      user = users.find(u => u.role === 'Staff') 
          || users.find(u => u.role === 'Admin' || u.role === 'SubAdmin') 
          || users[0];
          
      // Update firebase_uid if not set
      if (!user.firebase_uid && firebase_uid) {
        user.firebase_uid = firebase_uid;
        await user.save();
      }
    }
    
    user.has_logged_in = true;
    user.last_login_at = new Date();
    await user.save();
    // Mark all accounts with same phone as active too
    if (user.phone_number) {
      await User.updateMany({ phone_number: user.phone_number, _id: { $ne: user._id } }, { has_logged_in: true, last_login_at: new Date() });
    }

    const payload = { user: { id: user.id, role: user.role, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, member_id: user.member_id } };
    
    jwt.sign(payload, process.env.JWT_SECRET, signOptions(user.role), (err, token) => {
      if (err) throw err;
      res.json({ token, user: { id: user.id, name: user.name, role: user.role, phone_number: user.phone_number, assigned_category: user.assigned_category, assigned_categories: user.assigned_categories, assigned_locations: user.assigned_locations || [], member_id: user.member_id } });
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// @route   POST api/auth/send-otp
// @desc    Generate and send OTP via Fast2SMS
// @access  Public
router.post('/send-otp', async (req, res) => {
  let { phone_number, role, type, address, relation, house_no } = req.body;
  
  try {
    if (!phone_number) return res.status(400).json({ msg: 'Phone number is required' });
    
    // Clean up phone number (remove +91 if provided for Fast2SMS)
    phone_number = phone_number.replace(/^\+91/, '').trim();
    
    if (phone_number.length !== 10) {
      return res.status(400).json({ msg: 'Invalid phone number format' });
    }

    // Staff app login for Play Store / App Store review: fixed OTP, no SMS
    if (isStaffDemoPhone(phone_number)) {
      if (type === 'register' || (role && role !== 'Staff') || !isStaffDemoOn()) {
        return res.status(400).json({ msg: 'This number cannot be used here.' });
      }
      return res.json({ cooldown: 0, msg: 'OTP sent successfully' });
    }

    const dbPhoneNumber = `+91${phone_number}`;

    // Handle REGISTRATION flow OTP
    if (type === 'register') {
      // SuperAdmin (admin panel only) does not block app registration
      let existingUser = await User.findOne({
        role: { $ne: 'SuperAdmin' },
        $or: [
          { phone_number: dbPhoneNumber },
          { phone_number: phone_number },
          { "family_members.phone_number": phone_number },
          { "family_members.phone_number": dbPhoneNumber }
        ]
      });

      if (existingUser) {
        return res.status(400).json({ msg: 'Phone number is already registered. Please login instead.' });
      }

      // Check address duplication if provided during registration
      // Same rule as /register: no house number (villages) -> no duplicate check
      const hasHouseNo = house_no === undefined || String(house_no).trim() !== '';
      if ((role === 'Resident' || !role) && address && hasHouseNo) {
        const normalizeAddress = (str) => (str || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        const normalizedInputAddress = normalizeAddress(address);
        const allResidents = await User.find({ role: 'Resident', address: { $exists: true, $ne: null } });
        const existingAddressUsers = allResidents.filter(u => normalizeAddress(u.address) === normalizedInputAddress);

        if (existingAddressUsers.length > 0) {
          if (!relation) {
            return res.status(400).json({ 
              error_code: 'DUPLICATE_ADDRESS', 
              msg: 'This address is already registered. Please specify your relation (e.g., Tenant, Family).' 
            });
          }

          const isNewRelationOwner = relation.trim().toLowerCase() === 'owner';
          if (isNewRelationOwner) {
            const hasExistingOwner = existingAddressUsers.some(u => {
              if (!u.relation) return true;
              return u.relation.trim().toLowerCase() === 'owner';
            });
            
            if (hasExistingOwner) {
              return res.status(400).json({ 
                msg: 'An Owner is already registered for this address. Please register as Tenant or Family member, or contact admin.' 
              });
            }
          }
        }
      }

      // Generate 6 digit OTP for registration
      const isTestAccount = ['9999999999', '8888888888'].includes(phone_number);
      const otp = isTestAccount ? '123456' : Math.floor(100000 + Math.random() * 900000).toString();

      otpStore.set(`reg_${phone_number}`, {
        otp,
        expiresAt: Date.now() + 5 * 60 * 1000
      });

      if (isTestAccount) {
        return res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP sent successfully (Test Account)' });
      }

      const limitMsg = takeSmsSlot(phone_number, req);
      if (limitMsg) return res.status(429).json({ msg: limitMsg, cooldown: smsCooldown(phone_number) });

      const fast2smsKey = process.env.FAST2SMS_API_KEY;
      if (!fast2smsKey) {
        console.warn("Fast2SMS API Key is not set in environment variables! OTP logged for testing: ", otp);
        return res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP generated (Dev mode: API key missing)', dev_otp: otp });
      }

      try {
        const response = await axios.post(
          'https://www.fast2sms.com/dev/bulkV2',
          {
            route: 'dlt',
            sender_id: 'ANTHLP',
            message: '225661',
            variables_values: String(otp),
            flash: 0,
            numbers: phone_number,
          },
          {
            headers: {
              authorization: fast2smsKey,
            },
          }
        );

        if (response.data.return === false) {
           console.warn("Fast2SMS DLT API returned false. Fallback to Dev Mode. OTP:", otp, response.data);
           return res.json({ cooldown: smsCooldown(phone_number), msg: `Test Mode OTP: ${otp} (Fast2SMS failed)`, dev_otp: otp });
        }

        console.log("Fast2SMS DLT sent successfully:", response.data);
        return res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP sent successfully to your mobile number' });
      } catch (apiError) {
        console.warn("Fast2SMS API threw an error. Fallback to Dev Mode. OTP:", otp);
        return res.json({ cooldown: smsCooldown(phone_number), msg: `Test Mode OTP: ${otp}`, dev_otp: otp });
      }
    }

    // NORMAL LOGIN FLOW: Check if user is registered before sending OTP.
    // Admin-panel accounts (SuperAdmin) can share a number with an app user,
    // so ignore them here and prefer the account matching the requested role.
    const candidates = await User.find({
      role: { $ne: 'SuperAdmin' },
      $or: [
        { phone_number: dbPhoneNumber },
        { "family_members.phone_number": phone_number },
        { "family_members.phone_number": dbPhoneNumber }
      ]
    });
    const isAppUser = (u) => !['Admin', 'SubAdmin'].includes(u.role);
    let userExists = (role ? candidates.find((u) => u.role === role) : null)
      || (role === 'Resident' ? candidates.find((u) => u.role === 'Member') : null)
      || candidates.find(isAppUser)
      || candidates[0]
      || null;
    
    const workspaces = await workspacesFor(phone_number);

    // Explicit Staff vs Partner radio button enforcement
    if (role === 'Partner') {
      if (workspaces.length === 0) {
        const isStaff = candidates.some((u) => u.role === 'Staff' && u.phone_number === dbPhoneNumber);
        return res.status(isStaff ? 403 : 400).json({
          msg: isStaff
            ? 'This number is registered as Staff. Please select Staff to log in.'
            : 'Number not registered as a business partner or team member.',
        });
      }
      if (req.body.owner_only === true) {
        const PartnerMember = require('../models/PartnerMember');
        const isOwnerAccount = await PartnerMember.exists({ phone: phone_number, isActive: true, isOwner: true });
        if (!isOwnerAccount) {
          return res.status(403).json({
            msg: 'Only the business owner can log in on the web portal. Team members should use the Staff App.',
          });
        }
      }
    } else if (role === 'Staff' && req.body.partner_login !== true && workspaces.length > 0) {
      const isStaff = candidates.some((u) => u.role === 'Staff' && u.phone_number === dbPhoneNumber);
      if (!isStaff) {
        return res.status(403).json({ msg: 'This number is registered as a Partner. Please select Partner to log in.' });
      }
    }

    const partnerOnly = (role === 'Partner' && workspaces.length > 0) || isPartnerOnly(req, workspaces, candidates, dbPhoneNumber);

    if (!userExists && !partnerOnly) {
      // Auto-register Reviewer test accounts
      if (phone_number === '9999999999') {
        userExists = new User({ name: 'Resident Reviewer', phone_number: dbPhoneNumber, role: 'Resident' });
        await userExists.save();
      } else if (phone_number === '8888888888') {
        userExists = new User({ name: 'Staff Reviewer', phone_number: dbPhoneNumber, role: 'Staff', assigned_category: 'Electrical', assigned_categories: ['Electrical'] });
        await userExists.save();
      } else {
        return res.status(400).json({ msg: 'Number not registered. Please sign up first.' });
      }
    }

    if (!partnerOnly && role && userExists.role !== role) {
      // Check if this phone number is a family member
      const isFamily = (userExists.family_members || []).some(f => {
        const cleanF = (f.phone_number || '').replace(/^\+91/, '').trim();
        return cleanF === phone_number;
      });
      const isMemberResidentCross = (role === 'Resident' && userExists.role === 'Member');
      if (!isFamily && !isMemberResidentCross) {
        return res.status(403).json({ msg: `Access Denied. You are registered as ${userExists.role}, not ${role}.` });
      }
    }

    // Generate 6 digit OTP (Hardcoded for Review Accounts)
    const isTestAccount = ['9999999999', '8888888888'].includes(phone_number);
    const otp = isTestAccount ? '123456' : Math.floor(100000 + Math.random() * 900000).toString();
    
    // Store OTP with 5 minute expiration
    otpStore.set(phone_number, {
      otp,
      expiresAt: Date.now() + 5 * 60 * 1000
    });

    // Bypass Fast2SMS for Review Accounts
    if (isTestAccount) {
      return res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP sent successfully (Test Account)' });
    }

    const limitMsg = takeSmsSlot(phone_number, req);
    if (limitMsg) return res.status(429).json({ msg: limitMsg, cooldown: smsCooldown(phone_number) });

    // Call Fast2SMS API
    // Partner staff see other residents' details: never show their OTP when SMS fails
    const smsFailed = 'Could not send the OTP right now. Please try again.';
    const fast2smsKey = process.env.FAST2SMS_API_KEY;
    if (!fast2smsKey) {
      console.warn("Fast2SMS API Key is not set in environment variables! OTP logged for testing: ", otp);
      return res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP generated (Dev mode: API key missing)', dev_otp: otp });
    }

    try {
      const response = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        {
          route: 'dlt',
          sender_id: 'ANTHLP',
          message: '225661',
          variables_values: String(otp),
          flash: 0,
          numbers: phone_number,
        },
        {
          headers: {
            authorization: fast2smsKey,
          },
        }
      );

      if (response.data.return === false) {
         if (workspaces.length) return res.status(502).json({ msg: smsFailed });
         console.warn("Fast2SMS DLT API returned false. Fallback to Dev Mode. OTP:", otp, response.data);
         return res.json({ cooldown: smsCooldown(phone_number), msg: `Test Mode OTP: ${otp} (Fast2SMS failed)`, dev_otp: otp });
      }

      console.log("Fast2SMS DLT sent successfully:", response.data);
      res.json({ cooldown: smsCooldown(phone_number), msg: 'OTP sent successfully to your mobile number' });
    } catch (apiError) {
      if (workspaces.length) return res.status(502).json({ msg: smsFailed });
      console.warn("Fast2SMS API threw an error. Fallback to Dev Mode. OTP:", otp);
      return res.json({ cooldown: smsCooldown(phone_number), msg: `Test Mode OTP: ${otp}`, dev_otp: otp });
    }
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// @route   POST api/auth/verify-otp
// @desc    Verify OTP and Authenticate user
// @access  Public
router.post('/verify-otp', async (req, res) => {
  let { phone_number, otp, role } = req.body;

  try {
    if (!phone_number || !otp) return res.status(400).json({ msg: 'Phone number and OTP are required' });
    
    phone_number = phone_number.replace(/^\+91/, '').trim();

    // Staff app login for Play Store / App Store review (utils/staffDemo.js)
    if (isStaffDemoPhone(phone_number)) {
      if ((role && role !== 'Staff') || !isStaffDemoOn() || String(otp).trim() !== DEMO_OTP) {
        return res.status(400).json({ msg: 'Invalid OTP' });
      }
      const demo = await getDemoStaff();
      // Not demo.save(): logins at the same moment share this document
      await runUnscoped(async () => await User.updateOne({ _id: demo._id }, { $set: { has_logged_in: true, last_login_at: new Date() } }));
      return res.json(await buildSession(demo));
    }
    
    const storedData = otpStore.get(phone_number);
    
    if (!storedData) {
      return res.status(400).json({ msg: 'OTP not found or expired. Please request a new one.' });
    }
    
    if (Date.now() > storedData.expiresAt) {
      otpStore.delete(phone_number);
      return res.status(400).json({ msg: 'OTP expired. Please request a new one.' });
    }
    
    if (storedData.otp !== otp) {
      // Stop guessing: after a few wrong tries this OTP no longer works
      storedData.fails = (storedData.fails || 0) + 1;
      if (storedData.fails >= MAX_OTP_FAILS) {
        otpStore.delete(phone_number);
        return res.status(400).json({ msg: 'Too many wrong attempts. Please request a new OTP.' });
      }
      return res.status(400).json({ msg: 'Invalid OTP' });
    }
    
    // OTP verified successfully, remove from store
    otpStore.delete(phone_number);

    const dbPhoneNumber = `+91${phone_number}`;
    // The SuperAdmin account only signs in to the admin panel
    let users = await User.find({
      role: { $ne: 'SuperAdmin' },
      $or: [
        { phone_number: dbPhoneNumber },
        { "family_members.phone_number": phone_number },
        { "family_members.phone_number": dbPhoneNumber }
      ]
    });
    
    const workspaces = await workspacesFor(phone_number);
    if (role === 'Partner') {
      if (workspaces.length === 0) {
        return res.status(403).json({ msg: 'Number not registered as a business partner or team member.' });
      }
      if (req.body.owner_only === true) {
        const PartnerMember = require('../models/PartnerMember');
        const isOwnerAccount = await PartnerMember.exists({ phone: phone_number, isActive: true, isOwner: true });
        if (!isOwnerAccount) {
          return res.status(403).json({
            msg: 'Only the business owner can log in on the web portal. Team members should use the Staff App.',
          });
        }
      }
      return res.json(partnerSession(phone_number, workspaces));
    }
    if (isPartnerOnly(req, workspaces, users, dbPhoneNumber)) {
      return res.json(partnerSession(phone_number, workspaces));
    }

    if (users.length === 0) {
      return res.status(400).json({ msg: 'Number not registered. Please sign up first.' });
    }
    
    // A staff number can hold one Staff account per area: open the area used
    // last (the app lets the staff switch to the others)
    const staffUsers = users
      .filter(u => u.role === 'Staff' && u.phone_number === dbPhoneNumber)
      .sort((a, b) => (new Date(b.last_selected_at || 0)) - (new Date(a.last_selected_at || 0)));

    // Prioritize explicitly requested role if provided (e.g. Resident, Member, Staff)
    let user = (role === 'Staff' ? staffUsers[0] : null)
            || (role ? users.find(u => u.role === role) : null)
            || staffUsers[0]
            || users.find(u => u.role === 'Staff')
            || users.find(u => u.role === 'Admin' || u.role === 'SubAdmin')
            || users.find(u => u.role === 'Member')
            || users[0];

    // Check if logging in as family member
    const matchingFamilyMember = (user.family_members || []).find(f => {
      const cleanF = (f.phone_number || '').replace(/^\+91/, '').trim();
      return cleanF === phone_number;
    });

    if (role && user.role !== role) {
      const isFamily = !!matchingFamilyMember;
      const isMemberResidentCross = (role === 'Resident' && user.role === 'Member');
      if (!isFamily && !isMemberResidentCross) {
        return res.status(403).json({ msg: `Access Denied. You are registered as ${user.role}, not ${role}.` });
      }
    }

    user.has_logged_in = true;
    user.last_login_at = new Date();
    if (user.role === 'Staff') user.last_selected_at = new Date();
    await user.save();
    // Mark all accounts with same phone as active too
    if (user.phone_number) {
      await User.updateMany({ phone_number: user.phone_number, _id: { $ne: user._id } }, { has_logged_in: true, last_login_at: new Date() });
    }

    const displayPhone = matchingFamilyMember ? dbPhoneNumber : user.phone_number;

    // Staff in several areas: tell the app which areas it can switch to
    let staffAreas = [];
    let areaName = '';
    if (user.role === 'Staff' && !matchingFamilyMember) {
      staffAreas = toStaffAreas(await staffAccountsFor(user.phone_number));
      areaName = (staffAreas.find(a => a.account_id === String(user._id)) || {}).area_name || '';
    }

    const session = await buildSession(user, { familyMember: matchingFamilyMember, displayPhone, staffAreas, areaName, loginPhone: phone_number, workspaces });
    res.json(session);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// @route   GET api/auth/staff-areas
// @desc    Areas the signed-in staff's number works in (one Staff account each)
// @access  Private (Staff)
router.get('/staff-areas', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Staff') return res.json({ areas: [], current_account_id: String(req.user._id) });
    const areas = toStaffAreas(await staffAccountsFor(req.user.phone_number));
    res.json({ areas: areas.length > 1 ? areas : [], current_account_id: String(req.user._id) });
  } catch (err) {
    console.error('staff-areas error:', err.message);
    res.status(500).json({ msg: 'Could not load your areas. Please try again.' });
  }
});

// @route   POST api/auth/switch-area
// @desc    Staff with one number in several areas: sign in to another area's
//          account. Only an account with the same number and role Staff can be
//          chosen, so a staff can never reach an area they are not added to.
// @access  Private (Staff)
router.post('/switch-area', auth, async (req, res) => {
  try {
    const { account_id } = req.body || {};
    if (req.user.role !== 'Staff') return res.status(403).json({ msg: 'Only staff can switch areas.' });
    if (!account_id || !mongoose.Types.ObjectId.isValid(String(account_id))) {
      return res.status(400).json({ msg: 'Please choose an area.' });
    }

    const accounts = await staffAccountsFor(req.user.phone_number);
    const match = accounts.find(a => String(a._id) === String(account_id));
    if (!match) return res.status(403).json({ msg: 'You are not added as staff in that area.' });

    const target = await runUnscoped(async () => await User.findById(match._id));
    if (!target || target.role !== 'Staff') return res.status(403).json({ msg: 'You are not added as staff in that area.' });

    target.has_logged_in = true;
    target.last_login_at = new Date();
    target.last_selected_at = new Date();
    await runUnscoped(async () => await target.save());

    const staffAreas = toStaffAreas(accounts);
    const areaName = (staffAreas.find(a => a.account_id === String(target._id)) || {}).area_name || '';
    const session = await buildSession(target, {
      staffAreas, areaName, loginPhone: req.loginPhone, workspaces: await workspacesFor(req.loginPhone),
    });
    res.json(session);
  } catch (err) {
    console.error('switch-area error:', err.message);
    res.status(500).json({ msg: 'Could not switch the area. Please try again.' });
  }
});

// @route   POST api/auth/logout
// @desc    Logout user and mark as inactive
// @access  Public
router.post('/logout', async (req, res) => {
  const { userId } = req.body;
  try {
    if (!userId) return res.status(400).json({ msg: 'User ID is required' });
    
    let user = await User.findById(userId);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    // has_logged_in stays true on logout — Active means "account set up", not "currently online"
    // Only update last_login_at is not needed on logout

    res.json({ msg: 'Logged out successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
