import { readFileSync } from 'node:fs';
import { fromRoot, seededRandom } from './util.mjs';

/** Colours taken from the portfolio's stylesheet, so the profile and the site look like one product. */
export const C = {
  ground: '#080c17',
  surface: '#0f1626',
  surface2: '#162036',
  line: '#c4d2f0',
  text: '#e9eef7',
  text2: '#aab5c9',
  text3: '#7f8ba1',
  accent: '#b9c4ff',
  onAccent: '#0a0f1c',
  live: '#7bd9a5',
  progress: '#efc66f',
};

export const FONT_STACK = "'Archivo',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

const metrics = JSON.parse(readFileSync(fromRoot('assets/fonts/archivo-metrics.json'), 'utf8'));
const fontCache = new Map();

function fontBase64(weight) {
  if (!fontCache.has(weight)) {
    fontCache.set(weight, readFileSync(fromRoot(`assets/fonts/archivo-${weight}.woff2`)).toString('base64'));
  }
  return fontCache.get(weight);
}

/** <style> block that embeds the Archivo subsets, because GitHub does not load web fonts for images. */
export function fontStyle(weights = [400, 600]) {
  const faces = weights
    .map((w) => `@font-face{font-family:'Archivo';font-style:normal;font-weight:${w};src:url(data:font/woff2;base64,${fontBase64(w)}) format('woff2')}`)
    .join('');
  return `<style>${faces}text{font-family:${FONT_STACK};font-kerning:normal}</style>`;
}

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Width of a line of text in pixels, using the real advance widths of the embedded font. */
export function measure(text, size, weight = 400, letterSpacing = 0) {
  const table = metrics[weight >= 500 ? '600' : '400'];
  let units = 0;
  let count = 0;
  for (const char of String(text)) {
    units += table.widths[char.codePointAt(0)] ?? 600;
    count += 1;
  }
  return (units / table.unitsPerEm) * size + letterSpacing * count;
}

export function ellipsize(text, maxWidth, size, weight = 400) {
  if (measure(text, size, weight) <= maxWidth) return text;
  let chars = [...String(text)];
  while (chars.length && measure(`${chars.join('').trimEnd()}…`, size, weight) > maxWidth) chars = chars.slice(0, -1);
  return `${chars.join('').trimEnd()}…`;
}

/** Greedy word wrap. Extra lines beyond maxLines are folded into an ellipsis. */
export function wrap(text, maxWidth, size, weight = 400, maxLines = Infinity) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || measure(candidate, size, weight) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = ellipsize(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxWidth, size, weight);
    return kept;
  }
  return lines;
}

const n = (value) => Math.round(value * 10) / 10;

export function text(x, y, content, { size = 14, weight = 400, fill = C.text, anchor = 'start', spacing = 0, opacity } = {}) {
  const attrs = [
    `x="${n(x)}"`,
    `y="${n(y)}"`,
    `font-size="${size}"`,
    `font-weight="${weight}"`,
    `fill="${fill}"`,
  ];
  if (anchor !== 'start') attrs.push(`text-anchor="${anchor}"`);
  if (spacing) attrs.push(`letter-spacing="${spacing}"`);
  if (opacity !== undefined) attrs.push(`fill-opacity="${opacity}"`);
  return `<text ${attrs.join(' ')}>${esc(content)}</text>`;
}

export function document({ width, height, title, description, weights = [400, 600], defs = '', body }) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${esc(title)}</title>`,
    `<desc id="desc">${esc(description || title)}</desc>`,
    `<defs>${fontStyle(weights)}${defs}</defs>`,
    body,
    '</svg>',
    '',
  ].join('\n');
}

/** Rounded card background with the portfolio's hairline border. */
export function cardFrame(width, height, { fill = C.surface, radius = 12 } = {}) {
  return `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${radius}" fill="${fill}" stroke="${C.line}" stroke-opacity="0.14"/>`;
}

/** Smooth line through points (Catmull-Rom converted to cubic Bezier). Control points never go below floorY. */
export function smoothPath(points, floorY = Infinity) {
  if (points.length < 2) return '';
  const clamp = (y) => Math.min(y, floorY);
  let d = `M${n(points[0][0])},${n(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, clamp(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, clamp(p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${n(c1[0])},${n(c1[1])} ${n(c2[0])},${n(c2[1])} ${n(p2[0])},${n(p2[1])}`;
  }
  return d;
}

/** A soft mountain ridge, used as a quiet landscape motif along the bottom of cards. */
export function ridge({ x, y, width, height, seed, peaks = 7, fill, opacity = 1 }) {
  const random = seededRandom(seed);
  const points = [];
  for (let i = 0; i <= peaks; i += 1) {
    const px = x + (width * i) / peaks;
    const rise = i === 0 || i === peaks ? 0.15 + random() * 0.2 : 0.3 + random() * 0.7;
    points.push([px, y + height - height * rise]);
  }
  const d = `${smoothPath(points, y + height)} L${n(x + width)},${n(y + height)} L${n(x)},${n(y + height)} Z`;
  return `<path d="${d}" fill="${fill}" fill-opacity="${opacity}"/>`;
}

/** Small pine silhouettes for the forest line. */
export function pines({ x, y, width, count, seed, fill, minHeight = 8, maxHeight = 16 }) {
  const random = seededRandom(seed);
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const px = x + random() * width;
    const h = minHeight + random() * (maxHeight - minHeight);
    const w = h * 0.42;
    out += `<path d="M${n(px)},${n(y - h)} L${n(px + w)},${n(y)} L${n(px - w)},${n(y)} Z" fill="${fill}"/>`;
  }
  return out;
}

/* ------------------------------------------------------------------ icons */

/** Line icons drawn on a 24 x 24 grid. */
export const ICONS = {
  mark: { viewBox: 32, body: '<path d="M4 22h24"/><path d="M9.5 22a6.5 6.5 0 0 1 13 0"/><path d="M16 9.5v-3M8.4 12.6l-2-2M23.6 12.6l2-2"/>' },
  download: { viewBox: 24, body: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>' },
  briefcase: { viewBox: 24, body: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 13h18"/>' },
  mail: { viewBox: 24, body: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>' },
  play: { viewBox: 24, body: '<path d="M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.5-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7Z"/>' },
  pin: { viewBox: 24, body: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>' },
};

/** Project glyphs drawn on a 48 x 48 grid, in the same style as the portfolio's work list. */
export const GLYPHS = {
  chat: '<path d="M10 9h20a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H19l-7 6v-6h-2a5 5 0 0 1-5-5v-9a5 5 0 0 1 5-5Z"/><path d="M35 17h3a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-1v5l-6-5h-6a5 5 0 0 1-4-2"/><path d="M13 16h14M13 21h9"/>',
  layers: '<path d="M24 6 42 15 24 24 6 15Z"/><path d="m6 24 18 9 18-9"/><path d="m6 33 18 9 18-9"/>',
  code: '<path d="m17 15-9 9 9 9"/><path d="m31 15 9 9-9 9"/><path d="m27 11-6 26"/>',
};

export function icon(name, x, y, size, { stroke = C.accent, width = 1.8, fill = 'none' } = {}) {
  const def = ICONS[name];
  const scale = size / def.viewBox;
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(scale * 1000) / 1000})" fill="${fill}" stroke="${stroke}" stroke-width="${n((width / scale) * 100) / 100}" stroke-linecap="round" stroke-linejoin="round">${def.body}</g>`;
}

const SHAPE_TAGS = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
const SHAPE_ATTRS = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'stroke-dasharray', 'transform']);

/** Keeps only plain shapes and geometry attributes from an SVG fragment (the portfolio's project glyphs). */
export function sanitizeShapes(markup) {
  const out = [];
  const tagPattern = /<([a-z]+)\b([^>]*?)\/?>/gi;
  let match;
  while ((match = tagPattern.exec(String(markup || '')))) {
    const tag = match[1].toLowerCase();
    if (!SHAPE_TAGS.has(tag)) continue;
    const attrs = [];
    const attrPattern = /([a-z-]+)\s*=\s*"([^"]*)"/gi;
    let attr;
    while ((attr = attrPattern.exec(match[2]))) {
      const name = attr[1].toLowerCase();
      if (SHAPE_ATTRS.has(name) && /^[-0-9a-z.,\s()]*$/i.test(attr[2])) attrs.push(`${name}="${attr[2]}"`);
    }
    out.push(`<${tag} ${attrs.join(' ')}/>`);
  }
  return out.join('');
}

export function glyph(markup, x, y, size) {
  const scale = size / 48;
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(scale * 1000) / 1000})" fill="none" stroke="${C.accent}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${markup}</g>`;
}

export function statusColor(kind) {
  if (kind === 'live') return C.live;
  if (kind === 'progress') return C.progress;
  return C.text3;
}
