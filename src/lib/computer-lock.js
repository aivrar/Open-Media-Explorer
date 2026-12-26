/**
 * Optional local PIN / password lock for Computer media.
 *
 * Stores only a salted PBKDF2-SHA256 digest in settings (`computerMediaLock`),
 * never the plaintext secret. Unlock state lives only in memory for the
 * current session until locked again or the app restarts.
 */

import { emit } from './state.js';

export const COMPUTER_LOCK_EVENT = 'computer-lock-change';
export const COMPUTER_LOCK_MIN_LENGTH = 4;
export const COMPUTER_LOCK_MAX_LENGTH = 64;

const PBKDF2_ITERATIONS = 100_000;
const HEX_SALT_RE = /^[0-9a-f]{32}$/;
const HEX_HASH_RE = /^[0-9a-f]{64}$/;

let unlockedHash = '';
let lockGeneration = 0;

export function normalizeComputerMediaLock(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = Number(value.v);
  const salt = typeof value.salt === 'string' ? value.salt.toLowerCase() : '';
  const hash = typeof value.hash === 'string' ? value.hash.toLowerCase() : '';
  if (v !== 1 || !HEX_SALT_RE.test(salt) || !HEX_HASH_RE.test(hash)) return null;
  return { v: 1, salt, hash };
}

export function hasComputerMediaLock(settings) {
  return Boolean(normalizeComputerMediaLock(settings?.computerMediaLock));
}

export function isComputerMediaLocked(settings) {
  const lock = normalizeComputerMediaLock(settings?.computerMediaLock);
  if (!lock) return false;
  return unlockedHash !== lock.hash;
}

export function validateComputerLockSecret(secret) {
  if (typeof secret !== 'string' || secret.length < COMPUTER_LOCK_MIN_LENGTH) {
    return `Enter at least ${COMPUTER_LOCK_MIN_LENGTH} characters.`;
  }
  if (secret.length > COMPUTER_LOCK_MAX_LENGTH) {
    return `Use at most ${COMPUTER_LOCK_MAX_LENGTH} characters.`;
  }
  return '';
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveHashHex(secret, saltBytes, cryptoObj = globalThis.crypto) {
  if (!cryptoObj?.subtle) {
    throw new Error('Secure lock hashing is unavailable in this environment.');
  }
  const encoded = new TextEncoder().encode(secret);
  const key = await cryptoObj.subtle.importKey(
    'raw',
    encoded,
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const bits = await cryptoObj.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function createComputerMediaLock(secret, { cryptoObj = globalThis.crypto } = {}) {
  const err = validateComputerLockSecret(secret);
  if (err) throw new Error(err);
  if (!cryptoObj?.getRandomValues || !cryptoObj?.subtle) {
    throw new Error('Secure lock hashing is unavailable in this environment.');
  }
  const saltBytes = new Uint8Array(16);
  cryptoObj.getRandomValues(saltBytes);
  const hash = await deriveHashHex(secret, saltBytes, cryptoObj);
  return { v: 1, salt: bytesToHex(saltBytes), hash };
}

export async function verifyComputerMediaLock(secret, lockValue, { cryptoObj = globalThis.crypto } = {}) {
  const lock = normalizeComputerMediaLock(lockValue);
  if (!lock || typeof secret !== 'string' || !secret.length || secret.length > COMPUTER_LOCK_MAX_LENGTH) {
    return false;
  }
  try {
    const derived = await deriveHashHex(secret, hexToBytes(lock.salt), cryptoObj);
    return timingSafeEqualHex(derived, lock.hash);
  } catch (_) {
    return false;
  }
}

export function markComputerMediaUnlocked(lockValue, { silent = false } = {}) {
  const lock = normalizeComputerMediaLock(lockValue);
  lockGeneration++;
  unlockedHash = lock ? lock.hash : '';
  if (!silent) emit(COMPUTER_LOCK_EVENT, { locked: false });
}

export async function unlockComputerMedia(secret, settingsOrGetter, { cryptoObj = globalThis.crypto, shouldCommit } = {}) {
  const initialSettings = typeof settingsOrGetter === 'function' ? settingsOrGetter() : settingsOrGetter;
  const lock = normalizeComputerMediaLock(initialSettings?.computerMediaLock);
  if (!lock) return false;
  const startGen = lockGeneration;
  const ok = await verifyComputerMediaLock(secret, lock, { cryptoObj });
  if (!ok || lockGeneration !== startGen || (typeof shouldCommit === 'function' && shouldCommit() === false)) return false;
  const latestSettings = typeof settingsOrGetter === 'function' ? settingsOrGetter() : initialSettings;
  const latestLock = normalizeComputerMediaLock(latestSettings?.computerMediaLock);
  if (!latestLock || latestLock.hash !== lock.hash || lockGeneration !== startGen) return false;
  markComputerMediaUnlocked(latestLock);
  return true;
}

export function lockComputerMediaNow() {
  lockGeneration++;
  unlockedHash = '';
  emit(COMPUTER_LOCK_EVENT, { locked: true });
}

export function resetComputerMediaLockSessionForTests() {
  lockGeneration++;
  unlockedHash = '';
}
