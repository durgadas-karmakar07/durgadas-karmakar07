/**
 * Builds README.md and the SVG cards in assets/generated/.
 *
 *   1. Reads the portfolio page, so projects, experience, skills and certificates match the site.
 *   2. Reads live data from GitHub: repositories, languages and the contribution calendar.
 *   3. Picks today's header photo from the portfolio's photo set.
 *   4. Renders the cards and writes README.md from templates/README.md.
 *
 * Run locally with `npm run build`. A GITHUB_TOKEN is optional locally and is provided in GitHub Actions.
 */
import { readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  dayNumber, formatDate, formatDateTime, fromRoot, normalizeKey, readJson, readText, repoFromUrl,
  shortenDate, slugify, writeJson, writeText,
} from './lib/util.mjs';
import { fetchPortfolio } from './lib/portfolio.mjs';
import { contributionCalendar, listRepos, repoLanguages } from './lib/github.mjs';
import { loadPhoto, pickPlace } from './lib/scene.mjs';
import { activityCard, bannerCard, esc, linkPill, nowCard, projectCard, skillsCard } from './lib/cards.mjs';

const OUT_DIR = 'assets/generated';

async function loadPortfolio(config) {
  try {
    const data = await fetchPortfolio(config);
    await writeJson('data/portfolio.json', data);
    console.log(`Portfolio: read ${data.projects.length} projects, ${data.certifications.length} certificates, ${data.places.length} places.`);
    return data;
  } catch (error) {
    console.warn(`Portfolio: ${error.message}. Using the last saved copy in data/portfolio.json.`);
    return readJson('data/portfolio.json');
  }
}

function mergeProjects(portfolio, profile) {
  const list = portfolio.projects.map((project) => ({ ...project }));
  for (const extra of profile.projects.extra) {
    const index = list.findIndex((p) => normalizeKey(p.name) === normalizeKey(extra.name));
    if (index >= 0) list[index] = { ...list[index], ...extra };
    else list.push({ points: [], links: [], ...extra });
  }
  const hidden = new Set(profile.projects.hidden.map(normalizeKey));
  const order = profile.projects.order.map(normalizeKey);
  const rank = (project) => {
    const index = order.indexOf(normalizeKey(project.name));
    return index === -1 ? order.length : index;
  };
  return list
    .filter((project) => !hidden.has(normalizeKey(project.name)))
    .map((project, index) => ({ project, index }))
    .sort((a, b) => rank(a.project) - rank(b.project) || a.index - b.index)
    .map(({ project }) => ({
      ...project,
      repo: project.repo || project.links.map((link) => repoFromUrl(link.url, profile.github)).find(Boolean) || null,
    }));
}

function topLanguage(languages, ignore) {
  const entries = Object.entries(languages || {}).filter(([name]) => !ignore.has(name));
  entries.sort((a, b) => b[1] - a[1]);
  return entries.length ? entries[0][0] : '';
}

function languageShare(languagesByRepo, ignore) {
  const totals = {};
  for (const languages of languagesByRepo.values()) {
    for (const [name, bytes] of Object.entries(languages)) {
      if (!ignore.has(name)) totals[name] = (totals[name] || 0) + bytes;
    }
  }
  const sum = Object.values(totals).reduce((a, b) => a + b, 0);
  if (!sum) return [];
  const ranked = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 5).map(([name, bytes]) => ({ name, percent: (bytes / sum) * 100 }));
  const rest = 100 - top.reduce((a, b) => a + b.percent, 0);
  if (rest >= 0.5) top.push({ name: 'Other', percent: rest });
  return top;
}

function fillTemplate(template, values) {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`templates/README.md uses an unknown value: ${key}`);
    return values[key];
  });
}

const absolute = (base, path) => (/^https?:\/\//.test(path) ? path : `${base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`);
const mdEscape = (value) => String(value).replace(/([\\`*_[\]|<>])/g, '\\$1');

async function main() {
  const now = new Date();
  const profile = await readJson('data/profile.json');
  const tz = profile.timezone;
  const user = profile.github;
  const ignoreLanguages = new Set(profile.languages.ignore);
  const ignoreRepos = new Set(profile.ignoreRepos.map(normalizeKey));

  const portfolio = await loadPortfolio(profile.portfolio);
  const projects = mergeProjects(portfolio, profile);

  console.log('GitHub: reading repositories, languages and contributions.');
  const repos = await listRepos(user);
  const repoByKey = new Map(repos.map((repo) => [normalizeKey(repo.name), repo]));
  const languagesByRepo = new Map();
  for (const repo of repos) {
    if (ignoreRepos.has(normalizeKey(repo.name))) continue;
    languagesByRepo.set(repo.name, await repoLanguages(user, repo.name));
  }
  const days = await contributionCalendar(user);

  // Repositories that belong to a project (for example a partner app or a data repo) count towards its last update.
  const labelFor = (repoName) => profile.repoLabels[repoName] || projects.find((p) => p.repo === repoName)?.name || repoName;
  const lastUpdate = new Map();
  for (const repo of repos) {
    const label = normalizeKey(labelFor(repo.name));
    const pushed = new Date(repo.pushed_at);
    if (!lastUpdate.has(label) || lastUpdate.get(label) < pushed) lastUpdate.set(label, pushed);
  }

  const files = new Map();

  // Banner with today's place.
  const scene = pickPlace(portfolio.places, dayNumber(now, tz));
  const photo = scene ? await loadPhoto(scene.place, profile.portfolio) : null;
  const headline = portfolio.hero.lead.includes(':') ? `${portfolio.hero.lead.split(':')[0].trim()}.` : portfolio.hero.lead;
  files.set('banner.svg', bannerCard({
    name: profile.name,
    role: portfolio.hero.role,
    headline,
    status: portfolio.hero.status,
    photo,
    scene: photo ? scene : null,
  }));

  // Link buttons.
  const googlePlay = projects.flatMap((p) => p.links).find((link) => /google play/i.test(link.label));
  const pills = [
    { file: 'link-portfolio.svg', label: 'Portfolio', iconName: 'mark', url: profile.portfolio.url, primary: true },
    portfolio.hero.resume && { file: 'link-resume.svg', label: 'Resume', iconName: 'download', url: absolute(profile.portfolio.url, portfolio.hero.resume) },
    { file: 'link-linkedin.svg', label: 'LinkedIn', iconName: 'briefcase', url: profile.linkedin },
    { file: 'link-email.svg', label: 'Email', iconName: 'mail', url: `mailto:${profile.email}` },
    googlePlay && { file: 'link-google-play.svg', label: 'Google Play', iconName: 'play', url: googlePlay.url },
  ].filter(Boolean);
  for (const pill of pills) files.set(pill.file, linkPill(pill));

  // What I'm working on right now: the most recently pushed repository.
  const latest = repos.find((repo) => !ignoreRepos.has(normalizeKey(repo.name)));
  const latestLabel = latest ? labelFor(latest.name) : profile.name;
  const latestProject = projects.find((p) => normalizeKey(p.name) === normalizeKey(latestLabel));
  const recentContributions = days.slice(-30).reduce((sum, d) => sum + d.count, 0);
  files.set('now.svg', nowCard({
    projectName: latestLabel,
    tagline: latestProject?.tagline || latest?.description || '',
    updated: latest ? formatDate(new Date(latest.pushed_at), tz) : formatDate(now, tz),
    recentContributions,
  }));

  // Project cards.
  const featuredCount = profile.projects.featured;
  const projectBlocks = [];
  projects.forEach((project, index) => {
    const file = `project-${slugify(project.name)}.svg`;
    const repo = project.repo ? repoByKey.get(normalizeKey(project.repo)) : null;
    const updated = lastUpdate.get(normalizeKey(project.name)) || (repo ? new Date(repo.pushed_at) : null);
    const language = repo ? topLanguage(languagesByRepo.get(repo.name), ignoreLanguages) : '';
    files.set(file, projectCard(project, {
      featured: index < featuredCount,
      updated: updated ? formatDate(updated, tz) : '',
      language,
    }));
    const primary = project.links[0]?.url || `https://github.com/${user}`;
    const links = project.links.map((link) => `<a href="${esc(link.url)}">${esc(link.label)}</a>`).join(' &nbsp;·&nbsp; ');
    const alt = `${project.name}: ${project.tagline || project.summary}`;
    projectBlocks.push(`<a href="${esc(primary)}"><img src="${OUT_DIR}/${file}" width="100%" alt="${esc(alt)}"></a>\n<p>${links}</p>`);
  });

  // Skills and activity.
  files.set('skills.svg', skillsCard(portfolio.skills));
  const languages = languageShare(languagesByRepo, ignoreLanguages);
  files.set('activity.svg', activityCard({ days, languages }));

  // README sections.
  const experience = portfolio.experience.map((entry) => [
    `**${mdEscape(entry.role)}**<br>`,
    `${mdEscape(entry.org)}<br>`,
    `<sub>${esc(entry.dates)}</sub>`,
    '',
    ...entry.points.map((point) => `- ${mdEscape(point)}`),
  ].join('\n')).join('\n\n');

  const education = portfolio.about.education
    .map((entry) => `- **${mdEscape(entry.title)}**, ${mdEscape(entry.place)} (${mdEscape(entry.years)})`)
    .join('\n');

  const certifications = portfolio.certifications.map((cert) => {
    const parts = [`**${mdEscape(cert.name)}**`, [cert.issuer, shortenDate(cert.date)].filter(Boolean).map(mdEscape).join(', ')];
    const extras = [];
    if (cert.image) extras.push(`[View certificate](${absolute(profile.portfolio.url, cert.image)})`);
    if (cert.verify) extras.push(`[Verify](${cert.verify})`);
    if (cert.id) extras.push(`Credential ID \`${cert.id}\``);
    if (!cert.image && cert.note) extras.push(mdEscape(cert.note));
    return `- ${parts.filter(Boolean).join(' · ')}${extras.length ? `<br><sub>${extras.join(' · ')}</sub>` : ''}`;
  }).join('\n');

  const host = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const linkedinHandle = profile.linkedin.replace(/\/$/, '').split('/').pop();
  const contact = [
    mdEscape(portfolio.contact.intro || 'Open to internships and graduate roles.'),
    '',
    [
      `**Email** [${profile.email}](mailto:${profile.email})`,
      `**LinkedIn** [${linkedinHandle}](${profile.linkedin})`,
      `**Portfolio** [${host(profile.portfolio.url)}](${profile.portfolio.url})`,
    ].join(' &nbsp;·&nbsp; '),
    '',
    `<sub>${esc(profile.location)}</sub>`,
  ].join('\n');

  const photoCredit = photo && scene
    ? `Header photo: ${esc(scene.place.name)}, ${esc(scene.place.region)}. Photo by ${esc(scene.place.credit)}, <a href="${esc(scene.place.source)}">${esc(scene.place.license)}</a>. A different place from my portfolio is shown each day. `
    : '';
  const footer = `${photoCredit}Last refreshed ${formatDateTime(now, tz)}.`;

  const readme = fillTemplate(await readText('templates/README.md'), {
    portfolioUrl: profile.portfolio.url,
    bannerAlt: esc(`${profile.name}, ${portfolio.hero.role}. ${headline}`),
    linkPills: pills.map((pill) => `  <a href="${esc(pill.url)}"><img src="${OUT_DIR}/${pill.file}" height="38" alt="${esc(pill.label)}"></a>`).join('&nbsp;\n'),
    nowAlt: esc(`Currently building ${latestLabel}.`),
    about: portfolio.about.paragraphs.map(mdEscape).join('\n\n'),
    projects: projectBlocks.join('\n\n'),
    experience,
    education,
    skillsAlt: esc(portfolio.skills.map((g) => `${g.title}: ${g.items.map((i) => i.name).join(', ')}`).join('. ')),
    certifications,
    activityAlt: esc(`${days.reduce((s, d) => s + d.count, 0)} contributions in the last year.`),
    contact,
    footer,
  });

  // Write everything only after all cards rendered, and remove cards that are no longer used.
  const outDir = fileURLToPath(fromRoot(`${OUT_DIR}/`));
  await mkdir(outDir, { recursive: true });
  for (const existing of await readdir(outDir)) {
    if (!files.has(existing)) await rm(new URL(existing, fromRoot(`${OUT_DIR}/`)));
  }
  for (const [name, content] of files) await writeFile(new URL(name, fromRoot(`${OUT_DIR}/`)), content, 'utf8');
  await writeText('README.md', readme);

  console.log(`Done: README.md and ${files.size} cards. Header photo: ${photo && scene ? scene.place.name : 'drawn landscape'}.`);
}

main().catch((error) => {
  console.error(`Build failed: ${error.message}`);
  process.exit(1);
});
