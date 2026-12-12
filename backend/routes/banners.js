const express = require('express');
const router = express.Router();
const multer = require('multer');
const { uploadToS3, deleteFromS3 } = require('../utils/s3Uploader');
const Banner = require('../models/Banner');
const { cache, clearCachePrefix } = require('../middleware/cache');
const bannerAdmin = require('../middleware/bannerAdmin');
const applyBannerOrder = require('../utils/applyBannerOrder');

// Who may change these banners
const canManage = bannerAdmin();

// Configure Multer (memory storage for upload to S3)
const storage = multer.memoryStorage();
const upload = multer({ storage });

// @route   GET api/banners
// @desc    Get all banners
// @access  Public
router.get('/', cache(300), async (req, res) => {
  try {
    if (req.query.type === 'staff') {
      const StaffBanner = require('../models/StaffBanner');
      const query = req.query.all === 'true' ? {} : { isActive: true };
      const banners = await StaffBanner.find(query).sort({ order: 1, createdAt: -1 });
      return res.json(banners);
    }
    const banners = await Banner.find().sort({ order: 1, createdAt: -1 });
    res.json(banners);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

router.get('/staff', cache(120), async (req, res) => {
  try {
    const StaffBanner = require('../models/StaffBanner');
    const query = req.query.all === 'true' ? {} : { isActive: true };
    const banners = await StaffBanner.find(query).sort({ order: 1, createdAt: -1 });
    res.json(banners);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   POST api/banners/upload
// @desc    Upload a new banner
// @access  Public (can add admin middleware later)
router.post('/upload', canManage, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ msg: 'No image file provided' });
    }

    const result = await uploadToS3(req.file.buffer, 'banners');

    // Save banner in database
    const newBanner = new Banner({
      url: result.secure_url,
      public_id: result.public_id,
    });

    const savedBanner = await newBanner.save();
    clearCachePrefix('/banners');
    res.json(savedBanner);
  } catch (err) {
    console.error(err);
    res.status(500).send('Server Error during image upload');
  }
});

// @route   PUT api/banners/reorder
// @desc    Save login banner slide order: body { ids: [first, second, ...] }
// @access  Super Admin
router.put('/reorder', canManage, async (req, res) => {
  try {
    const ok = await applyBannerOrder(Banner, req.body && req.body.ids);
    if (!ok) return res.status(400).json({ msg: 'Could not save this order. Please refresh and try again.' });
    clearCachePrefix('/banners');
    res.json({ msg: 'Order saved' });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server Error');
  }
});

// @route   DELETE api/banners/:id
// @desc    Delete a banner
// @access  Public (can add admin middleware later)
router.delete('/:id', canManage, async (req, res) => {
  try {
    const banner = await Banner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ msg: 'Banner not found' });
    }

    // Delete from S3
    await deleteFromS3(banner.public_id);

    // Delete from database
    await Banner.findByIdAndDelete(req.params.id);

    clearCachePrefix('/banners');
    res.json({ msg: 'Banner deleted successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;
