const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Community = require('../models/Community');
const CommunitySection = require('../models/CommunitySection');
const CommunityMessage = require('../models/CommunityMessage');
const User = require('../models/User');
const Area = require('../models/Area');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const multer = require('multer');
const { als } = require('../utils/areaContext');
const { getBlockedIds } = require('../utils/blockedUsers');

// Channel media: photos, short videos (the app caps them at 15 seconds) and voice notes.
// Same limits as group chat.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 15;
const channelUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VIDEO_BYTES, files: 1 } });

const MEDIA_EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/3gpp': '3gp', 'video/webm': 'webm',
  'audio/mp4': 'm4a', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/3gpp': '3gp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
};

// Attachments must point at files this server uploaded for channels
const isOwnChannelMediaUrl = (url) => typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/community\//i.test(url);

const cleanChannelAttachments = (list) => {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 1)
    .filter((a) => a && isOwnChannelMediaUrl(a.url) && ['image', 'video', 'audio'].includes(a.type))
    .map((a) => {
      const duration = Number(a.duration);
      const width = Number(a.width);
      const height = Number(a.height);
      return {
        url: a.url,
        type: a.type,
        name: typeof a.name === 'string' ? a.name.slice(0, 120) : undefined,
        mime: typeof a.mime === 'string' ? a.mime.slice(0, 60) : undefined,
        duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : undefined,
        width: Number.isFinite(width) && width > 0 ? Math.round(width) : undefined,
        height: Number.isFinite(height) && height > 0 ? Math.round(height) : undefined,
      };
    });
};

// Short text for the channel list preview and reply quotes
const channelMessagePreview = (msg) => {
  if (msg.text) return msg.text;
  const a = (msg.attachments || [])[0];
  if (a && a.type === 'image') return 'Photo';
  if (a && a.type === 'video') return 'Video';
  if (a && a.type === 'audio') return 'Voice message';
  return a ? 'Shared an attachment' : '';
};

/**
 * Check if a user can access/view a community based on role
 */
const canUserAccessCommunity = (community, user) => {
  if (user.role === 'Admin' || user.role === 'SubAdmin' || user.role === 'SuperAdmin') return true;
  if (!community.target_roles || community.target_roles.length === 0) return true;
  if (community.target_roles.includes('All')) return true;
  return community.target_roles.includes(user.role);
};

// The area Admin, or a SubAdmin given the Channels ('Community') section, may delete
const canDeleteChannels = (user) => user.role === 'Admin'
  || (user.role === 'SubAdmin' && (user.permissions || []).some((p) => ['Community', 'Communities'].includes(p)));

/**
 * Helper to determine a user's permissions on a specific community section
 * Everyone in the area reads every channel; no follow step.
 * Assigned members are scoped strictly to their particular section.
 */
const getSectionUserAccess = (section, user) => {
  const isAdmin = user.role === 'Admin' || user.role === 'SubAdmin' || user.role === 'SuperAdmin';
  if (isAdmin) {
    return {
      can_view: true,
      can_send: true,
      is_assigned: true,
      is_following: true,
      is_admin: true
    };
  }

  const userIdStr = user._id.toString();

  // Check if member is assigned specifically to this section
  const isAssigned = (section.assigned_members || []).some(
    m => (m._id || m).toString() === userIdStr
  );

  if (isAssigned) {
    return {
      can_view: true,
      can_send: true,
      is_assigned: true,
      is_following: true,
      is_admin: false
    };
  }

  // Channels are made per area, so everyone who can see the channel reads it.
  // No follow step: is_following stays true so older app builds skip the follow gate.
  // Posting stays with Channel Admins, unless the admin turned on discussion (followers_can_post).
  return {
    can_view: true,
    can_send: !!section.followers_can_post,
    is_assigned: false,
    is_following: true,
    is_admin: false
  };
};

// With no follow step, reading a channel is limited to the roles its community targets
// (same rule as the channel list). Admins and the channel's own Channel Admins always pass.
const canReachSection = async (section, user, access) => {
  if (access.is_admin || access.is_assigned) return true;
  const community = await Community.findById(section.community_id).select('target_roles is_active').lean();
  return !!community && community.is_active !== false && canUserAccessCommunity(community, user);
};

const STAFF_ROLES = ['Staff'];

// Channel logo from the admin form: a new image arrives as a data URI and is uploaded
// to S3; '' removes the logo; an existing URL is kept. Returns the URL to save
// (undefined = leave as is). Throws a 400-style error for bad input.
const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const resolveLogo = async (input, currentUrl) => {
  if (input === undefined || input === null) return undefined;
  const value = String(input).trim();
  if (!value) {
    if (currentUrl) deleteFromS3(currentUrl).catch(() => {});
    return '';
  }
  if (value.startsWith('data:image/')) {
    const base64 = value.slice(value.indexOf(',') + 1);
    if (Buffer.byteLength(base64, 'base64') > LOGO_MAX_BYTES) {
      const err = new Error('Channel logo must be 2 MB or smaller');
      err.status = 400;
      throw err;
    }
    const uploaded = await uploadToS3(value, 'channel_logos');
    if (currentUrl) deleteFromS3(currentUrl).catch(() => {});
    return uploaded.secure_url;
  }
  if (value === currentUrl) return undefined;
  const err = new Error('Invalid channel logo');
  err.status = 400;
  throw err;
};

// Keeps only real users; for staff channels only Staff can be Channel Admins.
const validateAssigned = async (ids, staffOnly) => {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const query = { _id: { $in: ids } };
  if (staffOnly) query.role = { $in: STAFF_ROLES };
  const validUsers = await User.find(query).select('_id');
  return validUsers.map(u => u._id);
};

// ==========================================
// 1. COMMUNITY MANAGEMENT (ADMIN & LISTING)
// ==========================================

// @route   GET api/community
// @desc    Get all communities visible to current user
// @access  Private
router.get('/', auth, async (req, res) => {
  try {
    const user = req.user;
    const includeSections = req.query.include_sections === 'true';

    let query = { is_active: true };
    if (user.role !== 'Admin' && user.role !== 'SubAdmin') {
      // People assigned to post in a channel (members or staff) always see its community
      const assignedCommunityIds = await CommunitySection.distinct('community_id', { assigned_members: user._id, is_active: true });
      query.$or = [
        { target_roles: 'All' },
        { target_roles: user.role },
        { target_roles: { $size: 0 } },
        { _id: { $in: assignedCommunityIds } }
      ];
    }

    const communities = await Community.find(query)
      .populate('created_by', 'name role')
      .sort({ createdAt: -1 });

    const communityIds = communities.map(c => c._id);

    // Fetch active sections for these communities
    const sections = await CommunitySection.find({
      community_id: { $in: communityIds },
      is_active: true
    })
      .populate('assigned_members', 'name phone_number designation member_id role profile_pic')
      .sort({ createdAt: 1 });

    const blocked = new Set((await getBlockedIds(user._id)).map(String));

    // Format output with sections count & user status
    const formatted = communities.map(comm => {
      const commObj = comm.toObject();
      const commSections = sections.filter(
        s => s.community_id.toString() === comm._id.toString()
      );

      const formattedSections = commSections.map(s => {
        const sObj = s.toObject();
        const access = getSectionUserAccess(s, user);
        // No preview of a message from someone this user blocked
        if (blocked.has(String(sObj.last_message?.sender_id || ''))) sObj.last_message = { ...sObj.last_message, text: '', sender_name: '' };
        return {
          ...sObj,
          followers_count: (s.followers || []).length,
          assigned_count: (s.assigned_members || []).length,
          user_access: access
        };
      });

      commObj.sections_count = commSections.length;
      commObj.total_followers = commSections.reduce(
        (acc, curr) => acc + (curr.followers?.length || 0),
        0
      );
      commObj.is_following_any = formattedSections.some(
        s => s.user_access.is_following
      );

      if (includeSections) {
        commObj.sections = formattedSections;
      }

      return commObj;
    });

    res.json(formatted);
  } catch (err) {
    console.error('Error fetching communities:', err);
    res.status(500).json({ msg: 'Server error fetching communities' });
  }
});

// @route   POST api/community
// @desc    Admin creates a new community
// @access  Private (Admin / SubAdmin)
router.post('/', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied: Only Admins can create communities' });
    }

    const { name, description, icon, color, target_roles } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ msg: 'Community name is required' });
    }

    const roles = Array.isArray(target_roles) && target_roles.length > 0
      ? target_roles
      : ['All'];

    const newCommunity = new Community({
      name: name.trim(),
      description: (description || '').trim(),
      icon: icon || 'flash',
      color: color || '#F59E0B',
      target_roles: roles,
      created_by: req.user._id
    });

    await newCommunity.save();
    await newCommunity.populate('created_by', 'name role');

    const io = req.app.get('io');
    if (io) {
      io.emit('community_created', newCommunity);
    }

    res.status(201).json({ success: true, community: newCommunity });
  } catch (err) {
    console.error('Error creating community:', err);
    res.status(500).json({ msg: 'Server error creating community' });
  }
});

// @route   GET api/community/:id
// @desc    Get single community details with its sections
// @access  Private
router.get('/:id', auth, async (req, res) => {
  try {
    const community = await Community.findById(req.params.id).populate('created_by', 'name role');
    if (!community || !community.is_active) {
      return res.status(404).json({ msg: 'Community not found' });
    }

    if (!canUserAccessCommunity(community, req.user)) {
      return res.status(403).json({ msg: 'Access denied: You do not have role access to this community' });
    }

    const sections = await CommunitySection.find({
      community_id: community._id,
      is_active: true
    })
      .populate('assigned_members', 'name phone_number designation member_id role profile_pic')
      .sort({ createdAt: 1 });

    const formattedSections = sections.map(s => {
      const sObj = s.toObject();
      const access = getSectionUserAccess(s, req.user);
      return {
        ...sObj,
        followers_count: (s.followers || []).length,
        assigned_count: (s.assigned_members || []).length,
        user_access: access
      };
    });

    res.json({
      ...community.toObject(),
      sections: formattedSections
    });
  } catch (err) {
    console.error('Error fetching community details:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PUT api/community/:id
// @desc    Update community info (Admin only)
// @access  Private (Admin / SubAdmin)
router.put('/:id', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied' });
    }

    const { name, description, icon, color, target_roles, is_active } = req.body;
    const community = await Community.findById(req.params.id);
    if (!community) return res.status(404).json({ msg: 'Community not found' });

    if (name !== undefined) community.name = name.trim();
    if (description !== undefined) community.description = description.trim();
    if (icon !== undefined) community.icon = icon;
    if (color !== undefined) community.color = color;
    if (Array.isArray(target_roles)) community.target_roles = target_roles;
    if (is_active !== undefined) community.is_active = !!is_active;

    await community.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('community_updated', community);
    }

    res.json({ success: true, community });
  } catch (err) {
    console.error('Error updating community:', err);
    res.status(500).json({ msg: 'Server error updating community' });
  }
});

// @route   DELETE api/community/:id
// @desc    Delete community & soft delete sections
// @access  Private (Admin only)
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!canDeleteChannels(req.user)) {
      return res.status(403).json({ msg: 'Only Admins can delete communities' });
    }

    const community = await Community.findById(req.params.id);
    if (!community) return res.status(404).json({ msg: 'Community not found' });

    community.is_active = false;
    await community.save();

    // Also mark its sections inactive
    await CommunitySection.updateMany({ community_id: community._id }, { is_active: false });

    const io = req.app.get('io');
    if (io) {
      io.emit('community_deleted', { community_id: community._id });
    }

    res.json({ success: true, msg: 'Community archived successfully' });
  } catch (err) {
    console.error('Error deleting community:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 2. COMMUNITY SECTIONS (CHANNELS/GROUPS)
// ==========================================

// @route   POST api/community/:id/sections
// @desc    Admin creates a new community section (channel/group)
// @access  Private (Admin / SubAdmin)
router.post('/:id/sections', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied: Only Admins can create community sections' });
    }

    const community = await Community.findById(req.params.id);
    if (!community || !community.is_active) {
      return res.status(404).json({ msg: 'Community not found' });
    }

    const { name, description, icon, section_type, assigned_members, followers_can_post, verified, staff_only_posting, logo } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ msg: 'Section name is required' });
    }

    const staffOnly = staff_only_posting === true || staff_only_posting === 'true';
    const validatedMemberIds = await validateAssigned(assigned_members, staffOnly);

    const logoUrl = await resolveLogo(logo, '');

    const newSection = new CommunitySection({
      community_id: community._id,
      logo: logoUrl || '',
      name: name.trim(),
      description: (description || '').trim(),
      icon: icon || (section_type === 'discussion' ? 'chatbubbles' : 'megaphone'),
      section_type: section_type || 'announcement',
      // A staff channel is read only for followers
      followers_can_post: !staffOnly && (followers_can_post === true || followers_can_post === 'true'),
      staff_only_posting: staffOnly,
      verified: verified === undefined ? true : (verified === true || verified === 'true'),
      assigned_members: validatedMemberIds,
      followers: [] // Empty initial followers, members follow for read access
    });

    await newSection.save();
    await newSection.populate('assigned_members', 'name phone_number designation member_id role profile_pic');

    const io = req.app.get('io');
    if (io) {
      io.emit('community_section_created', newSection);
    }

    res.status(201).json({ success: true, section: newSection });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ msg: err.message });
    console.error('Error creating community section:', err);
    res.status(500).json({ msg: 'Server error creating community section' });
  }
});

// @route   GET api/community/:id/sections
// @desc    Get all active sections of a community
// @access  Private
router.get('/:id/sections', auth, async (req, res) => {
  try {
    const community = await Community.findById(req.params.id);
    if (!community || !community.is_active) {
      return res.status(404).json({ msg: 'Community not found' });
    }

    const sections = await CommunitySection.find({
      community_id: community._id,
      is_active: true
    })
      .populate('assigned_members', 'name phone_number designation member_id role profile_pic')
      .sort({ createdAt: 1 });

    const formatted = sections.map(s => {
      const sObj = s.toObject();
      const access = getSectionUserAccess(s, req.user);
      return {
        ...sObj,
        followers_count: (s.followers || []).length,
        assigned_count: (s.assigned_members || []).length,
        user_access: access
      };
    });

    res.json(formatted);
  } catch (err) {
    console.error('Error fetching community sections:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   GET api/community/sections/:sectionId
// @desc    Get single community section details
// @access  Private
router.get('/sections/:sectionId', auth, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId)
      .populate('community_id', 'name icon color target_roles')
      .populate('assigned_members', 'name phone_number designation member_id role profile_pic');

    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Section not found' });
    }

    const access = getSectionUserAccess(section, req.user);

    res.json({
      ...section.toObject(),
      followers_count: (section.followers || []).length,
      assigned_count: (section.assigned_members || []).length,
      user_access: access
    });
  } catch (err) {
    console.error('Error fetching section details:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PUT api/community/sections/:sectionId
// @desc    Update section details or assign members (Admin only)
// @access  Private (Admin / SubAdmin)
router.put('/sections/:sectionId', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied: Only Admins can modify community sections' });
    }

    const { name, description, icon, section_type, assigned_members, is_active, followers_can_post, verified, staff_only_posting, logo } = req.body;
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section) return res.status(404).json({ msg: 'Section not found' });

    if (name !== undefined) section.name = name.trim();
    if (description !== undefined) section.description = description.trim();
    if (icon !== undefined) section.icon = icon;
    const logoUrl = await resolveLogo(logo, section.logo || '');
    if (logoUrl !== undefined) section.logo = logoUrl;
    if (section_type !== undefined) section.section_type = section_type;
    if (is_active !== undefined) section.is_active = !!is_active;
    if (followers_can_post !== undefined) section.followers_can_post = followers_can_post === true || followers_can_post === 'true';
    if (verified !== undefined) section.verified = verified === true || verified === 'true';
    if (staff_only_posting !== undefined) section.staff_only_posting = staff_only_posting === true || staff_only_posting === 'true';

    if (section.staff_only_posting) {
      // Staff channel: followers read only, and members lose Channel Admin rights
      section.followers_can_post = false;
      section.section_type = 'announcement';
      section.assigned_members = await validateAssigned(
        Array.isArray(assigned_members) ? assigned_members : section.assigned_members,
        true
      );
    } else if (Array.isArray(assigned_members)) {
      section.assigned_members = await validateAssigned(assigned_members, false);
    }

    await section.save();
    await section.populate('assigned_members', 'name phone_number designation member_id role profile_pic');

    const io = req.app.get('io');
    if (io) {
      io.emit('community_section_updated', section);
    }

    res.json({ success: true, section });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ msg: err.message });
    console.error('Error updating community section:', err);
    res.status(500).json({ msg: 'Server error updating section' });
  }
});

// @route   DELETE api/community/sections/:sectionId
// @desc    Delete community section (Admin only)
// @access  Private (Admin only)
router.delete('/sections/:sectionId', auth, async (req, res) => {
  try {
    if (!canDeleteChannels(req.user)) {
      return res.status(403).json({ msg: 'Only Admins can delete sections' });
    }

    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section) return res.status(404).json({ msg: 'Section not found' });

    section.is_active = false;
    await section.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('community_section_deleted', { section_id: section._id });
    }

    res.json({ success: true, msg: 'Community section archived' });
  } catch (err) {
    console.error('Error deleting section:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 3. FOLLOW / UNFOLLOW (FOR READ ACCESS)
// ==========================================

// @route   POST api/community/sections/:sectionId/follow
// @desc    User follows a community section for read access
// @access  Private
router.post('/sections/:sectionId/follow', auth, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Community section not found' });
    }

    const userId = req.user._id;

    // Add to followers if not already following
    await CommunitySection.findByIdAndUpdate(section._id, {
      $addToSet: { followers: userId }
    });

    const updated = await CommunitySection.findById(section._id);
    const followerCount = (updated.followers || []).length;

    const io = req.app.get('io');
    if (io) {
      io.to(`community_section_${section._id}`).emit('community_section_followers_changed', {
        section_id: section._id,
        follower_count: followerCount
      });
      io.emit('community_section_updated', {
        _id: section._id,
        community_id: section.community_id,
        followers_count: followerCount
      });
    }

    res.json({
      success: true,
      is_following: true,
      follower_count: followerCount,
      msg: 'Successfully followed channel. You now have read access.'
    });
  } catch (err) {
    console.error('Error following section:', err);
    res.status(500).json({ msg: 'Server error following section' });
  }
});

// @route   POST api/community/sections/:sectionId/unfollow
// @desc    User unfollows a community section
// @access  Private
router.post('/sections/:sectionId/unfollow', auth, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Community section not found' });
    }

    const userId = req.user._id;

    await CommunitySection.findByIdAndUpdate(section._id, {
      $pull: { followers: userId }
    });

    const updated = await CommunitySection.findById(section._id);
    const followerCount = (updated.followers || []).length;

    const io = req.app.get('io');
    if (io) {
      io.to(`community_section_${section._id}`).emit('community_section_followers_changed', {
        section_id: section._id,
        follower_count: followerCount
      });
      io.emit('community_section_updated', {
        _id: section._id,
        community_id: section.community_id,
        followers_count: followerCount
      });
    }

    res.json({
      success: true,
      is_following: false,
      follower_count: followerCount,
      msg: 'Unfollowed channel.'
    });
  } catch (err) {
    console.error('Error unfollowing section:', err);
    res.status(500).json({ msg: 'Server error unfollowing section' });
  }
});

// ==========================================
// 4. MESSAGES / UPDATES IN COMMUNITY SECTION
// ==========================================

// @route   GET api/community/sections/:sectionId/messages
// @desc    Get message feed for a section (Follower or Assigned Member or Admin)
// @access  Private
router.get('/sections/:sectionId/messages', auth, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Section not found' });
    }

    const access = getSectionUserAccess(section, req.user);
    if (!(await canReachSection(section, req.user, access))) {
      return res.status(403).json({ msg: 'This channel is not available for your account' });
    }

    // If user cannot view because they haven't followed yet:
    if (!access.can_view) {
      return res.status(200).json({
        messages: [],
        requires_follow: true,
        user_access: access,
        msg: 'Please follow this channel to view updates and messages.'
      });
    }

    const limit = parseInt(req.query.limit, 10) || 50;
    const before = req.query.before;

    const msgQuery = {
      section_id: section._id,
      is_deleted: false
    };
    const blocked = await getBlockedIds(req.user._id);
    if (blocked.length) msgQuery.sender = { $nin: blocked };

    if (before) {
      msgQuery.createdAt = { $lt: new Date(before) };
    }

    const messages = await CommunityMessage.find(msgQuery)
      .populate('sender', 'name designation role member_id profile_pic')
      .populate('reply_to.message_id', 'text sender_name is_deleted')
      .sort({ createdAt: -1 })
      .limit(limit);

    // Format message senders with priority for titles/roles
    const formatted = messages.reverse().map(m => {
      const obj = m.toObject();
      if (obj.sender && typeof obj.sender === 'object') {
        const isAdmin = obj.sender.role === 'Admin' || obj.sender.role === 'SubAdmin' || obj.sender.role === 'SuperAdmin';
        if (isAdmin) {
          obj.sender_name = (obj.sender.role === 'Admin' || obj.sender.role === 'SuperAdmin') ? 'Super Admin' : 'Admin';
        } else if (obj.sender.member_id && obj.sender.member_id.trim()) {
          obj.sender_name = obj.sender.member_id.trim();
        } else if (obj.sender.name && obj.sender.name.trim()) {
          obj.sender_name = obj.sender.name.trim();
        }
      }
      return obj;
    });

    res.json({
      messages: formatted,
      requires_follow: false,
      user_access: access
    });
  } catch (err) {
    console.error('Error fetching section messages:', err);
    res.status(500).json({ msg: 'Server error fetching messages' });
  }
});

// @route   POST api/community/sections/:sectionId/messages
// @desc    Post message or update into community section (Admin or Assigned Members)
// @access  Private
router.post('/sections/:sectionId/messages', auth, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Section not found' });
    }

    const access = getSectionUserAccess(section, req.user);
    if (!(await canReachSection(section, req.user, access))) {
      return res.status(403).json({ msg: 'This channel is not available for your account' });
    }

    if (!access.can_send) {
      return res.status(403).json({
        msg: 'Read-only access: only Admins and Channel Admins can post in this channel.'
      });
    }

    const { text, reply_to_message_id } = req.body;
    const attachments = cleanChannelAttachments(req.body.attachments);
    if ((!text || !String(text).trim()) && attachments.length === 0) {
      return res.status(400).json({ msg: 'Message text or attachment is required' });
    }

    const newMsg = await createChannelMessage(req, section, {
      text: typeof text === 'string' ? text : '',
      attachments,
      reply_to_message_id,
    });

    res.status(201).json({ success: true, message: newMsg });
  } catch (err) {
    console.error('Error posting community message:', err);
    res.status(500).json({ msg: 'Server error sending message' });
  }
});

// Create a channel message, update the channel preview and broadcast it.
// Used by POST /sections/:sectionId/messages and by the media upload route.
const createChannelMessage = async (req, section, { text, attachments, reply_to_message_id }) => {
  let replyPayload = undefined;
  if (reply_to_message_id) {
    const parentMsg = await CommunityMessage.findById(reply_to_message_id).populate('sender', 'name role member_id');
    if (parentMsg && parentMsg.section_id.toString() === section._id.toString()) {
      replyPayload = {
        message_id: parentMsg._id,
        sender_name: parentMsg.sender_name,
        text: channelMessagePreview(parentMsg)
      };
    }
  }

  const senderRole = req.user.role;
  let senderDisplayName = req.user.name || 'Admin';
  let senderDesignation = req.user.designation || '';
  if (senderRole === 'Admin' || senderRole === 'SubAdmin') {
    // Admin posts appear as the area (e.g. 'Sushant Lok 2 & 3 RWA'), not 'Super Admin'
    const area = req.areaId ? await Area.findById(req.areaId).select('name').lean() : null;
    if (req.isSuperAdmin) {
      senderDisplayName = area?.name || 'Anytime Help';
      senderDesignation = 'Anytime Help';
    } else {
      senderDisplayName = area?.name || req.user.name || 'Admin';
      senderDesignation = senderRole === 'SubAdmin' ? (req.user.name || 'Admin') : 'Admin';
    }
  } else if (senderRole === 'Staff') {
    senderDisplayName = req.user.name || 'Staff';
    senderDesignation = senderDesignation || req.user.assigned_category || 'Staff';
  } else if (req.user.member_id && req.user.member_id.trim()) senderDisplayName = req.user.member_id.trim();

  const newMsg = new CommunityMessage({
    community_id: section.community_id,
    section_id: section._id,
    sender: req.user._id,
    sender_name: senderDisplayName,
    sender_role: senderRole,
    sender_designation: senderDesignation,
    text: (text || '').trim(),
    attachments: attachments || [],
    reply_to: replyPayload,
    read_by: [req.user._id]
  });

  await newMsg.save();
  await newMsg.populate('sender', 'name designation role member_id profile_pic');

  // Update section last_message
  section.last_message = {
    text: channelMessagePreview(newMsg),
    sender_id: req.user._id,
    sender_name: senderDisplayName,
    sender_role: senderRole,
    timestamp: new Date()
  };
  await section.save();

  const io = req.app.get('io');
  if (io) {
    // Emit to room for live message feed
    io.to(`community_section_${section._id}`).emit('new_community_message', newMsg);
    // Emit to all for section card preview updates
    io.emit('community_section_last_message', {
      section_id: section._id,
      community_id: section.community_id,
      last_message: section.last_message
    });
  }

  return newMsg;
};

// @route   POST api/community/sections/:sectionId/upload
// @desc    Upload a photo, a short video or a voice note for a channel message (multipart field "file").
//          With send=1 the message is posted in the same request.
// @access  Private (users who can post in the channel)
router.post('/sections/:sectionId/upload', auth, (req, res, next) => {
  // Multer calls back from the upload stream, outside this request's area
  // context; re-enter it so the section lookup below stays area-scoped
  const store = als.getStore();
  channelUpload.single('file')(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'File is too large. Videos can be up to 50 MB.' });
    return res.status(400).json({ msg: 'Could not read the uploaded file' });
  });
}, async (req, res) => {
  try {
    const section = await CommunitySection.findById(req.params.sectionId);
    if (!section || !section.is_active) {
      return res.status(404).json({ msg: 'Section not found' });
    }
    const access = getSectionUserAccess(section, req.user);
    if (!(await canReachSection(section, req.user, access))) {
      return res.status(403).json({ msg: 'This channel is not available for your account' });
    }
    if (!access.can_send) {
      return res.status(403).json({ msg: 'Read-only access: only Admins and Channel Admins can post in this channel.' });
    }

    const file = req.file;
    if (!file) return res.status(400).json({ msg: 'No file uploaded' });
    const mime = (file.mimetype || '').toLowerCase();
    const type = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : null;
    if (!type) return res.status(400).json({ msg: 'Only photos, videos and voice messages can be sent' });
    if (type === 'image' && file.size > MAX_IMAGE_BYTES) {
      return res.status(413).json({ msg: 'Photo is too large' });
    }
    if (type === 'audio' && file.size > MAX_AUDIO_BYTES) {
      return res.status(413).json({ msg: 'Voice message is too large' });
    }

    // Duration is measured on the phone; the server only rejects obvious overruns
    const duration = Number(req.body.duration);
    if (type === 'video' && Number.isFinite(duration) && duration > MAX_VIDEO_SECONDS + 0.9) {
      return res.status(400).json({ msg: `Video must be ${MAX_VIDEO_SECONDS} seconds or shorter` });
    }

    const FOLDERS = { image: 'images', video: 'videos', audio: 'voice' };
    const DEFAULT_EXT = { image: 'jpg', video: 'mp4', audio: 'm4a' };
    const ext = MEDIA_EXT[mime] || DEFAULT_EXT[type];
    const result = await uploadToS3(file.buffer, `community/${FOLDERS[type]}`, { mimeType: mime, ext });

    const width = Number(req.body.width);
    const height = Number(req.body.height);
    const attachment = {
      url: result.secure_url,
      type,
      mime,
      name: type === 'image' ? 'Photo' : type === 'video' ? 'Video' : 'Voice message',
      duration: type !== 'image' && Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : undefined,
      width: type === 'image' && Number.isFinite(width) && width > 0 ? Math.round(width) : undefined,
      height: type === 'image' && Number.isFinite(height) && height > 0 ? Math.round(height) : undefined,
    };

    let message;
    if (req.body.send === '1') {
      try {
        message = await createChannelMessage(req, section, {
          // Optional caption (photos and videos)
          text: typeof req.body.text === 'string' ? req.body.text.slice(0, 4000) : '',
          attachments: [attachment],
          reply_to_message_id: req.body.reply_to_message_id || undefined,
        });
      } catch (e) {
        // The file is on S3; the app falls back to POST /messages with it
        console.error('Error sending channel media message:', e);
      }
    }

    res.status(201).json({ success: true, attachment, ...(message ? { message } : {}) });
  } catch (err) {
    console.error('Error uploading channel media:', err);
    res.status(500).json({ msg: 'Could not upload the file. Please try again.' });
  }
});

// @route   DELETE api/community/sections/:sectionId/messages/:messageId
// @desc    Delete a message: Admins can delete any message, others only their own
// @access  Private
router.delete('/sections/:sectionId/messages/:messageId', auth, async (req, res) => {
  try {
    const msg = await CommunityMessage.findById(req.params.messageId);
    if (!msg || msg.is_deleted || String(msg.section_id) !== String(req.params.sectionId)) {
      return res.status(404).json({ msg: 'Message not found' });
    }

    const isAdmin = req.user.role === 'Admin' || req.user.role === 'SubAdmin' || req.user.role === 'SuperAdmin';
    const isOwn = String(msg.sender) === String(req.user._id);
    if (!isAdmin && !isOwn) {
      return res.status(403).json({ msg: 'You can delete only your own messages' });
    }

    // The photo / video / voice file is removed from storage too
    const mediaUrls = (msg.attachments || []).map((a) => a.url).filter(isOwnChannelMediaUrl);
    msg.is_deleted = true;
    msg.deleted_at = new Date();
    msg.attachments = [];
    await msg.save();
    mediaUrls.forEach((url) => deleteFromS3(url).catch(() => {}));

    // Keep the channel preview in sync: point last_message at the newest remaining message
    const section = await CommunitySection.findById(msg.section_id);
    let lastMessageChanged = false;
    if (section) {
      const latest = await CommunityMessage.findOne({ section_id: section._id, is_deleted: false }).sort({ createdAt: -1 });
      section.last_message = latest
        ? { text: channelMessagePreview(latest), sender_id: latest.sender, sender_name: latest.sender_name, sender_role: latest.sender_role, timestamp: latest.createdAt }
        : { text: '', sender_name: '', sender_role: '' };
      await section.save();
      lastMessageChanged = true;
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`community_section_${req.params.sectionId}`).emit('community_message_deleted', {
        message_id: msg._id,
        section_id: req.params.sectionId
      });
      if (lastMessageChanged) {
        io.emit('community_section_last_message', {
          section_id: section._id,
          community_id: section.community_id,
          last_message: section.last_message
        });
      }
    }

    res.json({ success: true, msg: 'Message removed' });
  } catch (err) {
    console.error('Error deleting message:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
