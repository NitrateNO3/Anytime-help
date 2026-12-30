const mongoose = require('mongoose');

// A person who works at a partner hospital / shop. Linked by phone number (the
// number they prove with the login OTP), not by User: one person can be society
// staff, a resident and a member of several partners at the same time.
const partnerMemberSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  phone: { type: String, required: true, match: /^[6-9]\d{9}$/ }, // 10 digits, no +91
  name: { type: String, required: true, trim: true },
  title: { type: String, trim: true, default: '' }, // shown in the app, e.g. "Front desk", "Owner"
  // verify:   verify codes, apply discounts, see customers
  // bookings: verify + confirm / decline / reschedule bookings
  // admin:    bookings + manage the team
  access: { type: String, enum: ['verify', 'bookings', 'admin'], default: 'verify' },
  isOwner: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  expoPushToken: { type: String, default: '' },
  // Stops guessing of customer codes
  wrongCodes: { type: Number, default: 0 },
  codeLockedUntil: { type: Date, default: null },
  // Pending login phone change (verified via SMS OTP sent to the new number)
  pendingPhone: { type: String, default: '' },
  pendingOtp: { type: String, default: '' },
  pendingOtpExpires: { type: Date, default: null },
  pendingOtpAttempts: { type: Number, default: 0 },
}, { timestamps: true });

partnerMemberSchema.index({ business: 1, phone: 1 }, { unique: true });
partnerMemberSchema.index({ phone: 1, isActive: 1 });

module.exports = mongoose.model('PartnerMember', partnerMemberSchema);
