const $ = id => document.getElementById(id);
const audio = $('audio');
const file = $('file');
const seek = $('seek');
const play = $('play');
const cue = $('cue');
const setCue = $('setCue');
const pitch = $('pitch');
const fine = $('fine');
const bpm = $('bpm');
const wake = $('wake');
const canvas = $('wave');
const status = $('status');
const ranges = [...document.querySelectorAll('[data-range]')];
const bends = [...document.querySelectorAll('[data-bend]')];
const format = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

audio.preservesPitch = false;
if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;

let url;
let generation = 0;
let peaks;
let cueTime = 0;
let pitchValue = 0;
let range = 8;
let heldBend;
let wakeLock;
let requestingWake = false;
let frame;

function applyPitch(value = pitchValue) {
  pitchValue = Math.round(clamp(value, -range, range) * 100) / 100;
  const effective = pitchValue + Number(heldBend?.dataset.bend || 0) * 2;
  audio.playbackRate = 1 + effective / 100;
  pitch.value = pitchValue;
  fine.value = pitchValue.toFixed(2);
  $('pitchValue').value = (effective >= 0 ? '+' : '') + format.format(effective) + ' %';
  $('liveBpm').value = bpm.value && bpm.validity.valid ? format.format(bpm.valueAsNumber * audio.playbackRate) : '—';
}
pitch.addEventListener('input', () => applyPitch(pitch.valueAsNumber));
fine.addEventListener('change', () => applyPitch(Number.isFinite(fine.valueAsNumber) ? fine.valueAsNumber : pitchValue));
bpm.addEventListener('input', () => {
  $('liveBpm').value = bpm.value && bpm.validity.valid ? format.format(bpm.valueAsNumber * audio.playbackRate) : '—';
});
for (const button of ranges) {
  button.addEventListener('click', () => {
    range = Number(button.dataset.range);
    pitch.min = fine.min = -range;
    pitch.max = fine.max = range;
    for (const option of ranges) option.setAttribute('aria-pressed', String(option === button));
    applyPitch();
  });
}
function releaseBend(button = heldBend) {
  if (!button || heldBend !== button) return;
  heldBend.classList.remove('held');
  heldBend = undefined;
  applyPitch();
}
function engageBend(button) {
  releaseBend();
  heldBend = button;
  button.classList.add('held');
  applyPitch();
}
for (const button of bends) {
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    engageBend(button);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) {
    button.addEventListener(name, () => releaseBend(button));
  }
  button.addEventListener('keydown', event => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) engageBend(button);
  });
  button.addEventListener('keyup', event => {
    if (event.key === ' ' || event.key === 'Enter') releaseBend(button);
  });
}
window.addEventListener('blur', () => releaseBend());

function formatTime(seconds) {
  const whole = Math.floor(seconds || 0);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}
function draw() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const density = window.devicePixelRatio || 1;
  const bitmapWidth = Math.round(width * density);
  const bitmapHeight = Math.round(height * density);
  if (canvas.width !== bitmapWidth || canvas.height !== bitmapHeight) {
    canvas.width = bitmapWidth;
    canvas.height = bitmapHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const progress = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.currentTime / audio.duration : 0;
  ctx.fillStyle = '#39515d';
  ctx.fillRect(0, height / 2, width, 1);
  if (peaks) {
    for (let x = 0; x < width; x += 3) {
      const peak = peaks[Math.floor(x / width * peaks.length)];
      const bar = Math.max(2, peak * height * .9);
      ctx.fillStyle = x / width <= progress ? '#baff68' : '#658b99';
      ctx.fillRect(x, (height - bar) / 2, 2, bar);
    }
  }
  if (!seek.disabled) {
    ctx.fillStyle = '#ffba69';
    ctx.fillRect(Math.min(width - 2, cueTime / audio.duration * width), 0, 2, height);
    ctx.fillStyle = '#edf6fa';
    ctx.fillRect(Math.min(width - 2, progress * width), 0, 2, height);
  }
}
function refresh() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  seek.value = duration ? Math.round(audio.currentTime / duration * 1000) : 0;
  $('time').value = formatTime(audio.currentTime) + ' / ' + formatTime(duration);
  play.textContent = audio.paused ? 'Lecture' : 'Pause';
  draw();
}
function animate() {
  refresh();
  frame = audio.paused ? undefined : requestAnimationFrame(animate);
}
function setAvailable(available) {
  for (const input of [seek, play, cue, setCue, ...bends]) input.disabled = !available;
}
new ResizeObserver(draw).observe(canvas);
audio.addEventListener('play', () => { if (!frame) animate(); });
for (const name of ['pause', 'seeked', 'ended', 'durationchange']) audio.addEventListener(name, refresh);
audio.addEventListener('loadedmetadata', () => {
  setAvailable(Number.isFinite(audio.duration) && audio.duration > 0);
  applyPitch();
  refresh();
});
audio.addEventListener('error', () => {
  setAvailable(false);
  status.textContent = 'Impossible de lire ce fichier audio.';
});
play.addEventListener('click', async () => {
  if (!audio.paused) return audio.pause();
  try { await audio.play(); }
  catch (error) { if (error.name !== 'AbortError') status.textContent = 'La lecture a échoué.'; }
});
seek.addEventListener('input', () => {
  audio.currentTime = audio.duration * seek.valueAsNumber / 1000;
  refresh();
});
setCue.addEventListener('click', () => {
  cueTime = audio.currentTime;
  status.textContent = 'Cue posé à ' + formatTime(cueTime) + '.';
  draw();
});
cue.addEventListener('click', () => {
  audio.pause();
  audio.currentTime = cueTime;
  refresh();
});

async function loadWaveform(track, selected) {
  let context;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    context = new AudioContext();
    const buffer = await context.decodeAudioData(await track.arrayBuffer());
    if (selected !== generation) return;
    peaks = new Float32Array(720);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let bin = 0; bin < peaks.length; bin++) {
        const start = Math.floor(bin * samples.length / peaks.length);
        const end = Math.min(samples.length, Math.max(start + 1, Math.floor((bin + 1) * samples.length / peaks.length)));
        const stride = Math.max(1, Math.floor((end - start) / 128));
        for (let i = start; i < end; i += stride) peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]));
      }
    }
    draw();
  } catch {
    if (selected === generation && !audio.error) status.textContent = 'Forme d’onde indisponible pour ce fichier.';
  } finally {
    if (context) await context.close().catch(() => {});
  }
}
file.addEventListener('change', () => {
  const track = file.files[0];
  if (!track) return;
  const selected = ++generation;
  file.value = '';
  audio.pause();
  releaseBend();
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(track);
  cueTime = 0;
  peaks = undefined;
  bpm.value = '';
  status.textContent = '';
  $('track').textContent = track.name;
  setAvailable(false);
  audio.src = url;
  applyPitch();
  refresh();
  void loadWaveform(track, selected);
});

async function syncWake() {
  if (!wake.checked || document.hidden) {
    const previous = wakeLock;
    wakeLock = undefined;
    await previous?.release().catch(() => {});
    return;
  }
  if (wakeLock || requestingWake) return;
  requestingWake = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wake.checked || document.hidden) return await lock.release();
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = undefined; });
  } catch {
    wake.checked = false;
    status.textContent = 'Maintien de l’écran indisponible.';
  } finally {
    requestingWake = false;
  }
}
wake.disabled = !('wakeLock' in navigator);
wake.addEventListener('change', syncWake);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseBend();
  void syncWake();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    $('offline').textContent = 'Prêt hors connexion';
  }).catch(() => { $('offline').textContent = 'Mode hors connexion indisponible'; });
}
applyPitch();
