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

let schoolsList = [];
let selectedSchoolId = null;
let currentUploadId = null;
let pollTimer = null;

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
    <div class="spec-item"><span>Frame Rate</span><strong>${v.fps} fps</strong></div>
    <div class="spec-item"><span>${durationLabel}</span><strong>${formatDuration(info.duration)} (${info.duration.toFixed(1)}s)</strong></div>
    <div class="spec-item"><span>Codec / Size</span><strong>${v.codec.toUpperCase()} · ${audioText} · ${formatBytes(info.size)}</strong></div>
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

function getSelectedSchool() {
  return schoolsList.find((s) => s.id === selectedSchoolId) || null;
}

function updateMergeAvailability() {
  const school = getSelectedSchool();
  const hasSchoolVideo = Boolean(school && school.hasVideo);
  const hasUpload = Boolean(currentUploadId);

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
  const filtered = schoolsList.filter((s) => {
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
    const badgeLabel = s.hasVideo ? `Ready (${s.info.duration.toFixed(1)}s)` : 'Needs Intro';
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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  try {
    const res = await fetch('/api/schools');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load schools');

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

function uploadSchoolIntro(file) {
  const school = getSelectedSchool();
  if (!school || !file) return;

  clearError(introError);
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

// Intro dropzone & update button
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

// Add new school folder UI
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

// Main Video Upload (Clip 2)
function resetUploadUI() {
  currentUploadId = null;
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

function uploadFile(file) {
  if (!file) return;

  clearError(uploadError);
  clearError(mergeError);
  resultPanel.classList.add('hidden');
  mergeProgressPanel.classList.add('hidden');
  dropzone.classList.add('hidden');
  uploadVideoFrame.classList.add('hidden');
  uploadSpecs.classList.add('hidden');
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

async function startMerge() {
  const school = getSelectedSchool();
  if (!currentUploadId || !school || !school.hasVideo) return;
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
