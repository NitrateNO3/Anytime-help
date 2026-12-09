const express = require('express');
const router = express.Router();
const Directory = require('../models/Directory');
const User = require('../models/User');
const auth = require('../middleware/auth');

// Changing the directory: the area Admin (a Super Admin counts as Admin inside the
// area it picked), or a SubAdmin given the 'Directory' section. Reading stays open.
const canManageDirectory = (req, res, next) => {
  const u = req.user;
  if (u && (u.role === 'Admin' || (u.role === 'SubAdmin' && (u.permissions || []).includes('Directory')))) return next();
  return res.status(403).json({ msg: 'Only the area admin can change the directory' });
};

// @route   GET /api/directory
// @desc    Get all directory contacts
router.get('/', auth, async (req, res) => {
  try {
    const { page, limit } = req.query;
    let query = {};
    if (req.user.role === 'Resident') {
      const user = await User.findById(req.user.id);
      if (user && user.phase) {
        query.phases = { $in: [user.phase, 'All'] };
      } else {
        query.$or = [{ phases: 'All' }, { phases: { $size: 0 } }];
      }
    } else if (req.user.role === 'Staff') {
      const user = await User.findById(req.user.id);
      if (user && user.phase) {
        query.phases = { $in: [user.phase, 'All'] };
      }
    } else if (req.user.role === 'Admin' || req.user.role === 'SubAdmin') {
      const { phase } = req.query;
      if (phase && phase !== 'All Groups (Show Everything)') {
        if (phase === 'Universal (Sent to Everyone)') {
          query.$or = [{ phases: 'All' }, { phases: { $size: 0 } }, { phases: { $exists: false } }];
        } else if (phase === 'Sushant Lok 2 - C,D,E') {
          query.phases = { $in: ['Sushant Lok 2 - C,D,E', 'Sushant Lok 2 Option 1'] };
        } else if (phase === 'Sushant Lok 2 - F,G') {
          query.phases = { $in: ['Sushant Lok 2 - F,G', 'Sushant Lok 2 Option 2'] };
        } else {
          query.phases = phase;
        }
      }
    }

    const pageNum = parseInt(page || '1', 10);
    const limitNum = Math.min(parseInt(limit || '20', 10), 20);
    const skip = (pageNum - 1) * limitNum;
    
    const directories = await Directory.find(query)
      .select('-__v')
      .sort({ order: 1, createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean();
      
    const total = await Directory.countDocuments(query);

    // The contact's own app profile photo (matched by phone number), shown as their DP
    const { userPhotosFor, normalizePhone } = require('../utils/officialAccess');
    const byPhone = await userPhotosFor(directories).catch(() => ({}));
    for (const d of directories) d.photo = byPhone[normalizePhone(d.phone)] || '';
    
    if (!req.query.page && !req.query.limit) return res.json(directories);
    
    return res.json({ directory: directories, total, page: pageNum, totalPages: Math.ceil(total / limitNum) || 1 });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   POST /api/directory
// @desc    Create a directory contact
router.post('/', auth, canManageDirectory, async (req, res) => {
  const { name, role, phone, icon, order, phases } = req.body;

  try {
    const directory = new Directory({
      name,
      role,
      phone,
      icon: icon || 'call',
      order: order || 0,
      phases: phases || []
    });

    await directory.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('directory_updated', { action: 'create', data: directory });
    }

    res.json(directory);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   PUT /api/directory/:id
// @desc    Update a directory contact
router.put('/:id', auth, canManageDirectory, async (req, res) => {
  const { name, role, phone, icon, order, phases } = req.body;

  try {
    let directory = await Directory.findById(req.params.id);
    if (!directory) return res.status(404).json({ msg: 'Contact not found' });

    if (name) directory.name = name;
    if (role !== undefined) directory.role = role;
    if (phone) directory.phone = phone;
    if (icon) directory.icon = icon;
    if (order !== undefined) directory.order = order;
    if (phases !== undefined) directory.phases = phases;

    await directory.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('directory_updated', { action: 'update', data: directory });
    }

    res.json(directory);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   DELETE /api/directory/:id
// @desc    Delete a directory contact
router.delete('/:id', auth, canManageDirectory, async (req, res) => {
  try {
    let directory = await Directory.findById(req.params.id);
    if (!directory) return res.status(404).json({ msg: 'Contact not found' });

    await Directory.findByIdAndDelete(req.params.id);

    const io = req.app.get('io');
    if (io) {
      io.emit('directory_updated', { action: 'delete', id: req.params.id });
    }

    res.json({ msg: 'Contact removed' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;