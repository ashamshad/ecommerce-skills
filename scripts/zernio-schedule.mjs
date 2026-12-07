// Schedule a week's social posts through Zernio from a schedule.json.
// Usage (from the ecommerce-skills root):
//   node --env-file=.env scripts/zernio-schedule.mjs <path/to/schedule.json> preview   # print request bodies, no network
//   node --env-file=.env scripts/zernio-schedule.mjs <path/to/schedule.json> dryrun    # upload media + TikTok dryRun, creates no posts
//   node --env-file=.env scripts/zernio-schedule.mjs <path/to/schedule.json> create    # upload media + create scheduled posts
// Media paths in schedule.json are relative to its folder. Uploaded URLs are cached in uploads.json next to it
// (Zernio uploads expire after 7 days). Posts are created with an Idempotency-Key derived from the post id,
// so re-running "create" will not duplicate posts within 24h; results are appended to results.json and posts
// already listed there are skipped. Platforms: tiktok, instagram, facebook (single video => Reel).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const API = 'https://zernio.com/api/v1';
const KEY = process.env.ZERNIO_KEY || process.env.ZERNIO_API_KEY;
const [schedPath, mode = 'preview'] = process.argv.slice(2);
if (!schedPath || !['preview', 'dryrun', 'create'].includes(mode)) {
  console.error('usage: zernio-schedule.mjs <schedule.json> preview|dryrun|create'); process.exit(2);
}
if (mode !== 'preview' && !KEY) { console.error('ZERNIO_KEY missing from env'); process.exit(2); }

const dir = path.dirname(path.resolve(schedPath));
const sched = JSON.parse(fs.readFileSync(schedPath, 'utf8'));
const cachePath = path.join(dir, 'uploads.json');
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

async function api(method, p, body, extraHeaders = {}) {
  const res = await fetch(API + p, {
    method, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

async function upload(rel) {
  const file = path.join(dir, rel);
  const stat = fs.statSync(file);
  const hash = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  const hit = cache[rel];
  if (hit && hit.sha1 === hash && Date.now() - hit.uploadedAt < 6 * 24 * 3600 * 1000) return hit.publicUrl;
  const contentType = TYPES[path.extname(file).toLowerCase()];
  const pre = await api('POST', '/media/presign', { filename: path.basename(file), contentType, size: stat.size });
  if (pre.status !== 200) throw new Error(`presign ${rel}: ${pre.status} ${JSON.stringify(pre.json)}`);
  const put = await fetch(pre.json.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: fs.readFileSync(file) });
  if (!put.ok) throw new Error(`upload ${rel}: ${put.status}`);
  cache[rel] = { publicUrl: pre.json.publicUrl, sha1: hash, uploadedAt: Date.now() };
  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
  console.log('  uploaded', rel);
  return pre.json.publicUrl;
}

function buildBody(post, urls) {
  const isIG = post.platform === 'instagram';
  const content = post.caption + (isIG ? (sched.defaults.instagramCaptionSuffix || '') : '');
  const entry = { platform: post.platform, accountId: sched.accounts[post.platform] };
  if (post.platform === 'tiktok') {
    const { musicName, ...tk } = post.tiktok || {}; // musicName is a local note only
    entry.platformSpecificData = { tiktokSettings: { ...sched.defaults.tiktok, ...tk } };
    if (post.media.every(m => /\.(jpe?g|png)$/i.test(m))) {
      const s = entry.platformSpecificData.tiktokSettings;
      s.mediaType = 'photo';
      delete s.allowDuet; delete s.allowStitch; delete s.videoMadeWithAi; // video-only settings
    }
  }
  if (isIG && post.instagram) entry.platformSpecificData = post.instagram;
  if (post.platform === 'facebook') {
    entry.platformSpecificData = { ...(post.facebook || {}) };
    // A single vertical video goes out as a Reel unless the post says otherwise; images stay a feed post.
    const singleVideo = post.media.length === 1 && /\.(mp4|mov)$/i.test(post.media[0]);
    if (singleVideo && !('contentType' in entry.platformSpecificData)) entry.platformSpecificData.contentType = 'reel';
    if (entry.platformSpecificData.contentType === null) delete entry.platformSpecificData.contentType;
  }
  return {
    content,
    mediaItems: urls.map((url, i) => ({ url, type: /\.(mp4|mov)$/i.test(post.media[i]) ? 'video' : 'image' })),
    platforms: [entry],
    scheduledFor: post.when,
    timezone: sched.timezone,
    metadata: { queueId: post.id, store: sched.store },
  };
}

// Posts already created (in results.json with a post id) are skipped, so new posts can be appended to a live week.
const resultsPath = path.join(dir, 'results.json');
const results = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf8')) : [];
const done = new Set(results.filter(r => r.postId).map(r => r.id));
for (const post of sched.posts) {
  if (done.has(post.id)) { console.log(`\n${post.id}  (already created, skipped)`); continue; }
  console.log(`\n${post.id}  [${post.platform}]  ${post.when} ${sched.timezone}`);
  if (mode === 'preview') {
    console.log(JSON.stringify(buildBody(post, post.media.map(m => `<upload:${m}>`)), null, 2));
    continue;
  }
  const urls = [];
  for (const m of post.media) urls.push(await upload(m));
  const body = buildBody(post, urls);
  if (mode === 'dryrun') {
    if (post.platform !== 'tiktok') { console.log(`  (no dry run available for ${post.platform}; media uploaded OK)`); continue; }
    const r = await api('POST', '/posts', { ...body, dryRun: true });
    console.log('  dryRun', r.status, JSON.stringify(r.json).slice(0, 400));
    continue;
  }
  const idem = crypto.createHash('sha256').update(`${sched.store}:${post.id}`).digest('hex');
  const r = await api('POST', '/posts', body, { 'Idempotency-Key': idem });
  console.log('  create', r.status, r.json?.post?._id || JSON.stringify(r.json).slice(0, 400));
  results.push({ id: post.id, status: r.status, postId: r.json?.post?._id, response: r.json });
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));
}
