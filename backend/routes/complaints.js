const express = require('express');
const router = express.Router();
const Complaint = require('../models/Complaint');
const Category = require('../models/Category');
const User = require('../models/User');
const auth = require('../middleware/auth');
const { uploadToS3 } = require('../utils/s3Uploader');
const multer = require('multer');
const { als } = require('../utils/areaContext');

// Voice notes on complaints and replies (recorded in the app as AAC .m4a)
const MAX_VOICE_BYTES = 10 * 1024 * 1024;
const MAX_VOICE_SECONDS = 3 * 60;
const VOICE_FOLDER = 'complaint-voice';
const voiceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VOICE_BYTES, files: 1 } });
const VOICE_EXT = {
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/3gpp': '3gp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
};
// Only accept voice URLs this server uploaded
const isOwnVoiceUrl = (url) => typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/complaint-voice\//i.test(url);
const cleanVoiceDuration = (d) => {
  const n = Number(d);
  return Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, MAX_VOICE_SECONDS) * 10) / 10 : null;
};

// Photos and short videos on replies (sent from the admin panel)
const MAX_REPLY_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_REPLY_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_REPLY_VIDEO_SECONDS = 60;
const REPLY_VIDEO_FOLDER = 'complaint-video';
const mediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_REPLY_VIDEO_BYTES, files: 1 } });
const MEDIA_EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/3gpp': '3gp', 'video/webm': 'webm',
};
// Only accept video URLs this server uploaded
const isOwnVideoUrl = (url) => typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/complaint-video\//i.test(url);
const cleanVideoDuration = (d) => {
  const n = Number(d);
  return Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, MAX_REPLY_VIDEO_SECONDS) * 10) / 10 : null;
};

// Escape text so it is matched literally inside a RegExp
// (category names like "Electricity (Street Light)" contain regex characters).
const escapeRegex = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The staff app sends after_image as JSON { uri, note, resolved_at, resolved_by }
// where uri is a base64 photo; older apps send a plain base64 or URL string.
// Upload any base64 photo to S3 so it is never stored inside the complaint.
const storeAfterImage = async (afterImage) => {
  if (typeof afterImage !== 'string' || !afterImage) return afterImage;
  if (afterImage.startsWith('data:image')) {
    const result = await uploadToS3(afterImage, 'complaints_resolved');
    return result.secure_url;
  }
  if (afterImage.trim().startsWith('{')) {
    let data;
    try { data = JSON.parse(afterImage); } catch (_) { return afterImage; }
    if (data && typeof data.uri === 'string' && data.uri.startsWith('data:image')) {
      const result = await uploadToS3(data.uri, 'complaints_resolved');
      data.uri = result.secure_url;
      return JSON.stringify(data);
    }
  }
  return afterImage;
};

// POST /api/complaints/media
// Upload a photo or a short video for a reply (multipart field "file").
// Returns { url, type, duration }; send it as image, or as video (+ video_duration).
router.post('/media', auth, (req, res, next) => {
  // Multer calls back outside this request's area context; re-enter it
  const store = als.getStore();
  mediaUpload.single('file')(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'File is too large. Videos can be up to 50 MB.' });
    return res.status(400).json({ msg: 'Could not read the file.' });
  });
}, async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ msg: 'No file received.' });
    const mime = (file.mimetype || '').toLowerCase();
    const type = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : null;
    if (!type) return res.status(400).json({ msg: 'Only photos and videos can be sent.' });
    if (type === 'image' && file.size > MAX_REPLY_IMAGE_BYTES) {
      return res.status(413).json({ msg: 'Photo is too large (max 15 MB).' });
    }
    const duration = Number(req.body.duration);
    if (type === 'video' && Number.isFinite(duration) && duration > MAX_REPLY_VIDEO_SECONDS + 1) {
      return res.status(400).json({ msg: `Video must be ${MAX_REPLY_VIDEO_SECONDS} seconds or shorter.` });
    }
    const folder = type === 'image' ? 'complaint-replies' : REPLY_VIDEO_FOLDER;
    const ext = MEDIA_EXT[mime] || (type === 'image' ? 'jpg' : 'mp4');
    const result = await uploadToS3(file.buffer, folder, { mimeType: mime, ext });
    res.status(201).json({ url: result.secure_url, type, duration: type === 'video' ? cleanVideoDuration(duration) : null });
  } catch (err) {
    console.error('Error uploading complaint reply media:', err);
    res.status(500).json({ msg: 'Could not upload the file. Please try again.' });
  }
});

// POST /api/complaints/voice
// Upload a voice note for a new complaint or a reply (multipart field "file").
// Returns { url, duration }; send them as voice_note / voice (+ voice_duration).
router.post('/voice', auth, (req, res, next) => {
  // Multer calls back outside this request's area context; re-enter it
  const store = als.getStore();
  voiceUpload.single('file')(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'Voice note is too large.' });
    return res.status(400).json({ msg: 'Could not read the voice note.' });
  });
}, async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ msg: 'No voice note received.' });
    const mime = (file.mimetype || '').toLowerCase();
    if (!mime.startsWith('audio/')) return res.status(400).json({ msg: 'Only voice notes can be uploaded here.' });
    const duration = Number(req.body.duration);
    if (Number.isFinite(duration) && duration > MAX_VOICE_SECONDS + 1) {
      return res.status(400).json({ msg: 'Voice note must be 3 minutes or shorter.' });
    }
    const result = await uploadToS3(file.buffer, VOICE_FOLDER, { mimeType: mime, ext: VOICE_EXT[mime] || 'm4a' });
    res.status(201).json({ url: result.secure_url, duration: cleanVoiceDuration(duration) });
  } catch (err) {
    console.error('Error uploading complaint voice note:', err);
    res.status(500).json({ msg: 'Could not upload the voice note. Please try again.' });
  }
});

// POST /api/complaints
router.post('/', auth, async (req, res) => {
  try {
    const { title, description, location, address, category, department, priority, before_image, subCategory } = req.body;
    const voiceNote = isOwnVoiceUrl(req.body.voice_note) ? req.body.voice_note : null;
    if ((!description || !String(description).trim()) && !voiceNote) {
      return res.status(400).json({ msg: 'Please describe the issue or record a voice note.' });
    }
    
    // If subCategory is provided, use it as the title so it displays on the card
    const finalTitle = subCategory || title;
    const escCat = String(category || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const catDoc = category
      ? await Category.findOne({ title: new RegExp(`^\\s*${escCat}\\s*$`, 'i') }).select('imageRequired isAvailable').read('primary').lean()
      : null;
    // Admin can mark a category "Temporarily Unavailable": no new complaints in it
    if (catDoc && catDoc.isAvailable === false) {
      return res.status(400).json({ msg: 'This service is temporarily unavailable. Please try again later.' });
    }
    if (!before_image) {
      // Photo is mandatory unless the admin has turned it off for this category
      if (!catDoc || catDoc.imageRequired !== false) {
        return res.status(400).json({ msg: 'A photo of the issue is mandatory.' });
      }
    }

    // Fetch user to get their phase
    const user = await User.findById(req.user.id);
    const userPhase = user ? user.phase : null;

    // Check for existing identical or similar complaint
    // We consider it a duplicate if it has the same department, category, location, and address (house number), and is not resolved
    let duplicateQuery = {
      department,
      category,
      location: { $regex: new RegExp('^' + escapeRegex(location ? location.trim() : '') + '$', 'i') },
      status: { $in: ['PENDING', 'IN_PROGRESS'] }
    };
    
    if (address && address.trim()) {
      duplicateQuery.address = { $regex: new RegExp('^' + escapeRegex(address.trim()) + '$', 'i') };
    } else {
      duplicateQuery.address = { $in: [null, '', undefined] };
    }

    const existingComplaint = await Complaint.findOne(duplicateQuery);

    if (existingComplaint) {
      // If it exists, and the user hasn't already upvoted/submitted it, add them
      if (!existingComplaint.upvotes.includes(req.user.id) && existingComplaint.user.toString() !== req.user.id) {
        existingComplaint.upvotes.push(req.user.id);
        await existingComplaint.save();
        
        const io = req.app.get('io');
        if (io) {
          io.emit('complaint_changed', { action: 'update', data: existingComplaint });
        }
        
        return res.status(409).json({ 
          error_code: 'DUPLICATE_GROUPED',
          msg: 'This issue is already reported by someone else. Our team is working on it.'
        });
      }
      
      // They are the creator or already upvoted
      return res.status(409).json({
        error_code: 'DUPLICATE_EXISTS',
        msg: 'You have already reported this issue.'
      });
    }

    // Otherwise, create a new complaint
    let imageUrl = '';
    if (before_image && before_image.startsWith('data:image')) {
      try {
        const result = await uploadToS3(before_image, 'complaints');
        imageUrl = result.secure_url;
      } catch (err) {
        console.error('S3 upload error:', err);
        imageUrl = before_image; // fallback to base64 if it fails
      }
    } else if (before_image) {
      imageUrl = before_image;
    }

    const complaint = new Complaint({
      title: finalTitle,
      description,
      location,
      address,
      category,
      department,
      priority,
      user: req.user.id,
      before_image: imageUrl,
      phase: userPhase,
      voice_note: voiceNote,
      voice_duration: voiceNote ? cleanVoiceDuration(req.body.voice_duration) : null
    });
    const createdComplaint = await complaint.save();
    
    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'create', data: createdComplaint });
    }

    try {
      // Find Admin and Staff to notify
      const userBlockMatch = (complaint.address || '').match(/Block\s+([A-H0-9]+)/i) || 
                             (complaint.location || '').match(/Block\s+([A-H0-9]+)/i) ||
                             (complaint.address || '').match(/\b([A-H0-9]+)-?\d+/i);
      const userBlock = userBlockMatch ? userBlockMatch[1].toUpperCase() : (req.user && req.user.block ? String(req.user.block).toUpperCase() : '');

      let phaseConditions = [
        { phase: 'Universal' }, 
        { phase: 'All' }, 
        { phase: { $exists: false } },
        { 'assigned_locations.0': { $exists: true } }
      ];
      if (userPhase) {
        phaseConditions.push({ phase: userPhase });
        // Handle case where resident phase is Sushant Lok 2 - C,D,E but staff phase is Sushant Lok 2
        const parentGroupMatch = userPhase.split(' - ')[0];
        phaseConditions.push({ phase: parentGroupMatch });
        
        if (userPhase === 'Sushant Lok 2 - C,D,E') phaseConditions.push({ phase: 'Sushant Lok 2 Option 1' });
        if (userPhase === 'Sushant Lok 2 - F,G') phaseConditions.push({ phase: 'Sushant Lok 2 Option 2' });
        if (userPhase === 'Sushant Lok 2 Option 1') phaseConditions.push({ phase: 'Sushant Lok 2 - C,D,E' });
        if (userPhase === 'Sushant Lok 2 Option 2') phaseConditions.push({ phase: 'Sushant Lok 2 - F,G' });

        if (userPhase === 'Sushant Lok 2') {
          if (['C', 'D', 'E'].includes(userBlock)) {
            phaseConditions.push({ phase: 'Sushant Lok 2 - C,D,E' }, { phase: 'Sushant Lok 2 Option 1' });
          } else if (['F', 'G'].includes(userBlock)) {
            phaseConditions.push({ phase: 'Sushant Lok 2 - F,G' }, { phase: 'Sushant Lok 2 Option 2' });
          } else {
            phaseConditions.push({ phase: 'Sushant Lok 2 - C,D,E' }, { phase: 'Sushant Lok 2 - F,G' });
          }
        }
      }

      const adminsAndStaff = await User.find({
        $or: [
          { role: 'Admin' },
          { role: 'SubAdmin', permissions: 'Complaints' },
          { role: 'Staff', $or: phaseConditions },
          { role: 'Member', permissions: 'All Complaints' }
        ],
        expoPushToken: { $exists: true, $ne: '' }
      }).select('expoPushToken assigned_category assigned_categories role phase assigned_locations').lean();

      const filteredUsers = adminsAndStaff.filter(u => {
        if (u.role === 'Staff') {
          const cats = u.assigned_categories && u.assigned_categories.length > 0 ? u.assigned_categories : (u.assigned_category ? [u.assigned_category] : []);
          if (cats.length > 0 && !cats.includes('All') && !cats.includes(category) && !cats.includes(finalTitle)) {
            return false;
          }

          if (Array.isArray(u.assigned_locations) && u.assigned_locations.length > 0) {
            const matchesLocation = u.assigned_locations.some(loc => {
              if (!loc.phase) return false;
              if (loc.phase === 'Universal' || loc.phase === 'All Groups (Universal)' || loc.phase === 'All') return true;
              
              const locPhaseNorm = loc.phase.toLowerCase().trim();
              const uPhaseNorm = (userPhase || '').toLowerCase().trim();
              
              const phaseMatches = locPhaseNorm === uPhaseNorm ||
                (uPhaseNorm.includes('sushant lok 2') && locPhaseNorm.includes('sushant lok 2')) ||
                (uPhaseNorm.includes('sushant lok 3') && locPhaseNorm.includes('sushant lok 3')) ||
                uPhaseNorm.includes(locPhaseNorm) || locPhaseNorm.includes(uPhaseNorm);
                
              if (!phaseMatches) return false;

              if (!userBlock) return true;
              if (!loc.blocks || loc.blocks.length === 0 || loc.blocks.includes('ALL') || loc.blocks.includes('All Blocks')) {
                return true;
              }
              return loc.blocks.some(b => b.toUpperCase().trim() === userBlock);
            });
            return matchesLocation;
          }
        }
        return true;
      });

      if (filteredUsers.length > 0) {
        const userIds = filteredUsers.map(u => u._id);
        await User.updateMany({ _id: { $in: userIds } }, { $inc: { unread_notifications: 1 } });
        
        // Refetch to get updated counts
        const updatedUsers = await User.find({ _id: { $in: userIds } }).select('expoPushToken unread_notifications').lean();
        const tokens = updatedUsers.map(u => ({
          to: u.expoPushToken,
          badge: u.unread_notifications
        }));

        const { sendPushNotifications } = require('../utils/push');
        // Never show the complaint itself on the lock screen
        sendPushNotifications(tokens, 'New Complaint: ' + category, `A new ${category} complaint has been raised. Tap to view the details.`, { type: 'complaint', id: createdComplaint._id });
      }
    } catch (pushErr) {
      console.error('Push notification error:', pushErr.message);
    }

    res.status(201).json(createdComplaint);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

const categoryAliases = {
  'electricity': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
  'electrical': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
  'electrician': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
  'street light': ['street light', 'light', 'electricity', 'electrical'],
  'rainwater drainage': ['rainwater drainage', 'drainage', 'sewage cleaning', 'drain', 'water logging'],
  'drainage': ['rainwater drainage', 'drainage', 'sewage cleaning', 'drain', 'water logging'],
  'sewage cleaning': ['sewage cleaning', 'rainwater drainage', 'drainage', 'drain'],
  'water supply': ['water supply', 'water', 'plumbing', 'plumber'],
  'plumbing': ['water supply', 'water', 'plumbing', 'plumber'],
  'sweeping': ['sweeping', 'sanitation', 'cleaning'],
  'door to door': ['door to door', 'garbage', 'waste'],
  'tree trimming': ['tree trimming', 'horticulture', 'gardening'],
  'park complaints': ['park complaints', 'park', 'gardening']
};

function matchStaffForComplaint(complaint, allStaff) {
  if (!complaint || !allStaff || allStaff.length === 0) return null;

  const rawCat = (complaint.category || complaint.title || '').trim().toLowerCase();
  let searchTerms = [rawCat];
  for (const [key, aliases] of Object.entries(categoryAliases)) {
    if (rawCat.includes(key) || aliases.some(a => rawCat.includes(a))) {
      searchTerms.push(key, ...aliases);
    }
  }
  searchTerms = [...new Set(searchTerms.filter(Boolean))];

  // Smart phase detection
  let detectedPhase = complaint.phase;
  if (!detectedPhase || ['all', 'universal', 'all phases', 'all groups'].includes(detectedPhase.toLowerCase())) {
    const text = [
      complaint.address || '',
      complaint.location || '',
      complaint.user?.phase || '',
      complaint.user?.address || ''
    ].join(' ').toLowerCase();

    if (text.includes('sushant lok 3') || text.includes('sl 3') || text.includes('sl-3') || text.includes('sl3')) {
      detectedPhase = 'Sushant Lok 3';
    } else if (text.includes('sushant lok 2') || text.includes('sl 2') || text.includes('sl-2') || text.includes('sl2')) {
      if (text.includes('g-') || text.includes('f-') || text.includes('block g') || text.includes('block f')) {
        detectedPhase = 'Sushant Lok 2 - F,G';
      } else if (text.includes('c-') || text.includes('d-') || text.includes('e-') || text.includes('block c') || text.includes('block d') || text.includes('block e')) {
        detectedPhase = 'Sushant Lok 2 - C,D,E';
      } else {
        detectedPhase = 'Sushant Lok 2';
      }
    }
  }

  // Filter staff matching category
  const categoryStaff = allStaff.filter(staff => {
    let cats = [];
    if (Array.isArray(staff.assigned_categories) && staff.assigned_categories.length > 0) {
      cats.push(...staff.assigned_categories);
    }
    if (staff.assigned_category) {
      if (staff.assigned_category.includes(',')) {
        cats.push(...staff.assigned_category.split(',').map(s => s.trim()));
      } else {
        cats.push(staff.assigned_category.trim());
      }
    }
    cats = cats.map(c => c.toLowerCase());
    if (cats.includes('all')) return true;
    return cats.some(c => searchTerms.some(st => c.includes(st) || st.includes(c)));
  });

  // Extract complaint block if any
  const complaintText = [
    complaint.address || '',
    complaint.location || '',
    complaint.user?.address || ''
  ].join(' ').toUpperCase();
  const cBlockMatch = complaintText.match(/\bBLOCK\s*([A-H0-9]+)\b/i) || complaintText.match(/\b([A-H0-9]+)-?\d+/i);
  const complaintBlock = cBlockMatch ? cBlockMatch[1].toUpperCase() : '';

  // Filter staff by phase & blocks
  const filteredStaff = categoryStaff.filter(staff => {
    if (Array.isArray(staff.assigned_locations) && staff.assigned_locations.length > 0) {
      return staff.assigned_locations.some(loc => {
        if (!loc.phase || ['universal', 'all', 'all groups'].includes(loc.phase.toLowerCase())) return true;
        
        const lPhase = loc.phase.toLowerCase();
        const dPhase = (detectedPhase || '').toLowerCase();
        const phaseMatches = dPhase.includes(lPhase) || lPhase.includes(dPhase) ||
          (dPhase.includes('sushant lok 2') && lPhase.includes('sushant lok 2')) ||
          (dPhase.includes('sushant lok 3') && lPhase.includes('sushant lok 3'));
        
        if (!phaseMatches) return false;

        if (!complaintBlock || !loc.blocks || loc.blocks.length === 0 || loc.blocks.includes('ALL') || loc.blocks.includes('All Blocks')) {
          return true;
        }

        return loc.blocks.some(b => b.toUpperCase().trim() === complaintBlock);
      });
    }

    const sPhase = (staff.phase || '').toLowerCase();
    if (!sPhase || sPhase === 'universal' || sPhase === 'all' || sPhase === 'all groups' || sPhase === 'all phases') {
      return true;
    }
    if (!detectedPhase) return true;
    const dPhase = detectedPhase.toLowerCase();
    return sPhase.includes(dPhase) || dPhase.includes(sPhase);
  });

  return filteredStaff.length > 0 ? filteredStaff[0] : (categoryStaff.length > 0 ? categoryStaff[0] : null);
}

// One-time auto-backfill helper to ensure legacy complaints have status_priority and assigned staff
let isStatusPriorityBackfilled = false;
const ensureStatusPriority = async () => {
  if (isStatusPriorityBackfilled) return;
  try {
    await Promise.all([
      // 1. Any complaint that is DONE or RESOLVED must have status_priority = 3, whether escalated or not!
      Complaint.updateMany(
        { status: { $in: ['DONE', 'RESOLVED'] }, status_priority: { $ne: 3 } },
        { $set: { status_priority: 3 } }
      ),
      // 2. Active complaints (PENDING or IN_PROGRESS) that are escalated get status_priority = 0 (top of stack)
      Complaint.updateMany(
        { status: { $nin: ['DONE', 'RESOLVED'] }, is_escalated: true, status_priority: { $ne: 0 } },
        { $set: { status_priority: 0 } }
      ),
      // 3. Normal PENDING complaints (not escalated) -> status_priority = 1
      Complaint.updateMany(
        { status: 'PENDING', is_escalated: { $ne: true }, status_priority: { $ne: 1 } },
        { $set: { status_priority: 1 } }
      ),
      // 4. Normal IN_PROGRESS complaints (not escalated) -> status_priority = 2
      Complaint.updateMany(
        { status: 'IN_PROGRESS', is_escalated: { $ne: true }, status_priority: { $ne: 2 } },
        { $set: { status_priority: 2 } }
      )
    ]);
    isStatusPriorityBackfilled = true;
  } catch (err) {
    console.error('Error in ensureStatusPriority:', err.message);
  }
};

// GET /api/complaints
router.get('/', auth, async (req, res) => {
  try {
    await ensureStatusPriority();
    const { departmentId, page, limit, search, category, status, phase, priority, sortOrder, complaint_id } = req.query;
    let query = {};
    if (departmentId) {
      query.department = departmentId;
    }

    if (complaint_id && complaint_id.trim()) {
      const cleanId = complaint_id.trim().replace(/^#/, '');
      query.complaint_id = { $regex: cleanId, $options: 'i' };
    }

    if (category && category !== 'ALL') {
      const catRegex = new RegExp(`^\\s*${escapeRegex(category)}\\s*$`, 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { category: catRegex },
          { title: catRegex }
        ]
      });
    }

    if (status && status !== 'ALL') {
      if (status === 'DONE' || status === 'RESOLVED') {
        query.status = { $in: ['DONE', 'RESOLVED'] };
      } else {
        query.status = status;
      }
    }

    if (phase && phase !== 'ALL') {
      query.phase = { $regex: new RegExp(phase.trim(), 'i') };
    }

    if (priority && priority !== 'ALL') {
      query.priority = priority;
    }

    if (search && search.trim()) {
      const s = search.trim();
      const cleanId = s.replace(/^#/, '');
      const orConditions = [
        { title: { $regex: s, $options: 'i' } },
        { description: { $regex: s, $options: 'i' } },
        { location: { $regex: s, $options: 'i' } },
        { address: { $regex: s, $options: 'i' } },
        { complaint_id: { $regex: cleanId, $options: 'i' } }
      ];

      try {
        const matchingUsers = await User.find({ 
          $or: [
            { name: { $regex: s, $options: 'i' } },
            { phone: { $regex: s, $options: 'i' } }
          ]
        }).select('_id').lean();
        if (matchingUsers.length > 0) {
          orConditions.push({ user: { $in: matchingUsers.map(u => u._id) } });
        }
      } catch (e) {
        // Continue if user query fails
      }

      query.$or = orConditions;
    }

    // If Resident, only show their own complaints (where they are the creator)
    // If Member passes mine=true, only show their own complaints
    if (req.user.role === 'Resident' || req.query.mine === 'true') {
      const userCondition = { user: req.user.id };
      if (query.$or) {
        query.$and = [userCondition, { $or: query.$or }];
        delete query.$or;
      } else {
        query.user = req.user.id;
      }
    } else if (req.user.role === 'Staff') {
      // Staff only sees complaints for their assigned category and phase, across ALL their accounts
      const requestedCategory = query.category;
      delete query.category;
      delete query.phase;
      if (query.$and) {
        // Just keep the existing $and
      }

      // req.user is already the full User object from auth middleware
      const user = req.user;
      
      // Find all staff accounts with the same phone number (one person may manage multiple zones)
      let allStaffAccounts = [];
      if (user && user.phone_number) {
        allStaffAccounts = await User.find({ phone_number: user.phone_number, role: 'Staff' });
      } else if (user) {
        // Fallback: no phone number — just use this single account
        allStaffAccounts = [user];
      }
      
      if (allStaffAccounts.length > 0) {
        const staffOrConditions = [];
            for (const account of allStaffAccounts) {
          let rawCats = account.assigned_categories && account.assigned_categories.length > 0 ? account.assigned_categories : (account.assigned_category ? [account.assigned_category] : []);
          let cats = [];
          for (const rc of rawCats) {
            if (!rc) continue;
            if (typeof rc === 'string' && rc.includes(',')) {
              cats.push(...rc.split(',').map(s => s.trim()));
            } else if (typeof rc === 'string') {
              cats.push(rc.trim());
            }
          }
          
          let accountCatCondition = null;
          if (requestedCategory && requestedCategory !== 'ALL') {
            const reqCatStr = String(requestedCategory);
            const hasAccess = cats.length === 0 || cats.includes('All') || cats.some(c => c.toLowerCase() === reqCatStr.toLowerCase());
            if (!hasAccess) continue; // Staff doesn't have access to this requested category for this account
            
            const regex = new RegExp(`^\\s*${escapeRegex(reqCatStr)}\\s*$`, 'i');
            accountCatCondition = {
              $or: [
                { category: regex },
                { title: regex }
              ]
            };
          } else if (cats.length > 0 && !cats.includes('All')) {
            const regexes = cats.map(c => new RegExp(`^\\s*${escapeRegex(c)}\\s*$`, 'i'));
            accountCatCondition = {
              $or: [
                { category: { $in: regexes } },
                { title: { $in: regexes } }
              ]
            };
          }
          
          if (Array.isArray(account.assigned_locations) && account.assigned_locations.length > 0) {
            for (const loc of account.assigned_locations) {
              if (!loc.phase || ['universal', 'all', 'all groups'].includes(loc.phase.toLowerCase())) {
                if (accountCatCondition) staffOrConditions.push(accountCatCondition);
                else staffOrConditions.push({});
                continue;
              }

              let locPhaseCond;
              if (loc.phase.includes('Sushant Lok 2')) {
                locPhaseCond = { $in: [
                  new RegExp('Sushant Lok 2', 'i'),
                  null, '', undefined
                ]};
              } else if (loc.phase.includes('Sushant Lok 3')) {
                locPhaseCond = { $in: [
                  new RegExp('Sushant Lok 3', 'i'),
                  null, '', undefined
                ]};
              } else {
                let cleanPhase = loc.phase.replace(/[-:,].*$/, '').trim();
                locPhaseCond = { $in: [
                  new RegExp(escapeRegex(cleanPhase), 'i'),
                  null, '', undefined
                ]};
              }

              const hasSpecificBlocks = Array.isArray(loc.blocks) && loc.blocks.length > 0 && 
                                        !loc.blocks.includes('ALL') && !loc.blocks.includes('All Blocks');

              if (hasSpecificBlocks) {
                const blockRegexes = loc.blocks.map(b => {
                  const eb = escapeRegex(String(b).trim());
                  return new RegExp(`(\\bBlock\\s*${eb}\\b|\\b${eb}-?\\d+)`, 'i');
                });
                const blockCond = {
                  $or: [
                    { address: { $in: blockRegexes } },
                    { location: { $in: blockRegexes } }
                  ]
                };

                // Both conditions use $or, so combine them with $and
                // (spreading both into one object let the category $or
                // silently overwrite the block $or).
                const parts = [{ phase: locPhaseCond }, blockCond];
                if (accountCatCondition) parts.push(accountCatCondition);
                staffOrConditions.push({ $and: parts });
              } else {
                if (accountCatCondition) {
                  staffOrConditions.push({ ...accountCatCondition, phase: locPhaseCond });
                } else {
                  staffOrConditions.push({ phase: locPhaseCond });
                }
              }
            }
          } else if (account.phase && account.phase !== 'All' && account.phase !== 'Universal' && account.phase !== 'All Groups' && account.phase !== 'All Phases') {
            let phaseCondition;
            if (account.phase.includes('Sushant Lok 2 - C,D,E') || account.phase.includes('Sushant Lok 2 Option 1')) {
              phaseCondition = { $in: [
                new RegExp('Sushant Lok 2 - C,D,E', 'i'), 
                new RegExp('Sushant Lok 2 Option 1', 'i')
              ]};
            } else if (account.phase.includes('Sushant Lok 2 - F,G') || account.phase.includes('Sushant Lok 2 Option 2')) {
              phaseCondition = { $in: [
                new RegExp('Sushant Lok 2 - F,G', 'i'), 
                new RegExp('Sushant Lok 2 Option 2', 'i')
              ]};
            } else if (account.phase.includes('Sushant Lok 3')) {
              phaseCondition = new RegExp('Sushant Lok 3', 'i');
            } else {
              let cleanPhase = account.phase.replace(/[-:,].*$/, '').trim();
              phaseCondition = new RegExp(escapeRegex(cleanPhase), 'i');
            }
            
            if (accountCatCondition) {
              staffOrConditions.push({ ...accountCatCondition, phase: phaseCondition });
              staffOrConditions.push({ ...accountCatCondition, phase: { $in: [null, '', undefined] } });
            } else {
              staffOrConditions.push({ phase: phaseCondition });
              staffOrConditions.push({ phase: { $in: [null, '', undefined] } });
            }
          } else {
            if (accountCatCondition) {
              staffOrConditions.push(accountCatCondition);
            } else {
              // No phase restriction and no category restriction (has 'All' access)
              staffOrConditions.push({});
            }
          }
        }
        
        if (staffOrConditions.length > 0) {
          // Add the staff conditions to the query
          query.$and = query.$and || [];
          query.$and.push({ $or: staffOrConditions });
        } else {
          // If they requested a category they don't have access to across any account, return nothing
          query._id = null;
        }
      }
    }
    
    const sortDirection = sortOrder === 'asc' ? 1 : -1;
    // Reply photos are only shown on the details screen. Older ones are stored as
    // base64 inside the document, so loading them for every list item ran the
    // server out of memory. The list only needs the reply count and roles.
    // after_image (the resolution photo + note) is also only used on the
    // details screens, and older resolved tasks still hold it as base64.
    let complaintsQuery = Complaint.find(query)
      .select('-__v -replies.image -after_image')
      .populate('user', 'name phone_number address room_number phase relation role designation member_id profile_pic')
      .populate('assigned_staff', 'name phone_number address room_number phase')
      .populate('resolved_by', 'name phone_number role phase')
      .populate('escalated_by', 'name phone_number phone role')
      .populate('replies.user', 'name role')
      .sort({ status_priority: 1, created_at: sortDirection })
      .lean();
    
    const pageNum = parseInt(page || '1', 10);
    const limitNum = Math.min(parseInt(limit || '15', 10), 100); // Enforce max limit of 100
    const startIndex = (pageNum - 1) * limitNum;
    
    if (req.query.all !== 'true') {
      complaintsQuery = complaintsQuery.skip(startIndex).limit(limitNum);
    }
    
    let complaints;
    let total = 0, pending = 0, inProgress = 0, resolved = 0;
    
    // Check if we can skip heavy count queries (e.g., for staff app)
    const skipStats = req.query.stats === 'false' || (!page && !limit && !sortOrder);
    
    if (skipStats) {
      complaints = await complaintsQuery;
    } else {
      let statsQuery = { ...query };
      delete statsQuery.status;
      if (req.query.overall_stats === 'true' && (!req.query.category || req.query.category === 'ALL')) {
        statsQuery = {};
        if (req.query.departmentId) statsQuery.department = req.query.departmentId;
        if (req.query.phase && req.query.phase !== 'ALL') {
          statsQuery.phase = { $regex: new RegExp(req.query.phase.trim(), 'i') };
        }
        // Overall stats are society-wide (already limited to the user's area by
        // the areaScope plugin), also for Residents. Only mine=true narrows them.
        if (req.query.mine === 'true') {
          statsQuery.user = req.user.id;
        }
      }
      // Optional range for the home "Complaints overview" (e.g. days=30):
      // counts only complaints raised in the last N days. The list is unchanged.
      const statsDays = parseInt(req.query.days, 10);
      if (Number.isFinite(statsDays) && statsDays > 0 && statsDays <= 3650) {
        statsQuery = { ...statsQuery, created_at: { $gte: new Date(Date.now() - statsDays * 24 * 60 * 60 * 1000) } };
      }
      [complaints, total, pending, inProgress, resolved] = await Promise.all([
        complaintsQuery,
        Complaint.countDocuments(query),
        Complaint.countDocuments({ ...statsQuery, status: 'PENDING' }),
        Complaint.countDocuments({ ...statsQuery, status: 'IN_PROGRESS' }),
        Complaint.countDocuments({ ...statsQuery, status: { $in: ['RESOLVED', 'DONE'] } })
      ]);
    }

    // Fetch all active staff to fill any unassigned complaints dynamically
    const allActiveStaff = await User.find({ role: { $in: ['Staff'] } })
      .select('name phone_number role assigned_category assigned_categories phase assigned_locations')
      .lean();

    let processedComplaints = complaints.map(c => {
      let bImage = c.before_image;
      let aImage = c.after_image;
      if (bImage && bImage.includes('cloudinary.com') && !bImage.includes('upload/f_auto,q_auto')) {
        bImage = bImage.replace('/upload/', '/upload/f_auto,q_auto,w_800,c_limit/');
      }
      if (aImage && aImage.includes('cloudinary.com') && !aImage.includes('upload/f_auto,q_auto')) {
        aImage = aImage.replace('/upload/', '/upload/f_auto,q_auto,w_800,c_limit/');
      }

      let assigned_staff = c.assigned_staff;
      let resolved_by = c.resolved_by;
      let resolved_by_name = c.resolved_by_name;

      if (!assigned_staff && !resolved_by) {
        const matched = matchStaffForComplaint(c, allActiveStaff);
        if (matched) {
          assigned_staff = matched;
          if (c.status === 'DONE' || c.status === 'RESOLVED') {
            resolved_by = matched;
            resolved_by_name = matched.name;
          }
        }
      } else if (!resolved_by && (c.status === 'DONE' || c.status === 'RESOLVED') && assigned_staff) {
        resolved_by = assigned_staff;
        resolved_by_name = assigned_staff.name;
      }

      return { 
        ...c, 
        before_image: bImage, 
        after_image: aImage,
        assigned_staff,
        resolved_by,
        resolved_by_name
      };
    });

    if (req.query.stats === 'false' || (!page && !limit && !sortOrder)) {
      // Fallback for apps not needing stats/pagination info
      return res.json(processedComplaints);
    }

    const hasMore = startIndex + complaints.length < total;
    
    return res.json({ complaints: processedComplaints, total, hasMore, stats: { pending, inProgress, resolved } });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// GET /api/complaints/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id)
      .select('-__v')
      .populate('user', 'name phone_number address room_number phase relation role designation member_id profile_pic')
      .populate('assigned_staff', 'name phone_number address room_number phase')
      .populate('resolved_by', 'name phone_number role phase')
      .populate('escalated_by', 'name phone_number phone role')
      .populate('replies.user', 'name role designation phone_number')
      .lean();
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }
    
    let bImage = complaint.before_image;
    let aImage = complaint.after_image;
    if (bImage && bImage.includes('cloudinary.com') && !bImage.includes('upload/f_auto,q_auto')) {
      complaint.before_image = bImage.replace('/upload/', '/upload/f_auto,q_auto,w_800,c_limit/');
    }
    if (aImage && aImage.includes('cloudinary.com') && !aImage.includes('upload/f_auto,q_auto')) {
      complaint.after_image = aImage.replace('/upload/', '/upload/f_auto,q_auto,w_800,c_limit/');
    }

    // Fetch all staff members responsible for this complaint's category & phase
    let assignedStaffList = [];
    try {
      const rawCat = (complaint.category || complaint.title || '').trim().toLowerCase();
      const categoryAliases = {
        'electricity': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
        'electrical': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
        'electrician': ['electricity', 'electrical', 'electrician', 'street light', 'light'],
        'street light': ['street light', 'light', 'electricity', 'electrical'],
        'rainwater drainage': ['rainwater drainage', 'drainage', 'sewage cleaning', 'drain', 'water logging'],
        'drainage': ['rainwater drainage', 'drainage', 'sewage cleaning', 'drain', 'water logging'],
        'sewage cleaning': ['sewage cleaning', 'rainwater drainage', 'drainage', 'drain'],
        'water supply': ['water supply', 'water', 'plumbing', 'plumber'],
        'plumbing': ['water supply', 'water', 'plumbing', 'plumber'],
        'sweeping': ['sweeping', 'sanitation', 'cleaning'],
        'door to door': ['door to door', 'garbage', 'waste'],
        'tree trimming': ['tree trimming', 'horticulture', 'gardening'],
        'park complaints': ['park complaints', 'park', 'gardening']
      };

      let searchTerms = [rawCat];
      for (const [key, aliases] of Object.entries(categoryAliases)) {
        if (rawCat.includes(key) || aliases.some(a => rawCat.includes(a))) {
          searchTerms.push(key, ...aliases);
        }
      }
      searchTerms = [...new Set(searchTerms.filter(Boolean))];

      // Smart phase detection if complaint.phase is missing or generic
      let detectedPhase = complaint.phase;
      if (!detectedPhase || ['all', 'universal', 'all phases', 'all groups'].includes(detectedPhase.toLowerCase())) {
        const text = [
          complaint.address || '',
          complaint.location || '',
          complaint.user?.phase || '',
          complaint.user?.address || ''
        ].join(' ').toLowerCase();

        if (text.includes('sushant lok 3') || text.includes('sl 3') || text.includes('sl-3') || text.includes('sl3')) {
          detectedPhase = 'Sushant Lok 3';
        } else if (text.includes('sushant lok 2') || text.includes('sl 2') || text.includes('sl-2') || text.includes('sl2')) {
          if (text.includes('g-') || text.includes('f-') || text.includes('block g') || text.includes('block f')) {
            detectedPhase = 'Sushant Lok 2 - F,G';
          } else if (text.includes('c-') || text.includes('d-') || text.includes('e-') || text.includes('block c') || text.includes('block d') || text.includes('block e')) {
            detectedPhase = 'Sushant Lok 2 - C,D,E';
          } else {
            detectedPhase = 'Sushant Lok 2';
          }
        }
      }

      // Fetch all active staff
      const allStaff = await User.find({ role: { $in: ['Staff'] } })
        .select('name phone_number role assigned_category assigned_categories phase assigned_locations')
        .lean();

      // Filter staff matching category
      const categoryStaff = allStaff.filter(staff => {
        let cats = [];
        if (Array.isArray(staff.assigned_categories) && staff.assigned_categories.length > 0) {
          cats.push(...staff.assigned_categories);
        }
        if (staff.assigned_category) {
          if (staff.assigned_category.includes(',')) {
            cats.push(...staff.assigned_category.split(',').map(s => s.trim()));
          } else {
            cats.push(staff.assigned_category.trim());
          }
        }
        cats = cats.map(c => c.toLowerCase());
        if (cats.includes('all')) return true;
        return cats.some(c => searchTerms.some(st => c.includes(st) || st.includes(c)));
      });

      // Extract complaint block if any
      const complaintText = [
        complaint.address || '',
        complaint.location || '',
        complaint.user?.address || ''
      ].join(' ').toUpperCase();
      const cBlockMatch = complaintText.match(/\bBLOCK\s*([A-H0-9]+)\b/i) || complaintText.match(/\b([A-H0-9]+)-?\d+/i);
      const complaintBlock = cBlockMatch ? cBlockMatch[1].toUpperCase() : '';

      // Filter staff by phase & blocks
      const filteredStaff = categoryStaff.filter(staff => {
        if (Array.isArray(staff.assigned_locations) && staff.assigned_locations.length > 0) {
          return staff.assigned_locations.some(loc => {
            if (!loc.phase || ['universal', 'all', 'all groups'].includes(loc.phase.toLowerCase())) return true;
            
            const lPhase = loc.phase.toLowerCase();
            const dPhase = (detectedPhase || '').toLowerCase();
            const phaseMatches = dPhase.includes(lPhase) || lPhase.includes(dPhase) ||
              (dPhase.includes('sushant lok 2') && lPhase.includes('sushant lok 2')) ||
              (dPhase.includes('sushant lok 3') && lPhase.includes('sushant lok 3'));
            
            if (!phaseMatches) return false;

            if (!complaintBlock || !loc.blocks || loc.blocks.length === 0 || loc.blocks.includes('ALL') || loc.blocks.includes('All Blocks')) {
              return true;
            }

            return loc.blocks.some(b => b.toUpperCase().trim() === complaintBlock);
          });
        }

        const sPhase = (staff.phase || '').toLowerCase();
        if (!sPhase || sPhase === 'universal' || sPhase === 'all' || sPhase === 'all groups' || sPhase === 'all phases') {
          return true;
        }
        if (!detectedPhase) return true;
        const dPhase = detectedPhase.toLowerCase();
        if (dPhase.includes('sushant lok 2 - f,g')) {
          return sPhase.includes('f,g') || sPhase.includes('f, g') || sPhase.includes('sl 2 g,f') || sPhase.includes('sushant lok 2');
        }
        if (dPhase.includes('sushant lok 2 - c,d,e')) {
          return sPhase.includes('c,d,e') || sPhase.includes('c, d, e') || sPhase.includes('sushant lok 2');
        }
        if (dPhase.includes('sushant lok 3')) {
          return sPhase.includes('sushant lok 3') || sPhase.includes('sl 3') || sPhase.includes('sl3');
        }
        return sPhase.includes(dPhase) || dPhase.includes(sPhase);
      });

      assignedStaffList = filteredStaff;
    } catch (e) {
      console.error('Error fetching staff list for complaint:', e);
    }

    // If specific assigned_staff is set, prioritize them
    if (complaint.assigned_staff) {
      const staffIdStr = (complaint.assigned_staff._id || complaint.assigned_staff).toString();
      const existingIdx = assignedStaffList.findIndex(s => s._id.toString() === staffIdStr);
      if (existingIdx !== -1) {
        assignedStaffList[existingIdx].is_primary = true;
        const [primary] = assignedStaffList.splice(existingIdx, 1);
        assignedStaffList.unshift(primary);
      } else {
        complaint.assigned_staff.is_primary = true;
        assignedStaffList.unshift(complaint.assigned_staff);
      }
    } else if (assignedStaffList.length === 1) {
      assignedStaffList[0].is_primary = true;
    }

    complaint.assigned_staff_list = assignedStaffList;

    res.json(complaint);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/complaints/:id/escalate
router.post('/:id/escalate', auth, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found' });

    // Allow Member, Admin, SubAdmin
    if (req.user.role !== 'Member' && req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ message: 'Only Members or Admins can escalate complaints' });
    }

    const { deescalate, reason, memberName, memberPhone } = req.body || {};

    if (deescalate) {
      complaint.is_escalated = false;
      complaint.escalated_by = null;
      complaint.escalated_by_name = null;
      complaint.escalated_by_phone = null;
      complaint.escalated_at = null;
      complaint.status_priority = (complaint.status === 'DONE' || complaint.status === 'RESOLVED') ? 3 : (complaint.status === 'IN_PROGRESS' ? 2 : 1);
    } else {
      complaint.is_escalated = true;
      complaint.escalated_by = req.user._id || req.user.id;
      complaint.escalated_by_name = (req.user && req.user.name) ? req.user.name : (memberName || 'Member');
      complaint.escalated_by_phone = (req.user && (req.user.phone_number || req.user.phone)) ? (req.user.phone_number || req.user.phone) : (memberPhone || null);
      complaint.escalated_at = new Date();
      complaint.priority = 'High';
      if (reason) complaint.escalation_reason = reason;
      complaint.status_priority = (complaint.status === 'DONE' || complaint.status === 'RESOLVED') ? 3 : 0;
    }

    await complaint.save();

    const populatedComplaint = await Complaint.findById(complaint._id)
      .select('-__v')
      .populate('user', 'name phone_number address room_number phase relation profile_pic')
      .populate('assigned_staff', 'name phone_number address room_number phase')
      .populate('escalated_by', 'name phone_number phone role')
      .populate('replies.user', 'name role')
      .lean();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'update', data: populatedComplaint });
    }

    // If escalated, send push notification to Staff and Admins
    if (!deescalate) {
      try {
        const memberDisplayName = complaint.escalated_by_name || (req.user && req.user.name) || 'Member';
        const targetUsers = await User.find({
          $or: [
            { role: 'Admin' },
            { role: 'SubAdmin' },
            { role: 'Staff' }
          ],
          expoPushToken: { $exists: true, $ne: '' }
        }).select('expoPushToken role phase assigned_category assigned_categories unread_notifications').lean();

        const eligibleUsers = targetUsers.filter(u => {
          if (u.role === 'Staff') {
            const cats = u.assigned_categories && u.assigned_categories.length > 0 ? u.assigned_categories : (u.assigned_category ? [u.assigned_category] : []);
            if (cats.length > 0 && !cats.includes('All') && !cats.includes(complaint.category)) {
              return false;
            }
          }
          return true;
        });

        if (eligibleUsers.length > 0) {
          const userIds = eligibleUsers.map(u => u._id);
          await User.updateMany({ _id: { $in: userIds } }, { $inc: { unread_notifications: 1 } });
          const tokens = eligibleUsers.map(u => ({
            to: u.expoPushToken,
            badge: (u.unread_notifications || 0) + 1
          }));
          const { sendPushNotifications } = require('../utils/push');
          sendPushNotifications(
            tokens,
            `Complaint Escalated: #${complaint.complaint_id || 'AH'}`,
            `${memberDisplayName} has escalated a complaint and asked for urgent attention. Tap to view it.`,
            { type: 'complaint', id: complaint._id }
          );
        }
      } catch (pushErr) {
        console.error('Push notification error on escalate:', pushErr.message);
      }
    }

    res.json(populatedComplaint);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/complaints/:id/reply
router.post('/:id/reply', auth, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
    
    let role = req.user.role;
    if (role === 'Admin' || role === 'SubAdmin') {
      role = 'Admin';
    } else if (role === 'Member') {
      role = 'Member';
    } else if (role === 'Staff') {
      role = 'Staff';
    } else {
      role = 'Resident';
    }
    
    const replyVoice = isOwnVoiceUrl(req.body.voice) ? req.body.voice : null;
    const replyVideo = isOwnVideoUrl(req.body.video) ? req.body.video : null;
    if ((!req.body.text || !req.body.text.trim()) && !req.body.image && !replyVoice && !replyVideo) {
      return res.status(400).json({ message: 'Reply must include text, a photo, a video or a voice note' });
    }
    
    // Store reply photos on S3, not as base64 inside the complaint
    let replyImage = req.body.image || null;
    if (replyImage && replyImage.startsWith('data:image')) {
      try {
        const result = await uploadToS3(replyImage, 'complaint-replies');
        replyImage = result.secure_url;
      } catch (err) {
        console.error('S3 upload error (reply):', err);
      }
    }

    complaint.replies.push({
      user: req.user.id,
      text: req.body.text ? req.body.text.trim() : '',
      image: replyImage,
      voice: replyVoice,
      voice_duration: replyVoice ? cleanVoiceDuration(req.body.voice_duration) : null,
      video: replyVideo,
      video_duration: replyVideo ? cleanVideoDuration(req.body.video_duration) : null,
      role: role
    });
    
    await complaint.save();
    
    const populatedComplaint = await Complaint.findById(complaint._id)
      .populate('user', 'name phone_number phase room_number role designation profile_pic')
      .populate('assigned_staff', 'name role')
      .populate('replies.user', 'name role designation phone_number');
    
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'reply', data: populatedComplaint });
    }
    
    // Push Notification Logic
    try {
      const { sendPushNotifications } = require('../utils/push');
      const senderName = req.user.name || (role === 'Member' ? 'Member' : (role === 'Staff' ? 'Staff' : (role === 'Admin' ? 'Admin' : 'Resident')));
      const senderDesignation = req.user.designation ? ` (${req.user.designation})` : '';
      const userPhase = complaint.phase;
      const category = complaint.category;
      const complaintRef = complaint.complaint_id ? ` #${complaint.complaint_id}` : '';
      // Never show the reply itself on the lock screen, only who it is from
      const deptLabel = category ? `${category} department` : 'the team';
      
      // 1. Notify the complaint creator (the resident / person who raised it) if sender is not them
      const isComplainantSender = req.user.id === complaint.user.toString();
      if (!isComplainantSender) {
        const complainant = await User.findById(complaint.user).select('_id expoPushToken unread_notifications').lean();
        if (complainant && complainant.expoPushToken) {
          await User.findByIdAndUpdate(complainant._id, { $inc: { unread_notifications: 1 } });
          const newBadge = (complainant.unread_notifications || 0) + 1;
          
          let residentTitle = 'New reply on your complaint';
          let residentBody = `You have a new reply on your complaint${complaintRef}. Tap to read it.`;
          if (role === 'Member') {
            residentBody = `Member ${senderName}${senderDesignation} has replied to your complaint${complaintRef}. Tap to read it.`;
          } else if (role === 'Staff' || role === 'Admin' || role === 'SubAdmin') {
            residentTitle = 'Update on your complaint';
            residentBody = `You have a new message from the ${deptLabel} about your complaint${complaintRef}. Tap to read it.`;
          }
          
          sendPushNotifications(
            [{ to: complainant.expoPushToken, badge: newBadge }],
            residentTitle,
            residentBody,
            { type: 'complaint', id: complaint._id }
          );
        }
      }

      // 2. Notify staff and admins (and other members with All Complaints permission)
      const adminsAndStaff = await User.find({
        $or: [
          { role: 'Admin' },
          { role: 'SubAdmin', permissions: 'Complaints' },
          { role: 'Staff', $or: [{ phase: userPhase }, { phase: 'Universal' }, { phase: 'All' }, { phase: { $exists: false } }] },
          { role: 'Member', permissions: 'All Complaints' }
        ],
        expoPushToken: { $exists: true, $ne: '' }
      }).select('_id expoPushToken assigned_category assigned_categories role unread_notifications').lean();

      const staffAdminToNotify = adminsAndStaff.filter(u => {
        if (u._id.toString() === req.user.id) return false; // Exclude sender
        if (!isComplainantSender && u._id.toString() === complaint.user.toString()) return false; // Already notified above
        if (u.role === 'Staff') {
          const cats = u.assigned_categories && u.assigned_categories.length > 0 ? u.assigned_categories : (u.assigned_category ? [u.assigned_category] : []);
          if (cats.length > 0 && !cats.includes('All') && !cats.includes(category)) {
            return false;
          }
        }
        return true;
      });

      if (staffAdminToNotify.length > 0) {
        const staffIds = staffAdminToNotify.map(u => u._id);
        await User.updateMany({ _id: { $in: staffIds } }, { $inc: { unread_notifications: 1 } });
        
        const staffTitle = `New reply on complaint${complaintRef}`;
        const staffBody = `${senderName}${senderDesignation} has sent a reply. Tap to read it.`;
        const staffTokens = staffAdminToNotify.map(u => ({
          to: u.expoPushToken,
          badge: (u.unread_notifications || 0) + 1
        }));
        
        sendPushNotifications(staffTokens, staffTitle, staffBody, { type: 'complaint', id: complaint._id });
      }
    } catch (pushErr) {
      console.error('Push notification error on reply:', pushErr.message);
    }
    
    res.json(populatedComplaint);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/complaints/:id/reply/:replyId
router.delete('/:id/reply/:replyId', auth, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found' });
    
    const reply = complaint.replies.id(req.params.replyId);
    if (!reply) return res.status(404).json({ message: 'Reply not found' });
    
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin' && reply.user.toString() !== req.user.id) {
       return res.status(403).json({ message: 'Unauthorized to delete this reply' });
    }
    
    reply.deleteOne();
    await complaint.save();
    
    const populatedComplaint = await Complaint.findById(complaint._id)
      .populate('user', 'name phone_number phase room_number role profile_pic')
      .populate('assigned_staff', 'name role')
      .populate('replies.user', 'name role');
    
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'reply_delete', data: populatedComplaint });
    }
    
    res.json(populatedComplaint);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/complaints/:id
router.patch('/:id', auth, async (req, res) => {
  try {
    const { status, after_image } = req.body;
    const complaint = await Complaint.findById(req.params.id);
    
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }

    if (status) {
      complaint.status = status;
      if (status === 'DONE' || status === 'RESOLVED') {
        complaint.status_priority = 3;
        complaint.resolved_at = new Date();
        complaint.resolved_by = req.user.id || req.user._id;
        complaint.resolved_by_name = (req.user && req.user.name) ? req.user.name : ((req.user.role === 'Staff') ? 'Staff' : 'Admin');
        if (req.user.role === 'Staff') {
          complaint.assigned_staff = req.user.id;
        }
      } else if (complaint.is_escalated) {
        complaint.status_priority = 0;
        complaint.resolved_by = null;
        complaint.resolved_by_name = null;
        complaint.resolved_at = null;
      } else if (status === 'PENDING') {
        complaint.status_priority = 1;
        complaint.resolved_by = null;
        complaint.resolved_by_name = null;
        complaint.resolved_at = null;
      } else if (status === 'IN_PROGRESS') {
        complaint.status_priority = 2;
        complaint.resolved_by = null;
        complaint.resolved_by_name = null;
        complaint.resolved_at = null;
        if (req.user.role === 'Staff') {
          complaint.assigned_staff = req.user.id;
        }
      } else {
        complaint.status_priority = 4;
      }
    }
    if (after_image) {
      try {
        complaint.after_image = await storeAfterImage(after_image);
      } catch (err) {
        console.error('S3 upload error:', err);
        complaint.after_image = after_image;
      }
    }

    await complaint.save();

    const populatedComplaint = await Complaint.findById(complaint._id)
      .select('-__v')
      .populate('user', 'name phone_number address room_number phase relation profile_pic')
      .populate('assigned_staff', 'name phone_number address room_number phase')
      .populate('resolved_by', 'name phone_number role phase')
      .populate('escalated_by', 'name phone_number phone role')
      .populate('replies.user', 'name role')
      .lean();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'update', data: populatedComplaint });
    }

    res.json(populatedComplaint);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// DELETE /api/complaints/:id
router.delete('/:id', auth, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) {
      return res.status(404).json({ message: 'Complaint not found' });
    }
    
    // Check authorization: Admin can delete any, Resident can delete their own
    if (req.user.role !== 'Admin' && complaint.user.toString() !== req.user.id) {
      // If they are not the creator but they are in upvotes, just remove them from upvotes
      if (complaint.upvotes.includes(req.user.id)) {
        complaint.upvotes = complaint.upvotes.filter(id => id.toString() !== req.user.id);
        await complaint.save();
        
        const io = req.app.get('io');
        if (io) {
          io.emit('complaint_changed', { action: 'update', data: complaint });
        }
        return res.json({ message: 'Removed your vote from the complaint' });
      }

      return res.status(403).json({ message: 'Unauthorized: You can only delete your own complaints' });
    }

    await complaint.deleteOne();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('complaint_changed', { action: 'delete', id: req.params.id });
    }

    res.json({ message: 'Complaint deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
