const mongoose = require('mongoose');

const subCategoryItemSchema = new mongoose.Schema({
  en: { type: String, required: true },
  hi: { type: String, default: '' },
  hinglish: { type: String, default: '' },
}, { _id: false });

const categorySchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    // unique per area, see compound index below
  },
  title_hi: {
    type: String,
    default: '',
  },
  title_hinglish: {
    type: String,
    default: '',
  },
  image: {
    type: String,
    required: false,
  },
  public_id: {
    type: String,
    required: false,
  },
  activeLanguage: {
    type: String,
    default: 'en',
  },
  subCategories: [{
    type: String,
  }],
  subCategoriesDetails: [subCategoryItemSchema],
  order: {
    type: Number,
    default: 0,
  },
  // When true, a photo is mandatory while raising a complaint in this category
  imageRequired: {
    type: Boolean,
    default: true,
  },
  // When false, the category shows as "Temporarily Unavailable" in the apps
  // and no new complaint can be raised in it
  isAvailable: {
    type: Boolean,
    default: true,
  }
}, { timestamps: true });

categorySchema.index({ order: 1 });

categorySchema.plugin(require('./plugins/areaScope'));
categorySchema.index({ area: 1, title: 1 }, { unique: true });

module.exports = mongoose.model('Category', categorySchema);
