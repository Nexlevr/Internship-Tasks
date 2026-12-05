// Node.js 24+. Generate into a new directory, then copy the result to the catalogue repository.
// node generate-readme.mjs /path/to/approved/definitions ./catalogue [saved-page-directory]
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile, copyFile, readdir} from 'node:fs/promises';
import {resolve, join, dirname} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';

const [source, destination, cache] = process.argv.slice(2);
assert(source && destination, 'Supply the definitions directory and a new or empty output directory');
const out = resolve(destination);
const load = name => import(pathToFileURL(resolve(source, name)).href);
const {domains, domainCategories} = await load('domains.ts');
const {TRACKS, TRACK_IDS} = await load('trackData.ts');
// trackParams.ts also configures resource-only pages. Mirror its task-bearing level selection.
const levels = TRACK_IDS.filter(level => level !== 'resources');
const files = new Map();
const missions = new Set();
const domainFolders = new Set();
const taskFolders = new Set();
const platform = 'https://www.nexlevr.app/tasks';
const logo = 'nexlevr-symbol.png';
const taskTotal = domains.flatMap(domain => Object.values(domain.tasks ?? {}).flat()).length;
const badge = text => '<kbd>&nbsp;' + text + '&nbsp;</kbd>';
const root = [
  '<p align="center"><img src="' + logo + '" width="116" alt="NexLevr"></p>',
  '<h1 align="center">NexLevr Internship Tasks</h1>',
  '<p align="center">' + [
    badge(domainCategories.length + ' Categories'), badge(domains.length + ' Domains'), badge(taskTotal + ' Tasks')
  ].join(' &nbsp; ') + '</p>',
  '<p align="center"><a href="' + platform + '"><strong>Open the official task platform ↗</strong></a></p>',
  '## Browse by category',
  domainCategories.map(category => '[' + category.name + '](#' + category.id + ')').join(' &nbsp;·&nbsp; ')
];
async function publicCards(slug, level) {
  let html;
  if (cache) html = await readFile(join(cache, slug + '_' + level), 'utf8');
  else {
    const url = 'https://www.nexlevr.app/resources/' + slug + '/' + level;
    const res = await fetch(url, {signal: AbortSignal.timeout(30000)});
    if (!res.ok) throw new Error(url + ' returned ' + res.status);
    html = await res.text();
  }
  const pattern = /<li\b[^>]*\bid="task-(\d+)"[^>]*>([\s\S]*?)<\/li>/g;
  return Array.from(html.matchAll(pattern), m => ({
    number: Number(m[1]),
    text: m[2].replace(/<[^>]+>/g, '').replace(/&(amp|quot|lt|gt|#x27|#39|nbsp);/g,
      (_, key) => ({amp:'&', quot:'"', lt:'<', gt:'>', '#x27':"'", '#39':"'", nbsp:' '})[key])
  }));
}

function add(path, paragraphs) {
  assert(!files.has(path), 'File collision: ' + path);
  files.set(path, paragraphs.join('\n\n') + '\n');
}

function taskSlug(title) {
  return title.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/ +/)
    .map(word => word[0].toUpperCase() + word.slice(1)).join('-');
}

for (const category of domainCategories) {
  root.push('<a name="' + category.id + '"></a>', '## ' + category.name);
  const rows = [];
  for (const domain of domains.filter(domain => domain.category === category.id)) {
    const folder = domain.name.replace(/ /g, '-');
    assert(/^[\w&-]+$/.test(folder) && !domainFolders.has(folder), 'Invalid or repeated folder: ' + folder);
    domainFolders.add(folder);
    const total = Object.values(domain.tasks).flat().length;
    const domainIndex = ['[Task catalogue](../README.md) &nbsp;›&nbsp; [' + category.name + '](../README.md#' + category.id + ')',
      '# ' + domain.name, '**' + total + ' tasks** &nbsp;·&nbsp; ' +
      levels.filter(id => domain.tasks[id]?.length).map(id => '[' + TRACKS[id].label + '](#' + id + ')').join(' · ')];
    const navigation = [];
    let number = 0;
    for (const level of levels) {
      const tasks = domain.tasks?.[level] ?? [];
      if (!tasks.length) continue;
      const label = TRACKS[level].label;
      const levelPath = folder + '/' + label;
      taskFolders.add(levelPath);
      navigation.push('[' + label + '](' + levelPath + '/)');
      const cards = await publicCards(domain.slug, level);
      assert.equal(cards.length, tasks.length, levelPath);
      const entries = [];
      for (const [index, task] of tasks.entries()) {
        const card = cards[index];
        assert.equal(card.number, index + 1);
        const detailed = typeof task !== 'string';
        const title = detailed ? task.title : 'Quest ' + card.number;
        const mission = detailed ? task.details : task;
        const xp = card.text.match(/\+(\d+) XP/);
        assert(xp && card.text.includes(title), levelPath + ' card mismatch');
        assert(mission && !missions.has(mission), 'Missing or repeated instruction: ' + title);
        missions.add(mission);
        const ordinal = String(++number).padStart(2, '0');
        // Plain-text quests have no separate title. Use their opening words for the filename only.
        const basename = detailed ? title : mission.split(/\s+/).slice(0, 8).join(' ');
        const name = 'Task-' + ordinal + '-' + taskSlug(basename) + '.md';
        const body = ['[Task catalogue](../../README.md) &nbsp;›&nbsp; [' + domain.name + '](../README.md) &nbsp;›&nbsp; ' + label,
          '# ' + title, '**Task ' + ordinal + '** &nbsp;·&nbsp; ' + badge(label) + ' &nbsp; ' + badge(xp[1] + ' XP')];
        if (detailed) {
          assert.deepEqual(Object.keys(task).sort(), ['details','done','outputs','summary','title']);
          assert(card.text.includes(task.summary), title);
          body.push(task.summary);
        }
        body.push('## Your Mission', mission);
        if (detailed) body.push('## Win Condition', '> ' + task.done, '**Activity tags** &nbsp; ' + task.outputs.map(tag => '`' + tag + '`').join(' '));
        if (card.text.includes('Your mission')) {
          assert(card.text.includes(mission), title);
          if (detailed) assert(card.text.includes(task.done), title);
        }
        add(levelPath + '/' + name, body);
        entries.push('- `' + ordinal + '` &nbsp; [' + title + '](' + label + '/' + name + ')');
      }
      domainIndex.push('## ' + label, entries.join('\n'));
    }
    add(folder + '/README.md', domainIndex);
    rows.push('**[' + domain.name + '](' + folder + '/)** &nbsp;·&nbsp; ' + number + ' tasks' + '\n<br><sub>' + navigation.join(' &nbsp;·&nbsp; ') + '</sub>');
  }
  root.push(rows.join('\n\n'));
}
assert.equal(domainFolders.size, domains.length);
assert.equal(missions.size, domains.flatMap(d => Object.values(d.tasks ?? {}).flat()).length);
add('README.md', root);

// Check every relative Markdown link, including directory links used by GitHub.
for (const [file, content] of files) {
  const links = content.matchAll(/\]\(([^)]+)\)|(?:href|src)="([^"]+)"/g);
  for (const match of links) {
    const href = match[1] ?? match[2];
    if (href === platform) continue;
    const [path, anchor] = href.split('#');
    const target = path ? join(dirname(file), path).replaceAll('\\','/').replace(/\/$/,'') : file;
    assert(files.has(target) || target === logo || domainFolders.has(target) || taskFolders.has(target), file + ' -> ' + href);
    if (anchor) {
      const doc = files.get(target) ?? '';
      assert(doc.includes('<a name="' + anchor + '"></a>') || doc.split('\n').some(line => line.toLowerCase() === '## ' + anchor), href);
    }
  }
}
await mkdir(out, {recursive:true});
assert.equal((await readdir(out)).length, 0, 'Choose an empty output directory');
for (const [path, content] of files) {
  await mkdir(dirname(join(out, path)), {recursive:true});
  await writeFile(join(out, path), content);
}
await copyFile(fileURLToPath(new URL(logo, import.meta.url)), join(out, logo));
await copyFile(fileURLToPath(import.meta.url), join(out, 'generate-readme.mjs'));
console.log(domainCategories.length + ' categories, ' + domainFolders.size + ' domains, ' + taskFolders.size + ' difficulty folders, ' + missions.size + ' tasks');
