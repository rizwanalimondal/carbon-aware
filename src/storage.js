/**
 * storage.js
 * Thin, defensive wrapper around localStorage for persisting a user's
 * footprint context between visits. Every access is guarded so the app keeps
 * working in private-mode browsers or where storage is disabled.
 */

const KEY = 'carbon-aware:context:v1';

function available() {
  try {
    const k = '__ca_probe__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export function saveContext(ctx) {
  if (!available()) return false;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ctx));
    return true;
  } catch {
    return false;
  }
}

export function loadContext() {
  if (!available()) return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearContext() {
  if (!available()) return false;
  try {
    window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
