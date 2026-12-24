const mongoose = require('mongoose');

// Public officials (e.g. Parshad / ward councillor) that residents can follow
// from the Community screen. Managed only by the platform Super Admin.
// Not area-scoped by the plugin: the Super Admin picks which areas see each
// official (all_areas, or a list in `areas`).
const officialSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  designation: { type: String, default: '', trim: true }, // e.g. 'Parshad', 'MLA'
  ward: { type: String, default: '', trim: true },        // e.g. '21'
  bio: { type: String, default: '', trim: true, maxlength: 300 }, // shown on top of the official's page
  phone: { type: String, default: '', trim: true },
  photo: { type: String, default: '' },
  // Background picture behind the profile in the Public Representative app
  cover_photo: { type: String, default: '' },
  verified: { type: Boolean, default: true },
  // Visibility: every area, or only the listed areas
  all_areas: { type: Boolean, default: true },
  areas: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Area' }],
  followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  order: { type: Number, default: 100 },
  is_active: { type: Boolean, default: true },
  // Public Representative app: the Super Admin allows this official to sign in
  // (phone + OTP on `phone`). Off by default; turning it off ends access at once.
  app_access: { type: Boolean, default: false },
  // Store review account (utils/repDemo.js): sample data only, hidden from residents
  is_demo: { type: Boolean, default: false },
  app_last_login_at: { type: Date, default: null },
  // Shown on the representative's profile (set by the Super Admin)
  organisation: { type: String, default: '', trim: true, maxlength: 80 }, // e.g. 'Municipal Corporation of Gurugram'
  rwas: [{ type: String, trim: true, maxlength: 60 }],                     // RWAs linked to this ward
  // Set by the representative in their app
  office_hours: { type: String, default: '', trim: true, maxlength: 60 },  // e.g. 'Mon-Sat, 10-1'
  pinned_post: { type: mongoose.Schema.Types.ObjectId, ref: 'OfficialPost', default: null },
  // Office team: people who can sign in to the Representative app for this official.
  //   assistant = can post and reply for the official; office = can view complaints only
  office_team: [{
    name: { type: String, required: true, trim: true, maxlength: 60 },
    phone: { type: String, required: true, trim: true },
    access: { type: String, enum: ['assistant', 'office'], default: 'office' },
    added_at: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

officialSchema.index({ order: 1, createdAt: 1 });
officialSchema.index({ followers: 1 });
officialSchema.index({ areas: 1 });
officialSchema.index({ 'office_team.phone': 1 });

module.exports = mongoose.model('Official', officialSchema);
