const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
require('../models/Area');
const Business = require('../models/Business');
const auth = require('../middleware/auth');
const { runUnscoped } = require('../utils/areaContext');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const PartnerMember = require('../models/PartnerMember');
const { applyPartnerConfig, assertUniqueBusinessPhone, phone10, nextNumber, addMember, findMember, updateMember, memberView } = require('../utils/partner');

// Errors about what was typed are shown as they are; the rest stay generic
const sendFailure = (res, err, label) => {
  if (err.expose) return res.status(err.status).json({ message: err.message });
  console.error(`${label}:`, err);
  res.status(500).json({ message: `Server error ${label.replace('Error ', '')}` });
};

// Businesses listed before partner logins existed have nobody who can sign in
const hasLogin = (businessId) => PartnerMember.exists({
  business: businessId, isActive: true, $or: [{ isOwner: true }, { access: 'admin' }],
});

// Lets this number log in as the owner (it may already be in the team)
const makeOwner = (business, phone) => PartnerMember.findOneAndUpdate(
  { business: business._id, phone },
  { $set: { name: business.name, title: 'Owner', access: 'admin', isOwner: true, isActive: true } },
  { upsert: true, setDefaultsOnInsert: true, runValidators: true }
);

// Helper to upload a list of images to S3 (no limit)
async function processImages(imagesList) {
  if (!Array.isArray(imagesList)) return [];
  const processed = [];
  for (const item of imagesList) {
    if (typeof item === 'string' && item.startsWith('data:image')) {
      try {
        const s3Res = await uploadToS3(item, 'businesses');
        processed.push(s3Res.secure_url);
      } catch (err) {
        console.error('Error uploading business image to S3:', err);
      }
    } else if (typeof item === 'string' && item.trim()) {
      // Existing S3 or CDN URL
      processed.push(item.trim());
    }
  }
  return processed;
}

// @route   GET api/businesses
// @desc    Get businesses (filtered for app user's area, or all for admin)
// @access  Public
router.get('/', async (req, res) => {
  try {
    const { category, all } = req.query;
    // Signed-in people get their own area's shops even when the app sends no area
    const areaId = [req.query.areaId, req.areaId && String(req.areaId)].find((id) => mongoose.Types.ObjectId.isValid(id));

    return await runUnscoped(async () => {
      let query = {};

      if (all === 'true') {
        // Super admin fetching all businesses
        if (category && category !== 'All') {
          query.category = category;
        }
      } else {
        // App user fetching active businesses
        query.isActive = true;

        const isValidAreaId = areaId && areaId !== 'undefined' && areaId !== 'null' && mongoose.Types.ObjectId.isValid(areaId);

        if (isValidAreaId) {
          query.$or = [
            { isUniversal: true },
            { area: areaId }
          ];
        } else {
          // If no area specified or invalid, return universal only
          query.isUniversal = true;
        }

        if (category && category !== 'All') {
          query.category = category;
        }
      }

      const businesses = await Business.find(query)
        .populate('area', 'name city')
        .sort({ sortOrder: 1, createdAt: -1 })
        .lean();

      res.json(businesses);
    });
  } catch (err) {
    console.error('Error fetching businesses:', err);
    res.status(500).json({ message: 'Server error fetching businesses' });
  }
});

// @route   POST api/businesses
// @desc    Create a new business (Main Super Admin only)
// @access  Private (Main Super Admin)
router.post('/', auth, async (req, res) => {
  try {
    if (!req.isSuperAdmin) {
      return res.status(403).json({ message: 'Access denied: Only the Main Super Admin can manage local businesses' });
    }

    const { name, category, meta, offer, km, rating, phone, whatsapp, area, isUniversal, sortOrder, images, image } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Business name is required' });
    }

    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ message: 'Business phone number is required' });
    }
    const cleanPhone = await assertUniqueBusinessPhone(phone);

    // Optional team members added during registration (validated BEFORE creating business)
    const rawTeam = Array.isArray(req.body.team_members) ? req.body.team_members : [];
    const seenPhones = new Set([cleanPhone]);
    const validatedTeam = [];
    for (let i = 0; i < rawTeam.length; i++) {
      const entry = rawTeam[i] || {};
      const memberName = String(entry.name || '').trim().slice(0, 60);
      const memberPhoneRaw = String(entry.phone || '').trim();
      if (!memberName) {
        return res.status(400).json({ message: `Team member #${i + 1}: name is required` });
      }
      if (!memberPhoneRaw) {
        return res.status(400).json({ message: `Team member #${i + 1}: phone number is required` });
      }
      const memberPhone = await assertUniqueBusinessPhone(memberPhoneRaw);
      if (seenPhones.has(memberPhone)) {
        return res.status(409).json({ message: `Duplicate phone number ${memberPhone} (matches owner or another team member)` });
      }
      seenPhones.add(memberPhone);
      validatedTeam.push({ name: memberName, phone: memberPhone });
    }

    const isValidArea = area && area !== 'undefined' && area !== 'null' && mongoose.Types.ObjectId.isValid(area);
    const universal = isUniversal === true || isUniversal === 'true' || !isValidArea;
    const rawImages = Array.isArray(images) ? images : (image ? [image] : []);
    const uploadedImages = await processImages(rawImages);

    const business = new Business({
      name: name.trim(),
      category: category || 'Services',
      meta: (meta || '').trim(),
      offer: (offer || '').trim(),
      km: (km || '').trim(),
      rating: (rating || '4.5').trim(),
      phone: cleanPhone,
      whatsapp: (whatsapp || '').trim(),
      image: uploadedImages[0] || '',
      images: uploadedImages,
      area: universal ? null : area,
      isUniversal: universal,
      isActive: true,
      sortOrder: Number(sortOrder) || 0,
      partner: {
        enabled: true,
        type: 'shop',
        partner_id: await nextNumber('AHP'),
        acceptingBookings: false,
        supportsCodeVerify: true,
        bookingMode: 'time_slot',
        slotDurationMin: 30,
        workingHours: { open: '09:00', close: '21:00', closedDays: [] },
        services: [],
      },
    });
    if (req.body.partner) await applyPartnerConfig(business, req.body.partner);

    const saved = await business.save();
    // Auto-create the business owner's login record using the registered phone
    await PartnerMember.create({
      business: saved._id,
      phone: cleanPhone,
      name: saved.name,
      title: 'Owner',
      access: 'admin',
      isOwner: true,
      isActive: true,
    });
    // Create any optional team members supplied at registration
    if (validatedTeam.length > 0) {
      await PartnerMember.insertMany(
        validatedTeam.map((m) => ({
          business: saved._id,
          phone: m.phone,
          name: m.name,
          title: 'Staff',
          access: 'bookings',
          isOwner: false,
          isActive: true,
        }))
      );
    }
    const populated = await Business.findById(saved._id).populate('area', 'name city').lean();

    res.status(201).json(populated);
  } catch (err) {
    sendFailure(res, err, 'Error creating business');
  }
});

// @route   PUT api/businesses/:id
// @desc    Update a business (Main Super Admin only)
// @access  Private (Main Super Admin)
router.put('/:id', auth, async (req, res) => {
  try {
    if (!req.isSuperAdmin) {
      return res.status(403).json({ message: 'Access denied: Only the Main Super Admin can manage local businesses' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Business not found' });
    }

    const { name, category, meta, offer, km, rating, phone, whatsapp, area, isUniversal, isActive, sortOrder, images, image } = req.body;

    const business = await Business.findById(req.params.id);
    if (!business) {
      return res.status(404).json({ message: 'Business not found' });
    }

    if (name !== undefined) business.name = name.trim();
    if (category !== undefined) business.category = category;
    if (meta !== undefined) business.meta = meta.trim();
    if (offer !== undefined) business.offer = offer.trim();
    if (km !== undefined) business.km = km.trim();
    if (rating !== undefined) business.rating = rating.trim();

    let nextOwnerPhone = null;
    let firstOwnerPhone = null; // older listing: same number, but no login yet
    if (phone !== undefined) {
      const trimmedPhone = String(phone).trim();
      if (!trimmedPhone) {
        return res.status(400).json({ message: 'Business phone number is required' });
      }
      const existingClean = phone10(business.phone || '');
      const incomingClean = phone10(trimmedPhone);
      if (incomingClean !== existingClean) {
        nextOwnerPhone = await assertUniqueBusinessPhone(trimmedPhone, { excludeBusinessId: business._id });
        business.phone = nextOwnerPhone;
      } else {
        business.phone = existingClean || trimmedPhone;
        if (!(await hasLogin(business._id))) {
          firstOwnerPhone = await assertUniqueBusinessPhone(trimmedPhone, { excludeBusinessId: business._id });
        }
      }
    }
    if (whatsapp !== undefined) business.whatsapp = whatsapp.trim();
    if (isActive !== undefined) business.isActive = Boolean(isActive);
    if (sortOrder !== undefined) business.sortOrder = Number(sortOrder) || 0;

    if (!business.partner) business.partner = {};
    // Only together with the phone, which gives the owner a login. Just hiding or
    // showing an older listing must not turn it into a partner nobody can open.
    if (phone !== undefined) {
      if (!business.partner.enabled) business.partner.enabled = true;
      if (!business.partner.partner_id) business.partner.partner_id = await nextNumber('AHP');
    }

    if (images !== undefined) {
      const uploadedImages = await processImages(images);
      business.images = uploadedImages;
      business.image = uploadedImages[0] || '';
    } else if (image !== undefined) {
      const uploaded = await processImages([image]);
      business.image = uploaded[0] || '';
      if (uploaded[0] && !business.images.includes(uploaded[0])) {
        business.images.unshift(uploaded[0]);
      }
    }

    if (isUniversal !== undefined || area !== undefined) {
      const isValidArea = area && area !== 'undefined' && area !== 'null' && mongoose.Types.ObjectId.isValid(area);
      const universal = isUniversal === true || isUniversal === 'true' || !isValidArea;
      business.isUniversal = universal;
      business.area = universal ? null : area;
    }

    if (req.body.partner) await applyPartnerConfig(business, req.body.partner);

    await business.save();
    if (firstOwnerPhone) await makeOwner(business, firstOwnerPhone);
    if (nextOwnerPhone) {
      const ownerMember = await PartnerMember.findOne({ business: business._id, isOwner: true });
      if (ownerMember) {
        ownerMember.phone = nextOwnerPhone;
        ownerMember.name = business.name;
        ownerMember.isActive = true;
        ownerMember.pendingPhone = '';
        ownerMember.pendingOtp = '';
        ownerMember.pendingOtpExpires = null;
        ownerMember.pendingOtpAttempts = 0;
        await ownerMember.save();
      } else {
        await makeOwner(business, nextOwnerPhone);
      }
    }
    const populated = await Business.findById(business._id).populate('area', 'name city').lean();

    res.json(populated);
  } catch (err) {
    sendFailure(res, err, 'Error updating business');
  }
});

// @route   DELETE api/businesses/:id
// @desc    Delete a business (Main Super Admin only)
// @access  Private (Main Super Admin)
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!req.isSuperAdmin) {
      return res.status(403).json({ message: 'Access denied: Only the Main Super Admin can manage local businesses' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Business not found' });
    }

    const business = await Business.findById(req.params.id);
    if (!business) {
      return res.status(404).json({ message: 'Business not found' });
    }

    // Clean up S3 images if any
    if (Array.isArray(business.images)) {
      for (const imgUrl of business.images) {
        try {
          await deleteFromS3(imgUrl);
        } catch (e) {
          // ignore safe delete
        }
      }
    }

    await Business.findByIdAndDelete(req.params.id);
    await PartnerMember.deleteMany({ business: req.params.id }); // discount records are kept

    res.json({ message: 'Business deleted successfully', id: req.params.id });
  } catch (err) {
    console.error('Error deleting business:', err);
    res.status(500).json({ message: 'Server error deleting business' });
  }
});

// ---------- partner team (Super Admin) ----------
// The Super Admin adds the first admin of a partner; that person can then manage
// the rest of the team in the app (routes/partner.js).
const partnerTeam = (label, handler) => [auth, async (req, res) => {
  try {
    if (!req.isSuperAdmin) {
      return res.status(403).json({ message: 'Access denied: Only the Main Super Admin can manage partner teams' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !(await Business.exists({ _id: req.params.id }))) {
      return res.status(404).json({ message: 'Business not found' });
    }
    await handler(req, res);
  } catch (err) {
    sendFailure(res, err, label);
  }
}];
const teamView = (m) => memberView(m, { fullPhone: true });

// @route   GET api/businesses/:id/members
router.get('/:id/members', partnerTeam('Error loading team', async (req, res) => {
  res.json((await PartnerMember.find({ business: req.params.id }).sort({ createdAt: 1 }).lean()).map(teamView));
}));

// @route   POST api/businesses/:id/members   { name, phone, title, access: verify | bookings | admin }
router.post('/:id/members', partnerTeam('Error adding team member', async (req, res) => {
  res.status(201).json(teamView(await addMember(req.params.id, req.body || {})));
}));

// @route   PUT api/businesses/:id/members/:memberId   { name, title, access, is_active }
router.put('/:id/members/:memberId', partnerTeam('Error updating team member', async (req, res) => {
  res.json(teamView(await updateMember(await findMember(req.params.id, req.params.memberId), req.body || {})));
}));

// @route   DELETE api/businesses/:id/members/:memberId
router.delete('/:id/members/:memberId', partnerTeam('Error removing team member', async (req, res) => {
  const member = await findMember(req.params.id, req.params.memberId);
  if (member.isOwner) {
    return res.status(400).json({ message: 'Cannot remove the business owner. Update the Owner Login Phone Number instead.' });
  }
  await member.deleteOne();
  res.json({ message: 'Removed from the team' });
}));

module.exports = router;
