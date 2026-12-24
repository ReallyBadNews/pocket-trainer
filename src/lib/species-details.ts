import details from '../data/species-details.json';

export const POKEMON_TYPES = [
  'normal',
  'fighting',
  'flying',
  'poison',
  'ground',
  'rock',
  'bug',
  'ghost',
  'steel',
  'fire',
  'water',
  'grass',
  'electric',
  'psychic',
  'ice',
  'dragon',
  'dark',
  'fairy',
] as const;

export type PokemonType = (typeof POKEMON_TYPES)[number];

export type EvolutionMember = { id: number; from?: number };

const RARITIES = ['normal', 'legendary', 'mythical'] as const;

export type Rarity = (typeof RARITIES)[number];

/** Feet and inches round the way the games print them. */
export type SpeciesSize = { meters: number; kilograms: number; feet: number; inches: number; pounds: number };

/** Follows the type chart alone; an ability such as Levitate can still cancel a weakness. */
export type TypeMatchups = {
  /** Attacking types that do four times the damage. */
  quadruple: PokemonType[];
  /** Attacking types that do double damage. */
  double: PokemonType[];
  /** Attacking types that do half damage or less. */
  resists: PokemonType[];
  /** Attacking types that do nothing. */
  immune: PokemonType[];
  /** Defending types that take double damage from one of its own types. */
  strongAgainst: PokemonType[];
};

// SAFETY: scripts/refresh-species.py writes parallel arrays indexed by species id - 1, with types from POKEMON_TYPES.
const data = details as {
  types: PokemonType[];
  t: number[][];
  from: number[];
  text: string[];
  second: string[];
  height: number[]; // Decimeters.
  weight: number[]; // Hectograms.
  rarity: number[]; // Indexes into RARITIES.
  ability: number[]; // Indexes into abilities, where 0 is none.
  abilities: string[];
  chart: number[][]; // chart[attacker][defender] in halves: 0 none, 1 half, 2 normal, 4 double.
};

const known = (id: number) => Number.isInteger(id) && id >= 1 && id <= data.t.length;

// Bright enough to tell apart at a glance; each color passes 4.5:1 with its text color below.
export const TYPE_COLORS: Record<PokemonType, string> = {
  normal: '#A8A77A',
  fighting: '#C22E28',
  flying: '#A98FF3',
  poison: '#A33EA1',
  ground: '#E2BF65',
  rock: '#B6A136',
  bug: '#A6B91A',
  ghost: '#735797',
  steel: '#B7B7CE',
  fire: '#F08A3C',
  water: '#3A6FD8',
  grass: '#7AC74C',
  electric: '#F7D02C',
  psychic: '#D23A6C',
  ice: '#96D9D6',
  dragon: '#6F35FC',
  dark: '#705746',
  fairy: '#E08DB4',
};

const INK = '#25382F'; // Matches C.ink in pokedex-ui; kept here so tests need no React Native.

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
}

const TYPE_TEXT = new Map(
  POKEMON_TYPES.map((type) => [
    type,
    contrastRatio(TYPE_COLORS[type], '#FFFFFF') >= contrastRatio(TYPE_COLORS[type], INK) ? '#FFFFFF' : INK,
  ]),
);

export const typeTextColor = (type: PokemonType) => TYPE_TEXT.get(type) ?? INK;

export const typeLabel = (type: PokemonType) => type[0].toUpperCase() + type.slice(1);

export const speciesTypes = (id: number): PokemonType[] => (known(id) ? data.t[id - 1].map((i) => data.types[i]) : []);

// Game text wraps with newlines and page breaks; a soft or real hyphen at a wrap joins one word.
export const cleanFlavorText = (text: string) =>
  text
    .replace(/­\s*/g, '')
    .replace(/-[ \t]*[\n\f]\s*/g, '-')
    .replace(/POKéMON/g, 'Pokémon')
    .replace(/\s+/g, ' ')
    .trim();

export function pokedexEntry(id: number): string | undefined {
  const text = known(id) ? cleanFlavorText(data.text[id - 1]) : '';

  return text || undefined;
}

/** Another game's entry that tells a different story, when there is one. */
export function secondEntry(id: number): string | undefined {
  const text = known(id) ? cleanFlavorText(data.second[id - 1]) : '';

  return text || undefined;
}

export function speciesSize(id: number): SpeciesSize | undefined {
  if (!known(id)) return undefined;
  const meters = data.height[id - 1] / 10;
  const kilograms = data.weight[id - 1] / 10;
  const inches = Math.round(meters / 0.0254);

  return {
    meters,
    kilograms,
    feet: Math.floor(inches / 12),
    inches: inches % 12,
    pounds: Math.round((kilograms / 0.45359237) * 10) / 10,
  };
}

export const rarity = (id: number): Rarity => (known(id) ? RARITIES[data.rarity[id - 1]] : 'normal');

/** Its first regular (not hidden) ability. Many species have a second one. */
export const ability = (id: number): string | undefined =>
  (known(id) && data.abilities[data.ability[id - 1]]) || undefined;

export function typeMatchups(id: number): TypeMatchups {
  const own = known(id) ? data.t[id - 1] : [];

  // An unknown species takes normal damage from everything, so every list stays empty.
  const taken = data.chart.map((row) => own.reduce((damage, defender) => (damage * row[defender]) / 2, 1));
  const attackers = (hits: (damage: number) => boolean) => data.types.filter((_, i) => hits(taken[i]));

  return {
    quadruple: attackers((damage) => damage === 4),
    double: attackers((damage) => damage === 2),
    resists: attackers((damage) => damage > 0 && damage < 1),
    immune: attackers((damage) => damage === 0),
    strongAgainst: data.types.filter((_, defender) => own.some((attacker) => data.chart[attacker][defender] === 4)),
  };
}

export const evolvesFrom = (id: number) => (known(id) && data.from[id - 1] ? data.from[id - 1] : undefined);

let children: Map<number, number[]> | undefined;

/** Every stage of the family containing `id`, from its first form (babies like Pichu included) to its last. Branches share a stage, grouped by parent. */
export function evolutionFamily(id: number): EvolutionMember[][] {
  if (!known(id)) return [];

  if (!children) {
    children = new Map();
    data.from.forEach((parent, i) => {
      if (parent) children!.set(parent, [...(children!.get(parent) ?? []), i + 1]);
    });
  }

  let root = id;

  for (let parent = evolvesFrom(root); parent; parent = evolvesFrom(root)) root = parent;

  const grow = (stage: EvolutionMember[]) =>
    stage.flatMap((member) => (children!.get(member.id) ?? []).map((child) => ({ id: child, from: member.id })));

  const stages: EvolutionMember[][] = [[{ id: root }]];

  for (let stage = grow(stages[0]); stage.length; stage = grow(stage)) stages.push(stage);

  return stages;
}

/** Discovered Pokémon per type, most common first. Dual-type Pokémon count toward both types. */
export function typeCounts(ids: Iterable<number>): { type: PokemonType; count: number }[] {
  const counts = new Map<PokemonType, number>();

  for (const id of ids) for (const type of speciesTypes(id)) counts.set(type, (counts.get(type) ?? 0) + 1);

  return POKEMON_TYPES.flatMap((type) => {
    const count = counts.get(type);

    return count ? [{ type, count }] : [];
  }).sort((a, b) => b.count - a.count);
}
