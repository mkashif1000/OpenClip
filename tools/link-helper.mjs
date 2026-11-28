#!/usr/bin/env node
/**
 * OpenClip link helper: lets the app import a video from a link (YouTube,
 * TikTok, Instagram…) using yt-dlp installed on this computer.
 *
 * The browser can't run programs, so this tiny server (no packages needed)
 * listens on http://127.0.0.1:5199 and runs yt-dlp for OpenClip pages only.
 * run.bat starts it for you. On its own:  node tools/link-helper.mjs
 *
 * Endpoints: GET /status · POST /download {url} · GET /job/:id ·
 *            GET /job/:id/file · POST /job/:id/cancel
 */
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { randomBytes } from 'node:crypto';

const PORT = Number(process.env.OPENCLIP_HELPER_PORT || 5199);
// yt-dlp: a full path in OPENCLIP_YTDLP, else found on this computer (see findYtDlp).
// OPENCLIP_YTDLP_PRE: a first argument, e.g. a script for node.
let YTDLP = process.env.OPENCLIP_YTDLP || 'yt-dlp';
const PRE = process.env.OPENCLIP_YTDLP_PRE ? [process.env.OPENCLIP_YTDLP_PRE] : [];

/**
 * Find yt-dlp even when it was installed after this helper started (a running
 * program keeps its old PATH): re-read PATH from the registry on Windows, then
 * look where winget, scoop, pip and the installer put it.
 */
function refreshPath() {
  if (process.platform !== 'win32') return;
  const read = (hive) => {
    try {
      const r = spawnSync('reg', ['query', hive, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      const m = (r.stdout || '').match(/Path\s+REG(?:_EXPAND)?_SZ\s+(.+)/i);
      return m ? m[1].trim().replace(/%([^%]+)%/g, (_, v) => process.env[v] ?? '') : '';
    } catch { return ''; }
  };
  const BS = String.fromCharCode(92);
  const fresh = [read(['HKCU', 'Environment'].join(BS)), read(['HKLM', 'SYSTEM', 'CurrentControlSet', 'Control', 'Session Manager', 'Environment'].join(BS))].filter(Boolean).join(';');
  if (fresh) process.env.PATH = `${fresh};${process.env.PATH ?? ''}`;
}
function findYtDlp() {
  if (process.env.OPENCLIP_YTDLP) return process.env.OPENCLIP_YTDLP;
  refreshPath();
  if (probe('yt-dlp', ['--version'])) return 'yt-dlp';
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push(join(local, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe'));
    try {
      const pk = join(local, 'Microsoft', 'WinGet', 'Packages');
      for (const d of readdirSync(pk)) if (/^yt-dlp/i.test(d)) candidates.push(join(pk, d, 'yt-dlp.exe'));
    } catch { /* no winget */ }
    candidates.push(join(home, 'scoop', 'shims', 'yt-dlp.exe'), join(home, 'Downloads', 'yt-dlp.exe'), join(home, 'yt-dlp.exe'));
    try {
      const py = join(local, 'Programs', 'Python');
      for (const d of readdirSync(py)) candidates.push(join(py, d, 'Scripts', 'yt-dlp.exe'));
    } catch { /* no python */ }
    try {
      const roam = join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Python');
      for (const d of readdirSync(roam)) candidates.push(join(roam, d, 'Scripts', 'yt-dlp.exe'));
    } catch { /* no user python */ }
  } else {
    candidates.push('/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp', join(home, '.local', 'bin', 'yt-dlp'));
  }
  for (const c of candidates) { try { if (statSync(c).isFile() && probe(c, ['--version'])) return c; } catch { /* not here */ } }
  return null;
}
const VERSION = 1;
// Pages allowed to use the helper: OpenClip running on this computer, and the hosted OpenClip site.
const EXTRA = (process.env.OPENCLIP_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const allowed = (origin) => {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.localhost')) return true;
    if (u.protocol === 'https:' && /openclip/i.test(u.hostname) && (u.hostname.endsWith('.vercel.app') || u.hostname.endsWith('.netlify.app'))) return true;
    return EXTRA.includes(u.origin);
  } catch { return false; }
};

function probe(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    return r.status === 0 ? (r.stdout || '').trim().split('\n')[0] : null;
  } catch { return null; }
}
/** ffmpeg (yt-dlp needs it to join video and sound): on PATH or where winget/scoop put it. */
let FFMPEG = null;
function findFfmpeg() {
  if (probe('ffmpeg', ['-version'])) return 'ffmpeg';
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push(join(local, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'), join(home, 'scoop', 'shims', 'ffmpeg.exe'), 'C:/ffmpeg/bin/ffmpeg.exe');
    try {
      const pk = join(local, 'Microsoft', 'WinGet', 'Packages');
      for (const d of readdirSync(pk)) {
        if (!/ffmpeg/i.test(d)) continue;
        try { for (const sub of readdirSync(join(pk, d))) candidates.push(join(pk, d, sub, 'bin', 'ffmpeg.exe')); } catch { /* not a folder */ }
      }
    } catch { /* no winget */ }
  } else {
    candidates.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg');
  }
  for (const c of candidates) { try { if (statSync(c).isFile() && probe(c, ['-version'])) return c; } catch { /* not here */ } }
  return null;
}
const tools = () => {
  const found = PRE.length ? YTDLP : findYtDlp();
  if (found) YTDLP = found;
  FFMPEG = findFfmpeg();
  return { ytdlp: found ? probe(YTDLP, [...PRE, '--version']) : null, ffmpeg: !!FFMPEG };
};
let cached = tools();

const jobs = new Map();
const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve) => {
  let data = '';
  req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
});

/** yt-dlp format for a height limit: H.264 + AAC when possible (plays and edits everywhere). */
function formatFor(height) {
  const h = Number(height) > 0 ? Math.round(Number(height)) : 1080;
  return cached.ffmpeg
    ? `bv*[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/bv*[height<=${h}]+ba/b[height<=${h}]/b`
    : `b[height<=${h}][ext=mp4]/b[ext=mp4]/b`;
}

function startJob(url, height) {
  const id = randomBytes(6).toString('hex');
  const dir = mkdtempSync(join(tmpdir(), 'openclip-link-'));
  const format = formatFor(height);
  const args = ['--no-playlist', '--newline', '-f', format, '-o', join(dir, '%(title).80B.%(ext)s'), '--restrict-filenames'];
  if (cached.ffmpeg) args.push('--merge-output-format', 'mp4');
  if (FFMPEG && FFMPEG !== 'ffmpeg') args.push('--ffmpeg-location', FFMPEG);
  args.push('--', url);
  const job = { id, dir, status: 'downloading', pct: 0, title: '', error: '', file: '', proc: null, log: [] };
  const proc = spawn(YTDLP, [...PRE, ...args], { windowsHide: true });
  job.proc = proc;
  const onLine = (line) => {
    job.log.push(line); if (job.log.length > 40) job.log.shift();
    const m = line.match(/\[download\]\s+([\d.]+)%/);
    // Video and sound come as two downloads when they're joined: count both halves.
    if (/Destination:/.test(line)) job.part = (job.part ?? 0) + 1;
    if (m) job.pct = Math.max(job.pct, cached.ffmpeg ? Math.min(99, ((job.part ?? 1) - 1) * 50 + Number(m[1]) / 2) : Number(m[1]));
    if (/\[Merger\]|\[VideoConvertor\]/.test(line)) job.status = 'merging';
  };
  let buf = '';
  const feed = (chunk) => { buf += chunk.toString(); const lines = buf.split(/\r?\n/); buf = lines.pop(); lines.forEach(onLine); };
  proc.stdout.on('data', feed); proc.stderr.on('data', feed);
  proc.on('error', (e) => { job.status = 'error'; job.error = String(e.message || e); });
  proc.on('close', (code) => {
    if (job.status === 'cancelled') return;
    const files = readdirSync(dir).filter((f) => !/\.(part|ytdl|temp)$/i.test(f) && !/\.f\d+\./.test(f));
    if (code === 0 && files.length) {
      job.file = join(dir, files[0]);
      job.title = files[0].replace(extname(files[0]), '').replace(/_/g, ' ');
      job.status = 'done'; job.pct = 100;
    } else {
      job.status = 'error';
      job.error = job.log.filter((l) => /ERROR/.test(l)).slice(-1)[0]?.replace(/^ERROR:\s*/, '') || `yt-dlp stopped (code ${code}).`;
    }
  });
  jobs.set(id, job);
  return job;
}

function cleanup(job) {
  try { rmSync(job.dir, { recursive: true, force: true }); } catch { /* in use */ }
  jobs.delete(job.id);
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !allowed(origin)) return send(res, 403, { error: 'Not an OpenClip page.' });
  const cors = origin ? {
    'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Expose-Headers': 'X-Title, Content-Length',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  } : {};
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const path = new URL(req.url, 'http://x').pathname;

  if (req.method === 'GET' && path === '/status') {
    if (!cached.ytdlp) cached = tools(); // installed since start?
    return send(res, 200, { ok: true, version: VERSION, ytdlp: cached.ytdlp, ffmpeg: cached.ffmpeg });
  }
  if (req.method === 'POST' && path === '/info') {
    if (!origin) return send(res, 403, { error: 'Not an OpenClip page.' });
    const { url } = await readBody(req);
    let u; try { u = new URL(String(url)); } catch { return send(res, 400, { error: 'That isn’t a link.' }); }
    if (!cached.ytdlp) { cached = tools(); if (!cached.ytdlp) return send(res, 412, { error: 'yt-dlp isn’t installed on this computer.' }); }
    const out = await new Promise((resolve) => {
      const p = spawn(YTDLP, [...PRE, '-J', '--no-playlist', '--', u.toString()], { windowsHide: true });
      let data = '', err = '';
      p.stdout.on('data', (c) => { data += c; });
      p.stderr.on('data', (c) => { err += c; });
      const t = setTimeout(() => p.kill(), 60000);
      p.on('close', (code) => { clearTimeout(t); resolve({ code, data, err }); });
      p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, data: '', err: String(e) }); });
    });
    if (out.code !== 0) return send(res, 422, { error: (out.err.split(String.fromCharCode(10)).filter((l) => /ERROR/.test(l)).pop() || 'yt-dlp couldn’t read this link.').replace(/^ERROR: */, '') });
    let j; try { j = JSON.parse(out.data); } catch { return send(res, 422, { error: 'yt-dlp gave an answer that couldn’t be read.' }); }
    const fmts = Array.isArray(j.formats) ? j.formats : [];
    const video = fmts.filter((f) => f.vcodec && f.vcodec !== 'none' && f.height);
    // Heights you can get: any video stream (joined with sound by ffmpeg), or only files that already have sound without it.
    const withSound = video.filter((f) => f.acodec && f.acodec !== 'none');
    const pool = cached.ffmpeg ? video : withSound;
    const heights = [...new Set(pool.map((f) => f.height))].filter((h) => h >= 144).sort((a, b) => b - a);
    const allHeights = [...new Set(video.map((f) => f.height))].sort((a, b) => b - a);
    return send(res, 200, {
      title: j.title || '', uploader: j.uploader || j.channel || '', duration: j.duration || 0,
      thumbnail: j.thumbnail || '', heights, maxHeight: allHeights[0] || 0, ffmpeg: cached.ffmpeg,
    });
  }
  if (req.method === 'POST' && path === '/download') {
    if (!origin) return send(res, 403, { error: 'Not an OpenClip page.' });
    const { url, height } = await readBody(req);
    let u; try { u = new URL(String(url)); } catch { return send(res, 400, { error: 'That isn’t a link.' }); }
    if (!/^https?:$/.test(u.protocol)) return send(res, 400, { error: 'Only http and https links.' });
    if (!cached.ytdlp) { cached = tools(); if (!cached.ytdlp) return send(res, 412, { error: 'yt-dlp isn’t installed on this computer.' }); }
    const job = startJob(u.toString(), height);
    return send(res, 200, { id: job.id });
  }
  const m = path.match(/^\/job\/([a-f0-9]+)(\/file|\/cancel)?$/);
  const job = m && jobs.get(m[1]);
  if (!job) return send(res, 404, { error: 'Unknown download.' });
  if (req.method === 'GET' && !m[2]) {
    return send(res, 200, { status: job.status, pct: job.pct, title: job.title, error: job.error });
  }
  if (req.method === 'POST' && m[2] === '/cancel') {
    job.status = 'cancelled'; try { job.proc?.kill(); } catch { /* gone */ }
    setTimeout(() => cleanup(job), 1500);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'GET' && m[2] === '/file' && job.status === 'done') {
    const size = statSync(job.file).size;
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': size, 'X-Title': encodeURIComponent(job.title) });
    const s = createReadStream(job.file);
    s.pipe(res);
    s.on('close', () => setTimeout(() => cleanup(job), 2000));
    return;
  }
  return send(res, 400, { error: 'Bad request.' });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`OpenClip link helper is already running on port ${PORT}.`); process.exit(0); }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`OpenClip link helper on http://127.0.0.1:${PORT}`);
  console.log(cached.ytdlp ? `yt-dlp ${cached.ytdlp}${cached.ffmpeg ? ' + ffmpeg' : ' (no ffmpeg: low quality only. Install it with:  winget install Gyan.FFmpeg)'}` : 'yt-dlp not found. Install it with:  winget install yt-dlp');
});
