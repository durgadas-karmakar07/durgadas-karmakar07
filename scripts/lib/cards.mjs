/**
 * SVG cards for the profile README. Every card uses the portfolio's colours and font,
 * with a quiet landscape motif (ridges, forest, lake) that ties back to the portfolio's photos.
 */
import {
  C, cardFrame, document, ellipsize, esc, glyph, GLYPHS, icon, measure, pines, ridge,
  sanitizeShapes, statusColor, text, wrap,
} from './svg.mjs';
import { seededRandom } from './util.mjs';

const n = (value) => Math.round(value * 10) / 10;
const plural = (count, word) => `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;

function clipFrame(id, width, height, radius = 12) {
  return `<clipPath id="${id}"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>`;
}

/* ------------------------------------------------------------------ banner */

function drawnLandscape(width, height) {
  return [
    `<rect width="${width}" height="${height}" fill="url(#sky)"/>`,
    ridge({ x: 0, y: height * 0.34, width, height: height * 0.4, seed: 'far-range', peaks: 9, fill: '#2a3a6e', opacity: 0.9 }),
    ridge({ x: 0, y: height * 0.48, width, height: height * 0.34, seed: 'mid-range', peaks: 7, fill: '#18244a' }),
    `<rect y="${n(height * 0.8)}" width="${width}" height="${n(height * 0.2)}" fill="#0b1226"/>`,
    pines({ x: 0, y: height * 0.81, width, count: 60, seed: 'banner-forest', fill: '#080c17', minHeight: 12, maxHeight: 30 }),
  ].join('');
}

export function bannerCard({ name, role, headline, status, photo, scene }) {
  const W = 1000;
  const H = 340;
  const defs = [
    clipFrame('frame', W, H, 14),
    '<linearGradient id="veil" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#080c17" stop-opacity="0.9"/><stop offset="0.5" stop-color="#080c17" stop-opacity="0.66"/><stop offset="1" stop-color="#080c17" stop-opacity="0.12"/></linearGradient>',
    '<linearGradient id="fade" x1="0" x2="0" y1="0" y2="1"><stop offset="0.5" stop-color="#080c17" stop-opacity="0"/><stop offset="1" stop-color="#080c17" stop-opacity="0.6"/></linearGradient>',
    '<linearGradient id="sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0b1432"/><stop offset="1" stop-color="#4a5fa3"/></linearGradient>',
  ].join('');

  const background = photo
    ? `<image href="${photo}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : drawnLandscape(W, H);

  const left = 44;
  const headlineLines = wrap(headline, 540, 30, 600, 3);
  let body = `<g clip-path="url(#frame)">${background}<rect width="${W}" height="${H}" fill="url(#veil)"/><rect width="${W}" height="${H}" fill="url(#fade)"/></g>`;
  body += `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="none" stroke="${C.line}" stroke-opacity="0.18"/>`;
  body += icon('mark', left, 32, 30, { stroke: C.accent, width: 2.2 });
  body += text(left + 40, 54, name, { size: 17, weight: 600 });
  body += text(left, 134, role, { size: 16, weight: 600, fill: C.accent });
  headlineLines.forEach((line, i) => {
    body += text(left, 174 + i * 38, line, { size: 30, weight: 600 });
  });
  const statusY = 174 + (headlineLines.length - 1) * 38 + 40;
  const statusLines = wrap(status, 470, 14, 400, 2);
  body += `<circle cx="${left + 5}" cy="${statusY - 5}" r="4.5" fill="${C.live}"/>`;
  statusLines.forEach((line, i) => {
    body += text(left + 18, statusY + i * 20, line, { size: 14, fill: C.text2 });
  });

  if (scene) {
    const cw = 292;
    const ch = 114;
    const cx = W - 40 - cw;
    const cy = H - 36 - ch;
    const inner = cw - 32;
    const { place, position, total } = scene;
    const credit = [place.credit && `Photo by ${place.credit}`, place.license].filter(Boolean).join(', ');
    const count = `${position} of ${total}`;
    body += `<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="12" fill="#080c17" fill-opacity="0.74" stroke="${C.line}" stroke-opacity="0.24"/>`;
    body += icon('pin', cx + 16, cy + 15, 17, { stroke: C.text, width: 1.8 });
    body += text(cx + 40, cy + 29, ellipsize(place.name, inner - 24, 15, 600), { size: 15, weight: 600 });
    body += text(cx + 16, cy + 50, ellipsize(place.region, inner, 12, 400), { size: 12, fill: C.text2 });
    if (place.slogan) body += text(cx + 16, cy + 74, ellipsize(`“${place.slogan}”`, inner, 13, 400), { size: 13 });
    const countWidth = measure(count, 11, 600);
    body += text(cx + 16, cy + 98, ellipsize(credit, inner - countWidth - 12, 11, 400), { size: 11, fill: C.text3 });
    body += text(cx + cw - 16, cy + 98, count, { size: 11, weight: 600, fill: C.text2, anchor: 'end' });
  }

  const sceneText = scene ? ` Header photo: ${scene.place.name}, ${scene.place.region}.` : '';
  return document({
    width: W,
    height: H,
    title: `${name}, ${role}`,
    description: `${headline} ${status}.${sceneText}`,
    defs,
    body,
  });
}

/* ------------------------------------------------------------------ link pills */

export function linkPill({ label, iconName, primary = false }) {
  const H = 40;
  const size = 15;
  const iconSize = 17;
  const padX = 16;
  const gap = 9;
  const W = Math.ceil(padX + iconSize + gap + measure(label, size, 600) + padX);
  const fill = primary ? C.accent : C.surface;
  const ink = primary ? C.onAccent : C.text;
  let body = `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="7" fill="${fill}"${primary ? '' : ` stroke="${C.line}" stroke-opacity="0.28"`}/>`;
  body += icon(iconName, padX, (H - iconSize) / 2, iconSize, { stroke: primary ? C.onAccent : C.accent, width: 1.9 });
  body += text(padX + iconSize + gap, 25.5, label, { size, weight: 600, fill: ink });
  return document({ width: W, height: H, title: label, weights: [600], body });
}

/* ------------------------------------------------------------------ now */

export function nowCard({ projectName, tagline, updated, recentContributions }) {
  const W = 880;
  const H = 108;
  const PAD = 28;
  const statWidth = 170;
  const defs = clipFrame('frame', W, H);
  let body = cardFrame(W, H);
  body += `<g clip-path="url(#frame)">${ridge({ x: W - 330, y: H - 46, width: 330, height: 46, seed: 'now-far', fill: C.surface2, opacity: 0.8 })}${ridge({ x: W - 250, y: H - 30, width: 250, height: 30, seed: 'now-near', peaks: 5, fill: '#1a2540', opacity: 0.9 })}</g>`;

  body += `<circle cx="${PAD + 4}" cy="37" r="4" fill="${C.live}"/>`;
  body += text(PAD + 16, 41.5, 'CURRENTLY BUILDING', { size: 11.5, weight: 600, fill: C.text3, spacing: 1.2 });
  const leftWidth = W - PAD * 2 - statWidth * 2 - 16;
  const nameText = ellipsize(projectName, leftWidth, 21, 600);
  const nameWidth = measure(nameText, 21, 600);
  body += text(PAD, 76, nameText, { size: 21, weight: 600 });
  if (tagline && nameWidth + 40 < leftWidth) {
    body += text(PAD + nameWidth + 12, 76, ellipsize(tagline, leftWidth - nameWidth - 12, 15, 400), { size: 15, fill: C.text2 });
  }

  const stats = [
    { label: 'LAST 30 DAYS', value: plural(recentContributions, 'contribution') },
    { label: 'LAST UPDATE', value: updated },
  ];
  stats.forEach((stat, i) => {
    const x = W - PAD - i * statWidth;
    body += text(x, 41.5, stat.label, { size: 11.5, weight: 600, fill: C.text3, spacing: 1.2, anchor: 'end' });
    body += text(x, 74, stat.value, { size: 17, weight: 600, anchor: 'end' });
  });

  return document({
    width: W,
    height: H,
    title: `Currently building ${projectName}`,
    description: `Currently building ${projectName}${tagline ? `, ${tagline}` : ''}. Last update ${updated}. ${plural(recentContributions, 'contribution')} in the last 30 days.`,
    defs,
    body,
  });
}

/* ------------------------------------------------------------------ project */

export function projectCard(project, { featured, updated, language }) {
  const W = 880;
  const PAD = 28;
  const X = 96;
  const TW = W - X - PAD;
  const kindColor = statusColor(project.status.kind);

  let y = 28;
  let body = '';
  const markup = project.glyph ? sanitizeShapes(project.glyph) : GLYPHS[project.icon] || GLYPHS.code;
  body += glyph(markup, PAD, 30, 44);

  const statusLabel = project.status.label || '';
  const statusWidth = statusLabel ? measure(statusLabel, 12.5, 600) + 16 : 0;
  body += text(X, y + 20, ellipsize(project.name, TW - statusWidth - 20, 22, 600), { size: 22, weight: 600 });
  if (statusLabel) {
    body += `<circle cx="${n(W - PAD - statusWidth + 4)}" cy="${y + 11}" r="4" fill="${kindColor}"/>`;
    body += text(W - PAD, y + 15.5, statusLabel, { size: 12.5, weight: 600, fill: C.text2, anchor: 'end' });
  }
  y += 20;

  if (project.tagline) {
    y += 26;
    body += text(X, y, ellipsize(project.tagline, TW, 15.5, 400), { size: 15.5, fill: C.accent });
  }

  const summaryLines = wrap(project.summary, TW, 15, 400, featured ? 4 : 3);
  y += 8;
  for (const line of summaryLines) {
    y += 23;
    body += text(X, y, line, { size: 15, fill: C.text });
  }

  if (featured && project.points.length) {
    y += 8;
    for (const point of project.points.slice(0, 3)) {
      const lines = wrap(point, TW - 18, 14, 400, 2);
      lines.forEach((line, i) => {
        y += 21;
        if (i === 0) body += `<circle cx="${X + 4}" cy="${y - 4.5}" r="2.4" fill="none" stroke="${C.text3}" stroke-width="1.2"/>`;
        body += text(X + 16, y, line, { size: 14, fill: C.text2 });
      });
      y += 2;
    }
  }

  if (project.stack) {
    y += 27;
    body += text(X, y, ellipsize(project.stack, TW, 13.5, 400), { size: 13.5, fill: C.text3 });
  }

  const meta = [updated && `Updated ${updated}`, language && `Mostly ${language}`].filter(Boolean).join('  ·  ');
  if (meta) {
    y += 20;
    body += `<line x1="${X}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.line}" stroke-opacity="0.12"/>`;
    y += 24;
    body += text(X, y, meta, { size: 12.5, fill: C.text3 });
  }

  const H = Math.ceil(y + 24);
  const decoration = `<g clip-path="url(#frame)">${ridge({ x: W - 260, y: H - 34, width: 260, height: 34, seed: `card-${project.name}`, peaks: 6, fill: C.surface2, opacity: 0.75 })}</g>`;
  const description = [project.tagline, project.summary, project.stack && `Built with ${project.stack}.`, statusLabel && `Status: ${statusLabel}.`]
    .filter(Boolean).join(' ');

  return document({
    width: W,
    height: H,
    title: project.name,
    description,
    defs: clipFrame('frame', W, H),
    body: cardFrame(W, H) + decoration + body,
  });
}

/* ------------------------------------------------------------------ skills */

export function skillsCard(groups) {
  const W = 880;
  const PAD = 28;
  const labelWidth = 176;
  const chipsX = PAD + labelWidth;
  const chipsWidth = W - chipsX - PAD;
  const chipH = 30;
  const gap = 8;

  let y = 26;
  let body = '';
  groups.forEach((group, index) => {
    const titleLines = wrap(group.title.toUpperCase(), labelWidth - 16, 12, 600, 2);
    titleLines.forEach((line, i) => {
      body += text(PAD, y + 20 + i * 17, line, { size: 12, weight: 600, fill: C.accent, spacing: 1.1 });
    });

    let cx = chipsX;
    let cy = y;
    for (const item of group.items) {
      const w = Math.ceil(measure(item.name, 13.5, 400) + 26);
      if (cx + w > chipsX + chipsWidth && cx > chipsX) {
        cx = chipsX;
        cy += chipH + gap;
      }
      body += `<rect x="${cx + 0.5}" y="${cy + 0.5}" width="${w - 1}" height="${chipH - 1}" rx="6" fill="${C.surface2}" stroke="${C.line}" stroke-opacity="0.12"/>`;
      body += text(cx + 13, cy + 19.5, item.name, { size: 13.5, fill: C.text });
      cx += w + gap;
    }
    const groupHeight = Math.max(cy + chipH - y, titleLines.length * 17 + 8);
    y += groupHeight;
    if (index < groups.length - 1) {
      y += 16;
      body += `<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.line}" stroke-opacity="0.1"/>`;
      y += 16;
    }
  });

  const H = Math.ceil(y + 26);
  const description = groups.map((g) => `${g.title}: ${g.items.map((i) => i.name).join(', ')}.`).join(' ');
  return document({ width: W, height: H, title: 'Skills', description, body: cardFrame(W, H) + body });
}

/* ------------------------------------------------------------------ activity */

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LANGUAGE_COLORS = [C.accent, C.live, C.progress, '#8ecbff', '#f2a7c3', C.text3];

function weeklyTotals(days) {
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    weeks.push({ start: chunk[0].date, total: chunk.reduce((sum, d) => sum + d.count, 0) });
  }
  return weeks;
}

export function streaks(days) {
  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = day.count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  const reversed = [...days].reverse();
  if (reversed.length && reversed[0].count === 0) reversed.shift();
  let current = 0;
  for (const day of reversed) {
    if (day.count === 0) break;
    current += 1;
  }
  return { current, longest, activeDays: days.filter((d) => d.count > 0).length };
}

export function activityCard({ days, languages }) {
  const W = 880;
  const PAD = 28;
  const chartWidth = W - PAD * 2;
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const { current, longest, activeDays } = streaks(days);
  const weeks = weeklyTotals(days);
  const max = Math.max(1, ...weeks.map((w) => w.total));

  let body = '';
  body += text(PAD, 41.5, 'CONTRIBUTIONS IN THE LAST YEAR', { size: 11.5, weight: 600, fill: C.text3, spacing: 1.2 });
  body += text(PAD, 84, total.toLocaleString('en-US'), { size: 34, weight: 600 });

  const stats = [
    { label: 'ACTIVE DAYS', value: plural(activeDays, 'day') },
    { label: 'LONGEST STREAK', value: plural(longest, 'day') },
    { label: 'CURRENT STREAK', value: plural(current, 'day') },
  ];
  stats.forEach((stat, i) => {
    const x = W - PAD - i * 160;
    body += text(x, 41.5, stat.label, { size: 11.5, weight: 600, fill: C.text3, spacing: 1.2, anchor: 'end' });
    body += text(x, 76, stat.value, { size: 19, weight: 600, anchor: 'end' });
  });

  // Mountain ridge: one peak per week, height grows with the week's contributions.
  // Quiet weeks become low foothills so the range never looks like a flat line.
  const base = 236;
  const maxHeight = 100;
  const step = chartWidth / Math.max(1, weeks.length - 1);
  const jitter = seededRandom('activity-ridge');
  const heightFor = (value) => (value <= 0 ? 2 + jitter() * 5 : 10 + (maxHeight - 10) * Math.sqrt(value / max));
  const main = weeks.map((w, i) => [PAD + i * step, base - heightFor(w.total)]);
  const far = [];
  for (let i = 0; i < weeks.length; i += 3) {
    const window = weeks.slice(Math.max(0, i - 4), i + 5);
    const avg = window.reduce((s, x) => s + x.total, 0) / window.length;
    far.push([PAD + i * step, base - 16 - heightFor(avg) * 0.85 - jitter() * 10]);
  }
  far.push([PAD + chartWidth, far[far.length - 1][1]]);
  const line = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)},${n(y)}`).join(' ');
  const close = ` L${n(PAD + chartWidth)},${base} L${PAD},${base} Z`;
  const mainPath = line(main);

  body += `<path d="${line(far)}${close}" fill="#17223a"/>`;
  body += `<path d="${mainPath}${close}" fill="url(#ridgeFill)"/>`;
  // Snow on the highest peaks.
  main.forEach(([x, y], i) => {
    const left = main[i - 1];
    const right = main[i + 1];
    if (!left || !right || base - y < maxHeight * 0.55 || y > left[1] || y > right[1]) return;
    const along = (to, t) => [x + (to[0] - x) * t, y + (to[1] - y) * t];
    const a = along(left, 0.24);
    const b = along(right, 0.24);
    const dip = [x + (b[0] - a[0]) * 0.1, Math.max(a[1], b[1]) - 2];
    body += `<path d="M${n(a[0])},${n(a[1])} L${n(x)},${n(y)} L${n(b[0])},${n(b[1])} L${n(dip[0])},${n(dip[1])} Z" fill="${C.text}" fill-opacity="0.82"/>`;
  });
  body += `<path d="${mainPath}" fill="none" stroke="${C.accent}" stroke-width="1.5" stroke-linejoin="round"/>`;

  // A few groves of pines along the foot of the range.
  const grove = seededRandom('activity-groves');
  for (let g = 0; g < 5; g += 1) {
    const center = PAD + 40 + grove() * (chartWidth - 80);
    body += pines({ x: center - 34, y: base, width: 68, count: 6 + Math.floor(grove() * 4), seed: `grove-${g}`, fill: C.ground, minHeight: 7, maxHeight: 14 });
  }

  // Lake with the ridge reflected in it.
  const lakeDepth = 34;
  body += `<rect x="${PAD}" y="${base}" width="${chartWidth}" height="${lakeDepth}" fill="url(#lake)"/>`;
  body += `<g clip-path="url(#lakeClip)"><path d="${mainPath}${close}" fill="${C.accent}" fill-opacity="0.12" transform="matrix(1 0 0 -0.42 0 ${n(base * 1.42)})"/></g>`;
  body += `<line x1="${PAD}" y1="${base}" x2="${PAD + chartWidth}" y2="${base}" stroke="${C.accent}" stroke-opacity="0.35"/>`;
  [[0.08, 0.38, 11], [0.46, 0.8, 19], [0.22, 0.6, 27]].forEach(([from, to, dy]) => {
    body += `<line x1="${n(PAD + chartWidth * from)}" y1="${base + dy}" x2="${n(PAD + chartWidth * to)}" y2="${base + dy}" stroke="${C.line}" stroke-opacity="0.12" stroke-dasharray="14 10"/>`;
  });

  // Busiest week marker.
  const peakIndex = weeks.reduce((best, w, i) => (w.total > weeks[best].total ? i : best), 0);
  if (weeks[peakIndex].total > 0) {
    const [px, py] = main[peakIndex];
    const label = `Busiest week: ${plural(weeks[peakIndex].total, 'contribution')}`;
    const anchor = px > W - 200 ? 'end' : px < 200 ? 'start' : 'middle';
    body += `<circle cx="${n(px)}" cy="${n(py)}" r="3.5" fill="${C.accent}"/>`;
    body += text(px + (anchor === 'start' ? -4 : anchor === 'end' ? 4 : 0), Math.max(py - 11, 112), label, { size: 11.5, weight: 600, fill: C.text2, anchor });
  }

  // Month labels.
  let lastX = -100;
  weeks.forEach((w, i) => {
    const date = new Date(`${w.start}T00:00:00Z`);
    const dayOfMonth = date.getUTCDate();
    if (dayOfMonth <= 7) {
      const x = PAD + i * step;
      if (x - lastX >= 44 && x < W - PAD - 10) {
        body += text(x, base + lakeDepth + 20, MONTH_NAMES[date.getUTCMonth()], { size: 11, fill: C.text3 });
        lastX = x;
      }
    }
  });

  let y = base + lakeDepth + 58;
  if (languages.length) {
    body += text(PAD, y, 'LANGUAGES ACROSS PUBLIC REPOSITORIES', { size: 11.5, weight: 600, fill: C.text3, spacing: 1.2 });
    y += 14;
    let x = PAD;
    let bar = '';
    languages.forEach((lang, i) => {
      const w = (chartWidth * lang.percent) / 100;
      bar += `<rect x="${n(x)}" y="${y}" width="${n(Math.max(w, 0))}" height="8" fill="${LANGUAGE_COLORS[i % LANGUAGE_COLORS.length]}"/>`;
      x += w;
    });
    body += `<g clip-path="url(#barClip)">${bar}</g>`;
    y += 34;
    let lx = PAD;
    languages.forEach((lang, i) => {
      const label = `${lang.name} ${lang.percent < 1 ? '<1' : Math.round(lang.percent)}%`;
      const w = measure(label, 13, 400) + 14;
      if (lx + w > W - PAD) {
        lx = PAD;
        y += 22;
      }
      body += `<circle cx="${n(lx + 4)}" cy="${y - 4.5}" r="4" fill="${LANGUAGE_COLORS[i % LANGUAGE_COLORS.length]}"/>`;
      body += text(lx + 14, y, label, { size: 13, fill: C.text2 });
      lx += w + 22;
    });
  }

  const H = Math.ceil(y + 28);
  const defs = [
    `<linearGradient id="ridgeFill" x1="0" x2="0" y1="${base - maxHeight}" y2="${base}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${C.accent}" stop-opacity="0.4"/><stop offset="1" stop-color="${C.accent}" stop-opacity="0.05"/></linearGradient>`,
    `<linearGradient id="lake" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0c1427"/><stop offset="1" stop-color="${C.surface}"/></linearGradient>`,
    `<clipPath id="lakeClip"><rect x="${PAD}" y="${base}" width="${chartWidth}" height="${lakeDepth}"/></clipPath>`,
    `<clipPath id="barClip"><rect x="${PAD}" y="${base + lakeDepth + 72}" width="${chartWidth}" height="8" rx="4"/></clipPath>`,
  ].join('');

  const languageText = languages.map((l) => `${l.name} ${Math.round(l.percent)}%`).join(', ');
  return document({
    width: W,
    height: H,
    title: 'Contribution activity',
    description: `${plural(total, 'contribution')} in the last year, drawn as a mountain ridge with one peak per week. Current streak ${plural(current, 'day')}, longest streak ${plural(longest, 'day')}, ${plural(activeDays, 'active day')}.${languageText ? ` Languages: ${languageText}.` : ''}`,
    defs,
    body: cardFrame(W, H) + body,
  });
}

export { esc };
