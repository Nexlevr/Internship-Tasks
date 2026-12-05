// Node 24+. Run: node generate-readme.mjs /path/to/approved/definitions README.md
// Optional third argument: directory of saved public difficulty pages (slug_level).
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const [source, output = 'README.md', cache] = process.argv.slice(2);
assert(source, 'Supply the trusted directory containing domains.ts and trackData.ts');
const load = file => import(pathToFileURL(resolve(source, file)).href);
const {domains, domainCategories} = await load('domains.ts');
const {TRACK_IDS, TRACKS} = await load('trackData.ts');
const levels = TRACK_IDS.filter(id => id !== 'resources');
const toc = [], sections = [], ids = new Set(), missions = new Set();
let count = 0;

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

function heading(depth, id, text) {
  assert(!ids.has(id), 'Duplicate section ' + id);
  ids.add(id);
  return '<a id="' + id + '"></a>\n\n' + '#'.repeat(depth) + ' ' + text;
}
function listText(value) {
  assert.equal(typeof value, 'string');
  assert(value.trim());
  return value;
}

for (const category of domainCategories) {
  const roles = domains.filter(d => d.category === category.id);
  assert(roles.length);
  toc.push('- [' + category.name + '](#cat-' + category.id + ')');
  sections.push(heading(2, 'cat-' + category.id, category.name));
  for (const role of roles) {
    let number = 0;
    const links = [];
    sections.push(heading(3, 'role-' + role.slug, role.name));
    for (const level of levels) {
      const tasks = role.tasks?.[level] ?? [];
      if (!tasks.length) continue;
      const id = role.slug + '-' + level;
      const label = TRACKS[level].label;
      links.push('[' + label + '](#' + id + ')');
      sections.push(heading(4, id, label));
      const cards = await publicCards(role.slug, level);
      assert.equal(cards.length, tasks.length, id + ' card count');
      for (const [index, task] of tasks.entries()) {
        const card = cards[index];
        assert.equal(card.number, index + 1);
        const title = typeof task === 'string' ? 'Quest ' + card.number : listText(task.title);
        const mission = listText(typeof task === 'string' ? task : task.details);
        const key = [role.slug, level, mission].join('|');
        assert(!missions.has(key), 'Duplicate task within ' + id);
        missions.add(key);
        assert(card.text.includes(title), id + ' title: ' + title);
        const xp = card.text.match(/\+(\d+) XP/);
        assert(xp, id + ' XP missing');
        sections.push('##### Task ' + (++number) + ' — ' + title);
        if (typeof task !== 'string') {
          assert.deepEqual(Object.keys(task).sort(), ['details','done','outputs','summary','title']);
          assert(card.text.includes(task.summary), id + ' description: ' + title);
          sections.push(listText(task.summary));
        }
        sections.push('**Your Mission**', mission);
        if (typeof task !== 'string') {
          sections.push('**Win Condition**', listText(task.done));
          assert(Array.isArray(task.outputs));
          sections.push('**Activity tags** · ' + task.outputs.map(listText).join(' · '));
        }
        if (card.text.includes('Your mission')) {
          assert(card.text.includes(mission), id + ' visible mission: ' + title);
          if (typeof task !== 'string') assert(card.text.includes(task.done), id + ' visible win condition: ' + title);
        }
        sections.push('**XP** · ' + xp[1]);
        ++count;
      }
    }
    toc.push('  - [' + role.name + '](#role-' + role.slug + ') · ' + links.join(' · '));
  }
}
const expected = domains.flatMap(d => Object.values(d.tasks ?? {}).flat());
assert.equal(count, expected.length);
const body = sections.join('\n\n');
assert.equal((body.match(/^##### Task /gm) ?? []).length, count);
for (const task of expected) {
  for (const value of typeof task === 'string' ? [task] : [task.title, task.summary, task.details, task.done, ...task.outputs]) {
    assert(body.includes(value), 'Source field absent from README');
  }
}
const intro = '# NexLevr Internship Tasks\n\n' + domainCategories.length + ' categories · ' + domains.length + ' tracks · ' + count + ' tasks\n\n[Open the student task catalogue](https://www.nexlevr.app/tasks)';
await writeFile(output, [intro, '## Contents', toc.join('\n'), body].join('\n\n') + '\n');
console.log('Verified ' + count + ' tasks; wrote ' + output);
