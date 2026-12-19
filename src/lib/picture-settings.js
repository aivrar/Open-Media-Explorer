import { normalizeVideoQuality } from './video-quality.js';
import { isComputerItem } from './item-model.js';
import { isEqStation } from './eq-store.js';
import { checkProfileStorageBudget, isLocalPictureId, PICTURE_STORAGE_KEY } from './profile-storage.js';

export const PICTURE_SLIDERS = Object.freeze({
  brightness: { min: 0, max: 200, neutral: 100, fineHalf: 5, fineStep: 0.5, snap: 4, unit: '%' },
  contrast: { min: 0, max: 200, neutral: 100, fineHalf: 5, fineStep: 0.5, snap: 4, unit: '%' },
  saturation: { min: 0, max: 200, neutral: 100, fineHalf: 5, fineStep: 0.5, snap: 4, unit: '%' },
  hue: { min: -180, max: 180, neutral: 0, fineHalf: 18, fineStep: 0.5, snap: 7, unit: '\u00b0' },
});

const FIT_CLASSES = {
  fill: 'video-fit-fill',
  'zoom-110': 'video-fit-zoom-110',
  'zoom-125': 'video-fit-zoom-125',
  'zoom-133': 'video-fit-zoom-133',
};

function cleanSliderValue(value) {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizePicture(value, defaultQuality = 'auto') {
  const picture = {};
  for (const [name, { min, max, neutral }] of Object.entries(PICTURE_SLIDERS)) {
    const setting = value?.[name];
    picture[name] = Number.isFinite(setting) ? cleanSliderValue(Math.min(max, Math.max(min, setting))) : neutral;
  }
  const fit = value?.fit;
  picture.fit = typeof fit === 'string' && Object.hasOwn(FIT_CLASSES, fit) ? fit : 'whole';
  picture.quality = value?.quality == null ? defaultQuality : normalizeVideoQuality(value.quality);
  return picture;
}

export function snapPictureSlider(name, rawValue, fine = false) {
  const spec = PICTURE_SLIDERS[name];
  if (!spec) return 0;
  if (!Number.isFinite(rawValue)) return spec.neutral;
  const clamped = Math.min(spec.max, Math.max(spec.min, rawValue));
  if (fine) {
    return cleanSliderValue(Math.round(clamped / spec.fineStep) * spec.fineStep);
  }
  if (Math.abs(clamped - spec.neutral) <= spec.snap) return spec.neutral;
  return cleanSliderValue(Math.round(clamped));
}

export function pictureSliderBounds(name, currentValue, fine = false) {
  const spec = PICTURE_SLIDERS[name];
  if (!spec) return { min: 0, max: 100, step: 1 };
  if (!fine) return { min: spec.min, max: spec.max, step: 1 };
  const value = Number.isFinite(currentValue) ? Math.min(spec.max, Math.max(spec.min, currentValue)) : spec.neutral;
  if (value >= spec.neutral - spec.fineHalf && value <= spec.neutral + spec.fineHalf) {
    return { min: spec.neutral - spec.fineHalf, max: spec.neutral + spec.fineHalf, step: spec.fineStep };
  }
  const span = spec.fineHalf * 2;
  const min = cleanSliderValue(Math.max(spec.min, Math.min(spec.max - span, value - spec.fineHalf)));
  return { min, max: cleanSliderValue(min + span), step: spec.fineStep };
}

export function formatPictureSliderValue(name, value) {
  const spec = PICTURE_SLIDERS[name];
  if (!spec) return '';
  const num = Number.isFinite(value) ? cleanSliderValue(value) : spec.neutral;
  const text = Number.isInteger(num) ? String(num) : num.toFixed(1);
  if (name === 'hue') return `${num > 0 ? '+' : ''}${text}${spec.unit}`;
  return `${text}${spec.unit}`;
}

export function isPictureActive(value) {
  if (!value) return false;
  const picture = normalizePicture(value);
  return picture.fit !== 'whole'
    || picture.quality !== 'auto'
    || Object.entries(PICTURE_SLIDERS).some(([name, { neutral }]) => picture[name] !== neutral);
}

export function pictureFilter(value) {
  const { brightness, contrast, saturation, hue } = normalizePicture(value);
  return [
    brightness === 100 ? '' : `brightness(${brightness}%)`,
    contrast === 100 ? '' : `contrast(${contrast}%)`,
    saturation === 100 ? '' : `saturate(${saturation}%)`,
    hue === 0 ? '' : `hue-rotate(${hue}deg)`,
  ].filter(Boolean).join(' ');
}

export function applyVideoPicture(video, value) {
  const filter = pictureFilter(value);
  if (filter) video.style.filter = filter;
  else if (video.style.filter) video.style.removeProperty('filter');
  for (const [fit, className] of Object.entries(FIT_CLASSES)) {
    video.classList.toggle(className, value?.fit === fit);
  }
}

export function isLocalPicture(item) {
  return isComputerItem(item) || isLocalPictureId(item?.id);
}

export function pictureChannelId(item) {
  if (isLocalPicture(item)) return '';
  const id = item?.id;
  return isEqStation(item) && typeof id === 'string' && id.length <= 512 ? id : '';
}

function normalizePictureState(value) {
  const channels = Object.create(null);
  const source = value?.channels;
  const entries = source && typeof source === 'object' && !Array.isArray(source) ? Object.entries(source) : [];
  for (const [id, settings] of entries) {
    if (id && !isLocalPictureId(id) && id.length <= 512 && settings && typeof settings === 'object' && !Array.isArray(settings)) {
      channels[id] = normalizePicture(settings, null);
    }
  }
  return { main: normalizePicture(value?.main), channels };
}

export function effectivePicture(state, channelId) {
  if (!channelId || !Object.hasOwn(state.channels, channelId)) return state.main;
  const channel = state.channels[channelId];
  return channel.quality == null ? { ...channel, quality: state.main.quality } : channel;
}

export function loadPictureSettings(storage) {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(PICTURE_STORAGE_KEY);
    return normalizePictureState(JSON.parse(raw || 'null'));
  } catch (_) {
    return normalizePictureState(null);
  }
}

export function savePictureSettings(state, storage = globalThis.localStorage) {
  const raw = JSON.stringify(normalizePictureState(state));
  checkProfileStorageBudget(storage, [[PICTURE_STORAGE_KEY, raw]]);
  storage.setItem(PICTURE_STORAGE_KEY, raw);
}

export function prunePictureChannels(state, savedIds) {
  let changed = false;
  for (const id of Object.keys(state.channels)) {
    if (savedIds.has(id)) continue;
    delete state.channels[id];
    changed = true;
  }
  return changed;
}
