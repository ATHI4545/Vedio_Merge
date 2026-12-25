const schoolsGrid = document.getElementById('schoolsGrid');
const schoolSearch = document.getElementById('schoolSearch');
const refreshSchoolsBtn = document.getElementById('refreshSchoolsBtn');
const toggleAddSchoolBtn = document.getElementById('toggleAddSchoolBtn');
const addSchoolForm = document.getElementById('addSchoolForm');
const newSchoolCode = document.getElementById('newSchoolCode');
const newSchoolName = document.getElementById('newSchoolName');
const cancelAddSchoolBtn = document.getElementById('cancelAddSchoolBtn');

const seqIntroNode = document.getElementById('seqIntroNode');
const seqIntroName = document.getElementById('seqIntroName');
const seqUploadNode = document.getElementById('seqUploadNode');
const seqUploadName = document.getElementById('seqUploadName');
const seqOutputNode = document.getElementById('seqOutputNode');
const seqOutputName = document.getElementById('seqOutputName');

const introTitle = document.getElementById('introTitle');
const introFolderHint = document.getElementById('introFolderHint');
const introStatusChip = document.getElementById('introStatusChip');
const updateIntroBtn = document.getElementById('updateIntroBtn');
const introFileInput = document.getElementById('introFileInput');
const introDropzone = document.getElementById('introDropzone');
const introDropTitle = document.getElementById('introDropTitle');
const introDropHint = document.getElementById('introDropHint');
const introUploadProgressPanel = document.getElementById('introUploadProgressPanel');
const introUploadProgressLabel = document.getElementById('introUploadProgressLabel');
const introUploadProgressPct = document.getElementById('introUploadProgressPct');
const introUploadProgressBar = document.getElementById('introUploadProgressBar');
const introVideoFrame = document.getElementById('introVideoFrame');
const introVideo = document.getElementById('introVideo');
const introSpecs = document.getElementById('introSpecs');
const introError = document.getElementById('introError');

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const changeVideoBtn = document.getElementById('changeVideoBtn');
const uploadTitle = document.getElementById('uploadTitle');
const uploadProgressPanel = document.getElementById('uploadProgressPanel');
const uploadProgressLabel = document.getElementById('uploadProgressLabel');
const uploadProgressPct = document.getElementById('uploadProgressPct');
const uploadProgressBar = document.getElementById('uploadProgressBar');
const uploadVideoFrame = document.getElementById('uploadVideoFrame');
const uploadVideo = document.getElementById('uploadVideo');
const uploadSpecs = document.getElementById('uploadSpecs');
const uploadError = document.getElementById('uploadError');

const mergeBtn = document.getElementById('mergeBtn');
const mergeBtnText = document.getElementById('mergeBtnText');
const mergeHintText = document.getElementById('mergeHintText');
const mergeProgressPanel = document.getElementById('mergeProgressPanel');
const mergeStageLabel = document.getElementById('mergeStageLabel');
const mergeProgressPct = document.getElementById('mergeProgressPct');
const mergeProgressBar = document.getElementById('mergeProgressBar');
const mergeError = document.getElementById('mergeError');

const resultPanel = document.getElementById('resultPanel');
const outputFilenameHeading = document.getElementById('outputFilenameHeading');
const methodUsedText = document.getElementById('methodUsedText');
const downloadBtn = document.getElementById('downloadBtn');
const outputVideo = document.getElementById('outputVideo');
const outputSpecs = document.getElementById('outputSpecs');

let backendMode = 'server'; // 'server' (local Node) or 'browser' (Vercel static + ffmpeg.wasm)
let schoolsList = [];
let selectedSchoolId = null;

// Server mode state
let currentUploadId = null;
let pollTimer = null;

// Browser mode state
let uploadedFileObj = null;
let uploadedLocalInfo = null;
let uploadedObjectUrl = null;
let outputObjectUrl = null;
const customIntroOverrides = new Map(); // schoolId -> { file, previewUrl, info, introFilename }
let ffmpegInstance = null;
let ffmpegCoreLoaded = false;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.round(sec * 10) / 10;
  const mins = Math.floor(total / 60);
  const rem = (total % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

function renderSpecs(container, info, durationLabel = 'Duration') {
  if (!info || !info.video) return;
  const v = info.video;
  const a = info.audio;
  const audioText = a ? `${a.codec.toUpperCase()} ${Math.round(a.sampleRate / 1000)}kHz` : 'No Audio';
  container.innerHTML = `
    <div class="spec-item"><span>Resolution</span><strong>${v.width} × ${v.height}</strong></div>
    <div class="spec-item"><span>Frame Rate</span><strong>${v.fps || 'Auto'} fps</strong></div>
    <div class="spec-item"><span>${durationLabel}</span><strong>${formatDuration(info.duration)} (${info.duration.toFixed(1)}s)</strong></div>
    <div class="spec-item"><span>Codec / Size</span><strong>${String(v.codec || 'VIDEO').toUpperCase()} · ${audioText} · ${formatBytes(info.size)}</strong></div>
  `;
}

function showError(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}

function clearError(el) {
  el.textContent = '';
  el.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getEffectiveSchool(school) {
  if (!school) return null;
  const override = customIntroOverrides.get(school.id);
  if (!override) return school;
  return {
    ...school,
    hasVideo: true,
    introFilename: override.introFilename,
    previewUrl: override.previewUrl,
    info: override.info,
    customFile: override.file,
  };
}

function getSelectedSchool() {
  const base = schoolsList.find((s) => s.id === selectedSchoolId) || null;
  return getEffectiveSchool(base);
}

function updateMergeAvailability() {
  const school = getSelectedSchool();
  const hasSchoolVideo = Boolean(school && school.hasVideo);
  const hasUpload = backendMode === 'server' ? Boolean(currentUploadId) : Boolean(uploadedFileObj);

  mergeBtn.disabled = !(hasSchoolVideo && hasUpload);

  if (!school) {
    mergeBtnText.textContent = 'Select a School & Upload Video to Merge';
    mergeHintText.textContent = 'Step 1: Click a school above, then upload your video.';
  } else if (!school.hasVideo) {
    mergeBtnText.textContent = `Add Intro Video for ${school.code} First`;
    mergeHintText.textContent = `Put ${school.code}'s intro video in "${school.relativeFolder}" or upload it in Clip 1.`;
  } else if (!hasUpload) {
    mergeBtnText.textContent = `Merge ${school.code} Intro + Your Video`;
    mergeHintText.textContent = `${school.code} intro is ready. Upload your video in Clip 2 to merge.`;
  } else {
    mergeBtnText.textContent = `Merge ${school.code} Intro + Your Video (Full Video)`;
    mergeHintText.textContent = `Output will place ${school.code}'s intro in front of your video at your uploaded video's exact quality.`;
  }
}

function renderSchoolsGrid() {
  const query = schoolSearch.value.trim().toLowerCase();
  const filtered = schoolsList
    .map((s) => getEffectiveSchool(s))
    .filter((s) => {
      if (!query) return true;
      return (
        s.code.toLowerCase().includes(query) ||
        s.name.toLowerCase().includes(query) ||
        s.folderName.toLowerCase().includes(query)
      );
    });

  if (filtered.length === 0) {
    schoolsGrid.innerHTML = `<p class="muted">No matching schools found.</p>`;
    return;
  }

  schoolsGrid.innerHTML = '';
  for (const s of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `school-card${s.id === selectedSchoolId ? ' selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', s.id === selectedSchoolId ? 'true' : 'false');

    const badgeClass = s.hasVideo ? 'ready' : 'missing';
    const badgeLabel = s.hasVideo ? `Ready (${Number(s.info?.duration || 0).toFixed(1)}s)` : 'Needs Intro';
    const fileLine = s.hasVideo ? s.introFilename : `Folder: ${s.relativeFolder}`;

    btn.innerHTML = `
      <div class="school-card-top">
        <span class="school-code">${escapeHtml(s.code)}</span>
        <span class="school-badge ${badgeClass}">${escapeHtml(badgeLabel)}</span>
      </div>
      <div class="school-name">${escapeHtml(s.name)}</div>
      <div class="school-file" title="${escapeHtml(fileLine)}">${escapeHtml(fileLine)}</div>
    `;

    btn.addEventListener('click', () => selectSchool(s.id));
    schoolsGrid.appendChild(btn);
  }
}

function selectSchool(schoolId) {
  selectedSchoolId = schoolId;
  clearError(introError);
  clearError(mergeError);
  resultPanel.classList.add('hidden');
  renderSchoolsGrid();

  const school = getSelectedSchool();
  if (!school) return;

  introTitle.textContent = `${school.code} — ${school.name}`;
  introFolderHint.textContent = `Folder: ${school.relativeFolder}`;
  updateIntroBtn.classList.remove('hidden');

  if (school.hasVideo) {
    introStatusChip.textContent = 'Intro Loaded';
    introStatusChip.className = 'status-chip ready';
    introDropzone.classList.add('hidden');
    introVideoFrame.classList.remove('hidden');
    introSpecs.classList.remove('hidden');
    introVideo.src = school.previewUrl;
    renderSpecs(introSpecs, school.info);

    seqIntroNode.classList.add('done');
    seqIntroName.textContent = `${school.code}: ${school.introFilename}`;
  } else {
    introStatusChip.textContent = 'Missing Video';
    introStatusChip.className = 'status-chip pending';
    introVideoFrame.classList.add('hidden');
    introSpecs.classList.add('hidden');
    introVideo.removeAttribute('src');
    introDropzone.classList.remove('hidden');
    introDropTitle.textContent = `Add intro video for ${school.code}`;
    introDropHint.textContent = `Click or drop video here (or copy it into "${school.relativeFolder}")`;

    seqIntroNode.classList.remove('done');
    seqIntroName.textContent = `${school.code} (no intro video yet)`;
  }

  updateMergeAvailability();
}

async function loadSchools(preferredId = null) {
  clearError(introError);
  try {
    let data = null;
    try {
      const apiRes = await fetch('/api/schools');
      const contentType = apiRes.headers.get('content-type') || '';
      if (apiRes.ok && contentType.includes('application/json')) {
        data = await apiRes.json();
        backendMode = 'server';
      }
    } catch {
      // ignore and fall back to static schools.json
    }

    if (!data) {
      const staticRes = await fetch('/schools.json', { cache: 'no-store' });
      const staticType = staticRes.headers.get('content-type') || '';
      if (!staticRes.ok || !staticType.includes('application/json')) {
        throw new Error('Could not load school list (/api/schools or /schools.json).');
      }
      data = await staticRes.json();
      backendMode = 'browser';
    }

    toggleAddSchoolBtn.classList.toggle('hidden', backendMode !== 'server');
    refreshSchoolsBtn.classList.toggle('hidden', backendMode !== 'server');

    schoolsList = data.schools || [];

    let nextId = preferredId || selectedSchoolId;
    if (!nextId || !schoolsList.some((s) => s.id === nextId)) {
      const readyFirst = schoolsList.find((s) => s.hasVideo) || schoolsList[0];
      nextId = readyFirst ? readyFirst.id : null;
    }

    if (nextId) {
      selectSchool(nextId);
    } else {
      renderSchoolsGrid();
      updateMergeAvailability();
    }
  } catch (err) {
    showError(introError, err.message);
  }
}

function readBrowserVideoMetadata(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const tempVid = document.createElement('video');
    tempVid.preload = 'metadata';
    tempVid.onloadedmetadata = () => {
      const width = tempVid.videoWidth || 1920;
      const height = tempVid.videoHeight || 1080;
      const duration = Number.isFinite(tempVid.duration) ? tempVid.duration : 0;
      URL.revokeObjectURL(url);
      resolve({
        duration,
        size: file.size,
        video: {
          codec: file.name.toLowerCase().endsWith('.webm') ? 'vp9' : 'h264',
          width,
          height,
          fps: 30,
        },
        audio: {
          codec: 'aac',
          sampleRate: 48000,
          channels: 2,
        },
      });
    };
    tempVid.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Browser could not read video metadata. Please select a valid MP4/MOV/WebM video.'));
    };
    tempVid.src = url;
  });
}

async function uploadSchoolIntro(file) {
  const school = getSelectedSchool();
  if (!school || !file) return;

  clearError(introError);

  if (backendMode === 'browser') {
    try {
      const info = await readBrowserVideoMetadata(file);
      const prev = customIntroOverrides.get(school.id);
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      const previewUrl = URL.createObjectURL(file);
      customIntroOverrides.set(school.id, {
        file,
        previewUrl,
        info,
        introFilename: file.name,
      });
      selectSchool(school.id);
    } catch (err) {
      showError(introError, err.message);
    }
    return;
  }

  introDropzone.classList.add('hidden');
  introVideoFrame.classList.add('hidden');
  introSpecs.classList.add('hidden');
  introUploadProgressPanel.classList.remove('hidden');
  introUploadProgressBar.style.width = '0%';
  introUploadProgressPct.textContent = '0%';
  introUploadProgressLabel.textContent = `Saving ${file.name} to ${school.code} folder...`;

  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/schools/${school.id}/intro`, true);
  xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      introUploadProgressBar.style.width = `${pct}%`;
      introUploadProgressPct.textContent = `${pct}%`;
    }
  };

  xhr.onload = async () => {
    introUploadProgressPanel.classList.add('hidden');
    let data = {};
    try {
      data = JSON.parse(xhr.responseText || '{}');
    } catch {
      data = { error: 'Invalid server response' };
    }
    if (xhr.status < 200 || xhr.status >= 300) {
      showError(introError, data.error || 'Failed to save school intro');
      selectSchool(school.id);
      return;
    }
    await loadSchools(school.id);
  };

  xhr.onerror = () => {
    introUploadProgressPanel.classList.add('hidden');
    showError(introError, 'Network error while uploading school intro');
    selectSchool(school.id);
  };

  xhr.send(file);
}

updateIntroBtn.addEventListener('click', () => introFileInput.click());
introDropzone.addEventListener('click', () => introFileInput.click());
introDropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    introFileInput.click();
  }
});
introFileInput.addEventListener('change', () => {
  if (introFileInput.files?.[0]) {
    uploadSchoolIntro(introFileInput.files[0]);
    introFileInput.value = '';
  }
});
introDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  introDropzone.classList.add('dragover');
});
introDropzone.addEventListener('dragleave', () => introDropzone.classList.remove('dragover'));
introDropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  introDropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file) uploadSchoolIntro(file);
});

toggleAddSchoolBtn.addEventListener('click', () => {
  addSchoolForm.classList.toggle('hidden');
  if (!addSchoolForm.classList.contains('hidden')) newSchoolCode.focus();
});
cancelAddSchoolBtn.addEventListener('click', () => {
  addSchoolForm.classList.add('hidden');
  addSchoolForm.reset();
});
addSchoolForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = newSchoolCode.value.trim();
  const name = newSchoolName.value.trim();
  if (!code || !name) return;
  try {
    const res = await fetch('/api/schools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not create school folder');
    addSchoolForm.reset();
    addSchoolForm.classList.add('hidden');
    await loadSchools(data.id);
  } catch (err) {
    showError(introError, err.message);
  }
});

schoolSearch.addEventListener('input', renderSchoolsGrid);
refreshSchoolsBtn.addEventListener('click', () => loadSchools(selectedSchoolId));

function resetUploadUI() {
  currentUploadId = null;
  uploadedFileObj = null;
  uploadedLocalInfo = null;
  if (uploadedObjectUrl) {
    URL.revokeObjectURL(uploadedObjectUrl);
    uploadedObjectUrl = null;
  }

  uploadTitle.textContent = 'Upload Your Video';
  seqUploadName.textContent = 'Waiting for upload...';
  seqUploadNode.classList.remove('active', 'done');
  seqOutputNode.classList.remove('active', 'done');
  seqOutputName.textContent = 'Same Quality MP4';

  dropzone.classList.remove('hidden');
  changeVideoBtn.classList.add('hidden');
  uploadProgressPanel.classList.add('hidden');
  uploadVideoFrame.classList.add('hidden');
  uploadSpecs.classList.add('hidden');
  uploadVideo.removeAttribute('src');
  resultPanel.classList.add('hidden');
  mergeProgressPanel.classList.add('hidden');
  clearError(uploadError);
  clearError(mergeError);
  updateMergeAvailability();
}

async function uploadFile(file) {
  if (!file) return;

  clearError(uploadError);
  clearError(mergeError);
  resultPanel.classList.add('hidden');
  mergeProgressPanel.classList.add('hidden');
  dropzone.classList.add('hidden');
  uploadVideoFrame.classList.add('hidden');
  uploadSpecs.classList.add('hidden');

  if (backendMode === 'browser') {
    try {
      const info = await readBrowserVideoMetadata(file);
      if (uploadedObjectUrl) URL.revokeObjectURL(uploadedObjectUrl);
      uploadedObjectUrl = URL.createObjectURL(file);
      uploadedFileObj = file;
      uploadedLocalInfo = info;

      uploadTitle.textContent = file.name;
      seqUploadName.textContent = `${file.name} (${info.video.width}×${info.video.height})`;
      seqUploadNode.classList.add('done');

      uploadVideo.src = uploadedObjectUrl;
      uploadVideoFrame.classList.remove('hidden');
      uploadSpecs.classList.remove('hidden');
      changeVideoBtn.classList.remove('hidden');
      renderSpecs(uploadSpecs, info);
      updateMergeAvailability();
    } catch (err) {
      dropzone.classList.remove('hidden');
      showError(uploadError, err.message);
    }
    return;
  }

  uploadProgressPanel.classList.remove('hidden');
  uploadProgressBar.style.width = '0%';
  uploadProgressPct.textContent = '0%';
  uploadProgressLabel.textContent = `Uploading ${file.name} (${formatBytes(file.size)})...`;

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/upload', true);
  xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');

  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const pct = Math.round((e.loaded / e.total) * 100);
      uploadProgressBar.style.width = `${pct}%`;
      uploadProgressPct.textContent = `${pct}%`;
      if (pct === 100) {
        uploadProgressLabel.textContent = 'Analyzing video quality & streams...';
      }
    }
  };

  xhr.onload = () => {
    uploadProgressPanel.classList.add('hidden');
    let data = {};
    try {
      data = JSON.parse(xhr.responseText || '{}');
    } catch {
      data = { error: 'Invalid response from server' };
    }

    if (xhr.status < 200 || xhr.status >= 300) {
      dropzone.classList.remove('hidden');
      showError(uploadError, data.error || 'Upload failed');
      return;
    }

    currentUploadId = data.uploadId;
    uploadTitle.textContent = data.filename;
    seqUploadName.textContent = `${data.filename} (${data.info.video.width}×${data.info.video.height})`;
    seqUploadNode.classList.add('done');

    uploadVideo.src = data.previewUrl;
    uploadVideoFrame.classList.remove('hidden');
    uploadSpecs.classList.remove('hidden');
    changeVideoBtn.classList.remove('hidden');
    renderSpecs(uploadSpecs, data.info);

    updateMergeAvailability();
  };

  xhr.onerror = () => {
    uploadProgressPanel.classList.add('hidden');
    dropzone.classList.remove('hidden');
    showError(uploadError, 'Network error while uploading video');
  };

  xhr.send(file);
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', () => {
  if (fileInput.files?.[0]) {
    uploadFile(fileInput.files[0]);
    fileInput.value = '';
  }
});
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file) uploadFile(file);
});
changeVideoBtn.addEventListener('click', () => {
  resetUploadUI();
  fileInput.click();
});

// --- Browser FFmpeg Engine (used on Vercel / static hosting) ---
async function fetchAsBlobUrl(url, mimeType) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  const buf = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([buf], { type: mimeType }));
}

async function ensureBrowserFfmpeg(onStatus) {
  if (!window.FFmpegWASM?.FFmpeg) {
    throw new Error('In-browser video engine failed to load (/vendor/ffmpeg/ffmpeg.js).');
  }
  if (!ffmpegInstance) {
    ffmpegInstance = new window.FFmpegWASM.FFmpeg();
  }
  if (!ffmpegCoreLoaded) {
    onStatus('Loading FFmpeg engine in browser (first run ~32 MB)...', 5);
    const base = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd';
    const [coreURL, wasmURL] = await Promise.all([
      fetchAsBlobUrl(`${base}/ffmpeg-core.js`, 'text/javascript'),
      fetchAsBlobUrl(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
    ]);
    await ffmpegInstance.load({ coreURL, wasmURL });
    ffmpegCoreLoaded = true;
  }
  return ffmpegInstance;
}

function makeEven(n) {
  const rounded = Math.max(2, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function parseFfmpegStreamInfo(logs, fallbackInfo) {
  const text = logs.join('\n');
  const vMatch = text.match(/Stream #0:\d+.*Video:\s*([a-zA-Z0-9_]+)[^\n]*/);
  const aMatch = text.match(/Stream #0:\d+.*Audio:\s*([a-zA-Z0-9_]+)[^\n]*/);

  let width = fallbackInfo.video.width;
  let height = fallbackInfo.video.height;
  let fps = fallbackInfo.video.fps || 30;
  let videoCodec = fallbackInfo.video.codec || 'h264';
  let pixFmt = 'yuv420p';

  if (vMatch) {
    videoCodec = vMatch[1].toLowerCase();
    const dimMatch = vMatch[0].match(/,\s*(\d{2,5})x(\d{2,5})/);
    if (dimMatch) {
      width = Number(dimMatch[1]);
      height = Number(dimMatch[2]);
    }
    const fpsMatch = vMatch[0].match(/,\s*(\d+(?:\.\d+)?)\s*fps/);
    if (fpsMatch) {
      fps = Number(fpsMatch[1]);
    }
    const pixMatch = vMatch[0].match(/,\s*(yuv[a-z0-9]+)/i);
    if (pixMatch) {
      pixFmt = pixMatch[1].toLowerCase();
    }
  }

  let audio = null;
  if (aMatch) {
    const rateMatch = aMatch[0].match(/(\d+)\s*Hz/i);
    const channels = /mono/i.test(aMatch[0]) ? 1 : 2;
    audio = {
      codec: aMatch[1].toLowerCase(),
      sampleRate: rateMatch ? Number(rateMatch[1]) : 48000,
      channels,
    };
  }

  return {
    duration: fallbackInfo.duration,
    size: fallbackInfo.size,
    video: { codec: videoCodec, width, height, fps, pixFmt },
    audio,
  };
}

async function runBrowserMerge(school, file, qualityMode) {
  const setProgress = (label, pct) => {
    mergeStageLabel.textContent = label;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    mergeProgressPct.textContent = `${clamped}%`;
    mergeProgressBar.style.width = `${clamped}%`;
  };

  const ffmpeg = await ensureBrowserFfmpeg(setProgress);

  const logs = [];
  let progressHandler = null;
  const logHandler = ({ message }) => {
    if (message) logs.push(message);
  };
  ffmpeg.on('log', logHandler);

  try {
    setProgress(`Loading ${school.code} intro video...`, 12);
    const introBytes = school.customFile
      ? new Uint8Array(await school.customFile.arrayBuffer())
      : new Uint8Array(await (await fetch(school.previewUrl)).arrayBuffer());

    setProgress('Reading your uploaded video...', 18);
    const uploadBytes = new Uint8Array(await file.arrayBuffer());
    const extMatch = file.name.match(/\.[^.]+$/);
    const uploadExt = extMatch ? extMatch[0].toLowerCase() : '.mp4';
    const inputName = `input_upload${uploadExt}`;

    await ffmpeg.writeFile('intro.mp4', introBytes);
    await ffmpeg.writeFile(inputName, uploadBytes);

    // Probe uploaded file via ffmpeg -i log output
    logs.length = 0;
    await ffmpeg.exec(['-i', inputName]);
    const probedUpload = parseFfmpegStreamInfo(logs, uploadedLocalInfo);

    const targetWidth = makeEven(probedUpload.video.width);
    const targetHeight = makeEven(probedUpload.video.height);
    const targetFps = probedUpload.video.fps > 0 && probedUpload.video.fps <= 120 ? probedUpload.video.fps : 30;
    const targetSampleRate = probedUpload.audio && [44100, 48000].includes(probedUpload.audio.sampleRate)
      ? probedUpload.audio.sampleRate
      : 48000;
    const targetChannels = probedUpload.audio && probedUpload.audio.channels === 1 ? 1 : 2;
    const targetChannelLayout = targetChannels === 1 ? 'mono' : 'stereo';

    const canStreamCopy =
      qualityMode === 'auto' &&
      probedUpload.video.codec === 'h264' &&
      probedUpload.video.pixFmt.startsWith('yuv420p') &&
      probedUpload.audio &&
      probedUpload.audio.codec === 'aac' &&
      [44100, 48000].includes(probedUpload.audio.sampleRate) &&
      [1, 2].includes(probedUpload.audio.channels);

    let methodUsed = '';
    let mergedOk = false;

    if (canStreamCopy) {
      try {
        setProgress(`Adapting ${school.code} intro to ${targetWidth}×${targetHeight} @ ${targetFps}fps...`, 25);
        progressHandler = ({ progress }) => {
          if (Number.isFinite(progress)) setProgress(`Adapting ${school.code} intro...`, 25 + progress * 40);
        };
        ffmpeg.on('progress', progressHandler);

        const introVf = [
          `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease`,
          `pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`,
          'setsar=1',
          `fps=${targetFps}`,
          'format=yuv420p',
        ].join(',');

        const r1 = await ffmpeg.exec([
          '-y',
          '-i', 'intro.mp4',
          '-vf', introVf,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '15',
          '-pix_fmt', 'yuv420p',
          '-af', `aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}`,
          '-c:a', 'aac',
          '-b:a', '256k',
          '-ar', String(targetSampleRate),
          '-ac', String(targetChannels),
          '-f', 'mpegts',
          '-mpegts_copyts', '1',
          'intro.ts',
        ]);
        ffmpeg.off('progress', progressHandler);
        progressHandler = null;
        if (r1 !== 0) throw new Error('Intro TS preparation failed');

        setProgress('Packaging your uploaded video losslessly (zero re-encoding)...', 70);
        const r2 = await ffmpeg.exec([
          '-y',
          '-i', inputName,
          '-c:v', 'copy',
          '-c:a', 'copy',
          '-bsf:v', 'h264_mp4toannexb',
          '-f', 'mpegts',
          'main.ts',
        ]);
        if (r2 !== 0) throw new Error('Main TS remux failed');

        setProgress(`Joining ${school.code} intro + your video...`, 85);
        const r3 = await ffmpeg.exec([
          '-y',
          '-i', 'concat:intro.ts|main.ts',
          '-c', 'copy',
          '-bsf:a', 'aac_adtstoasc',
          '-movflags', '+faststart',
          'output.mp4',
        ]);
        if (r3 !== 0) throw new Error('Concat failed');

        methodUsed = 'Lossless Stream Copy in Browser (Uploaded video untouched bit-for-bit)';
        mergedOk = true;
      } catch {
        if (progressHandler) {
          ffmpeg.off('progress', progressHandler);
          progressHandler = null;
        }
        try { await ffmpeg.deleteFile('intro.ts'); } catch {}
        try { await ffmpeg.deleteFile('main.ts'); } catch {}
        try { await ffmpeg.deleteFile('output.mp4'); } catch {}
      }
    }

    if (!mergedOk) {
      setProgress(`Merging ${school.code} intro + your video at ${targetWidth}×${targetHeight}...`, 25);
      progressHandler = ({ progress }) => {
        if (Number.isFinite(progress)) setProgress('Encoding merged video...', 25 + progress * 70);
      };
      ffmpeg.on('progress', progressHandler);

      const v0 = `[0:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${targetFps},format=yuv420p[v0]`;
      const v1 = `[1:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${targetFps},format=yuv420p[v1]`;
      const a0 = `[0:a]aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}[a0]`;
      const a1 = probedUpload.audio
        ? `[1:a]aresample=${targetSampleRate},aformat=sample_rates=${targetSampleRate}:channel_layouts=${targetChannelLayout}[a1]`
        : `anullsrc=channel_layout=${targetChannelLayout}:sample_rate=${targetSampleRate}:d=${probedUpload.duration.toFixed(3)}[a1]`;

      const filterComplex = `${v0};${v1};${a0};${a1};[v0][a0][v1][a1]concat=n=2:v=1:a=1[outv][outa]`;
      const r = await ffmpeg.exec([
        '-y',
        '-i', 'intro.mp4',
        '-i', inputName,
        '-filter_complex', filterComplex,
        '-map', '[outv]',
        '-map', '[outa]',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '15',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '256k',
        '-ar', String(targetSampleRate),
        '-ac', String(targetChannels),
        '-movflags', '+faststart',
        'output.mp4',
      ]);
      ffmpeg.off('progress', progressHandler);
      progressHandler = null;
      if (r !== 0) {
        throw new Error('In-browser FFmpeg merge failed. Please try a standard MP4 file.');
      }
      methodUsed = 'Visually Lossless Re-encode in Browser (CRF 15, Matched Resolution & FPS)';
    }

    setProgress('Finalizing download...', 97);
    const outData = await ffmpeg.readFile('output.mp4');
    const outBlob = new Blob([outData.buffer], { type: 'video/mp4' });
    if (outputObjectUrl) URL.revokeObjectURL(outputObjectUrl);
    outputObjectUrl = URL.createObjectURL(outBlob);

    const safeBase = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'video';
    const safeCode = school.code.replace(/[^a-zA-Z0-9._-]/g, '_') || 'School';
    const outputFilename = `${safeCode}_${safeBase}.mp4`;

    const outInfo = {
      duration: Number(school.info?.duration || 10) + Number(probedUpload.duration || 0),
      size: outBlob.size,
      video: {
        codec: 'h264',
        width: targetWidth,
        height: targetHeight,
        fps: targetFps,
      },
      audio: {
        codec: 'aac',
        sampleRate: targetSampleRate,
        channels: targetChannels,
      },
    };

    mergeProgressPanel.classList.add('hidden');
    seqOutputNode.classList.remove('active');
    seqOutputNode.classList.add('done');
    seqOutputName.textContent = outputFilename;

    outputFilenameHeading.textContent = outputFilename;
    methodUsedText.textContent = methodUsed;
    downloadBtn.href = outputObjectUrl;
    downloadBtn.setAttribute('download', outputFilename);
    outputVideo.src = outputObjectUrl;
    renderSpecs(outputSpecs, outInfo, 'Total Duration');
    resultPanel.classList.remove('hidden');
  } finally {
    ffmpeg.off('log', logHandler);
    if (progressHandler) ffmpeg.off('progress', progressHandler);
    for (const f of ['intro.mp4', 'intro.ts', 'main.ts', 'output.mp4', inputName]) {
      try { await ffmpeg.deleteFile(f); } catch {}
    }
  }
}

async function startMerge() {
  const school = getSelectedSchool();
  const hasUpload = backendMode === 'server' ? Boolean(currentUploadId) : Boolean(uploadedFileObj);
  if (!hasUpload || !school || !school.hasVideo) return;

  clearError(mergeError);
  resultPanel.classList.add('hidden');

  const selectedMode = document.querySelector('input[name="qualityMode"]:checked')?.value || 'auto';
  mergeBtn.disabled = true;
  mergeProgressPanel.classList.remove('hidden');
  mergeStageLabel.textContent = `Starting merge with ${school.code} intro...`;
  mergeProgressPct.textContent = '0%';
  mergeProgressBar.style.width = '0%';
  seqOutputNode.classList.remove('done');
  seqOutputNode.classList.add('active');

  if (backendMode === 'browser') {
    try {
      await runBrowserMerge(school, uploadedFileObj, selectedMode);
    } catch (err) {
      mergeProgressPanel.classList.add('hidden');
      seqOutputNode.classList.remove('active');
      showError(mergeError, err.message || 'Merge failed');
    } finally {
      updateMergeAvailability();
    }
    return;
  }

  try {
    const res = await fetch('/api/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uploadId: currentUploadId,
        schoolId: school.id,
        qualityMode: selectedMode,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not start merge');

    pollJob(data.jobId);
  } catch (err) {
    mergeProgressPanel.classList.add('hidden');
    updateMergeAvailability();
    seqOutputNode.classList.remove('active');
    showError(mergeError, err.message);
  }
}

function pollJob(jobId) {
  if (pollTimer) clearInterval(pollTimer);

  const check = async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}`);
      const job = await res.json();
      if (!res.ok) throw new Error(job.error || 'Failed to check job status');

      mergeStageLabel.textContent = job.stage || 'Processing...';
      const pct = Math.max(0, Math.min(100, job.progress || 0));
      mergeProgressPct.textContent = `${pct}%`;
      mergeProgressBar.style.width = `${pct}%`;

      if (job.status === 'done') {
        clearInterval(pollTimer);
        pollTimer = null;
        updateMergeAvailability();
        mergeProgressPanel.classList.add('hidden');

        seqOutputNode.classList.remove('active');
        seqOutputNode.classList.add('done');
        seqOutputName.textContent = job.outputFilename;

        outputFilenameHeading.textContent = job.outputFilename;
        methodUsedText.textContent = job.methodUsed;
        downloadBtn.href = job.downloadUrl;
        downloadBtn.setAttribute('download', job.outputFilename);
        outputVideo.src = job.previewUrl;
        renderSpecs(outputSpecs, job.outputInfo, 'Total Duration');
        resultPanel.classList.remove('hidden');
      } else if (job.status === 'error') {
        clearInterval(pollTimer);
        pollTimer = null;
        updateMergeAvailability();
        mergeProgressPanel.classList.add('hidden');
        seqOutputNode.classList.remove('active');
        showError(mergeError, job.error || 'Video merge failed');
      }
    } catch (err) {
      clearInterval(pollTimer);
      pollTimer = null;
      updateMergeAvailability();
      mergeProgressPanel.classList.add('hidden');
      showError(mergeError, err.message);
    }
  };

  check();
  pollTimer = setInterval(check, 500);
}

mergeBtn.addEventListener('click', startMerge);

loadSchools();
