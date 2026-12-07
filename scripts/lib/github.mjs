import { fetchWithRetry } from './util.mjs';

const API = 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

function headers(accept = 'application/vnd.github+json') {
  const h = { Accept: accept, 'User-Agent': 'profile-readme-builder', 'X-GitHub-Api-Version': '2022-11-28' };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}

export async function rest(path, { raw = false, allow404 = false } = {}) {
  const response = await fetchWithRetry(`${API}${path}`, {
    headers: headers(raw ? 'application/vnd.github.raw' : 'application/vnd.github+json'),
  });
  if (allow404 && response.status === 404) return null;
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub API ${path} returned HTTP ${response.status}: ${body.slice(0, 200)}`);
  }
  return raw ? response.text() : response.json();
}

export async function graphql(query, variables) {
  if (!TOKEN) throw new Error('GraphQL needs a token');
  const response = await fetchWithRetry(`${API}/graphql`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json();
  if (!response.ok || body.errors) {
    throw new Error(`GitHub GraphQL failed: ${JSON.stringify(body.errors || body).slice(0, 200)}`);
  }
  return body.data;
}

/** Public, non-fork repositories owned by the user, most recently pushed first. */
export async function listRepos(user) {
  const repos = await rest(`/users/${user}/repos?per_page=100&type=owner&sort=pushed`);
  return repos.filter((repo) => !repo.fork && !repo.private);
}

export async function repoLanguages(user, repo) {
  return (await rest(`/repos/${user}/${repo}/languages`, { allow404: true })) || {};
}

/**
 * Daily contribution counts for the last year: [{ date: 'YYYY-MM-DD', count }].
 * Uses GraphQL when a token is available, and the public contribution calendar page otherwise.
 */
export async function contributionCalendar(user) {
  if (TOKEN) {
    try {
      const data = await graphql(
        `query($login: String!) {
          user(login: $login) {
            contributionsCollection {
              contributionCalendar {
                weeks { contributionDays { date contributionCount } }
              }
            }
          }
        }`,
        { login: user },
      );
      const weeks = data.user.contributionsCollection.contributionCalendar.weeks;
      return weeks.flatMap((week) => week.contributionDays.map((day) => ({ date: day.date, count: day.contributionCount })));
    } catch (error) {
      console.warn(`  GraphQL calendar unavailable (${error.message}); reading the public calendar page.`);
    }
  }
  return scrapeCalendar(user);
}

async function scrapeCalendar(user) {
  const response = await fetchWithRetry(`https://github.com/users/${user}/contributions`, {
    headers: { 'User-Agent': 'profile-readme-builder', Accept: 'text/html' },
  });
  if (!response.ok) throw new Error(`Contribution calendar returned HTTP ${response.status}`);
  const page = await response.text();

  const days = new Map();
  for (const match of page.matchAll(/<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g)) {
    const id = (match[0].match(/\bid="([^"]+)"/) || [])[1];
    if (id) days.set(id, { date: match[1], count: 0 });
  }
  for (const match of page.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const day = days.get(match[1]);
    const count = match[2].match(/^\s*([\d,]+)\s+contribution/);
    if (day && count) day.count = Number(count[1].replace(/,/g, ''));
  }
  const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (list.length < 300) throw new Error('Could not read the contribution calendar');
  return list;
}
