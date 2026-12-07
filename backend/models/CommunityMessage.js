const mongoose = require('mongoose');

const communityMessageSchema = new mongoose.Schema({
  community_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Community', 
    required: true, 
    index: true 
  },
  section_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'CommunitySection', 
    required: true, 
    index: true 
  },
  sender: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  sender_name: { 
    type: String, 
    required: true 
  },
  sender_role: { 
    type: String, 
    required: true 
  }, // 'Admin', 'SubAdmin', 'Member', 'Resident'
  sender_designation: { 
    type: String, 
    default: '' 
  },
  // Empty for a photo, video or voice note sent without a caption
  text: { 
    type: String, 
    default: '', 
    trim: true 
  },
  // Photo, short video or voice note (same shape as chat attachments)
  attachments: [{
    url: { type: String, required: true },
    type: { type: String, enum: ['image', 'video', 'audio', 'file'], default: 'image' },
    name: { type: String },
    mime: { type: String },
    duration: { type: Number },
    width: { type: Number },
    height: { type: Number }
  }],
  reply_to: {
    message_id: { type: mongoose.Schema.Types.ObjectId, ref: 'CommunityMessage' },
    sender_name: { type: String },
    text: { type: String }
  },
  is_edited: { 
    type: Boolean, 
    default: false 
  },
  edited_at: { 
    type: Date 
  },
  is_deleted: { 
    type: Boolean, 
    default: false 
  },
  deleted_at: { 
    type: Date 
  },
  read_by: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }]
}, { timestamps: true });

communityMessageSchema.index({ section_id: 1, createdAt: 1 });

communityMessageSchema.plugin(require('./plugins/areaScope'));

module.exports = mongoose.model('CommunityMessage', communityMessageSchema);
