const mongoose = require('mongoose');

// One discount given by a partner. Everything is copied in, so the record stays
// correct when the offer, the staff or the resident's profile changes later.
const partnerRecordSchema = new mongoose.Schema({
  record_no: { type: String, required: true, unique: true }, // RD-1001
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerBooking', default: null },
  booking_no: { type: String, default: '' },
  // Unique: one code can never produce two discounts
  code_id: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  code: { type: String, required: true },
  customer: {
    name: { type: String, required: true },
    resident_code: { type: String, default: '' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
  },
  service: { type: String, required: true },
  bill: { type: Number, required: true },
  pct: { type: Number, required: true },
  saved: { type: Number, required: true },
  payable: { type: Number, required: true },
  by: { type: String, required: true }, // partner staff name
  by_phone: { type: String, default: '' },
}, { timestamps: true });

partnerRecordSchema.index({ business: 1, createdAt: -1 });
partnerRecordSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('PartnerRecord', partnerRecordSchema);
