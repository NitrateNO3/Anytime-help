const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const ChatGroup = require('../models/ChatGroup');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');
const ChatReadState = require('../models/ChatReadState');
const { sendPushNotifications } = require('../utils/push');
const multer = require('multer');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const { als } = require('../utils/areaContext');

// Chat media: photos, short videos (the app caps them at 15 seconds) and voice notes
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 15;
const chatUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VIDEO_BYTES, files: 1 } });

const MEDIA_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/3gpp': '3gp',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
};

// Attachments must point at files this server uploaded to S3
const isOwnMediaUrl = (url) => typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.amazonaws\.com\/chat\//i.test(url);

const cleanAttachments = (list) => {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 1)
    .filter((a) => a && isOwnMediaUrl(a.url) && ['image', 'video', 'audio'].includes(a.type))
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

// Short text for the chat list and push notifications
const messagePreview = (msg) => {
  if (msg.is_deleted) return 'This message was deleted';
  if (msg.text) return msg.text;
  const a = (msg.attachments || [])[0];
  if (a && a.type === 'image') return 'Photo';
  if (a && a.type === 'video') return 'Video';
  if (a && a.type === 'audio') return 'Voice message';
  return 'Sent an attachment';
};

// Unread counting starts when the feature shipped, so old history does not
// show up as hundreds of unread messages for everyone.
const UNREAD_COUNTING_SINCE = new Date('2026-11-04T14:00:00Z');

/**
 * Helper to determine a user's permissions on a specific group
 * Returns: { can_view: boolean, can_send: boolean, is_member: boolean, is_view_only: boolean, is_admin: boolean }
 */
const getGroupPermissions = (group, user) => {
  const isAdmin = user.role === 'Admin' || user.role === 'SubAdmin' || user.role === 'SuperAdmin';
  if (isAdmin) {
    return { can_view: true, can_send: true, is_member: true, is_view_only: false, is_admin: true };
  }

  // Active chat participant in this group
  const isChatMember = (group.members || []).some(
    (mId) => (mId._id || mId).toString() === user._id.toString()
  );

  // Specifically granted VIEW-ONLY access to this group by Admin
  const isViewOnlyMember = (group.view_only_members || []).some(
    (vId) => (vId._id || vId).toString() === user._id.toString()
  );

  if (user.role === 'Member') {
    if (isChatMember) {
      // Can view and can chat in own group
      return { can_view: true, can_send: true, is_member: true, is_view_only: false, is_admin: false };
    }
    // If specifically added to view_only_members by Admin OR group allows all other members
    if (isViewOnlyMember || group.can_other_members_view) {
      return { can_view: true, can_send: false, is_member: false, is_view_only: true, is_admin: false };
    }
    return { can_view: false, can_send: false, is_member: false, is_view_only: false, is_admin: false };
  }

  if (user.role === 'Resident') {
    if (isChatMember) {
      return { can_view: true, can_send: true, is_member: true, is_view_only: false, is_admin: false };
    }
    // Admin turned on "Residents can also send & reply" for a resident-visible group
    if (group.can_residents_view && group.residents_can_send) {
      return { can_view: true, can_send: true, is_member: false, is_view_only: false, is_admin: false };
    }
    if (isViewOnlyMember || group.can_residents_view) {
      return { can_view: true, can_send: false, is_member: false, is_view_only: true, is_admin: false };
    }
    return { can_view: false, can_send: false, is_member: false, is_view_only: false, is_admin: false };
  }

  return { can_view: false, can_send: false, is_member: false, is_view_only: false, is_admin: false };
};

// Recompute a group's cached last_message from its newest message, so the chat
// list never keeps showing text that was edited or deleted.
const refreshGroupLastMessage = async (groupId, io) => {
  const latest = await ChatMessage.findOne({ group_id: groupId }).sort({ createdAt: -1, _id: -1 }).lean();
  const last_message = latest
    ? {
        text: messagePreview(latest),
        sender_id: latest.sender,
        sender_name: latest.sender_name,
        sender_role: latest.sender_role,
        timestamp: latest.createdAt,
      }
    : { text: '', sender_name: '', sender_role: '' };
  await ChatGroup.updateOne({ _id: groupId }, { $set: { last_message } });
  if (io) io.emit('chat_group_last_message', { group_id: groupId, last_message });
};

// Who gets a push for a new message: chat members (can reply) and users given
// view access by name, plus every committee member when the group is open to
// all members. Residents who can only browse a resident-visible group are not
// pinged for every message. The sender is never notified.
const notifyGroupMessage = async (group, msg, sender) => {
  const memberIds = (group.members || []).map((id) => id.toString());
  const viewIds = (group.view_only_members || []).map((id) => id.toString());

  const or = [{ _id: { $in: [...memberIds, ...viewIds] } }];
  if (group.can_other_members_view) or.push({ role: 'Member' });

  const recipients = await User.find({
    $or: or,
    _id: { $ne: sender._id },
    expoPushToken: { $exists: true, $nin: [null, ''] },
  }).select('_id expoPushToken').lean();
  if (!recipients.length) return;

  // Never show the message itself on the lock screen, only who it is from
  const body = msg.sender_name
    ? `You have a new message from ${msg.sender_name}. Tap to read it.`
    : 'You have a new message. Tap to read it.';
  const base = { type: 'chat', groupId: group._id.toString(), groupName: group.name, groupType: group.group_type || '' };

  // canSend decides whether the chat opens with the message box
  const canSendTokens = [];
  const viewTokens = [];
  recipients.forEach((u) => {
    (memberIds.includes(u._id.toString()) ? canSendTokens : viewTokens).push(u.expoPushToken);
  });
  // badge null: leave the app icon badge as it is
  if (canSendTokens.length) await sendPushNotifications(canSendTokens, group.name, body, { ...base, canSend: '1' }, null);
  if (viewTokens.length) await sendPushNotifications(viewTokens, group.name, body, { ...base, canSend: '0' }, null);
};

// ==========================================
// 1. CHAT GROUP MANAGEMENT (ADMIN & LISTING)
// ==========================================

// @route   POST api/chat/groups
// @desc    Admin creates a new chat group with targeted members & permissions
// @access  Private (Admin / SubAdmin only)
router.post('/groups', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied: Only Admins can create chat groups' });
    }

    const { 
      name, 
      description, 
      group_type, 
      members, 
      view_only_members,
      can_other_members_view, 
      can_residents_view,
      residents_can_send,
      target_phases 
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ msg: 'Group name is required' });
    }

    // Verify member IDs exist and are of role 'Member' (or Admin)
    let validatedMemberIds = [];
    if (Array.isArray(members) && members.length > 0) {
      const validUsers = await User.find({ _id: { $in: members } }).select('_id');
      validatedMemberIds = validUsers.map(u => u._id);
    }

    let validatedViewOnlyMemberIds = [];
    if (Array.isArray(view_only_members) && view_only_members.length > 0) {
      const validViewUsers = await User.find({ _id: { $in: view_only_members } }).select('_id');
      validatedViewOnlyMemberIds = validViewUsers.map(u => u._id);
    }

    const newGroup = new ChatGroup({
      name: name.trim(),
      description: (description || '').trim(),
      group_type: group_type || 'General',
      created_by: req.user._id,
      members: validatedMemberIds,
      view_only_members: validatedViewOnlyMemberIds,
      can_other_members_view: !!can_other_members_view,
      can_residents_view: !!can_residents_view,
      residents_can_send: !!can_residents_view && !!residents_can_send,
      target_phases: target_phases || []
    });

    await newGroup.save();
    await newGroup.populate('members', 'name phone_number designation member_id role profile_pic');
    await newGroup.populate('view_only_members', 'name phone_number designation member_id role profile_pic');

    // Emit live event to real-time clients
    const io = req.app.get('io');
    if (io) {
      io.emit('chat_group_created', newGroup);
    }

    res.status(201).json({ success: true, group: newGroup });
  } catch (err) {
    console.error('Error creating chat group:', err);
    res.status(500).json({ msg: 'Server error creating chat group' });
  }
});

// @route   GET api/chat/groups
// @desc    Get all chat groups accessible by current user based on role & permissions
// @access  Private
// Groups a user may open (null = none)
const visibleGroupsQuery = (user) => {
  if (user.role === 'Admin' || user.role === 'SubAdmin' || user.role === 'SuperAdmin') {
    return { is_active: true };
  }
  if (user.role === 'Member') {
    return { is_active: true, $or: [{ members: user._id }, { view_only_members: user._id }, { can_other_members_view: true }] };
  }
  if (user.role === 'Resident') {
    return { is_active: true, $or: [{ members: user._id }, { view_only_members: user._id }, { can_residents_view: true }] };
  }
  return null;
};

// { groupId: unreadCount } for the given groups
const unreadCountsFor = async (user, groupIds) => {
  if (!groupIds.length) return {};
  const states = await ChatReadState.find({ user: user._id, group: { $in: groupIds } }).lean();
  const lastRead = new Map(states.map((st) => [st.group.toString(), st.last_read_at]));
  const counts = await Promise.all(groupIds.map((gid) => {
    const read = lastRead.get(gid.toString());
    const after = read && read > UNREAD_COUNTING_SINCE ? read : UNREAD_COUNTING_SINCE;
    return ChatMessage.countDocuments({
      group_id: gid,
      sender: { $ne: user._id },
      is_deleted: { $ne: true },
      createdAt: { $gt: after },
    });
  }));
  const out = {};
  groupIds.forEach((gid, i) => { out[gid.toString()] = counts[i]; });
  return out;
};

// @route   GET api/chat/unread
// @desc    Unread message counts for the chat tab badge
// @access  Private
router.get('/unread', auth, async (req, res) => {
  try {
    const query = visibleGroupsQuery(req.user);
    if (!query) return res.json({ total: 0, groups: {} });
    const groups = await ChatGroup.find(query).select('_id').lean();
    const counts = await unreadCountsFor(req.user, groups.map((g) => g._id));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    res.json({ total, groups: counts });
  } catch (err) {
    console.error('Error fetching unread counts:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   POST api/chat/groups/:id/read
// @desc    Mark a group as read up to now
// @access  Private
router.post('/groups/:id/read', auth, async (req, res) => {
  try {
    const group = await ChatGroup.findById(req.params.id)
      .select('_id members view_only_members can_other_members_view can_residents_view residents_can_send is_active');
    if (!group || !group.is_active) return res.status(404).json({ msg: 'Chat group not found' });
    if (!getGroupPermissions(group, req.user).can_view) return res.status(403).json({ msg: 'Access denied' });
    await ChatReadState.updateOne(
      { user: req.user._id, group: group._id },
      { $set: { last_read_at: new Date() } },
      { upsert: true },
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Error marking chat read:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.get('/groups', auth, async (req, res) => {
  try {
    const user = req.user;
    let query = { is_active: true };

    if (user.role === 'Admin' || user.role === 'SubAdmin' || user.role === 'SuperAdmin') {
      // Admins see all groups
      query = { is_active: true };
    } else if (user.role === 'Member') {
      // Members see groups they are a chat member of OR specifically granted view_only access OR open to all other members
      query = {
        is_active: true,
        $or: [
          { members: user._id },
          { view_only_members: user._id },
          { can_other_members_view: true }
        ]
      };
    } else if (user.role === 'Resident') {
      // Residents see groups with can_residents_view enabled OR if they are an assigned member
      query = {
        is_active: true,
        $or: [
          { members: user._id },
          { view_only_members: user._id },
          { can_residents_view: true }
        ]
      };
    } else {
      return res.json([]);
    }

    // ?lite=1 (mobile chat list): skip the member arrays, which the list never
    // shows and which grow with every member. Older clients get the full shape.
    const lite = req.query.lite === '1';
    let groupsQuery = ChatGroup.find(query)
      .populate('created_by', 'name role')
      .sort({ 'last_message.timestamp': -1, updatedAt: -1 });
    if (!lite) {
      groupsQuery = groupsQuery
        .populate('members', 'name phone_number designation member_id role profile_pic')
        .populate('view_only_members', 'name phone_number designation member_id role profile_pic');
    }
    const groups = await groupsQuery;

    // Attach permission flag to each group for frontend ease and ensure real names in last_message
    const formatted = groups.map(g => {
      const perms = getGroupPermissions(g, user);
      const gObj = g.toObject();
      if (lite) {
        // Permissions are already computed; drop the raw id arrays from the payload
        delete gObj.members;
        delete gObj.view_only_members;
      }
      if (!lite && gObj.last_message && gObj.last_message.sender_id) {
        const sid = gObj.last_message.sender_id.toString();
        const found = (g.members || []).find(m => m._id.toString() === sid) ||
                      (g.view_only_members || []).find(m => m._id.toString() === sid) ||
                      (g.created_by && g.created_by._id.toString() === sid ? g.created_by : null);
        if (found) {
          const isAdmin = found.role === 'Admin' || found.role === 'SubAdmin' || found.role === 'SuperAdmin';
          if (isAdmin) {
            gObj.last_message.sender_name = (found.role === 'Admin' || found.role === 'SuperAdmin') ? 'Super Admin' : 'Admin';
          } else if (found.member_id && found.member_id.trim()) {
            gObj.last_message.sender_name = found.member_id.trim();
          } else if (found.name) {
            gObj.last_message.sender_name = found.name.trim();
          }
        }
      }
      return {
        ...gObj,
        user_access: perms // { can_view, can_send, is_member, is_admin }
      };
    });

    const unread = await unreadCountsFor(user, groups.map((g) => g._id)).catch(() => ({}));
    formatted.forEach((g) => { g.unread_count = unread[g._id.toString()] || 0; });

    res.json(formatted);
  } catch (err) {
    console.error('Error fetching chat groups:', err);
    res.status(500).json({ msg: 'Server error fetching chat groups' });
  }
});

// @route   GET api/chat/groups/:id
// @desc    Get group details with member permissions
// @access  Private
router.get('/groups/:id', auth, async (req, res) => {
  try {
    const group = await ChatGroup.findById(req.params.id)
      .populate('members', 'name phone_number designation member_id role profile_pic')
      .populate('view_only_members', 'name phone_number designation member_id role profile_pic')
      .populate('created_by', 'name role');

    if (!group || !group.is_active) {
      return res.status(404).json({ msg: 'Chat group not found' });
    }

    const perms = getGroupPermissions(group, req.user);
    if (!perms.can_view) {
      return res.status(403).json({ msg: 'Access denied: You do not have permission to view this group' });
    }

    res.json({
      ...group.toObject(),
      user_access: perms
    });
  } catch (err) {
    console.error('Error fetching group details:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   PUT api/chat/groups/:id
// @desc    Update group name, members, or permissions
// @access  Private (Admin only)
router.put('/groups/:id', auth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin' && req.user.role !== 'SubAdmin') {
      return res.status(403).json({ msg: 'Access denied: Only Admins can modify chat groups' });
    }

    const { 
      name, 
      description, 
      group_type, 
      members, 
      view_only_members,
      can_other_members_view, 
      can_residents_view,
      residents_can_send,
      target_phases,
      is_active 
    } = req.body;

    const group = await ChatGroup.findById(req.params.id);
    if (!group) return res.status(404).json({ msg: 'Group not found' });

    if (name !== undefined) group.name = name.trim();
    if (description !== undefined) group.description = description.trim();
    if (group_type !== undefined) group.group_type = group_type;
    if (can_other_members_view !== undefined) group.can_other_members_view = !!can_other_members_view;
    if (can_residents_view !== undefined) group.can_residents_view = !!can_residents_view;
    if (residents_can_send !== undefined) group.residents_can_send = !!residents_can_send;
    // Sending needs the group to be visible to residents
    if (!group.can_residents_view) group.residents_can_send = false;
    if (target_phases !== undefined) group.target_phases = target_phases;
    if (is_active !== undefined) group.is_active = !!is_active;

    if (Array.isArray(members)) {
      const validUsers = await User.find({ _id: { $in: members } }).select('_id');
      group.members = validUsers.map(u => u._id);
    }

    if (Array.isArray(view_only_members)) {
      const validViewUsers = await User.find({ _id: { $in: view_only_members } }).select('_id');
      group.view_only_members = validViewUsers.map(u => u._id);
    }

    await group.save();
    await group.populate('members', 'name phone_number designation member_id role profile_pic');
    await group.populate('view_only_members', 'name phone_number designation member_id role profile_pic');

    const io = req.app.get('io');
    if (io) {
      io.emit('chat_group_updated', group);
    }

    res.json({ success: true, group });
  } catch (err) {
    console.error('Error updating chat group:', err);
    res.status(500).json({ msg: 'Server error updating chat group' });
  }
});

// @route   DELETE api/chat/groups/:id
// @desc    Soft delete or permanently archive chat group
// @access  Private (Admin only)
router.delete('/groups/:id', auth, async (req, res) => {
  try {
    const subAdminCanDelete = req.user.role === 'SubAdmin'
      && (req.user.permissions || []).some((p) => ['Chat Groups', 'Committee Members'].includes(p));
    if (req.user.role !== 'Admin' && !subAdminCanDelete) {
      return res.status(403).json({ msg: 'Only Admins can delete groups' });
    }

    const group = await ChatGroup.findById(req.params.id);
    if (!group) return res.status(404).json({ msg: 'Group not found' });

    group.is_active = false;
    await group.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('chat_group_deleted', { group_id: group._id });
    }

    res.json({ success: true, msg: 'Chat group archived' });
  } catch (err) {
    console.error('Error deleting chat group:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ==========================================
// 2. CHAT MESSAGING (SEND, REPLY, EDIT, DELETE)
// ==========================================

// @route   GET api/chat/groups/:id/messages
// @desc    Get message history for a group (paginated)
// @access  Private
router.get('/groups/:id/messages', auth, async (req, res) => {
  try {
    const group = await ChatGroup.findById(req.params.id);
    if (!group || !group.is_active) {
      return res.status(404).json({ msg: 'Chat group not found' });
    }

    const perms = getGroupPermissions(group, req.user);
    if (!perms.can_view) {
      return res.status(403).json({ msg: 'Access denied: You do not have permission to view messages' });
    }

    // Paging, WhatsApp-style: the app opens a chat with the newest page and
    // fetches older pages only as the user scrolls up.
    //   ?limit=30              newest 30 messages
    //   ?before_id=<msgId>     the page just older than that message
    //   ?since=<ISO date>      everything created OR edited/deleted after that
    //                          time (catch-up after reconnect / app resume)
    //   ?before=<ISO date>     legacy date cursor, still accepted
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const { before, before_id, since, q } = req.query;

    const msgQuery = { group_id: group._id };
    let sortNewestFirst = true;
    if (q && String(q).trim()) {
      // ?q=<text>: search inside this group, newest matches first
      const escaped = String(q).trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      msgQuery.text = { $regex: escaped, $options: 'i' };
      msgQuery.is_deleted = { $ne: true };
    } else if (since) {
      const sinceDate = new Date(since);
      if (!isNaN(sinceDate.getTime())) {
        msgQuery.updatedAt = { $gt: sinceDate };
        sortNewestFirst = false;
      }
    } else if (before_id && /^[a-f0-9]{24}$/i.test(before_id)) {
      msgQuery._id = { $lt: before_id };
    } else if (before) {
      msgQuery.createdAt = { $lt: new Date(before) };
    }

    // reply_to already stores the quoted sender and text, so it needs no populate
    const fetched = await ChatMessage.find(msgQuery)
      .select('-edit_history -read_by')
      .populate('sender', 'name designation role member_id profile_pic')
      .sort(sortNewestFirst ? { _id: -1 } : { updatedAt: 1 })
      .limit(limit + 1)
      .lean();

    const has_more = fetched.length > limit;
    const page = has_more ? fetched.slice(0, limit) : fetched;
    if (sortNewestFirst) page.reverse();

    // Chronological order; Member ID first for committee members
    const formattedMessages = page.map(obj => {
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
      messages: formattedMessages,
      has_more,
      server_time: new Date().toISOString(),
      user_access: perms
    });
  } catch (err) {
    console.error('Error fetching chat messages:', err);
    res.status(500).json({ msg: 'Server error fetching messages' });
  }
});

// @route   POST api/chat/client-log
// @desc    The app silently reports why a video / voice note failed to send,
//          so the reason shows up in the server logs (pm2 logs).
// @access  Private
router.post('/client-log', auth, (req, res) => {
  const b = req.body || {};
  const clip = (v, n = 120) => (v === undefined || v === null ? null : String(v).slice(0, n));
  console.warn('[chat media send failed]', JSON.stringify({
    user: String(req.user._id),
    role: req.user.role,
    group: clip(b.group_id, 40),
    platform: clip(b.platform, 20),
    stage: clip(b.stage, 20),
    status: clip(b.status, 10),
    msg: clip(b.msg, 200),
    error: clip(b.error, 300),
    type: clip(b.type, 10),
    mime: clip(b.mime, 60),
    name: clip(b.name, 120),
    duration: clip(b.duration, 10),
    uri_scheme: clip(b.uri_scheme, 20),
  }));
  res.json({ ok: true });
});

// @route   POST api/chat/groups/:id/upload
// @desc    Upload a photo, a short video or a voice note for a chat message (multipart field "file").
//          Returns the attachment to send with POST /groups/:id/messages.
// @access  Private (users who can send in the group)
router.post('/groups/:id/upload', auth, (req, res, next) => {
  // Multer calls back from the upload stream, outside this request's area
  // context; re-enter it so the group lookup below stays area-scoped
  const store = als.getStore();
  chatUpload.single('file')(req, res, (err) => {
    if (!err) return store ? als.run(store, next) : next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ msg: 'File is too large. Videos can be up to 50 MB.' });
    return res.status(400).json({ msg: 'Could not read the uploaded file' });
  });
}, async (req, res) => {
  try {
    // Full document: with send=1 the message is created here too
    const group = await ChatGroup.findById(req.params.id);
    if (!group || !group.is_active) return res.status(404).json({ msg: 'Chat group not found' });
    if (!getGroupPermissions(group, req.user).can_send) {
      return res.status(403).json({ msg: 'Read-only access: You are not authorized to send messages in this group' });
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
    const result = await uploadToS3(file.buffer, `chat/${FOLDERS[type]}`, { mimeType: mime, ext });

    // Photo size, so the app can show it in the right shape before it loads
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

    // send=1: also post the message now, saving the app a second round trip
    // to the server. Older apps leave it out and call /messages themselves.
    let message;
    if (req.body.send === '1') {
      try {
        message = await createGroupMessage(req, group, {
          // Optional caption (photos)
          text: typeof req.body.text === 'string' ? req.body.text.slice(0, 4000) : '',
          attachments: [attachment],
          reply_to_message_id: req.body.reply_to_message_id || undefined,
        });
      } catch (e) {
        // The file is on S3; the app falls back to POST /messages with it
        console.error('Error sending chat media message:', e);
      }
    }

    res.status(201).json({ success: true, attachment, ...(message ? { message } : {}) });
  } catch (err) {
    console.error('Error uploading chat media:', err);
    res.status(500).json({ msg: 'Could not upload the file. Please try again.' });
  }
});

// Create a message in a group, update the group preview, broadcast it and
// schedule the push. Used by POST /groups/:id/messages and by the media
// upload route (which can send the message in the same request).
const createGroupMessage = async (req, group, { text, attachments, reply_to_message_id }) => {
  // Handle WhatsApp-like Reply if provided
  let replyPayload = undefined;
  if (reply_to_message_id) {
    const parentMsg = await ChatMessage.findById(reply_to_message_id).populate('sender', 'member_id role name');
    if (parentMsg && parentMsg.group_id.toString() === group._id.toString()) {
      let replySenderName = parentMsg.sender_name;
      if (parentMsg.sender && typeof parentMsg.sender === 'object') {
        const parentIsAdmin = parentMsg.sender.role === 'Admin' || parentMsg.sender.role === 'SubAdmin' || parentMsg.sender.role === 'SuperAdmin';
        if (parentIsAdmin) {
          replySenderName = (parentMsg.sender.role === 'Admin' || parentMsg.sender.role === 'SuperAdmin') ? 'Super Admin' : 'Admin';
        } else if (parentMsg.sender.member_id && parentMsg.sender.member_id.trim()) {
          replySenderName = parentMsg.sender.member_id.trim();
        }
      }
      replyPayload = {
        message_id: parentMsg._id,
        sender_name: replySenderName,
        text: messagePreview(parentMsg)
      };
    }
  }

  const isAdmin = req.user.role === 'Admin' || req.user.role === 'SubAdmin' || req.user.role === 'SuperAdmin';
  let senderName = '';
  if (isAdmin) {
    senderName = (req.user.role === 'Admin' || req.user.role === 'SuperAdmin') ? 'Super Admin' : 'Admin';
  } else if (req.user.member_id && req.user.member_id.trim()) {
    senderName = req.user.member_id.trim();
  } else {
    senderName = (req.user.name || 'Member').trim();
  }

  const senderDesignation = req.user.designation || (req.user.role === 'Admin' ? 'Management' : req.user.role === 'SubAdmin' ? 'Office' : '');

  const newMsg = new ChatMessage({
    group_id: group._id,
    sender: req.user._id,
    sender_name: senderName,
    sender_role: req.user.role,
    sender_designation: senderDesignation,
    text: text.trim(),
    attachments,
    reply_to: replyPayload,
    read_by: [req.user._id]
  });

  await newMsg.save();
  await newMsg.populate('sender', 'name designation role member_id profile_pic');

  // Update last_message in group for fast preview
  group.last_message = {
    text: messagePreview(newMsg),
    sender_id: req.user._id,
    sender_name: senderName,
    sender_role: req.user.role,
    timestamp: new Date()
  };
  await group.save();

  // Real-time broadcast via Socket.io to the group room and globally
  const io = req.app.get('io');
  if (io) {
    io.to(`chat_group_${group._id}`).emit('new_message', newMsg);
    io.emit('new_message', newMsg);
    io.emit('chat_group_last_message', {
      group_id: group._id,
      last_message: group.last_message
    });
  }

  // Push notification after the response, so sending never waits for it
  setImmediate(() => {
    notifyGroupMessage(group, newMsg, req.user).catch((e) => console.error('Chat push failed:', e.message));
  });

  return newMsg;
};

// @route   POST api/chat/groups/:id/messages
// @desc    Send a message (Supports WhatsApp-style Reply)
// @access  Private (Assigned Members or Admins only)
router.post('/groups/:id/messages', auth, async (req, res) => {
  try {
    const group = await ChatGroup.findById(req.params.id);
    if (!group || !group.is_active) {
      return res.status(404).json({ msg: 'Chat group not found' });
    }

    const perms = getGroupPermissions(group, req.user);
    if (!perms.can_send) {
      return res.status(403).json({ 
        msg: 'Read-only access: You are not authorized to send messages in this group' 
      });
    }

    const { reply_to_message_id } = req.body;
    const text = typeof req.body.text === 'string' ? req.body.text : '';
    const attachments = cleanAttachments(req.body.attachments);
    if (!text.trim() && attachments.length === 0) {
      return res.status(400).json({ msg: 'Message text or attachment is required' });
    }

    const newMsg = await createGroupMessage(req, group, { text, attachments, reply_to_message_id });
    res.status(201).json({ success: true, message: newMsg });
  } catch (err) {
    console.error('Error sending message:', err);
    res.status(500).json({ msg: 'Server error sending message' });
  }
});

// @route   PUT api/chat/messages/:message_id
// @desc    WhatsApp-style Edit Message (Only original sender can edit)
// @access  Private
router.put('/messages/:message_id', auth, async (req, res) => {
  try {
    const { new_text } = req.body;
    if (!new_text || !new_text.trim()) {
      return res.status(400).json({ msg: 'Updated text cannot be empty' });
    }

    const message = await ChatMessage.findById(req.params.message_id);
    if (!message) return res.status(404).json({ msg: 'Message not found' });

    if (message.is_deleted) {
      return res.status(400).json({ msg: 'Cannot edit a deleted message' });
    }

    // Only the original author can edit their message
    if (message.sender.toString() !== req.user._id.toString()) {
      return res.status(403).json({ msg: 'You can only edit your own messages' });
    }

    if (!message.text && (message.attachments || []).length) {
      return res.status(400).json({ msg: 'Photos, videos and voice messages cannot be edited' });
    }

    // Save previous version to edit_history
    message.edit_history.push({
      text: message.text,
      edited_at: new Date()
    });

    message.text = new_text.trim();
    message.is_edited = true;
    message.edited_at = new Date();
    await message.save();

    // Emit live update
    const io = req.app.get('io');
    if (io) {
      const editPayload = {
        message_id: message._id,
        group_id: message.group_id,
        new_text: message.text,
        is_edited: true,
        edited_at: message.edited_at
      };
      io.to(`chat_group_${message.group_id}`).emit('message_edited', editPayload);
      io.emit('message_edited', editPayload);
    }
    await refreshGroupLastMessage(message.group_id, io).catch((e) => console.error('last_message refresh failed:', e.message));

    res.json({ success: true, message });
  } catch (err) {
    console.error('Error editing message:', err);
    res.status(500).json({ msg: 'Server error editing message' });
  }
});

// @route   POST api/chat/messages/:message_id/react   { type: 'like' | ... | null }
// @desc    Set, change or remove (type null, or the same type again with toggle) the
//          user's own reaction on a message. One reaction per person, like WhatsApp.
// @access  Private (anyone who can view the group)
const CHAT_REACTIONS = ['like', 'love', 'haha', 'wow', 'sad', 'thanks'];
router.post('/messages/:message_id/react', auth, async (req, res) => {
  try {
    const type = req.body.type == null || req.body.type === '' ? null : String(req.body.type);
    if (type && !CHAT_REACTIONS.includes(type)) return res.status(400).json({ msg: 'Invalid reaction' });

    const message = await ChatMessage.findById(req.params.message_id).select('group_id is_deleted reactions');
    if (!message) return res.status(404).json({ msg: 'Message not found' });
    if (message.is_deleted) return res.status(400).json({ msg: 'This message was deleted' });

    const group = await ChatGroup.findById(message.group_id);
    if (!group || !group.is_active) return res.status(404).json({ msg: 'Chat group not found' });
    if (!getGroupPermissions(group, req.user).can_view) {
      return res.status(403).json({ msg: 'You cannot react in this group' });
    }

    const me = String(req.user._id);
    // Atomic: drop my old reaction, then add the new one (if any)
    await ChatMessage.updateOne({ _id: message._id }, { $pull: { reactions: { user: req.user._id } } });
    if (type) {
      await ChatMessage.updateOne({ _id: message._id }, { $push: { reactions: { user: req.user._id, type } } });
    }
    const fresh = await ChatMessage.findById(message._id).select('group_id reactions').lean();
    const reactions = (fresh?.reactions || []).map((r) => ({ user: String(r.user), type: r.type }));

    const io = req.app.get('io');
    if (io) {
      io.to(`chat_group_${message.group_id}`).emit('message_reacted', {
        message_id: String(message._id),
        group_id: String(message.group_id),
        reactions,
      });
    }

    res.json({ success: true, message_id: String(message._id), reactions, mine: type, user: me });
  } catch (err) {
    console.error('Error reacting to message:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

// @route   DELETE api/chat/messages/:message_id
// @desc    WhatsApp-style Soft Delete Message ("This message was deleted")
// @access  Private (Sender or Admin)
router.delete('/messages/:message_id', auth, async (req, res) => {
  try {
    const message = await ChatMessage.findById(req.params.message_id);
    if (!message) return res.status(404).json({ msg: 'Message not found' });

    const isSender = message.sender.toString() === req.user._id.toString();
    const roleLower = (req.user.role || '').toLowerCase();
    const isAdmin = roleLower === 'admin' || roleLower === 'subadmin';

    // A regular member can ONLY delete their own message.
    // Admin or SubAdmin can delete their own messages AND any member's message.
    if (!isSender && !isAdmin) {
      return res.status(403).json({ msg: 'You are not authorized to delete this message' });
    }

    const mediaUrls = (message.attachments || []).map((a) => a.url).filter(isOwnMediaUrl);

    message.is_deleted = true;
    message.text = 'This message was deleted';
    message.attachments = [];
    message.deleted_at = new Date();
    await message.save();

    // The file is not needed once the message is gone
    mediaUrls.forEach((url) => deleteFromS3(url).catch(() => {}));

    const io = req.app.get('io');
    if (io) {
      const deletePayload = {
        message_id: message._id,
        group_id: message.group_id
      };
      io.to(`chat_group_${message.group_id}`).emit('message_deleted', deletePayload);
      io.emit('message_deleted', deletePayload);
    }
    await refreshGroupLastMessage(message.group_id, io).catch((e) => console.error('last_message refresh failed:', e.message));

    res.json({ success: true, msg: 'Message deleted' });
  } catch (err) {
    console.error('Error deleting message:', err);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
