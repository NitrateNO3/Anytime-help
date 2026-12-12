/**
 * One-time: shrink the banner / announcement / ad pictures already in S3.
 *
 * New uploads are compressed by utils/s3Uploader.js. Older ones were stored at
 * full size (often ~2 MB), which made the app slow to show them. This rewrites
 * each picture IN PLACE (same key, same URL), so no database change is needed.
 *
 * Run on the EC2 server (it uses the server's S3 role):
 *   node scripts/compressExistingImages.js            -> dry run, only reports
 *   node scripts/compressExistingImages.js --apply    -> really rewrites files
 * Optional: --prefix=staff-banners/ to do only one folder.
 */
require('dotenv').config();
const { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { shrinkImage } = require('../utils/s3Uploader');

const REGION = process.env.AWS_REGION || 'ap-southeast-2';
const BUCKET = process.env.AWS_S3_BUCKET || 'anytimehelp-media';
const s3 = new S3Client({ region: REGION });

const APPLY = process.argv.includes('--apply');
const prefixArg = process.argv.find(a => a.startsWith('--prefix='));
const PREFIXES = prefixArg
  ? [prefixArg.slice('--prefix='.length)]
  : ['staff-banners/', 'bottom-banners/', 'banners/', 'announcements/', 'sponsored-ads/', 'partner-promos/'];

// Files smaller than this are already fine
const MIN_BYTES = 300 * 1024;

const toBuffer = async (body) => {
  const chunks = [];
  for await (const c of body) chunks.push(c);
  return Buffer.concat(chunks);
};

(async () => {
  let checked = 0, shrunk = 0, savedBytes = 0;
  for (const Prefix of PREFIXES) {
    let ContinuationToken;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix, ContinuationToken }));
      for (const obj of page.Contents || []) {
        if (!obj.Key || (obj.Size || 0) < MIN_BYTES) continue;
        checked++;
        try {
          const got = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: obj.Key }));
          const mime = got.ContentType || 'image/jpeg';
          const original = await toBuffer(got.Body);
          const out = await shrinkImage(original, mime);
          if (out === original || out.length >= original.length) continue;
          shrunk++;
          savedBytes += original.length - out.length;
          console.log(`${APPLY ? 'shrunk' : 'would shrink'} ${obj.Key}: ${(original.length / 1024).toFixed(0)} KB -> ${(out.length / 1024).toFixed(0)} KB`);
          if (APPLY) {
            await s3.send(new PutObjectCommand({
              Bucket: BUCKET,
              Key: obj.Key,
              Body: out,
              ContentType: mime,
              CacheControl: 'public, max-age=31536000, immutable',
            }));
          }
        } catch (err) {
          console.warn(`skipped ${obj.Key}: ${err.message}`);
        }
      }
      ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (ContinuationToken);
  }
  console.log(`\nChecked ${checked} large files, ${APPLY ? 'shrunk' : 'can shrink'} ${shrunk}, saving ${(savedBytes / 1024 / 1024).toFixed(1)} MB.`);
  if (!APPLY && shrunk) console.log('Dry run only. Run again with --apply to rewrite them.');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
