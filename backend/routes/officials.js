const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Official = require('../models/Official');
require('../models/Area'); // registered for populate('areas'), whatever order routes load in

const { isSuperAdmin, isOwnOfficial, canPostAs, isVisibleTo, normalizePhone, userPhotosFor, officialPhoto } = require('../utils/officialAccess');

// The official's app login mobile is mandatory: a valid 10-digit Indian number,
// not already used by another official. Returns an error message or null.
const checkPhone = async (phone, exceptId) => {
  const digits = normalizePhone(phone);
  if (!/^[6-9]\d{9}$/.test(digits) || String(phone || '').replace(/\D/g, '').length > 12) {
    return 'Enter a valid 10-digit mobile number for the official';
  }
  const others = await Official.find(exceptId ? { _id: { $ne: exceptId } } : {}).select('phone name').lean();
  const clash = others.find(o => normalizePhone(o.phone) === digits);
  if (clash) return `This number is already used by ${clash.name}`;
  // Numbers on a representative's office team sign in for that official
  const team = await Official.findOne({ 'office_team.phone': digits, is_demo: { $ne: true } }).select('name').lean();
  return team ? `This number is on the office team of ${team.name}` : null;
};

// An official's updates are visible only to their followers, themself, and the Super Admin
const canReadPosts = (req, o) =>
  canPostAs(req, o) || (o.followers || []).some(f => String(f) === String(req.user._id));

const toIdList = (v) => {
  let arr = v;
  if (typeof v === 'string') { try { arr = JSON.parse(v); } catch { arr = v.split(','); } }
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.map(x => String(x && (x._id || x)).trim()).filter(x => /^[a-f0-9]{24}$/i.test(x)))];
};

const toPublic = (o, req) => {
  const me = req.user && req.user._id;
  const followers = (o.followers || []).map(String);
  return {
    _id: o._id,
    name: o.name,
    designation: o.designation,
    ward: o.ward,
    bio: o.bio || '',
    // The official's number is private: only the Super Admin sees it
    ...(isSuperAdmin(req) ? { phone: o.phone } : {}),
    photo: o.photo,
    verified: o.verified,
    organisation: o.organisation || '',
    office_hours: o.office_hours || '',
    order: o.order,
    is_active: o.is_active,
    followers_count: followers.length,
    is_following: me ? followers.includes(String(me)) : false,
    is_mine: isOwnOfficial(req, o),
    // Area targeting is admin-only detail
    ...(isSuperAdmin(req) ? {
      rwas: o.rwas || [],
      all_areas: o.all_areas !== false,
      app_access: !!o.app_access,
      app_last_login_at: o.app_last_login_at || null,
      areas: (o.areas || []).map(a => (a && a.name ? { _id: a._id, name: a.name } : { _id: a })),
    } : {}),
  };
};

const emitChange = (req) => {
  // Officials are universal, so notify every area (the default io.emit is area-scoped)
  const io = req.app.get('io');
  if (io && io.sockets) io.sockets.emit('officials_updated');
};

// @route GET /api/officials  (Super Admin gets hidden ones too with ?all=true)
router.get('/', auth, async (req, res) => {
  try {
    const query = (req.query.all === 'true' && isSuperAdmin(req)) ? {} : { is_active: true, is_demo: { $ne: true } }; // listed in every area
    let q = Official.find(query).sort({ order: 1, createdAt: 1 });
    if (isSuperAdmin(req)) q = q.populate({ path: 'areas', select: 'name' });
    const list = await q.lean();
    // App users see the official's own profile photo when none was set here. The Super
    // Admin gets the saved photo as is, so the edit form never copies it in by mistake.
    if (isSuperAdmin(req)) return res.json(list.map(o => toPublic(o, req)));
    const byPhone = await userPhotosFor(list).catch(() => ({}));
    res.json(list.map(o => ({ ...toPublic(o, req), photo: officialPhoto(o, byPhone) })));
  } catch (err) {
    console.error('Error fetching officials:', err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

const pickFields = (body) => {
  const out = {};
  for (const k of ['name', 'designation', 'ward', 'bio', 'phone', 'photo']) {
    if (body[k] !== undefined) out[k] = String(body[k]).trim();
  }
  if (body.order !== undefined) out.order = Number(body.order) || 0;
  if (body.verified !== undefined) out.verified = body.verified === true || body.verified === 'true';
  if (body.is_active !== undefined) out.is_active = body.is_active === true || body.is_active === 'true';
  if (body.app_access !== undefined) out.app_access = body.app_access === true || body.app_access === 'true';
  if (body.all_areas !== undefined) out.all_areas = body.all_areas === true || body.all_areas === 'true';
  if (body.areas !== undefined) out.areas = toIdList(body.areas);
  if (body.organisation !== undefined) out.organisation = String(body.organisation).trim().slice(0, 80);
  if (body.rwas !== undefined) {
    const list = Array.isArray(body.rwas) ? body.rwas : String(body.rwas).split(',');
    out.rwas = [...new Set(list.map(r => String(r || '').trim().slice(0, 60)).filter(Boolean))].slice(0, 30);
  }
  return out;
};

// @route POST /api/officials  (Super Admin only)
router.post('/', auth, async (req, res) => {
  if (!isSuperAdmin(req)) return res.status(403).json({ msg: 'Only Super Admin can manage officials' });
  try {
    const fields = pickFields(req.body);
    if (!fields.name) return res.status(400).json({ msg: 'Name is required' });
    const phoneErr = await checkPhone(fields.phone);
    if (phoneErr) return res.status(400).json({ msg: phoneErr });
    fields.phone = normalizePhone(fields.phone);
    if (fields.all_areas === false && !(fields.areas || []).length) return res.status(400).json({ msg: 'Select at least one area, or choose All areas' });
    const saved = await new Official(fields).save();
    emitChange(req);
    res.json(toPublic(saved.toObject(), req));
  } catch (err) {
    console.error('Error creating official:', err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route PUT /api/officials/:id  (Super Admin only)
router.put('/:id', auth, async (req, res) => {
  if (!isSuperAdmin(req)) return res.status(403).json({ msg: 'Only Super Admin can manage officials' });
  try {
    const fields = pickFields(req.body);
    if (fields.phone !== undefined) {
      const phoneErr = await checkPhone(fields.phone, req.params.id);
      if (phoneErr) return res.status(400).json({ msg: phoneErr });
      fields.phone = normalizePhone(fields.phone);
    }
    if (fields.all_areas === false && fields.areas !== undefined && !fields.areas.length) return res.status(400).json({ msg: 'Select at least one area, or choose All areas' });
    // The store review account must stay on its sample area and number
    if (await Official.exists({ _id: req.params.id, is_demo: true })) {
      for (const k of ['phone', 'all_areas', 'areas']) delete fields[k];
    }
    const updated = await Official.findOneAndUpdate({ _id: req.params.id }, { $set: fields }, { returnDocument: 'after' }).lean();
    if (!updated) return res.status(404).json({ msg: 'Official not found' });
    emitChange(req);
    res.json(toPublic(updated, req));
  } catch (err) {
    console.error('Error updating official:', err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route DELETE /api/officials/:id  (Super Admin only)
router.delete('/:id', auth, async (req, res) => {
  if (!isSuperAdmin(req)) return res.status(403).json({ msg: 'Only Super Admin can manage officials' });
  try {
    await Official.deleteOne({ _id: req.params.id });
    emitChange(req);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route POST /api/officials/:id/follow | /unfollow
const setFollow = (follow) => async (req, res) => {
  try {
    const existing = await Official.findById(req.params.id).lean();
    if (!isVisibleTo(req, existing)) return res.status(404).json({ msg: 'Official not found' });
    const update = follow ? { $addToSet: { followers: req.user._id } } : { $pull: { followers: req.user._id } };
    const updated = await Official.findOneAndUpdate({ _id: req.params.id, is_active: true }, update, { returnDocument: 'after' }).lean();
    if (!updated) return res.status(404).json({ msg: 'Official not found' });
    // Same photo as the list: fall back to the official's own profile photo,
    // otherwise the app replaces the shown photo with an empty one
    if (isSuperAdmin(req)) return res.json(toPublic(updated, req));
    const byPhone = await userPhotosFor([updated]).catch(() => ({}));
    res.json({ ...toPublic(updated, req), photo: officialPhoto(updated, byPhone) });
  } catch (err) {
    res.status(500).json({ msg: 'Server Error' });
  }
};
router.post('/:id/follow', auth, setFollow(true));
router.post('/:id/unfollow', auth, setFollow(false));

// ==========================================
// OFFICIAL POSTS (updates on an official's page)
// ==========================================
const multer = require('multer');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const OfficialPost = require('../models/OfficialPost');
const User = require('../models/User');
const { runUnscoped } = require('../utils/areaContext');
const { sendPushNotifications } = require('../utils/push');

const { als } = require('../utils/areaContext');

// Photo (field "image", up to 15 MB), or a short video / voice note (field "file").
// Same limits as chat: video up to 50 MB and 15 seconds, voice up to 10 MB.
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 15;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VIDEO_BYTES, files: 2 } });
const postUpload = (req, res, next) => {
  // Multer calls back outside this request's context; re-enter it
  const store = als.getStore();
  upload.fields([{ name: 'image', maxCount: 1 }, { name: 'file', maxCount: 1 }])(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'File is too large. Videos can be up to 50 MB.' });
    return res.status(400).json({ msg: 'Could not read the uploaded file' });
  });
};

const MEDIA_EXT = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/3gpp': '3gp', 'video/webm': 'webm',
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/3gpp': '3gp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
};

const imageFileOf = (req) => (req.files && req.files.image && req.files.image[0]) || null;
const mediaFileOf = (req) => (req.files && req.files.file && req.files.file[0]) || null;

const uploadImage = (req) => {
  const file = imageFileOf(req);
  if (file) {
    return uploadToS3(file.buffer, 'official_posts');
  }
  const dataUri = typeof req.body.image === 'string' && req.body.image.startsWith('data:image/') ? req.body.image : null;
  return dataUri ? uploadToS3(dataUri, 'official_posts') : Promise.resolve(null);
};

const REACTIONS = ['like', 'love'];

const postToPublic = (p, me) => {
  const counts = {};
  const mine = [];
  for (const r of REACTIONS) {
    const ids = (p.reactions?.[r] || []).map(String);
    counts[r] = ids.length;
    if (me && ids.includes(String(me))) mine.push(r);
  }
  const media = p.media && p.media.url
    ? { url: p.media.url, type: p.media.type, mime: p.media.mime, duration: p.media.duration }
    : undefined;
  // Poll ("Ask residents"): vote counts per option and the reader's own choice
  let poll;
  if (p.kind === 'poll') {
    let myVote = -1;
    const options = ((p.poll && p.poll.options) || []).map((op, i) => {
      const ids = (op.votes || []).map(String);
      if (me && ids.includes(String(me))) myVote = i;
      return { text: op.text, votes: ids.length };
    });
    poll = { options, total: options.reduce((t, op) => t + op.votes, 0), my_vote: myVote };
  }
  return { _id: p._id, official: p.official, text: p.text, image_url: p.image_url, media, kind: p.kind || 'update', poll, createdAt: p.createdAt, counts, my_reactions: mine };
};

const emitPostChange = (req, officialId) => {
  const io = req.app.get('io');
  if (io && io.sockets) io.sockets.emit('official_post_changed', { officialId: String(officialId) });
};

// @route GET /api/officials/:id/posts  (newest first)
router.get('/:id/posts', auth, async (req, res) => {
  try {
    const official = await Official.findById(req.params.id).lean();
    if (!isVisibleTo(req, official)) return res.status(404).json({ msg: 'Official not found' });

    // Updates are for followers only (the official themself and the Super Admin always see them)
    if (!canReadPosts(req, official)) {
      return res.json({ official: toPublic(official, req), can_post: false, requires_follow: true, posts: [], has_more: false });
    }

    const limit = Math.min(50, Number(req.query.limit) || 30);
    const query = { official: official._id };
    if (req.query.before) query.createdAt = { $lt: new Date(req.query.before) };
    const posts = await OfficialPost.find(query).sort({ createdAt: -1 }).limit(limit).select('-seen_by').lean();
    // Pinned post (set from the Representative app), shown above the others on the first page
    const pinned = !req.query.before && official.pinned_post
      ? await OfficialPost.findOne({ _id: official.pinned_post, official: official._id }).select('-seen_by').lean()
      : null;
    // "Seen by" for the Public Representative app: a reader (not the official
    // and not the Super Admin) opening the page has seen these posts
    if (posts.length && !canPostAs(req, official)) {
      OfficialPost.updateMany({ _id: { $in: posts.map(p => p._id) } }, { $addToSet: { seen_by: req.user._id } })
        .catch(e => console.error('Could not mark official posts seen:', e.message));
    }
    res.json({
      official: toPublic(official, req),
      can_post: canPostAs(req, official),
      posts: posts.map(p => postToPublic(p, req.user._id)),
      pinned: pinned ? postToPublic(pinned, req.user._id) : null,
      has_more: posts.length === limit,
    });
  } catch (err) {
    console.error('Error fetching official posts:', err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route POST /api/officials/:id/posts  (Super Admin, or the official themself; text and/or image)
router.post('/:id/posts', auth, postUpload, async (req, res) => {
  try {
    const official = await Official.findById(req.params.id);
    if (!official) return res.status(404).json({ msg: 'Official not found' });
    if (!canPostAs(req, official)) return res.status(403).json({ msg: 'Only this official or the Super Admin can post here' });
    const text = String(req.body.text || '').trim().slice(0, 3000);

    // Check everything before uploading anything
    const imageFile = imageFileOf(req);
    if (imageFile && imageFile.size > MAX_IMAGE_BYTES) return res.status(413).json({ msg: 'Photo is too large' });
    const mediaFile = mediaFileOf(req);
    let mediaType = null;
    let mediaMime = '';
    let duration = NaN;
    if (mediaFile) {
      mediaMime = (mediaFile.mimetype || '').toLowerCase();
      mediaType = mediaMime.startsWith('video/') ? 'video' : mediaMime.startsWith('audio/') ? 'audio' : null;
      if (!mediaType) return res.status(400).json({ msg: 'Only photos, videos and voice messages can be posted' });
      if (mediaType === 'audio' && mediaFile.size > MAX_AUDIO_BYTES) return res.status(413).json({ msg: 'Voice message is too large' });
      // Duration is measured on the phone; the server only rejects obvious overruns
      duration = Number(req.body.duration);
      if (mediaType === 'video' && Number.isFinite(duration) && duration > MAX_VIDEO_SECONDS + 0.9) {
        return res.status(400).json({ msg: `Video must be ${MAX_VIDEO_SECONDS} seconds or shorter` });
      }
    }

    const img = await uploadImage(req);
    let media;
    if (mediaFile) {
      const ext = MEDIA_EXT[mediaMime] || (mediaType === 'video' ? 'mp4' : 'm4a');
      const up = await uploadToS3(mediaFile.buffer, `official_posts/${mediaType === 'video' ? 'videos' : 'voice'}`, { mimeType: mediaMime, ext });
      media = {
        url: up.secure_url,
        type: mediaType,
        mime: mediaMime,
        duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : undefined,
        key: up.public_id,
      };
    }
    if (!text && !img && !media) return res.status(400).json({ msg: 'Add some text, a photo, a video or a voice message' });

    const post = await new OfficialPost({
      official: official._id,
      text,
      image_url: img?.secure_url || '',
      public_id: img?.public_id || '',
      ...(media ? { media } : {}),
      created_by: req.user._id,
    }).save();

    emitPostChange(req, official._id);
    res.json(postToPublic(post.toObject(), req.user._id));

    // Notify followers from every area (User is area-scoped, so look up unscoped)
    if (official.is_active && official.followers.length) {
      runUnscoped(async () => {
        try {
          const users = await User.find({ _id: { $in: official.followers, $ne: req.user._id }, expoPushToken: { $exists: true, $ne: '' } })
            .select('expoPushToken').lean();
          const tokens = users.map(u => u.expoPushToken);
          // Never show the post itself on the lock screen, only who it is from
          const what = text ? 'a new update' : media?.type === 'video' ? 'a new video' : media?.type === 'audio' ? 'a voice message' : 'a new photo';
          const body = `${official.name} has shared ${what}. Tap to view it.`;
          await sendPushNotifications(tokens, official.name, body, { type: 'official_post', officialId: String(official._id) });
        } catch (e) {
          console.error('Official post push failed:', e.message);
        }
      });
    }
  } catch (err) {
    console.error('Error creating official post:', err);
    if (!res.headersSent) res.status(500).json({ msg: 'Could not post update' });
  }
});

// @route DELETE /api/officials/posts/:postId  (Super Admin, or the official themself)
router.delete('/posts/:postId', auth, async (req, res) => {
  try {
    const post = await OfficialPost.findById(req.params.postId);
    if (!post) return res.status(404).json({ msg: 'Post not found' });
    const official = await Official.findById(post.official).lean();
    if (!canPostAs(req, official)) return res.status(403).json({ msg: 'Not allowed' });
    if (post.public_id) deleteFromS3(post.public_id).catch(() => {});
    if (post.media && post.media.key) deleteFromS3(post.media.key).catch(() => {});
    await OfficialPost.deleteOne({ _id: post._id });
    emitPostChange(req, post.official);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route POST /api/officials/posts/:postId/react  { type: 'like' | 'love' }  (toggle)
router.post('/posts/:postId/react', auth, async (req, res) => {
  try {
    const type = String(req.body.type || '');
    if (!REACTIONS.includes(type)) return res.status(400).json({ msg: 'Invalid reaction' });
    const target = await OfficialPost.findById(req.params.postId).select('official').lean();
    if (!target) return res.status(404).json({ msg: 'Post not found' });
    const owner = await Official.findById(target.official).lean();
    if (!isVisibleTo(req, owner) || !canReadPosts(req, owner)) {
      return res.status(403).json({ msg: 'Follow this official to react to their updates' });
    }
    const field = `reactions.${type}`;
    // Preferred: the app sends the final state (`on: true|false`), which is idempotent,
    // so retries and out-of-order requests can never flip a reaction the wrong way.
    // Without `on` (older app builds) it falls back to toggling.
    let on;
    if (typeof req.body.on === 'boolean') on = req.body.on;
    else if (req.body.on === 'true' || req.body.on === 'false') on = req.body.on === 'true';
    else {
      const existing = await OfficialPost.findOne({ _id: req.params.postId, [field]: req.user._id }).select('_id').lean();
      on = !existing;
    }
    const update = on ? { $addToSet: { [field]: req.user._id } } : { $pull: { [field]: req.user._id } };
    const post = await OfficialPost.findOneAndUpdate({ _id: req.params.postId }, update, { returnDocument: 'after' }).lean();
    if (!post) return res.status(404).json({ msg: 'Post not found' });
    const out = postToPublic(post, req.user._id);
    // Live counts for everyone else viewing this official's page
    const io = req.app.get('io');
    if (io && io.sockets) io.sockets.emit('official_post_reacted', { officialId: String(post.official), postId: String(post._id), counts: out.counts });
    res.json(out);
  } catch (err) {
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route POST /api/officials/posts/:postId/vote  { option: index }  (one vote per person; voting again changes it)
router.post('/posts/:postId/vote', auth, async (req, res) => {
  try {
    const option = parseInt(req.body.option, 10);
    const post = await OfficialPost.findById(req.params.postId);
    if (!post || post.kind !== 'poll') return res.status(404).json({ msg: 'Poll not found' });
    const owner = await Official.findById(post.official).lean();
    if (!isVisibleTo(req, owner) || !canReadPosts(req, owner)) {
      return res.status(403).json({ msg: 'Follow this official to answer' });
    }
    const options = (post.poll && post.poll.options) || [];
    if (!Number.isInteger(option) || option < 0 || option >= options.length) return res.status(400).json({ msg: 'Please choose an answer' });
    const me = String(req.user._id);
    options.forEach((op, i) => {
      op.votes = (op.votes || []).filter(v => String(v) !== me);
      if (i === option) op.votes.push(req.user._id);
    });
    post.markModified('poll');
    await post.save();
    const out = postToPublic(post.toObject(), req.user._id);
    emitPostChange(req, post.official);
    res.json(out);
  } catch (err) {
    console.error('Error voting on poll:', err);
    res.status(500).json({ msg: 'Could not save your answer' });
  }
});

module.exports = router;
