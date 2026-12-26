const mongoose = require('mongoose');

const businessSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  category: { 
    type: String, 
    required: true, 
    trim: true,
    default: 'Services'
  },
  meta: { type: String, trim: true, default: '' }, // e.g. "Grocery · Open till 10 PM"
  offer: { type: String, trim: true, default: '' }, // e.g. "10% off on orders above ₹500"
  km: { type: String, trim: true, default: '' }, // e.g. "0.6 km" or "Block C Market"
  rating: { type: String, trim: true, default: '4.5' },
  image: { type: String, trim: true, default: '' },
  images: [{ type: String, trim: true }],
  phone: { type: String, trim: true, default: '' },
  whatsapp: { type: String, trim: true, default: '' },
  area: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Area', 
    default: null 
  },
  isUniversal: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
  // AnytimeHelp partner: verifies resident codes and gives discounts (utils/partner.js)
  partner: {
    enabled: { type: Boolean, default: false },
    type: { type: String, enum: ['hospital', 'shop'] },
    partner_id: { type: String }, // AHP-1001, given when first enabled
    branch: { type: String, trim: true, default: '' }, // e.g. "Sector 51, Gurugram"
    hours: { type: String, trim: true, default: '' },
    departments: { type: [String], default: [] }, // hospitals: what residents can book
    services: [{
      name: { type: String, required: true },
      amount: { type: Number, default: 0 }, // usual price, pre-filled as the bill
      pct: { type: Number, required: true }, // discount %
      min_bill: { type: Number, default: 0 },
    }],
  },
}, { timestamps: true });

businessSchema.index({ area: 1, isUniversal: 1, isActive: 1 });
businessSchema.index({ category: 1 });

module.exports = mongoose.model('Business', businessSchema);
