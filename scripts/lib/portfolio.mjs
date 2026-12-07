/**
 * Reads the portfolio page (durgadas-karmakar07/portfolio-2) and turns it into plain data,
 * so the profile README always says the same thing as the portfolio.
 *
 * The parser relies on the portfolio's class names (work-item, timeline-item, cert, ...).
 * If the markup changes and something can no longer be read, build.mjs falls back to the
 * last good copy in data/portfolio.json.
 */
import { fetchWithRetry } from './util.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', eacute: 'é' };

function decode(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

/** Visible text of an HTML fragment, ignoring screen-reader-only spans and icons. */
function textOf(fragment) {
  return decode(
    String(fragment || '')
      .replace(/<span class="visually-hidden">[\s\S]*?<\/span>/g, '')
      .replace(/<svg[\s\S]*?<\/svg>/g, '')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

function section(html, id) {
  const match = html.match(new RegExp(`<section[^>]*\\bid="${id}"[\\s\\S]*?</section>`));
  return match ? match[0] : '';
}

function byClass(html, tag, className) {
  const match = html.match(new RegExp(`<${tag}[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</${tag}>`));
  return match ? match[1] : '';
}

function allByClass(html, tag, className) {
  const pattern = new RegExp(`<${tag}[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</${tag}>`, 'g');
  return [...html.matchAll(pattern)].map((m) => m[1]);
}

/** Splits a list into the chunks that start with `<li class="...className...">`. */
function items(html, className) {
  const parts = html.split(new RegExp(`(?=<li\\b[^>]*class="[^"]*\\b${className}\\b)`));
  return parts.filter((part) => new RegExp(`^<li\\b[^>]*class="[^"]*\\b${className}\\b`).test(part));
}

function listItems(fragment) {
  return [...String(fragment || '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => textOf(m[1])).filter(Boolean);
}

function attr(tagHtml, name) {
  const match = tagHtml.match(new RegExp(`${name}="([^"]*)"`));
  return match ? decode(match[1]) : '';
}

function parseHero(html) {
  const hero = section(html, 'top');
  const roleHtml = byClass(hero, 'h1', 'hero-role').replace(/<span class="hero-title-name">[\s\S]*?<\/span>/, '');
  const resume = (hero.match(/href="([^"]+\.pdf)"/) || [])[1] || '';
  return {
    role: textOf(roleHtml),
    lead: textOf(byClass(hero, 'p', 'hero-lead')),
    status: textOf(byClass(hero, 'p', 'hero-status')),
    resume,
  };
}

function parseWork(html) {
  const work = section(html, 'work');
  return items(work, 'work-item').map((item) => {
    const statusMatch = item.match(/<p class="work-status ([^"]*)">([\s\S]*?)<\/p>/);
    const statusClass = statusMatch ? statusMatch[1] : '';
    const kind = /status-live/.test(statusClass) ? 'live' : /status-progress/.test(statusClass) ? 'progress' : 'code';
    const afterTagline = item.split(/<p class="work-tagline">[\s\S]*?<\/p>/)[1] || '';
    const summary = (afterTagline.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
    const links = [...byClass(item, 'p', 'work-links').matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
      .map((m) => ({ label: textOf(m[2]), url: decode(m[1]) }))
      .filter((link) => link.label && /^https?:\/\//.test(link.url));
    return {
      name: textOf(byClass(item, 'h3', 'work-title')),
      status: { kind, label: textOf(statusMatch ? statusMatch[2] : '') },
      tagline: textOf(byClass(item, 'p', 'work-tagline')),
      summary: textOf(summary),
      points: listItems(byClass(item, 'ul', 'work-points')),
      stack: textOf(byClass(item, 'p', 'work-stack')),
      links,
      glyph: ((item.match(/<svg class="glyph"[^>]*>([\s\S]*?)<\/svg>/) || [])[1] || '').trim(),
    };
  }).filter((project) => project.name);
}

function parseExperience(html) {
  const experience = section(html, 'experience');
  return items(experience, 'timeline-item').map((item) => ({
    dates: textOf(byClass(item, 'p', 'timeline-date')),
    role: textOf(byClass(item, 'h3', 'timeline-role')),
    org: textOf(byClass(item, 'p', 'timeline-org')),
    points: listItems(byClass(item, 'ul', 'timeline-points')),
  })).filter((entry) => entry.role);
}

function parseAbout(html) {
  const about = section(html, 'about');
  const body = byClass(about, 'div', 'about-body');
  const intro = body.split(/<h3/)[0];
  const paragraphs = [...intro.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => textOf(m[1])).filter(Boolean);
  const educationList = (about.match(/<ol class="education">([\s\S]*?)<\/ol>/) || [])[1] || '';
  const education = [...educationList.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => ({
    years: textOf(byClass(m[1], 'p', 'education-years')),
    title: textOf(byClass(m[1], 'p', 'education-title')),
    place: textOf(byClass(m[1], 'p', 'education-place')),
  })).filter((entry) => entry.title);
  const languagesMatch = body.match(/Languages<\/h3>\s*<p>([\s\S]*?)<\/p>/);
  return { paragraphs, education, languages: languagesMatch ? textOf(languagesMatch[1]) : '' };
}

function parseSkills(html) {
  const skills = section(html, 'skills');
  return items(skills.replace(/<div class="skill-group">/g, '<li class="skill-group">'), 'skill-group').map((group) => ({
    title: textOf(byClass(group, 'h3', 'skill-group-title')),
    items: [...group.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((m) => ({ name: textOf(m[1]), where: textOf(m[2]) })),
  })).filter((group) => group.title && group.items.length);
}

function parseCertifications(html) {
  const certs = section(html, 'certifications');
  return items(certs, 'cert').map((item) => {
    const open = item.match(/^<li\b[^>]*>/)[0];
    const name = attr(open, 'data-cert-name');
    if (name) {
      return {
        name,
        issuer: attr(open, 'data-cert-issuer'),
        date: attr(open, 'data-cert-date'),
        id: attr(open, 'data-cert-id'),
        image: attr(open, 'data-cert-img'),
        verify: attr(open, 'data-cert-verify'),
        note: attr(open, 'data-cert-note'),
      };
    }
    const title = textOf(byClass(item, 'p', 'cert-title'));
    const meta = textOf(byClass(item, 'p', 'cert-meta'));
    const [issuer, ...rest] = meta.split('. ');
    return { name: title, issuer: issuer.replace(/\.$/, ''), date: '', id: '', image: '', verify: '', note: rest.join('. ') };
  }).filter((cert) => cert.name);
}

function parseContact(html) {
  const contact = section(html, 'contact');
  return {
    intro: textOf(byClass(contact, 'p', 'section-intro')),
    email: ((contact.match(/href="mailto:([^"]+)"/) || [])[1] || '').trim(),
    linkedin: (contact.match(/href="(https:\/\/www\.linkedin\.com\/[^"]+)"/) || [])[1] || '',
  };
}

function parsePlaces(html) {
  const match = html.match(/<script[^>]*id="places-data"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return [];
  const list = JSON.parse(match[1]);
  return list
    .filter((place) => place && place.id && place.name && place.day && /^assets\/places\/[a-z0-9-]+$/.test(place.day.src || ''))
    .map((place) => ({
      id: place.id,
      name: place.name,
      region: place.region || '',
      slogan: place.slogan || '',
      src: place.day.src,
      credit: place.day.credit || '',
      license: place.day.license || '',
      source: place.day.source || '',
    }));
}

export function parsePortfolio(html) {
  const data = {
    hero: parseHero(html),
    projects: parseWork(html),
    experience: parseExperience(html),
    about: parseAbout(html),
    skills: parseSkills(html),
    certifications: parseCertifications(html),
    contact: parseContact(html),
    places: parsePlaces(html),
  };
  const problems = [];
  if (!data.hero.role) problems.push('hero role');
  if (data.projects.length === 0) problems.push('projects');
  if (data.skills.length === 0) problems.push('skills');
  if (data.places.length === 0) problems.push('places');
  if (problems.length) throw new Error(`Could not read from the portfolio page: ${problems.join(', ')}`);
  return data;
}

export async function fetchPortfolio(config) {
  const url = `https://raw.githubusercontent.com/${config.repo}/${config.branch}/${config.page}`;
  const response = await fetchWithRetry(url, { headers: { 'User-Agent': 'profile-readme-builder' } });
  if (!response.ok) throw new Error(`Portfolio page returned HTTP ${response.status}`);
  return parsePortfolio(await response.text());
}
