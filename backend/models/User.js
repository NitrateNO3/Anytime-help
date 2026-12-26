const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: false },
  email: { type: String, required: false },
  password: { type: String, required: false },
  phone_number: { type: String, required: false },
  firebase_uid: { type: String, required: false },
  expoPushToken: { type: String, required: false },
  role: { type: String, enum: ['Resident', 'Staff', 'Admin', 'SubAdmin', 'Member', 'SuperAdmin'], default: 'Resident' },
  gender: { type: String, enum: ['Male', 'Female', 'Other'] },
  profile_pic: { type: String, required: false }, // S3 URL of the user's profile photo
  assigned_category: { type: String, required: false }, // Legacy support
  assigned_categories: { type: [String], default: [] }, // New array for multiple categories
  phase: { type: String, required: false }, // For phase/entity-based routing
  block: { type: String, required: false }, // Specific Block (A, B, C, D, etc.)
  assigned_locations: [{
    phase: { type: String, required: false },
    blocks: { type: [String], default: [] }
  }], // For multi-phase and multi-block staff assignments
  house_no: { type: String, required: false }, // House/Flat number
  property_type: { type: String, required: false }, // 'Owned' or 'Rented'
  address: { type: String, required: false }, // For Resident/Member
  relation: { type: String, required: false }, // e.g., 'Tenant', 'Family Member'
  designation: { type: String, required: false }, // For Member (e.g. 'President', 'Secretary')
  member_id: { type: String, required: false }, // For Members
  fee_reminded_at: { type: Date, required: false }, // Last fee reminder sent from the admin panel
  permissions: { type: [String], default: [] }, // For SubAdmin granular access
  family_members: [{
    relation: { type: String },
    name: { type: String },
    phone_number: { type: String }
  }],
  has_logged_in: { type: Boolean, default: false },
  last_login_at: { type: Date, required: false },
  // Staff with one number in several areas: when this area's account was last
  // opened, so the next login opens the same area
  last_selected_at: { type: Date, required: false },
  unread_notifications: { type: Number, default: 0 },
  // When the member last opened the Updates page (bell): complaint replies
  // after this time count as new
  updates_seen_at: { type: Date, required: false },
  terms_accepted_at: { type: Date, required: false }, // When the user accepted the registration terms
  terms_version: { type: String, required: false },
  // Permanent ID partner hospitals / shops see (AH-R-1001), given on first use
  resident_code: { type: String, required: false },
  // People this user blocked: their channel messages and stories are hidden.
  // select: false keeps the list out of every other user response
  blocked_users: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: undefined, select: false },
  // Extra numbers that can sign in to the admin panel for this account (OTP)
  login_phones: { type: [String], default: undefined }
}, { timestamps: true });

userSchema.index({ role: 1, phase: 1 });
userSchema.index({ firebase_uid: 1 });
userSchema.index({ assigned_categories: 1 });
userSchema.index({ 'assigned_locations.phase': 1 });

// Area scoping. SuperAdmin accounts have no area but stay visible everywhere so
// populated refs (created_by, replies, etc.) still resolve when a super admin acts
// inside an area.
userSchema.plugin(require('./plugins/areaScope'), {
  extraFilter: () => ({ role: 'SuperAdmin' }),
});
userSchema.index({ area: 1, role: 1 });

// The auth middleware presents a SuperAdmin to route handlers as role 'Admin' so
// every existing admin check passes. Never persist that in-memory role.
userSchema.pre('save', function () {
  if (this.$locals && this.$locals.isSuperAdmin) this.role = 'SuperAdmin';
  // SuperAdmins belong to no area
  if (this.role === 'SuperAdmin') this.area = undefined;
});

// One admin login number = one admin account. The admin portal signs a number
// in as the SuperAdmin when it is on both a SuperAdmin and an area Admin, so a
// shared number would hand an area admin every area. Refuse to save a
// SuperAdmin / Admin whose phone_number or login_phones is already on another
// SuperAdmin / Admin. Checked only when the number or role changes, so existing
// accounts keep working. Uses the raw collection so no area scoping applies.
const ADMIN_ROLES = ['SuperAdmin', 'Admin'];
const phoneForms = (p) => {
  const d = String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  return d.length === 10 ? [`+91${d}`, d] : [];
};
userSchema.pre('save', async function () {
  if (!ADMIN_ROLES.includes(this.role)) return;
  if (!this.isNew && !this.isModified('phone_number') && !this.isModified('login_phones') && !this.isModified('role')) return;
  const forms = [this.phone_number, ...(this.login_phones || [])].flatMap(phoneForms);
  if (!forms.length) return;
  const taken = await this.constructor.collection.findOne({
    _id: { $ne: this._id },
    role: { $in: ADMIN_ROLES },
    $or: [{ phone_number: { $in: forms } }, { login_phones: { $in: forms } }],
  }, { projection: { name: 1, role: 1 } });
  if (taken) {
    throw Object.assign(new Error(`This number is already used by ${taken.role === 'SuperAdmin' ? 'the Super Admin' : `admin "${taken.name || 'Admin'}"`}`), { status: 400 });
  }
});

const User = mongoose.model('User', userSchema);

// Attempt to drop the unique indexes on startup so MongoDB doesn't block duplicates
mongoose.connection.once('open', () => {
  User.collection.dropIndex('phone_number_1').catch(() => {});
  User.collection.dropIndex('email_1').catch(() => {});
});

module.exports = User;
