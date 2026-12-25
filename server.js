const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const INTROS_DIR = path.join(PUBLIC_DIR, 'intros');
const SCHOOLS_MANIFEST_PATH = path.join(PUBLIC_DIR, 'schools.json');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const OUTPUTS_DIR = path.join(ROOT_DIR, 'outputs');

for (const dir of [PUBLIC_DIR, INTROS_DIR, UPLOADS_DIR, OUTPUTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.ts']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const uploads = new Map();
const jobs = new Map();
const probeCache = new Map();

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function parseFrameRate(rateStr) {
  if (!rateStr || rateStr === '0/0') return 30;
  const parts = String(rateStr).split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && num > 0) {
      return Number((num / den).toFixed(3));
    }
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

function ffprobeFile(filePath) {
  return new Promise((resolve, reject) => {
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (e) {
      return reject(e);
    }
    const cacheKey = `${filePath}:${stat.mtimeMs}:${stat.size}`;
    if (probeCache.has(cacheKey)) {
      return resolve(probeCache.get(cacheKey));
    }

    execFile(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          return reject(new Error(stderr || err.message || 'ffprobe failed'));
        }
        try {
          const data = JSON.parse(stdout);
          const streams = Array.isArray(data.streams) ? data.streams : [];
          const videoStream = streams.find((s) => s.codec_type === 'video');
          const audioStream = streams.find((s) => s.codec_type === 'audio');
          const format = data.format || {};

          if (!videoStream) {
            return reject(new Error('No video stream found in file'));
          }

          const duration = Number(format.duration || videoStream.duration || 0);
          const size = Number(format.size || stat.size || 0);
          const fpsRaw =
            videoStream.avg_frame_rate && videoStream.avg_frame_rate !== '0/0'
              ? videoStream.avg_frame_rate
              : videoStream.r_frame_rate;
          const fps = parseFrameRate(fpsRaw);

          const result = {
            duration,
            size,
            bitRate: Number(format.bit_rate || 0),
            formatName: format.format_name || '',
            video: {
              codec: videoStream.codec_name || 'unknown',
              profile: videoStream.profile || '',
              width: Number(videoStream.width || 0),
              height: Number(videoStream.height || 0),
              pixFmt: videoStream.pix_fmt || 'yuv420p',
              fps,
              fpsRaw: fpsRaw || `${fps}`,
              bitRate: Number(videoStream.bit_rate || format.bit_rate || 0),
              sar: videoStream.sample_aspect_ratio || '1:1',
            },
            audio: audioStream
              ? {
                  codec: audioStream.codec_name || 'unknown',
                  profile: audioStream.profile || '',
                  sampleRate: Number(audioStream.sample_rate || 48000),
                  channels: Number(audioStream.channels || 2),
                  channelLayout: audioStream.channel_layout || 'stereo',
                  bitRate: Number(audioStream.bit_rate || 192000),
                }
              : null,
          };

          probeCache.set(cacheKey, result);
          resolve(result);
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}

function parseSchoolFolderName(folderName) {
  const cleaned = folderName.replace(/^\d+[_\-\s]+/, '').trim();
  const dashIdx = cleaned.indexOf(' - ');
  if (dashIdx !== -1) {
    return {
      code: cleaned.slice(0, dashIdx).trim(),
      name: cleaned.slice(dashIdx + 3).trim(),
    };
  }
  const parenMatch = cleaned.match(/^([A-Za-z0-9]+)\s*\((.+)\)$/);
  if (parenMatch) {
    return {
      code: parenMatch[1].trim(),
      name: parenMatch[2].trim(),
    };
  }
  return {
    code: cleaned.split(/\s+/)[0] || folderName,
    name: cleaned || folderName,
  };
}

function encodeSchoolId(folderName) {
  return Buffer.from(folderName, 'utf8').toString('base64url');
}

function resolveSchoolFolder(schoolId) {
  let folderName;
  try {
    folderName = Buffer.from(String(schoolId), 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!folderName || folderName.includes('..') || path.isAbsolute(folderName)) {
    return null;
  }
  const folderPath = path.resolve(INTROS_DIR, folderName);
  if (!folderPath.startsWith(INTROS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
    return null;
  }
  return { folderName, folderPath };
}

function findLatestIntroVideo(folderPath) {
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  const candidates = entries
    .filter((ent) => ent.isFile() && VIDEO_EXTS.has(path.extname(ent.name).toLowerCase()))
    .map((ent) => {
      const fullPath = path.join(folderPath, ent.name);
      const stat = fs.statSync(fullPath);
      return { name: ent.name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return candidates[0] || null;
}

async function listSchools() {
  const entries = fs.readdirSync(INTROS_DIR, { withFileTypes: true })
    .filter((ent) => ent.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const schools = [];
  for (const ent of entries) {
    const folderName = ent.name;
    const folderPath = path.join(INTROS_DIR, folderName);
    const { code, name } = parseSchoolFolderName(folderName);
    const id = encodeSchoolId(folderName);
    const video = findLatestIntroVideo(folderPath);

    let info = null;
    if (video) {
      try {
        info = await ffprobeFile(video.fullPath);
      } catch {
        info = null;
      }
    }

    schools.push({
      id,
      code,
      name,
      folderName,
      relativeFolder: `public/intros/${folderName}`,
      hasVideo: Boolean(video && info),
      introFilename: video ? video.name : null,
      introPath: video ? video.fullPath : null,
      staticUrl: video && info ? `/intros/${encodeURIComponent(folderName)}/${encodeURIComponent(video.name)}` : null,
      previewUrl: video && info ? `/api/schools/${id}/video?t=${Math.round(video.mtimeMs)}` : null,
      info,
    });
  }

  try {
    const manifest = schools.map(({ introPath, previewUrl, staticUrl, ...rest }) => ({
      ...rest,
      previewUrl: staticUrl,
    }));
    fs.writeFileSync(SCHOOLS_MANIFEST_PATH, JSON.stringify({ schools: manifest }, null, 2));
  } catch {
    // ignore manifest write issues
  }

  return schools;
}

function serveFileWithRange(req, res, filePath, options = {}) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('File not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = options.contentType || MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': options.noCache ? 'no-store' : 'public, max-age=60',
    };

    if (options.downloadFilename) {
      const safeName = options.downloadFilename.replace(/["\\\r\n]/g, '_');
      headers['Content-Disposition'] = `attachment; filename="${safeName}"`;
    }

    const range = req.headers.range;
    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : stat.size - 1;

      if (start >= stat.size || end >= stat.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }

      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

function runFfmpegWithProgress(args, totalDurationSec, onProgress) {
  return new Promise((resolve, reject) => {
    const fullArgs = ['-y', '-progress', 'pipe:1', '-nostats', ...args];
    const proc = spawn('ffmpeg', fullArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

    let stderrText = '';
    let stdoutBuffer = '';

    proc.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number(line.split('=')[1]);
          if (Number.isFinite(us) && totalDurationSec > 0 && onProgress) {
            const pct = Math.min(99, Math.max(0, (us / 1e6 / totalDurationSec) * 100));
            onProgress(pct);
          }
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderrText += chunk.toString();
      if (stderrText.length > 16000) {
        stderrText = stderrText.slice(-16000);
      }
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderrText.slice(-1200)}`));
      }
    });
  });
}

function makeEven(n) {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function safeRemove(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // ignore cleanup errors
  }
}

function canAttemptStreamCopy(uploadedInfo) {
  const v = uploadedInfo.video;
  const a = uploadedInfo.audio;
  if (!v || v.codec !== 'h264') return false;
  if (v.pixFmt && !v.pixFmt.startsWith('yuv420p')) return false;
  if (!a) return false;
  if (a.codec !== 'aac') return false;
  if (![44100, 48000].includes(a.sampleRate)) return false;
  if (![1, 2].includes(a.channels)) return false;
  return true;
}

function mapH264Profile(profile) {
  const p = String(profile || '').toLowerCase();
  if (p.includes('baseline')) return 'baseline';
  if (p.includes('main')) return 'main';
  return 'high';
}

async function processMergeJob(job) {
  const introPath = job.introPath;
  const introInfo = await ffprobeFile(introPath);
  const uploadInfo = job.upload.info;
  const targetWidth = makeEven(uploadInfo.video.width);
  const targetHeight = makeEven(uploadInfo.video.height);
  const targetFps = uploadInfo.video.fps > 0 && uploadInfo.video.fps <= 120 ? uploadInfo.video.fps : 30;
  const targetFpsRaw = uploadInfo.video.fpsRaw && uploadInfo.video.fpsRaw !== '0/0' ? uploadInfo.video.fpsRaw : `${targetFps}`;
  const targetSampleRate = uploadInfo.audio && [44100, 48000].includes(uploadInfo.audio.sampleRate)
    ? uploadInfo.audio.sampleRate
    : 48000;
  const targetChannels = uploadInfo.audio && uploadInfo.audio.channels === 1 ? 1 : 2;
  const targetChannelLayout = targetChannels === 1 ? 'mono' : 'stereo';
  const expectedTotalDuration = introInfo.duration + uploadInfo.duration;

  const tempIntroTs = path.join(OUTPUTS_DIR, `${job.id}_intro.ts`);
  const tempMainTs = path.join(OUTPUTS_DIR, `${job.id}_main.ts`);

  try {
    const useStreamCopy = job.qualityMode === 'auto' && canAttemptStreamCopy(uploadInfo);

    if (useStreamCopy) {
      try {
        job.stage = `Matching ${job.schoolCode} intro specs to your video (preserving original quality)...`;
        job.progress = 5;

        const targetProfile = mapH264Profile(uploadInfo.video.profile);
        const introVf = [
          `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
          `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`,
          'setsar=1',
          `fps=${targetFpsRaw}`,
          'format=yuv420p',
        ].join(',');

        const introAudioRate = uploadInfo.audio.bitRate >= 96000 ? `${Math.min(320000, uploadInfo.audio.bitRate)}` : '256k';

        await runFfmpegWithProgress(
          [
            '-i', introPath,
            '-vf', introVf,
            '-c:v', 'libx264',
            '-profile:v', targetProfile,
            '-preset', 'medium',
            '-crf', '14',
            '-pix_fmt', 'yuv420p',
            '-af', `aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}`,
            '-c:a', 'aac',
            '-b:a', introAudioRate,
            '-ar', String(targetSampleRate),
            '-ac', String(targetChannels),
            '-f', 'mpegts',
            '-mpegts_copyts', '1',
            tempIntroTs,
          ],
          introInfo.duration,
          (pct) => {
            job.progress = Math.round(5 + pct * 0.4);
          }
        );

        job.stage = 'Packaging your uploaded video losslessly (zero re-encoding)...';
        job.progress = 48;

        await runFfmpegWithProgress(
          [
            '-i', job.upload.filePath,
            '-c:v', 'copy',
            '-c:a', 'copy',
            '-bsf:v', 'h264_mp4toannexb',
            '-f', 'mpegts',
            tempMainTs,
          ],
          uploadInfo.duration,
          (pct) => {
            job.progress = Math.round(48 + pct * 0.25);
          }
        );

        job.stage = `Joining ${job.schoolCode} intro + uploaded video...`;
        job.progress = 75;

        await runFfmpegWithProgress(
          [
            '-i', `concat:${tempIntroTs}|${tempMainTs}`,
            '-c', 'copy',
            '-bsf:a', 'aac_adtstoasc',
            '-movflags', '+faststart',
            job.outputPath,
          ],
          expectedTotalDuration,
          (pct) => {
            job.progress = Math.round(75 + pct * 0.22);
          }
        );

        const outInfo = await ffprobeFile(job.outputPath);
        const durationDiff = Math.abs(outInfo.duration - expectedTotalDuration);
        if (durationDiff > 2.5 || outInfo.video.width !== targetWidth || outInfo.video.height !== targetHeight) {
          throw new Error(`Stream-copy verification mismatch (duration diff ${durationDiff.toFixed(2)}s)`);
        }

        job.methodUsed = 'Lossless Stream Copy (Uploaded video untouched bit-for-bit)';
        job.outputInfo = outInfo;
        job.progress = 100;
        job.status = 'done';
        job.stage = 'Ready for download';
        return;
      } catch (copyErr) {
        console.warn('Stream-copy path fell back to high-quality filter_complex:', copyErr.message);
        safeRemove(tempIntroTs);
        safeRemove(tempMainTs);
        safeRemove(job.outputPath);
      }
    }

    job.stage = `Merging ${job.schoolCode} intro + uploaded video at original resolution & quality...`;
    job.progress = 10;

    const hasUploadAudio = Boolean(uploadInfo.audio);
    const audioBitrate = uploadInfo.audio && uploadInfo.audio.bitRate > 0
      ? `${Math.max(192, Math.min(320, Math.round(uploadInfo.audio.bitRate / 1000)))}k`
      : '256k';

    const v0Filter = [
      `[0:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
      `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1',
      `fps=${targetFpsRaw}`,
      'format=yuv420p[v0]',
    ].join(',');

    const v1Filter = [
      `[1:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
      `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1',
      `fps=${targetFpsRaw}`,
      'format=yuv420p[v1]',
    ].join(',');

    const a0Filter = `[0:a]aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}[a0]`;
    const a1Filter = hasUploadAudio
      ? `[1:a]aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}[a1]`
      : `anullsrc=channel_layout=${targetChannelLayout}:sample_rate=${targetSampleRate}:d=${uploadInfo.duration.toFixed(3)}[a1]`;

    const filterComplex = `${v0Filter};${v1Filter};${a0Filter};${a1Filter};[v0][a0][v1][a1]concat=n=2:v=1:a=1[outv][outa]`;

    await runFfmpegWithProgress(
      [
        '-i', introPath,
        '-i', job.upload.filePath,
        '-filter_complex', filterComplex,
        '-map', '[outv]',
        '-map', '[outa]',
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '14',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', audioBitrate,
        '-ar', String(targetSampleRate),
        '-ac', String(targetChannels),
        '-movflags', '+faststart',
        job.outputPath,
      ],
      expectedTotalDuration,
      (pct) => {
        job.progress = Math.round(10 + pct * 0.88);
      }
    );

    const outInfo = await ffprobeFile(job.outputPath);
    job.methodUsed = 'Visually Lossless Re-encode (CRF 14, Matched Original Resolution & FPS)';
    job.outputInfo = outInfo;
    job.progress = 100;
    job.status = 'done';
    job.stage = 'Ready for download';
  } catch (err) {
    job.status = 'error';
    job.error = err.message || 'Merge failed';
    job.stage = 'Failed';
    safeRemove(job.outputPath);
  } finally {
    safeRemove(tempIntroTs);
    safeRemove(tempMainTs);
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString();
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function streamRequestToFile(req, destPath) {
  return new Promise((resolve, reject) => {
    const writeStream = fs.createWriteStream(destPath);
    req.pipe(writeStream);
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
    req.on('error', (err) => {
      writeStream.destroy();
      reject(err);
    });
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  try {
    // 1. List all schools & intro status (scans intros/ folder live)
    if (req.method === 'GET' && pathname === '/api/schools') {
      const schools = await listSchools();
      const publicSchools = schools.map(({ introPath, ...rest }) => rest);
      return sendJson(res, 200, { schools: publicSchools });
    }

    // 2. Create a new school folder
    if (req.method === 'POST' && pathname === '/api/schools') {
      const body = await readJsonBody(req);
      const code = String(body.code || '').trim().replace(/[<>:"/\\|?*]/g, '');
      const name = String(body.name || '').trim().replace(/[<>:"/\\|?*]/g, '');
      if (!code || !name) {
        return sendJson(res, 400, { error: 'Both school code and school name are required.' });
      }
      const existing = await listSchools();
      const nextNum = String(existing.length + 1).padStart(2, '0');
      const folderName = `${nextNum}_${code} - ${name}`;
      const folderPath = path.join(INTROS_DIR, folderName);
      fs.mkdirSync(folderPath, { recursive: true });
      return sendJson(res, 201, {
        id: encodeSchoolId(folderName),
        code,
        name,
        folderName,
        relativeFolder: `public/intros/${folderName}`,
      });
    }

    // 3. Stream a specific school's intro video
    const schoolVideoMatch = pathname.match(/^\/api\/schools\/([^/]+)\/video$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && schoolVideoMatch) {
      const resolved = resolveSchoolFolder(schoolVideoMatch[1]);
      if (!resolved) return sendJson(res, 404, { error: 'School folder not found' });
      const video = findLatestIntroVideo(resolved.folderPath);
      if (!video) return sendJson(res, 404, { error: 'No intro video in this school folder yet' });
      return serveFileWithRange(req, res, video.fullPath, { noCache: true });
    }

    // 4. Upload / update a school's intro video into its folder
    const schoolIntroUploadMatch = pathname.match(/^\/api\/schools\/([^/]+)\/intro$/);
    if (req.method === 'POST' && schoolIntroUploadMatch) {
      const resolved = resolveSchoolFolder(schoolIntroUploadMatch[1]);
      if (!resolved) return sendJson(res, 404, { error: 'School folder not found' });

      const encodedName = req.headers['x-file-name'] || 'intro.mp4';
      let originalName = 'intro.mp4';
      try {
        originalName = path.basename(decodeURIComponent(String(encodedName)));
      } catch {
        originalName = path.basename(String(encodedName));
      }

      const ext = path.extname(originalName).toLowerCase() || '.mp4';
      if (!VIDEO_EXTS.has(ext)) {
        return sendJson(res, 400, { error: `Unsupported file extension "${ext}".` });
      }

      const safeBase = path.basename(originalName, ext).replace(/[^a-zA-Z0-9._-]/g, '_') || 'intro';
      const tempDest = path.join(resolved.folderPath, `.__uploading_${Date.now()}_${safeBase}${ext}`);
      await streamRequestToFile(req, tempDest);

      const stat = fs.statSync(tempDest);
      if (stat.size === 0) {
        safeRemove(tempDest);
        return sendJson(res, 400, { error: 'Uploaded intro file is empty' });
      }

      try {
        await ffprobeFile(tempDest);
      } catch (probeErr) {
        safeRemove(tempDest);
        return sendJson(res, 400, { error: `Invalid video file: ${probeErr.message}` });
      }

      const finalDest = path.join(resolved.folderPath, `${safeBase}${ext}`);
      fs.renameSync(tempDest, finalDest);
      const schools = await listSchools();
      const updated = schools.find((s) => s.folderName === resolved.folderName);
      if (updated) delete updated.introPath;
      return sendJson(res, 200, { school: updated });
    }

    // 5. Stream raw main video upload to disk
    if (req.method === 'POST' && pathname === '/api/upload') {
      const encodedName = req.headers['x-file-name'] || 'uploaded_video.mp4';
      let originalName = 'uploaded_video.mp4';
      try {
        originalName = path.basename(decodeURIComponent(String(encodedName)));
      } catch {
        originalName = path.basename(String(encodedName));
      }

      const ext = path.extname(originalName).toLowerCase() || '.mp4';
      if (!VIDEO_EXTS.has(ext)) {
        return sendJson(res, 400, { error: `Unsupported file extension "${ext}". Please upload a video file (.mp4, .mov, .mkv, .webm, .avi, .m4v).` });
      }

      const uploadId = crypto.randomUUID();
      const safeBase = path.basename(originalName, ext).replace(/[^a-zA-Z0-9._-]/g, '_') || 'video';
      const destPath = path.join(UPLOADS_DIR, `${uploadId}_${safeBase}${ext}`);

      await streamRequestToFile(req, destPath);

      const stat = fs.statSync(destPath);
      if (stat.size === 0) {
        safeRemove(destPath);
        return sendJson(res, 400, { error: 'Uploaded file is empty' });
      }

      let info;
      try {
        info = await ffprobeFile(destPath);
      } catch (probeErr) {
        safeRemove(destPath);
        return sendJson(res, 400, { error: `Could not read video file: ${probeErr.message}` });
      }

      const uploadRecord = {
        id: uploadId,
        originalName,
        safeBase,
        filePath: destPath,
        info,
        createdAt: Date.now(),
      };
      uploads.set(uploadId, uploadRecord);

      return sendJson(res, 200, {
        uploadId,
        filename: originalName,
        previewUrl: `/api/uploads/${uploadId}/preview`,
        info,
      });
    }

    // 6. Preview uploaded video
    const uploadPreviewMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/preview$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && uploadPreviewMatch) {
      const rec = uploads.get(uploadPreviewMatch[1]);
      if (!rec) return sendJson(res, 404, { error: 'Upload not found' });
      return serveFileWithRange(req, res, rec.filePath);
    }

    // 7. Start merge job for selected school + uploaded video
    if (req.method === 'POST' && pathname === '/api/merge') {
      const body = await readJsonBody(req);
      const upload = uploads.get(body.uploadId);
      if (!upload) {
        return sendJson(res, 404, { error: 'Uploaded video not found. Please upload again.' });
      }

      const resolvedSchool = resolveSchoolFolder(body.schoolId);
      if (!resolvedSchool) {
        return sendJson(res, 400, { error: 'Please select a valid school first.' });
      }

      const introVideo = findLatestIntroVideo(resolvedSchool.folderPath);
      if (!introVideo) {
        return sendJson(res, 400, {
          error: `No intro video found in folder "public/intros/${resolvedSchool.folderName}". Please add an intro video to that folder first.`,
        });
      }

      const { code } = parseSchoolFolderName(resolvedSchool.folderName);
      const safeCode = code.replace(/[^a-zA-Z0-9._-]/g, '_') || 'School';
      const qualityMode = body.qualityMode === 'reencode' ? 'reencode' : 'auto';
      const jobId = crypto.randomUUID();
      const outputFilename = `${safeCode}_${upload.safeBase}.mp4`;
      const outputPath = path.join(OUTPUTS_DIR, `${jobId}_${outputFilename}`);

      const job = {
        id: jobId,
        schoolCode: safeCode,
        introPath: introVideo.fullPath,
        upload,
        qualityMode,
        outputFilename,
        outputPath,
        status: 'processing',
        progress: 0,
        stage: 'Starting merge...',
        methodUsed: '',
        outputInfo: null,
        error: null,
        createdAt: Date.now(),
      };
      jobs.set(jobId, job);

      processMergeJob(job);

      return sendJson(res, 202, { jobId });
    }

    // 8. Poll merge job status
    const jobStatusMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (req.method === 'GET' && jobStatusMatch) {
      const job = jobs.get(jobStatusMatch[1]);
      if (!job) return sendJson(res, 404, { error: 'Job not found' });

      return sendJson(res, 200, {
        jobId: job.id,
        schoolCode: job.schoolCode,
        status: job.status,
        progress: job.progress,
        stage: job.stage,
        methodUsed: job.methodUsed,
        outputFilename: job.outputFilename,
        outputInfo: job.outputInfo,
        error: job.error,
        previewUrl: job.status === 'done' ? `/api/outputs/${job.id}/preview` : null,
        downloadUrl: job.status === 'done' ? `/api/outputs/${job.id}/download` : null,
      });
    }

    // 9. Preview or download merged output
    const outputMatch = pathname.match(/^\/api\/outputs\/([^/]+)\/(preview|download)$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && outputMatch) {
      const job = jobs.get(outputMatch[1]);
      if (!job || job.status !== 'done') {
        return sendJson(res, 404, { error: 'Merged video not ready or not found' });
      }
      const isDownload = outputMatch[2] === 'download';
      return serveFileWithRange(req, res, job.outputPath, {
        contentType: 'video/mp4',
        downloadFilename: isDownload ? job.outputFilename : null,
        noCache: true,
      });
    }

    // 10. Static frontend assets
    const requestedRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(PUBLIC_DIR, requestedRel);
    if (!resolvedPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
      return serveFileWithRange(req, res, resolvedPath, { noCache: true });
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Internal server error' });
    } else {
      res.end();
    }
  }
});

server.requestTimeout = 0;

function startServer(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < 3015) {
      startServer(port + 1);
    } else {
      console.error('Failed to start server:', err);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`School Intro Merger Studio running at http://localhost:${port}`);
  });
}

startServer(Number(process.env.PORT) || 3000);
