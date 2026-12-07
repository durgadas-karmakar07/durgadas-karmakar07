/**
 * Looks for public repositories that are not on the profile yet and drafts a project entry for each,
 * using GitHub Models (or Gemini when GEMINI_API_KEY is set). Drafts are added to data/profile.json,
 * and the workflow opens a pull request so every new entry is reviewed before it goes live.
 *
 * Outputs (for GitHub Actions): `changed=true` when at least one project was drafted.
 * The pull request description is written to PR_BODY_PATH.
 */
import { appendFile, writeFile } from 'node:fs/promises';
import { normalizeKey, readJson, repoFromUrl, writeJson } from './lib/util.mjs';
import { listRepos, rest } from './lib/github.mjs';

const TOKEN = process.env.GITHUB_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const PR_BODY_PATH = process.env.PR_BODY_PATH || 'pr-body.md';

const STARTER_README = [
  /This template provides a minimal setup to get React working in Vite/i,
  /This is a \[Next\.js\]\(https:\/\/nextjs\.org\) project bootstrapped with/i,
  /Getting Started with Create React App/i,
  /A new Flutter project\./i,
];

async function repoContext(user, repo) {
  const [languages, entries, readme] = await Promise.all([
    rest(`/repos/${user}/${repo.name}/languages`, { allow404: true }),
    rest(`/repos/${user}/${repo.name}/contents`, { allow404: true }),
    rest(`/repos/${user}/${repo.name}/readme`, { raw: true, allow404: true }),
  ]);
  const files = Array.isArray(entries) ? entries.map((e) => `${e.name}${e.type === 'dir' ? '/' : ''}`) : [];
  const manifests = [];
  const manifestPaths = ['package.json', 'pubspec.yaml', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml']
    .filter((name) => files.includes(name));
  for (const dir of ['client', 'server', 'frontend', 'backend', 'app', 'web', 'api']) {
    if (files.includes(`${dir}/`)) manifestPaths.push(`${dir}/package.json`, `${dir}/requirements.txt`, `${dir}/pyproject.toml`);
  }
  for (const path of manifestPaths) {
    const content = await rest(`/repos/${user}/${repo.name}/contents/${path}`, { raw: true, allow404: true });
    if (content) manifests.push(`[${path}]\n${content.slice(0, 1200)}`);
  }
  const readmeText = readme ? readme.slice(0, 4500) : '';
  const urls = new Set();
  if (repo.homepage && /^https?:\/\//.test(repo.homepage.trim())) urls.add(repo.homepage.trim().replace(/\/$/, ''));
  for (const match of readmeText.matchAll(/https?:\/\/[^\s)<>\]"']+/g)) {
    const url = match[0].replace(/[).,;]+$/, '');
    if (/(netlify\.app|vercel\.app|onrender\.com|github\.io|pages\.dev|web\.app|firebaseapp\.com|play\.google\.com)/i.test(url)) urls.add(url.replace(/\/$/, ''));
  }
  return {
    name: repo.name,
    url: repo.html_url,
    description: repo.description || '',
    languages: Object.keys(languages || {}),
    topics: repo.topics || [],
    files,
    manifests,
    readme: readmeText,
    liveUrls: [...urls],
  };
}

function looksEmpty(ctx) {
  if (ctx.files.length === 0) return true;
  const realReadme = ctx.readme.trim().length > 80 && !STARTER_README.some((pattern) => pattern.test(ctx.readme));
  return !realReadme && !ctx.description && ctx.manifests.length === 0;
}

function buildPrompt(ctx, examples) {
  return `You write project entries for the GitHub profile of Durgadas Karmakar, a final-year B.Tech IT student.

Existing entries (match their tone: plain, concrete, honest, no marketing words):
${examples}

Repository to evaluate:
- Name: ${ctx.name}
- URL: ${ctx.url}
- Description: ${ctx.description || '(none)'}
- Languages: ${ctx.languages.join(', ') || '(none)'}
- Topics: ${ctx.topics.join(', ') || '(none)'}
- Root files: ${ctx.files.join(', ')}
- Candidate live URLs: ${ctx.liveUrls.join(', ') || '(none)'}
- Manifests:
${ctx.manifests.join('\n') || '(none)'}
- README excerpt:
"""
${ctx.readme || '(no README)'}
"""

Rules:
1. "decision": "include" for a real software project worth showing; "skip" for data, asset, partner or config repositories, practice repositories or portfolio sites; "defer" when the repository is only starter code.
2. "name": the project's display name.
3. "tagline": at most 60 characters, what it is (for example "QR ordering for small cafés").
4. "summary": one or two sentences, at most 220 characters, describing what a user can do with it. No emojis, no pipes, no words like "seamless", "cutting-edge" or "revolutionary".
5. "stack": 3 to 5 core technologies, comma separated. No linters or build tools.
6. "liveUrl": only one of the candidate live URLs if it is the real public app, otherwise null. Never invent a URL.
7. "inProgress": true unless the README clearly says the project is finished.

Reply with JSON only:
{"decision":"include|skip|defer","name":"","tagline":"","summary":"","stack":"","liveUrl":null,"inProgress":true,"reason":""}`;
}

function parseJson(text) {
  return JSON.parse(String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
}

async function askGitHubModels(prompt) {
  for (const model of ['openai/gpt-4.1-mini', 'openai/gpt-4o-mini']) {
    try {
      const response = await fetch('https://models.github.ai/inference/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You are a careful technical editor. Reply with valid JSON only.' },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      return parseJson(data.choices[0].message.content);
    } catch (error) {
      console.warn(`  GitHub Models (${model}) failed: ${error.message}`);
    }
  }
  return null;
}

async function askGemini(prompt) {
  for (const model of ['gemini-2.5-flash', 'gemini-flash-latest']) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      return parseJson(data.candidates[0].content.parts[0].text);
    } catch (error) {
      console.warn(`  Gemini (${model}) failed: ${error.message}`);
    }
  }
  return null;
}

async function draft(prompt) {
  if (TOKEN) {
    const result = await askGitHubModels(prompt);
    if (result) return result;
  }
  if (GEMINI_API_KEY) return askGemini(prompt);
  return null;
}

const clean = (value, max) => String(value || '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

async function main() {
  const profile = await readJson('data/profile.json');
  const state = await readJson('data/suggestions.json');
  const portfolio = await readJson('data/portfolio.json');
  const user = profile.github;

  const known = new Set([
    ...state.ignore,
    ...profile.ignoreRepos,
    ...Object.keys(profile.repoLabels),
    ...[...portfolio.projects, ...profile.projects.extra].flatMap((p) => (p.links || []).map((l) => repoFromUrl(l.url, user))).filter(Boolean),
  ].map(normalizeKey));

  const repos = await listRepos(user);
  const candidates = repos.filter((repo) => {
    if (repo.archived || known.has(normalizeKey(repo.name))) return false;
    const skipped = state.skipped[repo.name];
    return !(skipped && skipped.pushedAt === repo.pushed_at);
  });
  console.log(candidates.length ? `New repositories: ${candidates.map((r) => r.name).join(', ')}` : 'No new repositories.');

  const examples = [...portfolio.projects, ...profile.projects.extra]
    .slice(0, 6)
    .map((p) => `- ${p.name} | ${p.tagline} | ${p.summary} | ${p.stack}`)
    .join('\n');

  const added = [];
  const skipped = [];
  for (const repo of candidates) {
    const ctx = await repoContext(user, repo);
    if (looksEmpty(ctx)) {
      console.log(`  ${repo.name}: only starter code so far, checking again later.`);
      continue;
    }
    const result = await draft(buildPrompt(ctx, examples));
    if (!result) {
      console.warn(`  ${repo.name}: no model answered; set GEMINI_API_KEY or check GitHub Models access.`);
      continue;
    }
    const decision = String(result.decision || '').toLowerCase();
    if (decision === 'skip') {
      state.skipped[repo.name] = { reason: clean(result.reason, 200), pushedAt: repo.pushed_at };
      skipped.push({ name: repo.name, reason: clean(result.reason, 200) });
      continue;
    }
    if (decision !== 'include') continue;

    const liveUrl = ctx.liveUrls.find((url) => url.toLowerCase() === String(result.liveUrl || '').replace(/\/$/, '').toLowerCase()) || null;
    const summary = clean(result.summary, 240);
    if (!summary) continue;
    const name = clean(result.name || repo.name, 60);
    const entry = {
      name,
      status: liveUrl && !result.inProgress ? { kind: 'live', label: 'Live' } : { kind: 'progress', label: 'In progress' },
      tagline: clean(result.tagline, 70),
      summary,
      points: [],
      stack: clean(result.stack, 120),
      links: [
        ...(liveUrl ? [{ label: /play\.google\.com/.test(liveUrl) ? 'Google Play' : 'Live demo', url: liveUrl }] : []),
        { label: 'Source code', url: repo.html_url },
      ],
      icon: 'code',
    };
    profile.projects.extra.push(entry);
    // New projects go just above the last one in the list (the first project I built stays at the bottom).
    const order = profile.projects.order;
    order.splice(Math.max(order.length - 1, 0), 0, name);
    added.push(entry);
    console.log(`  Drafted ${name}: ${entry.tagline}`);
  }

  const changed = added.length > 0;
  if (changed) {
    await writeJson('data/profile.json', profile);
    await writeJson('data/suggestions.json', state);
    const body = [
      'New public repositories were found. Each one has a drafted entry in `data/profile.json`.',
      'Edit the text on this branch if needed, then merge to publish it on the profile.',
      '',
      ...added.map((p) => [
        `### ${p.name}`,
        `- **Tagline:** ${p.tagline}`,
        `- **Summary:** ${p.summary}`,
        `- **Stack:** ${p.stack}`,
        `- **Status:** ${p.status.label}`,
        `- **Links:** ${p.links.map((l) => `[${l.label}](${l.url})`).join(', ')}`,
        '',
      ].join('\n')),
      ...(skipped.length ? ['### Not added', ...skipped.map((s) => `- ${s.name}: ${s.reason}`), ''] : []),
    ].join('\n');
    await writeFile(PR_BODY_PATH, body, 'utf8');
  }
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}

main().catch((error) => {
  console.error(`Suggestion run failed: ${error.message}`);
  process.exit(1);
});
