const mongoose = require('mongoose');

// A fee reminder the area admin sent to one member from the admin panel.
// Shown on the member's Reminders page in the app (the bell icon), and sent
// as a push notification when the member has the app.
const feeReminderSchema = new mongoose.Schema({
  member: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  title: { type: String, required: true, trim: true },
  message: { type: String, required: true, trim: true },
  // Set when the member opens the Reminders page
  read_at: { type: Date, default: null },
  sent_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sent_by_name: { type: String, default: '' },
}, { timestamps: true });

feeReminderSchema.index({ member: 1, createdAt: -1 });

feeReminderSchema.plugin(require('./plugins/areaScope'));

module.exports = mongoose.model('FeeReminder', feeReminderSchema);
