const mongoose = require('mongoose');

// 6-digit code a resident shows at a partner. Valid for a few minutes, for one
// partner, and for one discount.
const partnerCodeSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'PartnerBooking', default: null },
  code: { type: String, required: true },
  customer: { type: mongoose.Schema.Types.Mixed, required: true }, // details staff match in person
  status: { type: String, enum: ['active', 'used'], default: 'active' },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

// Two residents can never hold the same live code at one partner
partnerCodeSchema.index({ business: 1, code: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
partnerCodeSchema.index({ user: 1, business: 1 });
partnerCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

module.exports = mongoose.model('PartnerCode', partnerCodeSchema);
