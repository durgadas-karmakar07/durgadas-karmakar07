import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function fromRoot(relativePath) {
  return new URL(relativePath, new URL('../../', import.meta.url));
}

export async function readJson(relativePath) {
  return JSON.parse(await readFile(fromRoot(relativePath), 'utf8'));
}

export async function writeJson(relativePath, value) {
  await writeText(relativePath, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readText(relativePath) {
  return readFile(fromRoot(relativePath), 'utf8');
}

export async function writeText(relativePath, text) {
  const url = fromRoot(relativePath);
  await mkdir(dirname(fileURLToPath(url)), { recursive: true });
  await writeFile(url, text, 'utf8');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fetch() with a timeout and a few retries for network errors and 5xx/429 responses.
 * Other non-OK responses are returned as they are, so callers can decide what to do.
 */
export async function fetchWithRetry(url, options = {}, { retries = 2, timeoutMs = 30000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
      if ((response.status >= 500 || response.status === 429) && attempt < retries) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(1500 * (attempt + 1));
    }
  }
  throw lastError ?? new Error(`Request failed: ${url}`);
}

/* ------------------------------------------------------------------ dates */

/** Returns { year, month, day } for an instant in the given time zone. */
function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** ISO date (YYYY-MM-DD) of an instant in the given time zone. */
export function isoDate(date, timeZone) {
  const { year, month, day } = zonedParts(date, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Whole days since 1970-01-01 for the calendar day of an instant in the given time zone. */
export function dayNumber(date, timeZone) {
  const { year, month, day } = zonedParts(date, timeZone);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

/** "2 Dec 2026" */
export function formatDate(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/** "2 Dec 2026, 06:47 IST" */
export function formatDateTime(date, timeZone) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  const zone = timeZone === 'Asia/Kolkata' ? 'IST' : timeZone;
  return `${formatDate(date, timeZone)}, ${time} ${zone}`;
}

const MONTHS = {
  January: 'Jan', February: 'Feb', March: 'Mar', April: 'Apr', May: 'May', June: 'Jun',
  July: 'Jul', August: 'Aug', September: 'Sep', October: 'Oct', November: 'Nov', December: 'Dec',
};

/** "September 2, 2026" -> "Sep 2026", "August 2025 to October 2025" -> "Aug 2025 to Oct 2025" */
export function shortenDate(text) {
  return String(text || '')
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*(\d{4})/g,
      (_, month, year) => `${MONTHS[month]} ${year}`)
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g,
      (month) => MONTHS[month]);
}

/* ------------------------------------------------------------------ misc */

/** Small deterministic random generator, so decorative shapes stay the same between runs. */
export function seededRandom(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i += 1) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeKey(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Repository name from a github.com/<owner>/<repo> link, or null. */
export function repoFromUrl(url, owner) {
  const match = String(url || '').match(/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?(?:[#?].*)?$/i);
  if (!match) return null;
  if (owner && match[1].toLowerCase() !== owner.toLowerCase()) return null;
  return match[2];
}
