const mongoose = require('mongoose');

// Saves a new slide order for a banner collection: ids[0] shows first.
// Returns false when the list is not a clean list of banner ids.
module.exports = async function applyBannerOrder(Model, ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) return false;
  const list = ids.map(String);
  if (new Set(list).size !== list.length) return false;
  if (!list.every((id) => mongoose.isValidObjectId(id))) return false;

  await Model.bulkWrite(
    list.map((id, i) => ({
      updateOne: { filter: { _id: id }, update: { $set: { order: i + 1 } } },
    }))
  );
  return true;
};
