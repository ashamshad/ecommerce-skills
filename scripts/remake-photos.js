// Remakes product photos with Codex: sharp versions of low-resolution photos, and the fixes an
// item lists (light grey background, framing, removing icons, supplier text or other brands).
// An item's references are extra images, such as a store product to dress a model in.
// It runs Codex exactly as the Norvello Hub does: in the macOS sandbox, with a minimal
// environment and the owner's Codex login, one image per job, up to three at once.
// Nothing is sent to Shopify. Results are saved for a person to review.
//
//   node scripts/remake-photos.js stores/<store>/photo-replacements/<folder>
//
// The folder needs items.json. Photos already in after/ are skipped, so it can resume.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { remakePrompt as prompt } from '../lib/photo-replace/remake-prompt.js';

const CONCURRENCY = 3;
const TIMEOUT_MS = 6 * 60 * 1000;
const folder = path.resolve(process.argv[2] ?? '');
const items = JSON.parse(fs.readFileSync(path.join(folder, 'items.json'), 'utf8'));
const resultsFile = path.join(folder, 'results.json');
const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
const save = (n, value) => {
  results[n] = { ...value, at: new Date().toISOString() };
  fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
};
const home = os.homedir();
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

// The same sandbox as the Hub: Codex can't read private store files, SSH keys, Claude's files or .env files.
const PROFILE = `(version 1)
(allow default)
(deny file-read* file-write* (subpath (param "PRIVATE")))
(deny file-read* file-write* (subpath (param "SSH")))
(deny file-read* file-write* (subpath (param "CLAUDE")))
(deny file-read* (regex #"/\\.env($|\\.)"))`;

function run(cwd, text, images) {
  const env = Object.fromEntries(['HOME', 'USER', 'PATH', 'TMPDIR'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const params = [
    '-D', `PRIVATE=${real(path.join(home, '.norvello-hub'))}`,
    '-D', `SSH=${real(path.join(home, '.ssh'))}`,
    '-D', `CLAUDE=${real(path.join(home, '.claude'))}`,
  ];
  const args = [...params, '-p', PROFILE, 'codex', 'exec', '--ignore-user-config', '--skip-git-repo-check',
    '--sandbox', 'workspace-write', '-C', cwd, ...images.flatMap((image) => ['-i', image]), '--json', '-'];
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/sandbox-exec', args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Codex took longer than six minutes.')); }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk) => { if (output.length < 5_000_000) output += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve(output);
      const message = codexError(output);
      reject(/usage limit/i.test(message ?? '') ? new UsageLimitError(message) : new Error(message ? `Codex: ${message}` : `Codex stopped with code ${code}.`));
    });
    child.stdin.end(text);
  });
}

class UsageLimitError extends Error {}
let stopped = null;

/** The error Codex reported, from its JSON events. */
function codexError(events) {
  for (const line of events.split('\n').reverse()) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'turn.failed' && event.error?.message) return String(event.error.message).slice(0, 300);
      if (event.type === 'error' && event.message) return String(event.message).slice(0, 300);
    } catch { /* not JSON */ }
  }
  return null;
}

function sessionId(events) {
  for (const line of events.split('\n')) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'thread.started' && /^[0-9a-f-]{36}$/i.test(event.thread_id)) return event.thread_id;
    } catch { /* not JSON */ }
  }
  return null;
}

async function remake(item) {
  const name = String(item.n).padStart(2, '0');
  const out = path.join(folder, 'after', `${name}.png`);
  if (fs.existsSync(out)) return;
  const job = fs.mkdtempSync(path.join(os.tmpdir(), 'remake-photo-'));
  try {
    const source = path.join(folder, 'before', `${name}.jpg`);
    if (!fs.existsSync(source)) {
      const response = await fetch(item.url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`Couldn't download the photo (HTTP ${response.status}).`);
      fs.writeFileSync(source, Buffer.from(await response.arrayBuffer()));
    }
    const input = path.join(job, 'source.jpg');
    fs.copyFileSync(source, input);
    // References are copied into the job, so Codex only sees files made for this photo.
    const references = (item.references ?? []).map((ref, i) => {
      const file = path.join(job, `reference-${i + 1}${path.extname(ref.file)}`);
      fs.copyFileSync(path.join(folder, ref.file), file);
      return file;
    });
    const session = sessionId(await run(job, prompt(item), [input, ...references]));
    if (!session) throw new Error("Codex didn't return a session ID.");
    const generated = path.join(home, '.codex', 'generated_images', session);
    const files = (fs.existsSync(generated) ? fs.readdirSync(generated) : []).filter((f) => /\.png$/i.test(f));
    if (files.length !== 1) throw new Error(`Codex created ${files.length} images instead of one.`);
    fs.copyFileSync(path.join(generated, files[0]), out);
    save(item.n, { status: 'done', prompt: prompt(item) });
    console.log(`${name} done`);
  } catch (error) {
    // At Codex's usage limit every photo would fail, so the run stops and can be started again later.
    if (error instanceof UsageLimitError) {
      stopped = error.message;
      queue.length = 0;
      return;
    }
    save(item.n, { status: 'failed', error: error.message });
    console.log(`${name} failed: ${error.message}`);
  } finally {
    fs.rmSync(job, { recursive: true, force: true });
  }
}

const queue = [...items];
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) await remake(queue.shift());
}));
const done = items.filter((i) => fs.existsSync(path.join(folder, 'after', `${String(i.n).padStart(2, '0')}.png`))).length;
console.log(`Finished: ${done} of ${items.length} photos.`);
if (stopped) {
  console.log(`Stopped early: ${stopped}`);
  process.exitCode = 2;
}
