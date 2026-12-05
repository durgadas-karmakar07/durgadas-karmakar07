const fs = require('fs');

const USERNAME = 'durgadas-karmakar07';
const MAX_PROJECTS = 6; // Kitne latest projects dikhane hain

async function updateReadme() {
  const res = await fetch(
    `https://api.github.com/users/${USERNAME}/repos?sort=created&direction=desc&per_page=20`
  );
  const repos = await res.json();

  // Apne profile repo aur forks ko filter kar dein
  const filteredRepos = repos
    .filter((repo) => !repo.fork && repo.name !== USERNAME)
    .slice(0, MAX_PROJECTS);

  // Markdown Table format
  let projectList = '| Project | Description | Tech | Stars |\n| :--- | :--- | :--- | :---: |\n';

  filteredRepos.forEach((repo) => {
    const name = `[**${repo.name}**](${repo.html_url})`;
    const desc = repo.description ? repo.description.replace(/\|/g, '-') : 'No description provided';
    const lang = repo.language || 'N/A';
    const stars = repo.stargazers_count;
    projectList += `| ${name} | ${desc} | \`${lang}\` | ⭐ ${stars} |\n`;
  });

  const readme = fs.readFileSync('README.md', 'utf-8');
  const updatedReadme = readme.replace(
    /<!-- PROJECTS:START -->[\s\S]*<!-- PROJECTS:END -->/,
    `<!-- PROJECTS:START -->\n${projectList}<!-- PROJECTS:END -->`
  );

  fs.writeFileSync('README.md', updatedReadme);
  console.log('README updated successfully!');
}

updateReadme().catch((err) => {
  console.error(err);
  process.exit(1);
});
