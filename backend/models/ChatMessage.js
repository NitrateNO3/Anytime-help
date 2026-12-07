const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema({
  group_id: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'ChatGroup', 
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
  }, // 'Member', 'Admin', 'SubAdmin'
  sender_designation: { 
    type: String, 
    default: '' 
  }, // e.g. President, Secretary
  
  // Message Content (empty for a photo / video / voice note sent without a caption)
  text: {
    type: String,
    default: '',
    trim: true
  },
  attachments: [{
    url: { type: String, required: true },
    type: { type: String, enum: ['image', 'video', 'audio', 'file'], default: 'image' },
    name: { type: String },
    mime: { type: String },
    duration: { type: Number }, // seconds, for video and voice notes
    width: { type: Number }, // pixels, for photos
    height: { type: Number }
  }],

  // WhatsApp-like reply / quote reference
  reply_to: {
    message_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatMessage' },
    sender_name: { type: String },
    text: { type: String }
  },

  // WhatsApp-like edit message tracking
  is_edited: { 
    type: Boolean, 
    default: false 
  },
  edited_at: { 
    type: Date 
  },
  edit_history: [{
    text: { type: String },
    edited_at: { type: Date, default: Date.now }
  }],

  // Soft delete ("This message was deleted")
  is_deleted: { 
    type: Boolean, 
    default: false 
  },
  deleted_at: { 
    type: Date 
  },

  // Reactions (one per person, like WhatsApp): like, love, haha, wow, sad, thanks
  reactions: [{
    _id: false,
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true }
  }],

  // Read receipts / tracking
  read_by: [{ 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User' 
  }]
}, { timestamps: true });

chatMessageSchema.index({ group_id: 1, createdAt: 1 });
// Paging by _id and catch-up sync by updatedAt
chatMessageSchema.index({ group_id: 1, _id: -1 });
chatMessageSchema.index({ group_id: 1, updatedAt: 1 });

chatMessageSchema.plugin(require('./plugins/areaScope'));

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
