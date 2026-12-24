const { test } = require('node:test');

const assert = require('node:assert/strict');

const {
  POKEMON_TYPES,
  TYPE_COLORS,
  ability,
  cleanFlavorText,
  contrastRatio,
  evolutionFamily,
  evolvesFrom,
  pokedexEntry,
  rarity,
  secondEntry,
  speciesSize,
  speciesTypes,
  typeCounts,
  typeLabel,
  typeMatchups,
  typeTextColor,
} = require('../.test-build/lib/species-details');

const species = require('../src/data/species.json');

const ids = (stages) => stages.map((stage) => stage.map((member) => member.id));

test('types follow each species default form, in slot order', () => {
  assert.deepEqual(speciesTypes(25), ['electric']);
  assert.deepEqual(speciesTypes(6), ['fire', 'flying']);
  assert.deepEqual(speciesTypes(1), ['grass', 'poison']);
  assert.deepEqual(speciesTypes(0), []);
  assert.deepEqual(speciesTypes(99999), []);
});

test('every bundled species from 1 to 1025 has one or two known types', () => {
  assert.ok(species.length >= 1025);

  for (let id = 1; id <= 1025; id++) {
    const types = speciesTypes(id);
    assert.ok(types.length >= 1 && types.length <= 2, `#${id}`);
    assert.ok(
      types.every((type) => POKEMON_TYPES.includes(type)),
      `#${id}`,
    );
  }
});

test('the Charmander line is three single stages from any member', () => {
  for (const id of [4, 5, 6]) assert.deepEqual(ids(evolutionFamily(id)), [[4], [5], [6]]);
  assert.deepEqual(evolutionFamily(5)[1], [{ id: 5, from: 4 }]);
});

test('baby Pokémon start their family: Pichu → Pikachu → Raichu', () => {
  assert.deepEqual(ids(evolutionFamily(26)), [[172], [25], [26]]);
  assert.equal(evolvesFrom(25), 172);
  assert.equal(evolvesFrom(172), undefined);
});

test('branching families keep every branch in one stage', () => {
  assert.deepEqual(ids(evolutionFamily(197)), [[133], [134, 135, 136, 196, 197, 470, 471, 700]]);
  assert.deepEqual(ids(evolutionFamily(107)), [[236], [106, 107, 237]]);
  // Wurmple's second stage lists each branch after its own parent.
  assert.deepEqual(evolutionFamily(269), [
    [{ id: 265 }],
    [
      { id: 266, from: 265 },
      { id: 268, from: 265 },
    ],
    [
      { id: 267, from: 266 },
      { id: 269, from: 268 },
    ],
  ]);
});

test('Pokémon that do not evolve are a family of one; unknown ids have none', () => {
  assert.deepEqual(ids(evolutionFamily(128)), [[128]]);
  assert.deepEqual(ids(evolutionFamily(490)), [[490]]);
  assert.deepEqual(evolutionFamily(0), []);
});

test('Pokédex entries are clean single sentences ready to read aloud', () => {
  assert.match(pokedexEntry(25), /electric/i);
  assert.equal(pokedexEntry(0), undefined);

  for (let id = 1; id <= 1025; id++) {
    const entry = pokedexEntry(id);
    assert.ok(entry, `#${id}`);
    assert.doesNotMatch(entry, /[\f\n\r\t­]| {2}/, `#${id}`);
    assert.equal(entry, entry.trim());
  }

  assert.equal(pokedexEntry(183).includes('water-repellent'), true);
});

test('flavor text cleanup joins wrapped words and removes page breaks', () => {
  assert.equal(
    cleanFlavorText('Exposure to sun­\nlight adds to its\nstrength.\fSunlight  also'),
    'Exposure to sunlight adds to its strength. Sunlight also',
  );
  assert.equal(cleanFlavorText('its water-\nrepellent fur'), 'its water-repellent fur');
  assert.equal(cleanFlavorText(' grows with\nthis POKéMON.\n'), 'grows with this Pokémon.');
});

test('every type has a color and readable text', () => {
  assert.equal(Object.keys(TYPE_COLORS).length, 18);

  for (const type of POKEMON_TYPES) {
    assert.match(TYPE_COLORS[type], /^#[0-9A-F]{6}$/);
    assert.ok(contrastRatio(TYPE_COLORS[type], typeTextColor(type)) >= 4.5, type);
  }

  assert.equal(typeLabel('electric'), 'Electric');
});

test('type counts include both types of dual-type Pokémon, most common first', () => {
  assert.deepEqual(typeCounts([4, 6, 25]), [
    { type: 'fire', count: 2 },
    { type: 'flying', count: 1 },
    { type: 'electric', count: 1 },
  ]);
  assert.deepEqual(typeCounts([]), []);
});

test('sizes convert to feet, inches and pounds the way the games print them', () => {
  assert.deepEqual(speciesSize(25), { meters: 0.4, kilograms: 6, feet: 1, inches: 4, pounds: 13.2 });
  assert.deepEqual(speciesSize(6), { meters: 1.7, kilograms: 90.5, feet: 5, inches: 7, pounds: 199.5 });
  assert.deepEqual(speciesSize(131), { meters: 2.5, kilograms: 220, feet: 8, inches: 2, pounds: 485 });
  assert.deepEqual(speciesSize(321), { meters: 14.5, kilograms: 398, feet: 47, inches: 7, pounds: 877.4 });
  assert.equal(speciesSize(0), undefined);

  for (let id = 1; id <= 1025; id++) {
    const size = speciesSize(id);
    assert.ok(size.meters >= 0.1 && size.kilograms >= 0.1 && size.pounds >= 0.2, `#${id}`);
    assert.ok(size.feet * 12 + size.inches > 0 && size.inches < 12, `#${id}`);
  }
});

test('rarity marks 71 Legendary and 23 Mythical Pokémon', () => {
  assert.equal(rarity(150), 'legendary');
  assert.equal(rarity(151), 'mythical');
  assert.equal(rarity(25), 'normal');
  assert.equal(rarity(0), 'normal');
  const all = species.map((s) => rarity(s.id));
  assert.equal(all.filter((r) => r === 'legendary').length, 71);
  assert.equal(all.filter((r) => r === 'mythical').length, 23);
});

test('every species has a named first ability that is not its hidden one', () => {
  assert.equal(ability(25), 'Static'); // Lightning Rod is hidden.
  assert.equal(ability(6), 'Blaze');
  assert.equal(ability(133), 'Run Away');
  assert.equal(ability(0), undefined);

  for (let id = 1; id <= 1025; id++) assert.match(ability(id), /^[A-Z][A-Za-z’ -]+$/, `#${id}`);
});

test('second entries are clean and never repeat a sentence of the first', () => {
  const missing = [];

  for (let id = 1; id <= 1025; id++) {
    const entry = secondEntry(id);

    if (!entry) {
      missing.push(id);
      continue;
    }

    assert.equal(entry, cleanFlavorText(entry), `#${id}`);
    assert.doesNotMatch(entry, /POKé|\b(?!DNA|UFO|MPH|PSI)[A-Z]{3,}/, `#${id}`);
    const first = pokedexEntry(id);
    assert.ok(!entry.split(/(?<=[.!?]) /).some((sentence) => first.includes(sentence)), `#${id}`);
  }

  // Genesect's games all tell one story; the Hisui Pokémon only have a Legends: Arceus entry.
  assert.deepEqual(missing, [649, 899, 900, 901, 902, 903, 904, 905]);
  assert.equal(secondEntry(0), undefined);
});

test('type matchups multiply across both types', () => {
  // Gyarados is Water and Flying: Electric doubles twice, and Ground cannot reach a Flying type.
  assert.deepEqual(typeMatchups(130), {
    quadruple: ['electric'],
    double: ['rock'],
    resists: ['fighting', 'bug', 'steel', 'fire', 'water'],
    immune: ['ground'],
    strongAgainst: ['fighting', 'ground', 'rock', 'bug', 'fire', 'grass'],
  });
  assert.deepEqual(typeMatchups(25), {
    quadruple: [],
    double: ['ground'],
    resists: ['flying', 'steel', 'electric'],
    immune: [],
    strongAgainst: ['flying', 'water'],
  });
  assert.deepEqual(typeMatchups(6).quadruple, ['rock']);
  // Normal hits nothing extra hard.
  assert.deepEqual(typeMatchups(133).strongAgainst, []);
  assert.deepEqual(typeMatchups(133).immune, ['ghost']);
  assert.deepEqual(typeMatchups(0), { quadruple: [], double: [], resists: [], immune: [], strongAgainst: [] });
});
