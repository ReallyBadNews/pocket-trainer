import { speciesById } from './catalog';
import {
  ability,
  evolutionFamily,
  evolvesFrom,
  pokedexEntry,
  rarity,
  secondEntry,
  speciesSize,
  speciesTypes,
  typeLabel,
  typeMatchups,
  type PokemonType,
  type SpeciesSize,
} from './species-details';

export type ScriptTopic = 'entry' | 'type' | 'size' | 'family';

export type ScriptSection = { topic: ScriptTopic; sentences: string[] };

export type ReadingSentence = { topic: ScriptTopic; text: string };

/** Game text and names with the symbols a voice skips or misreads turned into words. */
const spoken = (text: string) =>
  text
    .replace(/♀/g, ' female')
    .replace(/♂/g, ' male')
    .replace(/\s*(?:—|--)\s*/g, ', ')
    .replace(/\s*\(([^)]*)\)/g, ', or $1') // Weedle's “proboscis (nose)”.
    .replace(/[−–](?=\d)/g, 'minus ')
    .replace(/–/g, '-')
    .replace(/'/g, '’')
    .replace(/%/g, ' percent')
    .replace(/\bmph\b/gi, 'miles per hour')
    .replace(/\blbs\b\.?/g, 'pounds')
    .replace(/-Cyl\b/g, '-Cylinder'); // Varoom is the Single-Cyl Pokémon.

// "Mr." and "Jr." don't end a sentence, and neither does a dot inside a number or "...and".
const splitSentences = (text: string) =>
  (text.match(/(?:[MJ]r\.|[^.!?]|[.!?]+(?!”?(?:\s|$)|[.!?]))+[.!?]+”?/g) ?? [text]).map((sentence) => sentence.trim());

// Mime Jr. already ends in a period.
const finish = (text: string) => (text.endsWith('.') ? text : `${text}.`);

function list(items: string[], joiner = 'and') {
  if (items.length < 3) return items.join(` ${joiner} `);

  return `${items.slice(0, -1).join(', ')}, ${joiner} ${items[items.length - 1]}`;
}

const nameOf = (id: number) => spoken(speciesById.get(id)?.en ?? '');

const names = (ids: number[], joiner?: string) => list(ids.map(nameOf), joiner);

const typeNames = (types: PokemonType[]) => list(types.map(typeLabel));

function entrySentences(id: number) {
  const genus = speciesById.get(id)?.genus;
  const status = rarity(id);

  return [
    finish(genus ? `${nameOf(id)}, the ${spoken(genus)}` : nameOf(id)),
    ...[pokedexEntry(id), secondEntry(id)].flatMap((entry) => (entry ? splitSentences(spoken(entry)) : [])),
    ...(status === 'normal' ? [] : [`It is a ${status === 'mythical' ? 'Mythical' : 'Legendary'} Pokémon.`]),
  ];
}

// Abilities that stop a type the chart may list as a weakness, so the two facts don't contradict each other.
const PROTECTS_FROM = new Map<string, PokemonType>([
  ['Dry Skin', 'water'],
  ['Earth Eater', 'ground'],
  ['Flash Fire', 'fire'],
  ['Levitate', 'ground'],
  ['Lightning Rod', 'electric'],
  ['Motor Drive', 'electric'],
  ['Sap Sipper', 'grass'],
  ['Storm Drain', 'water'],
  ['Volt Absorb', 'electric'],
  ['Water Absorb', 'water'],
  ['Well-Baked Body', 'fire'],
]);

function typeSentences(id: number) {
  const { quadruple, double, immune, strongAgainst } = typeMatchups(id);
  const types = typeNames(speciesTypes(id));
  const sentences = [`It is ${/^[AEIOU]/.test(types) ? 'an' : 'a'} ${types} type.`];

  if (quadruple.length) {
    sentences.push(`${typeNames(quadruple)} moves hit it hardest, doing four times the damage.`);
  }

  if (double.length) sentences.push(`It is ${quadruple.length ? 'also ' : ''}weak to ${typeNames(double)} moves.`);

  if (strongAgainst.length) {
    sentences.push(`It is strong against ${typeNames(strongAgainst)} types.`);
  }

  if (immune.length) sentences.push(`${typeNames(immune)} moves do nothing to it.`);

  const name = ability(id);

  if (name) {
    const blocked = PROTECTS_FROM.get(name);

    const protection =
      blocked && !immune.includes(blocked) ? `, which protects it from ${typeLabel(blocked)} moves` : '';

    sentences.push(`It can have an ability called ${name}${protection}.`);
  }

  return sentences;
}

const between = (value: number, low: number, high: number) => value >= low && value <= high;

// Everyday things whose usual size really is this close; a size with no honest match gets no comparison. First match wins.
const COMPARISONS: { fits: (size: SpeciesSize) => boolean; sentence: string }[] = [
  { fits: ({ meters }) => meters > 14, sentence: 'It is longer than a school bus.' },
  { fits: ({ kilograms }) => kilograms >= 950, sentence: 'It weighs about as much as a small car.' },
  { fits: ({ kilograms }) => kilograms === 0.1, sentence: 'It weighs about as much as a deck of cards.' },
  { fits: ({ meters }) => meters === 0.1, sentence: 'It is about as tall as a Pokémon card.' },
  { fits: ({ meters }) => meters === 0.2, sentence: 'It is about as tall as a new pencil.' },
  { fits: ({ meters }) => meters === 0.3, sentence: 'It is about as tall as a school ruler.' },
  { fits: ({ meters }) => meters === 0.4, sentence: 'It is about as tall as a bowling pin.' },
  { fits: ({ meters }) => meters === 0.7, sentence: 'It is about as tall as a kitchen table.' },
  { fits: ({ meters }) => meters === 0.9, sentence: 'It is about as tall as a kitchen counter.' },
  { fits: ({ meters }) => meters === 1.3, sentence: 'It is about as tall as a nine-year-old.' },
  { fits: ({ meters }) => between(meters, 1.6, 1.8), sentence: 'It is about as tall as a grown-up.' },
  { fits: ({ meters }) => between(meters, 2, 2.1), sentence: 'It is about as tall as a door.' },
  { fits: ({ meters }) => between(meters, 3, 3.1), sentence: 'It is about as tall as a basketball hoop.' },
  { fits: ({ meters }) => between(meters, 4.3, 5.5), sentence: 'It is about as tall as a giraffe.' },
  { fits: ({ kilograms }) => between(kilograms, 3.8, 4), sentence: 'It weighs about as much as a gallon of milk.' },
  { fits: ({ kilograms }) => between(kilograms, 4.1, 5), sentence: 'It weighs about as much as a house cat.' },
  { fits: ({ kilograms }) => between(kilograms, 5.4, 7.3), sentence: 'It weighs about as much as a bowling ball.' },
  { fits: ({ kilograms }) => between(kilograms, 9, 13), sentence: 'It weighs about as much as a beagle.' },
  { fits: ({ kilograms }) => between(kilograms, 25, 34), sentence: 'It weighs about as much as a golden retriever.' },
  { fits: ({ kilograms }) => between(kilograms, 85, 120), sentence: 'It weighs about as much as a giant panda.' },
  { fits: ({ kilograms }) => between(kilograms, 180, 270), sentence: 'It weighs about as much as an upright piano.' },
  { fits: ({ kilograms }) => between(kilograms, 400, 550), sentence: 'It weighs about as much as a horse.' },
];

const count = (amount: number, one: string, many: string) =>
  `${amount.toLocaleString('en-US')} ${amount === 1 ? one : many}`;

function sizeSentences(id: number) {
  const size = speciesSize(id);

  if (!size) return [];

  const height = [
    ...(size.feet ? [count(size.feet, 'foot', 'feet')] : []),
    ...(size.inches ? [count(size.inches, 'inch', 'inches')] : []),
  ].join(' ');

  const comparison = COMPARISONS.find(({ fits }) => fits(size));

  return [
    `It is ${height} tall and weighs ${count(size.pounds, 'pound', 'pounds')}.`,
    ...(comparison ? [comparison.sentence] : []),
  ];
}

const COUNTS = new Map([
  [3, 'three'],
  [8, 'eight'],
]);

function familySentences(id: number) {
  const members = evolutionFamily(id).flat();
  const childrenOf = (parent: number) => members.flatMap((member) => (member.from === parent ? [member.id] : []));
  const parent = evolvesFrom(id);
  const grandparent = parent && evolvesFrom(parent);
  const next = childrenOf(id);
  const sentences: string[] = [];

  if (parent) {
    const origin = grandparent ? `, which evolves from ${nameOf(grandparent)}` : '';
    sentences.push(finish(`It is the evolved form of ${nameOf(parent)}${origin}`));
  }

  // "Can", because some evolutions need a regional form: only a Galarian Farfetch’d becomes Sirfetch’d.
  if (next.length > 2) {
    sentences.push(
      finish(`It can evolve into ${COUNTS.get(next.length) ?? next.length} different Pokémon: ${names(next)}`),
    );
  } else if (next.length) {
    const last = next.length === 1 ? childrenOf(next[0]) : [];
    const later = last.length ? `, and then into ${names(last, 'or')}` : '';
    sentences.push(finish(`It can evolve into ${names(next, 'or')}${later}`));
  } else {
    sentences.push(parent ? 'It does not evolve any further.' : 'It does not evolve.');
  }

  return sentences;
}

/** Everything the Pokédex can say about a Pokémon, by topic. Empty for an unknown id. */
export function pokedexScript(id: number): ScriptSection[] {
  if (!speciesById.has(id) || !speciesTypes(id).length) return [];

  return [
    { topic: 'entry', sentences: entrySentences(id) },
    { topic: 'type', sentences: typeSentences(id) },
    { topic: 'size', sentences: sizeSentences(id) },
    { topic: 'family', sentences: familySentences(id) },
  ];
}

/** The whole script in the order the show tells it: name, type, evolution, entries, size, then strengths and weaknesses. */
export function fullReading(id: number): ReadingSentence[] {
  const sentences = new Map(pokedexScript(id).map((section) => [section.topic, section.sentences]));

  const part = (topic: ScriptTopic, start?: number, end?: number) =>
    (sentences.get(topic) ?? []).slice(start, end).map((text) => ({ topic, text }));

  return [
    ...part('entry', 0, 1),
    ...part('type', 0, 1),
    ...part('family'),
    ...part('entry', 1),
    ...part('size'),
    ...part('type', 1),
  ];
}

/** The text to speak for these sentences. Pair with `sentenceAt` to follow along. */
export const readingText = (sentences: string[]) => sentences.join(' ');

/** Which sentence holds a character of `readingText(sentences)`, such as the charIndex of expo-speech's onBoundary. -1 without sentences. */
export function sentenceAt(sentences: string[], charIndex: number) {
  let end = 0;

  const index = sentences.findIndex((sentence) => {
    end += sentence.length + 1;

    return charIndex < end;
  });

  return index < 0 ? sentences.length - 1 : index;
}

/** What the Pokédex says when a trainer opens it. */
export function greeting(trainerName: string) {
  const name = trainerName.replace(/\s+/g, ' ').trim() || 'Trainer';

  return `Hello, ${name}! I am your Pokédex, here to help you learn about every Pokémon you meet. Show me one, and I will tell you what I know.`;
}

/** What the Pokédex says about something it can't identify. */
export const noDataLine = () =>
  'I have no data on this one. There are still Pokémon out there waiting to be discovered.';
