const mongoose = require('mongoose');

const BannerSchema = new mongoose.Schema({
  url: {
    type: String,
    required: true,
  },
  public_id: {
    type: String,
    required: true,
  }
}, { timestamps: true });

// Universal: one set for every area, managed only by the platform Super Admin.
// Deliberately NOT area scoped.

module.exports = mongoose.model('Banner', BannerSchema);
