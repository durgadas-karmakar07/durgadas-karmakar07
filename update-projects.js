const fs = require('fs');
const path = require('path');

const USERNAME = 'durgadas-karmakar07';
const README_PATH = path.join(__dirname, 'README.md');
const STATE_PATH = path.join(__dirname, '.github', 'projects-state.json');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

const START_MARKER = '<!-- PROJECTS:START -->';
const END_MARKER = '<!-- PROJECTS:END -->';

function normalizeKey(str) {
  return (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function loadState() {
  if (!fs.existsSync(STATE_PATH)) {
    return {
      ignoreRepos: [USERNAME, 'portfolio-2'],
      skippedByAi: {},
    };
  }
  const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8'));
  return {
    ignoreRepos: Array.isArray(parsed.ignoreRepos) ? parsed.ignoreRepos : [USERNAME],
    skippedByAi: parsed.skippedByAi && typeof parsed.skippedByAi === 'object' ? parsed.skippedByAi : {},
  };
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf-8');
}

function parseExistingProjects(readme) {
  const startIdx = readme.indexOf(START_MARKER);
  const endIdx = readme.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('Could not find <!-- PROJECTS:START --> and <!-- PROJECTS:END --> markers in README.md');
  }

  const block = readme.slice(startIdx + START_MARKER.length, endIdx);
  const lines = block
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && l.endsWith('|'));

  const rows = [];
  for (const line of lines) {
    const cells = line
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 4) continue;

    // Skip table header and divider rows
    if (
      cells[0].toLowerCase() === 'project' ||
      cells.every((c) => /^:?-+:?$/.test(c))
    ) {
      continue;
    }

    const [projectCell, whatItDoes, stack, links] = cells;
    const displayName = projectCell.replace(/^\*\*|\*\*$/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    const repoMatch = links.match(
      new RegExp(`github\\.com/${USERNAME}/([A-Za-z0-9._-]+)`, 'i')
    );

    rows.push({
      projectCell,
      displayName,
      whatItDoes,
      stack,
      links,
      repoSlug: repoMatch ? repoMatch[1] : null,
    });
  }

  return rows;
}

function renderProjectsBlock(rows) {
  const header = [
    '| Project | What it does | Stack | Links |',
    '| --- | --- | --- | --- |',
  ];
  const body = rows.map(
    (r) => `| ${r.projectCell} | ${r.whatItDoes} | ${r.stack} | ${r.links} |`
  );
  return `${START_MARKER}\n\n${header.concat(body).join('\n')}\n\n${END_MARKER}`;
}

async function githubFetch(endpoint, raw = false) {
  const headers = {
    Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
    'User-Agent': `${USERNAME}-readme-ai-updater`,
  };
  if (GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
  }

  const res = await fetch(`https://api.github.com${endpoint}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub API ${endpoint} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return raw ? res.text() : res.json();
}

function summarizePackageJson(rawText, label) {
  try {
    const pkg = JSON.parse(rawText);
    const deps = Object.keys(pkg.dependencies || {});
    const devDeps = Object.keys(pkg.devDependencies || {});
    return `[${label}] description: ${pkg.description || 'none'} | dependencies: ${deps.join(', ') || 'none'} | devDependencies: ${devDeps.join(', ') || 'none'}`;
  } catch {
    return null;
  }
}

function extractCandidateLiveUrls(homepage, readmeText) {
  const candidates = new Set();
  const addIfValid = (urlStr, fromHomepage = false) => {
    if (!urlStr) return;
    const cleaned = urlStr.trim().replace(/[).,;]+$/, '');
    try {
      const u = new URL(cleaned);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      const host = u.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') return;

      if (!fromHomepage) {
        if (
          host.includes('shields.io') ||
          host.includes('github.com') ||
          host.includes('githubusercontent.com') ||
          host.includes('linkedin.com') ||
          host.includes('npmjs.com') ||
          host.includes('render.com') ||
          host.startsWith('api.') ||
          u.pathname.toLowerCase().endsWith('-data/') ||
          u.pathname.toLowerCase().endsWith('-data')
        ) {
          return;
        }
      }

      const formatted =
        u.pathname === '/' ? u.toString().replace(/\/$/, '') : u.toString();
      candidates.add(formatted);
    } catch {
      // ignore invalid URLs
    }
  };

  if (homepage) addIfValid(homepage.trim(), true);
  if (readmeText) {
    const urlMatches = readmeText.match(/https?:\/\/[^\s)>\]]+/g) || [];
    for (const m of urlMatches) addIfValid(m, false);
  }
  return Array.from(candidates);
}

async function fetchRepoContext(repo) {
  const [languages, rootEntries, readmeRaw] = await Promise.all([
    githubFetch(`/repos/${USERNAME}/${repo.name}/languages`),
    githubFetch(`/repos/${USERNAME}/${repo.name}/contents`),
    githubFetch(`/repos/${USERNAME}/${repo.name}/readme`, true),
  ]);

  const files = Array.isArray(rootEntries)
    ? rootEntries.map((e) => `${e.name}${e.type === 'dir' ? '/' : ''}`)
    : [];

  const manifests = [];
  const rootSet = new Set(files);

  if (rootSet.has('package.json')) {
    const raw = await githubFetch(`/repos/${USERNAME}/${repo.name}/contents/package.json`, true);
    const summary = raw && summarizePackageJson(raw, 'package.json');
    if (summary) manifests.push(summary);
  }

  for (const subDir of ['client', 'server', 'frontend', 'backend', 'app']) {
    if (rootSet.has(`${subDir}/`)) {
      const subPkg = await githubFetch(
        `/repos/${USERNAME}/${repo.name}/contents/${subDir}/package.json`,
        true
      );
      const summary = subPkg && summarizePackageJson(subPkg, `${subDir}/package.json`);
      if (summary) manifests.push(summary);

      const subPy = await githubFetch(
        `/repos/${USERNAME}/${repo.name}/contents/${subDir}/pyproject.toml`,
        true
      );
      if (subPy) manifests.push(`[${subDir}/pyproject.toml]\n${subPy.slice(0, 1000)}`);

      const subReq = await githubFetch(
        `/repos/${USERNAME}/${repo.name}/contents/${subDir}/requirements.txt`,
        true
      );
      if (subReq) manifests.push(`[${subDir}/requirements.txt]\n${subReq.slice(0, 800)}`);
    }
  }

  for (const extraManifest of ['pubspec.yaml', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod']) {
    if (rootSet.has(extraManifest)) {
      const raw = await githubFetch(`/repos/${USERNAME}/${repo.name}/contents/${extraManifest}`, true);
      if (raw) manifests.push(`[${extraManifest}]\n${raw.slice(0, 1200)}`);
    }
  }

  const readmeExcerpt = readmeRaw ? readmeRaw.slice(0, 4500) : '';
  const candidateLiveUrls = extractCandidateLiveUrls(repo.homepage, readmeExcerpt);

  return {
    name: repo.name,
    htmlUrl: repo.html_url,
    description: repo.description || '',
    homepage: repo.homepage ? repo.homepage.trim() : '',
    primaryLanguage: repo.language || '',
    languages: languages ? Object.keys(languages) : [],
    topics: Array.isArray(repo.topics) ? repo.topics : [],
    files,
    manifests,
    readmeExcerpt,
    candidateLiveUrls,
  };
}

function isBoilerplateOrEmpty(ctx) {
  if (ctx.files.length === 0) return true;
  const hasRealReadme =
    ctx.readmeExcerpt.trim().length > 80 &&
    !/This template provides a minimal setup to get React working in Vite/i.test(ctx.readmeExcerpt) &&
    !/This is a \[Next\.js\]\(https:\/\/nextjs\.org\) project bootstrapped with/i.test(ctx.readmeExcerpt) &&
    !/Getting Started with Create React App/i.test(ctx.readmeExcerpt) &&
    !/A new Flutter project\./i.test(ctx.readmeExcerpt);

  if (!hasRealReadme && !ctx.description && ctx.manifests.length === 0) {
    return true;
  }
  return false;
}

function buildPrompt(ctx, existingRows) {
  const examples = existingRows
    .map(
      (r) => `- ${r.projectCell} | ${r.whatItDoes} | ${r.stack} | ${r.links}`
    )
    .join('\n');

  return `You curate the "## Projects" Markdown table of Durgadas Karmakar's GitHub profile README.

Existing rows in his README (match this EXACT tone, brevity, and honesty):
${examples}

Style rules to follow strictly:
1. Decide "decision":
   - "include": A genuine software/web/mobile/AI/backend/3D/tool project worth showcasing on a developer portfolio (including projects in active or early development).
   - "skip": Companion data/asset/partner repo for another main project (e.g. *-data, *.Partner), personal portfolio site, DSA/LeetCode practice repo, or dotfiles/config repo.
   - "defer": Newly initialized repo that only has framework starter boilerplate and not enough substance yet to describe accurately.
2. "displayName": Clean project title without markdown bold (e.g., "ScanServe", "OmniChat", "AnatomyOverview").
3. "whatItDoes":
   - 1 to 2 short, concrete, plain-English sentences (90 to 135 characters max).
   - Describe what the user actually does or gets, plus notable technical/product details.
   - NO emojis, NO marketing buzzwords ("revolutionary", "cutting-edge", "seamless", "enterprise-grade"), NO pipe "|" characters.
   - If the README or description indicates the project is still in development / early development / WIP, end with ", in progress." (matching "8SpeedyService").
4. "stack":
   - Comma-separated list of 3 to 5 core technologies actually used (e.g., "React, Express, MongoDB, Socket.io" or "Next.js, TypeScript, FastAPI, PostgreSQL, Firebase").
   - Do NOT include linters/formatters/build minutiae like ESLint, Prettier, globals.
5. "liveUrl":
   - Pick ONLY from Candidate Live URLs below if it is the real live web demo/app URL for end users (prefer repo homepage when present).
   - Otherwise return null. Never invent a URL.

Repository to evaluate:
- Name: ${ctx.name}
- URL: ${ctx.htmlUrl}
- GitHub Description: ${ctx.description || '(none)'}
- Repo Homepage: ${ctx.homepage || '(none)'}
- Languages: ${ctx.languages.join(', ') || ctx.primaryLanguage || '(none)'}
- Topics: ${ctx.topics.join(', ') || '(none)'}
- Root files: ${ctx.files.join(', ')}
- Candidate Live URLs: ${ctx.candidateLiveUrls.join(', ') || '(none)'}
- Package / Manifest info:
${ctx.manifests.join('\n') || '(none)'}

- README excerpt:
"""
${ctx.readmeExcerpt || '(no README)'}
"""

Respond ONLY with valid JSON matching this schema:
{
  "decision": "include" | "skip" | "defer",
  "displayName": "string",
  "whatItDoes": "string",
  "stack": "string",
  "liveUrl": "string or null",
  "reason": "short explanation"
}`;
}

function parseJsonResponse(text) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callGitHubModels(prompt) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not set');
  }

  const models = ['openai/gpt-4.1-mini', 'openai/gpt-4o-mini'];
  let lastErr = null;

  for (const model of models) {
    try {
      const res = await fetch('https://models.github.ai/inference/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${GITHUB_TOKEN}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'You are a precise technical portfolio curator. Always return valid JSON only.',
            },
            { role: 'user', content: prompt },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`GitHub Models (${model}) HTTP ${res.status}: ${errBody.slice(0, 200)}`);
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) throw new Error(`Empty response from GitHub Models (${model})`);
      console.log(`  ✓ Analyzed via GitHub Models (${model})`);
      return parseJsonResponse(content);
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr;
}

async function callGemini(prompt) {
  if (!GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not set');
  }

  const models = ['gemini-2.5-flash', 'gemini-3.7-flash'];
  let lastErr = null;

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Gemini (${model}) HTTP ${res.status}: ${errBody.slice(0, 200)}`);
      }

      const data = await res.json();
      const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!content) throw new Error(`Empty response from Gemini (${model})`);
      console.log(`  ✓ Analyzed via Google Gemini (${model})`);
      return parseJsonResponse(content);
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr;
}

async function analyzeWithAI(ctx, existingRows) {
  const prompt = buildPrompt(ctx, existingRows);
  const errors = [];

  if (GITHUB_TOKEN) {
    try {
      return await callGitHubModels(prompt);
    } catch (err) {
      errors.push(err.message);
    }
  }

  if (GEMINI_API_KEY) {
    try {
      return await callGemini(prompt);
    } catch (err) {
      errors.push(err.message);
    }
  }

  throw new Error(
    `No AI provider succeeded (${errors.join(' | ') || 'Set GITHUB_TOKEN with models:read or GEMINI_API_KEY'})`
  );
}

function sanitizeCell(str) {
  return String(str || '')
    .replace(/\|/g, '-')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function verifyLiveUrl(liveUrl, ctx) {
  if (!liveUrl || typeof liveUrl !== 'string') return null;
  const trimmed = liveUrl.trim();
  const normalizedTrimmed = trimmed.replace(/\/$/, '').toLowerCase();

  for (const allowed of ctx.candidateLiveUrls) {
    if (allowed.replace(/\/$/, '').toLowerCase() === normalizedTrimmed) {
      return allowed;
    }
  }
  return null;
}

function insertProjectRow(rows, newRow, hasLiveUrl) {
  // Keep "Online Examination System" ("my first web project") anchored at the bottom if present
  const firstWebIdx = rows.findIndex(
    (r) =>
      normalizeKey(r.displayName) === 'onlineexaminationsystem' ||
      /first web project/i.test(r.whatItDoes)
  );

  if (hasLiveUrl) {
    // Place shipped live projects right after existing top live/Play-Store projects
    let insertAt = 0;
    while (
      insertAt < rows.length &&
      insertAt !== firstWebIdx &&
      /\[(Live|Google Play)\]/i.test(rows[insertAt].links)
    ) {
      insertAt++;
    }
    rows.splice(insertAt, 0, newRow);
    return;
  }

  if (firstWebIdx !== -1) {
    rows.splice(firstWebIdx, 0, newRow);
  } else {
    rows.push(newRow);
  }
}

async function main() {
  const readme = fs.readFileSync(README_PATH, 'utf-8');
  const state = loadState();
  const rows = parseExistingProjects(readme);

  const ignoredNormalized = new Set(state.ignoreRepos.map(normalizeKey));

  console.log(`Fetching public repositories for @${USERNAME}...`);
  const repos = await githubFetch(
    `/users/${USERNAME}/repos?sort=created&direction=asc&per_page=100`
  );

  if (!Array.isArray(repos)) {
    throw new Error('Unexpected response when listing repositories');
  }

  let readmeChanged = false;
  let stateChanged = false;

  // 1. Upgrade existing rows if a repo now has a live homepage URL set on GitHub
  for (const repo of repos) {
    if (!repo.homepage || !repo.homepage.trim()) continue;
    const cleanHome = repo.homepage.trim();
    if (!/^https?:\/\//i.test(cleanHome)) continue;

    const existing = rows.find(
      (r) =>
        (r.repoSlug && r.repoSlug.toLowerCase() === repo.name.toLowerCase()) ||
        normalizeKey(r.displayName) === normalizeKey(repo.name)
    );

    if (
      existing &&
      !/\[(Live|Google Play)\]/i.test(existing.links) &&
      !existing.links.includes(cleanHome)
    ) {
      existing.links = `[Live](${cleanHome}) · ${existing.links}`;
      readmeChanged = true;
      console.log(`✨ Added live link for existing project ${existing.displayName}: ${cleanHome}`);
    }
  }

  // 2. Find brand-new candidate repositories
  const existingKeys = new Set();
  for (const r of rows) {
    existingKeys.add(normalizeKey(r.displayName));
    if (r.repoSlug) existingKeys.add(normalizeKey(r.repoSlug));
  }

  const candidates = repos.filter((repo) => {
    if (repo.fork || repo.archived || repo.private) return false;
    const key = normalizeKey(repo.name);
    if (ignoredNormalized.has(key)) return false;
    if (existingKeys.has(key)) return false;

    const prevSkip = state.skippedByAi[repo.name];
    if (prevSkip && prevSkip.pushedAt === repo.pushed_at) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) {
    console.log('No new repositories to analyze.');
  }

  for (const repo of candidates) {
    console.log(`\n🔍 Inspecting new repository: ${repo.name}`);
    const ctx = await fetchRepoContext(repo);

    if (isBoilerplateOrEmpty(ctx)) {
      console.log(`  ⏳ Deferring ${repo.name}: repo is empty or starter template only.`);
      continue;
    }

    const result = await analyzeWithAI(ctx, rows);
    const decision = (result.decision || '').toLowerCase();

    if (decision === 'defer') {
      console.log(`  ⏳ AI deferred ${repo.name}: ${result.reason || 'not enough info yet'}`);
      continue;
    }

    if (decision === 'skip') {
      console.log(`  ⏭️ AI skipped ${repo.name}: ${result.reason || 'not a standalone portfolio project'}`);
      state.skippedByAi[repo.name] = {
        reason: result.reason || 'Skipped by AI curator',
        pushedAt: repo.pushed_at,
      };
      stateChanged = true;
      continue;
    }

    const displayName = sanitizeCell(result.displayName || repo.name).replace(/^\*\*|\*\*$/g, '');
    const whatItDoes = sanitizeCell(result.whatItDoes);
    const stack = sanitizeCell(result.stack || ctx.primaryLanguage || 'JavaScript');
    const verifiedLive = verifyLiveUrl(result.liveUrl, ctx);

    if (!whatItDoes) {
      console.log(`  ⏳ Skipping ${repo.name} for now: empty description returned.`);
      continue;
    }

    const links = verifiedLive
      ? `[Live](${verifiedLive}) · [Code](${repo.html_url})`
      : `[Code](${repo.html_url})`;

    const newRow = {
      projectCell: `**${displayName}**`,
      displayName,
      whatItDoes,
      stack,
      links,
      repoSlug: repo.name,
    };

    insertProjectRow(rows, newRow, Boolean(verifiedLive));
    existingKeys.add(normalizeKey(repo.name));
    existingKeys.add(normalizeKey(displayName));
    readmeChanged = true;

    console.log(`  ✅ Added ${displayName}: ${whatItDoes} [${stack}]`);
  }

  if (readmeChanged) {
    const newBlock = renderProjectsBlock(rows);
    const startIdx = readme.indexOf(START_MARKER);
    const endIdx = readme.indexOf(END_MARKER) + END_MARKER.length;
    const updatedReadme = readme.slice(0, startIdx) + newBlock + readme.slice(endIdx);
    fs.writeFileSync(README_PATH, updatedReadme, 'utf-8');
    console.log('\n🎉 README.md updated successfully!');
  } else {
    console.log('\nREADME.md is already up to date.');
  }

  if (stateChanged) {
    saveState(state);
    console.log('Saved updated .github/projects-state.json');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\n❌ Error updating projects:', err.message);
    process.exit(1);
  });
}

module.exports = {
  parseExistingProjects,
  renderProjectsBlock,
  fetchRepoContext,
  isBoilerplateOrEmpty,
  buildPrompt,
  verifyLiveUrl,
  insertProjectRow,
};
