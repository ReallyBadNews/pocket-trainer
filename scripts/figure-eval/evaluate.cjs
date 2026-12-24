/* Scores scripts/figure-eval/identify.swift's output with the app's own matching rules.
 *
 *   npx tsc -p tsconfig.test.json && node scripts/figure-eval/evaluate.cjs /tmp/figure-eval/out.jsonl [-v]
 *
 * File names say what is in the picture: `<group>-<Name>[_anything].png`, or `none-<anything>.png` for a scene with
 * no Pokémon in it.
 */
const { readFileSync } = require('node:fs');

const { matchFigure } = require('../../.test-build/lib/figure-match');

const { species } = require('../../.test-build/lib/catalog');

const [file, flag] = process.argv.slice(2);

const groups = new Map();

for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
  const read = JSON.parse(line);
  const [, group, name] = read.file.match(/^([^-]+)-([^_.]+)/);
  const { seen, card, guesses } = matchFigure(read);
  const names = guesses.map((g) => species[g.id - 1].en);
  const lead = guesses.length ? guesses[0].score - guesses[1].score : 0;
  const right = group === 'none' ? !seen : names[0] === name;
  const row = groups.get(group) ?? { photos: 0, right: 0, top3: 0, unseen: 0, wrongLead: 0, ms: [] };
  groups.set(group, row);
  row.photos++;
  row.right += right;
  row.top3 += names.slice(0, 3).includes(name);
  row.unseen += !seen;
  row.ms.push(read.ms);

  if (group !== 'none' && !right) row.wrongLead = Math.max(row.wrongLead, lead);

  if (flag === '-v' || !right)
    console.log(
      right ? '  ' : '✗ ',
      read.file,
      seen ? `${names.slice(0, 4).join(' / ')} (lead ${lead.toFixed(2)})` : card ? 'nothing (a card?)' : 'nothing',
    );
}

for (const [group, row] of groups)
  console.log(
    `${group}: ${row.right}/${row.photos} right` +
      (group === 'none'
        ? ''
        : `, top 3 ${row.top3}, not seen ${row.unseen}, clearest wrong answer led by ${row.wrongLead.toFixed(2)}`) +
      `, ${Math.round(row.ms.sort((a, b) => a - b)[row.ms.length >> 1])} ms`,
  );
