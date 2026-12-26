const mongoose = require('mongoose');

// Appointment a resident asked for at a partner hospital.
//   requested -> confirmed | declined | cancelled
//   confirmed -> completed (discount applied) | declined | cancelled
const partnerBookingSchema = new mongoose.Schema({
  booking_no: { type: String, required: true, unique: true }, // BK-1001
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // Copied when booking, so later profile edits don't change past bookings
  patient: {
    name: { type: String, required: true },
    age: { type: Number, default: null },
    gender: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    resident_code: { type: String, default: '' },
  },
  department: { type: String, required: true },
  slot: { type: Date, required: true },
  note: { type: String, default: '' },
  status: { type: String, enum: ['requested', 'confirmed', 'completed', 'declined', 'cancelled'], default: 'requested' },
  rescheduled: { type: Boolean, default: false },
  decline_reason: { type: String, default: '' },
  handled_by: { type: String, default: '' }, // partner staff name
  saved: { type: Number, default: null }, // set when completed
}, { timestamps: true });

partnerBookingSchema.index({ business: 1, status: 1, slot: 1 });
partnerBookingSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('PartnerBooking', partnerBookingSchema);
