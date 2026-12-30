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
  // AnytimeHelp partner: bookings, storefront self-serve & resident check-in codes (utils/partner.js)
  partner: {
    enabled: { type: Boolean, default: false },
    type: { type: String, trim: true, default: 'shop' },
    partner_id: { type: String }, // AHP-1001, given when first enabled
    acceptingBookings: { type: Boolean, default: false },
    supportsCodeVerify: { type: Boolean, default: true },
    bookingMode: { type: String, enum: ['time_slot', 'time_window'], default: 'time_slot' },
    slotDurationMin: { type: Number, enum: [15, 30, 45, 60], default: 30 },
    workingHours: {
      open: { type: String, default: '09:00' }, // HH:MM (24h, IST)
      close: { type: String, default: '21:00' }, // HH:MM (24h, IST)
      closedDays: { type: [String], default: [] }, // e.g. ['Sun']
    },
    branch: { type: String, trim: true, default: '' }, // e.g. "Sector 51, Gurugram"
    hours: { type: String, trim: true, default: '' },
    departments: { type: [String], default: [] }, // legacy hospital support
    services: [{
      name: { type: String, required: true },
      amount: { type: Number, default: 0 }, // usual price, pre-filled as the bill
      duration_min: { type: Number, default: 30 }, // slot duration hint for residents
      pct: { type: Number, default: 0 }, // discount % (0 allowed for booking-only services)
      min_bill: { type: Number, default: 0 },
    }],
  },
}, { timestamps: true });

businessSchema.index({ area: 1, isUniversal: 1, isActive: 1 });
businessSchema.index({ category: 1 });

module.exports = mongoose.model('Business', businessSchema);
