const mongoose = require('mongoose');

// A channel message or story that a user reported from the app. The area admin
// reviews these on the admin panel's Reports page.
const contentReportSchema = new mongoose.Schema({
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reporter_name: { type: String, default: '' },
  target_type: { type: String, enum: ['message', 'story'], required: true },
  target_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  // Channel of the message, needed to delete it from the Reports page
  section: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunitySection', default: null },
  reported_user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reported_name: { type: String, default: '' },
  // Copy of the content: stories expire and messages can be deleted before the review
  text: { type: String, default: '' },
  media_url: { type: String, default: '' },
  media_type: { type: String, default: '' },
  reason: { type: String, enum: ['spam', 'abusive', 'false_info', 'other'], required: true },
  status: { type: String, enum: ['open', 'removed', 'dismissed'], default: 'open' },
  reviewed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewed_at: { type: Date, default: null },
}, { timestamps: true });

// One report per user for the same content
contentReportSchema.index({ reporter: 1, target_type: 1, target_id: 1 }, { unique: true });
contentReportSchema.index({ area: 1, status: 1, createdAt: -1 });

contentReportSchema.plugin(require('./plugins/areaScope'));

module.exports = mongoose.model('ContentReport', contentReportSchema);
