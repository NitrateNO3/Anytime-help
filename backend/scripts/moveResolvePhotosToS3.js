// Moves resolution photos that were saved inside complaints as base64 to S3.
//
// The staff app sends after_image as JSON { uri, note, resolved_at, resolved_by }
// with uri = base64 photo. Until the route fix, that JSON was stored as-is, so
// every resolved complaint carried a full photo inside the document.
//
// Run on the EC2 server (the live DB is only reachable from there):
//   node scripts/moveResolvePhotosToS3.js           -> dry run, only counts
//   node scripts/moveResolvePhotosToS3.js --apply   -> uploads and updates
//
// Safe to run more than once: already-moved complaints no longer match.
require('dotenv').config();
const mongoose = require('mongoose');
const { uploadToS3 } = require('../utils/s3Uploader');

const APPLY = process.argv.includes('--apply');

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected. Mode: ${APPLY ? 'APPLY' : 'DRY RUN'}`);

  // Raw collection: no area scoping and no save hooks.
  const col = mongoose.connection.collection('complaints');
  const filter = {
    $or: [
      { after_image: { $regex: '^data:image' } },
      { after_image: { $regex: '"uri":"data:image' } },
    ],
  };

  const total = await col.countDocuments(filter);
  console.log(`Complaints with an inline resolution photo: ${total}`);
  if (!APPLY || total === 0) {
    await mongoose.disconnect();
    return;
  }

  let moved = 0;
  let failed = 0;
  // Fetch ids first so each large document is loaded one at a time.
  const ids = (await col.find(filter, { projection: { _id: 1 } }).toArray()).map((d) => d._id);

  for (const _id of ids) {
    try {
      const doc = await col.findOne({ _id }, { projection: { after_image: 1, complaint_id: 1 } });
      const value = doc && doc.after_image;
      if (typeof value !== 'string') continue;

      let next = null;
      if (value.startsWith('data:image')) {
        next = (await uploadToS3(value, 'complaints_resolved')).secure_url;
      } else {
        const data = JSON.parse(value);
        if (data && typeof data.uri === 'string' && data.uri.startsWith('data:image')) {
          data.uri = (await uploadToS3(data.uri, 'complaints_resolved')).secure_url;
          next = JSON.stringify(data);
        }
      }

      if (next) {
        await col.updateOne({ _id }, { $set: { after_image: next } });
        moved++;
        console.log(`Moved ${doc.complaint_id || _id} (${moved}/${ids.length})`);
      }
    } catch (err) {
      failed++;
      console.error(`Failed ${_id}:`, err.message);
    }
  }

  console.log(`Done. Moved: ${moved}, failed: ${failed}`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('Migration error:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
