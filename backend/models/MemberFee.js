const mongoose = require('mongoose');

// One fee payment of a committee member, recorded by the area admin.
// Payments are collected by the society itself (online or offline); this
// collection is only the record book the admin keeps in the admin panel.
const memberFeeSchema = new mongoose.Schema({
  member: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  amount: {
    type: Number,
    required: true,
    min: 0,
  },
  mode: {
    type: String,
    enum: ['Online', 'Offline'],
    required: true,
  },
  // e.g. UPI, GPay, Bank Transfer (online) or Cash, Cheque (offline)
  method: { type: String, default: '', trim: true },
  // UTR / UPI reference / cheque number / receipt number
  transaction_id: { type: String, default: '', trim: true },
  // What the fee is for, e.g. "Jan 2027 Maintenance"
  purpose: { type: String, default: '', trim: true },
  paid_on: { type: Date, required: true, default: Date.now },
  note: { type: String, default: '', trim: true },
  // Receipt / payment screenshot (image or PDF) stored on S3
  receipt_url: { type: String, default: '' },
  receipt_type: { type: String, enum: ['', 'image', 'pdf'], default: '' },
  recorded_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recorded_by_name: { type: String, default: '' },
}, { timestamps: true });

memberFeeSchema.index({ member: 1, paid_on: -1 });

memberFeeSchema.plugin(require('./plugins/areaScope'));

module.exports = mongoose.model('MemberFee', memberFeeSchema);
