/**
 * AWS S3 Upload Helper for Anytime-Help
 * Replaces Cloudinary with native AWS S3 object storage
 */
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const crypto = require('crypto');

const REGION = process.env.AWS_REGION || 'ap-southeast-2';
const BUCKET = process.env.AWS_S3_BUCKET || 'anytimehelp-media';

// S3 Client automatically uses EC2 IAM Role in production, or AWS_ACCESS_KEY_ID / env vars locally
const s3 = new S3Client({ region: REGION });

// sharp shrinks photos before upload. If it is not installed the original is
// uploaded unchanged, so uploads never break because of it.
let sharp = null;
try { sharp = require('sharp'); } catch (e) { console.warn('sharp not installed: images are uploaded without compression'); }

// Phones show at most ~1440px wide, so anything bigger only slows loading.
const MAX_IMAGE_SIDE = 1600;
const SHRINKABLE = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

/**
 * Resize (keeping the aspect ratio, never enlarging) and re-compress a photo.
 * Keeps the same format so the file extension stays right. Returns the
 * original buffer if the result is not smaller or anything goes wrong.
 */
async function shrinkImage(buffer, mime) {
  if (!sharp || !Buffer.isBuffer(buffer) || !SHRINKABLE.includes(String(mime).toLowerCase())) return buffer;
  try {
    // Trust the file itself, not the label: some routes send only a buffer and
    // the type then defaults to jpeg. GIFs and animated images are left alone.
    const meta = await sharp(buffer, { failOn: 'none' }).metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages || 1) > 1) return buffer;
    let img = sharp(buffer, { failOn: 'none' })
      .rotate() // apply the phone's EXIF rotation before EXIF is dropped
      .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true });
    const m = String(mime).toLowerCase();
    // Output keeps the type the upload is stored as (its extension / ContentType)
    if (m !== 'image/png' && m !== 'image/webp' && meta.hasAlpha) img = img.flatten({ background: '#FFFFFF' });
    if (m === 'image/png') img = img.png({ compressionLevel: 9, palette: true, quality: 85 });
    else if (m === 'image/webp') img = img.webp({ quality: 80 });
    else img = img.jpeg({ quality: 80, mozjpeg: true, progressive: true });
    const out = await img.toBuffer();
    return out.length < buffer.length ? out : buffer;
  } catch (err) {
    console.warn('Image compression skipped:', err.message);
    return buffer;
  }
}

/**
 * Determine MIME type and file extension from Data URI, buffer, or mimetype
 */
function resolveMimeAndExt(input, mimeHint) {
  if (mimeHint && mimeHint.includes('/')) {
    const ext = mimeHint.split('/')[1].replace('jpeg', 'jpg');
    return { mime: mimeHint, ext };
  }

  if (typeof input === 'string' && input.startsWith('data:')) {
    const match = input.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,/);
    if (match) {
      const mime = match[1];
      const ext = mime.split('/')[1].replace('jpeg', 'jpg');
      return { mime, ext };
    }
  }

  // Fallback default
  return { mime: 'image/jpeg', ext: 'jpg' };
}

/**
 * Upload a Buffer, DataURI, or Multer file to AWS S3
 * @param {Buffer|string|object} fileInput - Buffer, base64 dataURI, or req/file object
 * @param {string} folder - Target folder inside bucket (e.g., 'complaints', 'banners')
 * @param {object} [options] - Optional mimeType and file extension (ext) overrides
 * @returns {Promise<{ secure_url: string, url: string, public_id: string, key: string }>}
 */
async function uploadToS3(fileInput, folder = 'general', options = {}) {
  if (!fileInput) {
    throw new Error('No file input provided for S3 upload');
  }

  let buffer;
  let mimeHint = options.mimeType;

  // 1. Handle Multer file object (req.file)
  if (fileInput && fileInput.buffer && Buffer.isBuffer(fileInput.buffer)) {
    buffer = fileInput.buffer;
    mimeHint = fileInput.mimetype || mimeHint;
  }
  // 2. Handle Express req object with req.file
  else if (fileInput && fileInput.file && Buffer.isBuffer(fileInput.file.buffer)) {
    buffer = fileInput.file.buffer;
    mimeHint = fileInput.file.mimetype || mimeHint;
  }
  // 3. Handle Raw Buffer
  else if (Buffer.isBuffer(fileInput)) {
    buffer = fileInput;
  }
  // 4. Handle base64 Data URI string (e.g. data:image/jpeg;base64,...)
  else if (typeof fileInput === 'string' && fileInput.startsWith('data:')) {
    const { mime } = resolveMimeAndExt(fileInput);
    mimeHint = mime;
    const base64Data = fileInput.replace(/^data:[a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+;base64,/, '');
    buffer = Buffer.from(base64Data, 'base64');
  }
  // 5. Handle raw base64 string
  else if (typeof fileInput === 'string') {
    buffer = Buffer.from(fileInput, 'base64');
  } else {
    throw new Error('Unsupported file input type for S3 upload');
  }

  const resolved = resolveMimeAndExt(fileInput, mimeHint);
  const mime = resolved.mime;
  const ext = options.ext || resolved.ext;
  const rawFolder = folder.replace(/^\/+|\/+$/g, '').replace(/^anytime_help\/?/, '');
  const FOLDER_MAP = {
    'bottombanners': 'bottom-banners',
    'bottom_banners': 'bottom-banners',
    'staffbanners': 'staff-banners',
    'staff_banners': 'staff-banners',
    'complaints_resolved': 'complaints',
  };
  const cleanFolder = FOLDER_MAP[rawFolder] || rawFolder;
  const uniqueName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const key = cleanFolder ? `${cleanFolder}/${uniqueName}` : uniqueName;

  if (options.compress !== false) buffer = await shrinkImage(buffer, mime);

  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: buffer,
    ContentType: mime,
    // Every upload gets a new unique name, so phones may cache it for good
    CacheControl: 'public, max-age=31536000, immutable',
  });

  await s3.send(command);

  const publicUrl = `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`;

  return {
    secure_url: publicUrl,
    url: publicUrl,
    public_id: key,
    key: key,
    bucket: BUCKET,
  };
}

/**
 * Delete an object from AWS S3
 * @param {string} keyOrUrl - S3 Key (e.g. 'complaints/xyz.jpg') or full S3 URL
 */
async function deleteFromS3(keyOrUrl) {
  if (!keyOrUrl || typeof keyOrUrl !== 'string') return;

  // If full S3 URL was passed, strip prefix to extract the key
  const baseUrl = `https://${BUCKET}.s3.${REGION}.amazonaws.com/`;
  let key = keyOrUrl.startsWith(baseUrl) ? keyOrUrl.slice(baseUrl.length) : keyOrUrl;

  // If legacy Cloudinary URL or legacy public_id that doesn't exist in S3, ignore safely
  if (key.includes('cloudinary.com') || key.startsWith('res.cloudinary.com')) {
    return;
  }

  try {
    const command = new DeleteObjectCommand({
      Bucket: BUCKET,
      Key: key,
    });
    await s3.send(command);
  } catch (err) {
    console.warn(`S3 delete warning for key "${key}":`, err.message);
  }
}

module.exports = {
  uploadToS3,
  shrinkImage,
  deleteFromS3,
};
