const mongoose = require('mongoose');

// An update posted on an official's page (e.g. "Road resurfacing on SL-2 main road").
// Universal like Official itself: NOT area-scoped. Posted only by the Super Admin.
const officialPostSchema = new mongoose.Schema({
  official: { type: mongoose.Schema.Types.ObjectId, ref: 'Official', required: true, index: true },
  text: { type: String, default: '', trim: true, maxlength: 3000 },
  image_url: { type: String, default: '' },
  public_id: { type: String, default: '' },
  // Short video (up to 15 s) or voice note posted from the app; photos stay in image_url
  media: {
    url: { type: String },
    type: { type: String, enum: ['video', 'audio'] },
    mime: { type: String },
    duration: { type: Number },
    key: { type: String },
  },
  reactions: {
    like: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    love: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  created_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  // update = normal channel post; notice / event = announcement from the
  // Public Representative app (shown with a tag and a "Seen by" count)
  // poll = "Ask residents": the text is the question, residents pick one option
  kind: { type: String, enum: ['update', 'notice', 'event', 'poll'], default: 'update' },
  poll: {
    options: [{
      text: { type: String, trim: true, maxlength: 80 },
      votes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    }],
  },
  // Users who opened the official's page after this was posted
  seen_by: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });

officialPostSchema.index({ official: 1, createdAt: -1 });

module.exports = mongoose.model('OfficialPost', officialPostSchema);
