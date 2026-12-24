import { species } from './catalog';

/**
 * Pokémon sold as Funko Pops (any size) by December 2026. They get a head start over lookalikes that were never made
 * as a figure, such as Abra for Alakazam. Everything else can still match, so a new Pop or another toy works too.
 */
const POPS = new Set(
  [
    'Absol, Aipom, Alakazam, Arcanine, Blastoise, Blaziken, Bulbasaur, Caterpie, Ceruledge, Charizard, Charmander',
    'Charmeleon, Chimchar, Cubone, Dragonite, Dratini, Eevee, Electabuzz, Espeon, Fidough, Flareon, Fuecoco, Gardevoir',
    'Gengar, Glaceon, Goomy, Greninja, Grookey, Growlithe, Horsea, Ivysaur, Jolteon, Lapras, Leafeon, Lucario, Luxray',
    'Lycanroc, Magmar, Meowth, Mew, Mewtwo, Mimikyu, Mr. Mime, Munchlax, Ninetales, Oshawott, Pichu, Pidgeotto, Pikachu',
    'Piplup, Ponyta, Psyduck, Quaxly, Raichu, Rattata, Rowlet, Scorbunny, Slowpoke, Snubbull, Sobble, Sprigatito',
    'Squirtle, Sylveon, Teddiursa, Turtwig, Umbreon, Vaporeon, Venusaur, Vulpix, Wartortle, Wooloo, Zoroark, Zorua',
  ]
    .join(', ')
    .split(', '),
);

const isPop = species.map((pokemon) => POPS.has(pokemon.en));

export const popIds = species.flatMap((pokemon, i) => (isPop[i] ? [pokemon.id] : []));

/** What the native recognizer returns: a similarity for every species, in Pokédex order, and for scenes without one. */
export type FigureScores = { species: number[]; scenes: number[] };

export type FigureGuess = { id: number; score: number };

/**
 * `seen` says whether a Pokémon is in the picture at all. `card` means it looks like a trading card, which the card
 * scanner reads far better.
 */
export type FigureMatch = { seen: boolean; card: boolean; guesses: FigureGuess[] };

// Every scene the model compares against, in order, is listed in scripts/figure-eval/build-model.py.
export const CARD_SCENE = 27;

/** On the bench, figures beat the best empty scene by 0.041 or more, and no empty scene came above -0.005. */
const SEEN_MARGIN = 0.025;

/** In standard deviations of a picture's own scores. */
const POP_BONUS = 1.5;

/** How far ahead the best guess is before it's taken without asking, averaged over the frames looked at. */
const SURE_MARGIN = 0.3;

const UNSURE_FRAMES = 4;

const GUESSES = 6;

/** Scores as distances from the picture's average, so a bright and a dim photo compare alike. */
function ratings(scores: number[]) {
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const spread = Math.sqrt(scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / scores.length) || 1;

  return scores.map((score, i) => (score - mean) / spread + (isPop[i] ? POP_BONUS : 0));
}

const topGuesses = (rated: number[]): FigureGuess[] =>
  rated
    .map((score, i) => ({ id: i + 1, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, GUESSES);

const best = (scores: number[]) => scores.reduce((top, score) => Math.max(top, score), -Infinity);

export function matchFigure({ species: scores, scenes }: FigureScores): FigureMatch {
  const nothing = best(scenes);
  const seen = best(scores) - nothing > SEEN_MARGIN;

  return { seen, card: !seen && scenes[CARD_SCENE] === nothing, guesses: seen ? topGuesses(ratings(scores)) : [] };
}

/** The frames of one look at a figure. Empty frames forget it, so the next figure starts fresh. */
export type FigureLook = { frames: number; total: number[]; leader?: number; streak: number };

export type FigureFrameResult = { look: FigureLook; match: FigureMatch; found: boolean };

export const newLook = (): FigureLook => ({ frames: 0, total: [], streak: 0 });

/**
 * Adds a camera frame. Averaging frames steadies close calls like Pikachu and Pichu. The figure is `found` once two
 * frames in a row agree and the lead is clear, or when a few frames keep agreeing on a slim lead.
 */
export function addFrame(look: FigureLook, scores: FigureScores): FigureFrameResult {
  const match = matchFigure(scores);

  if (!match.seen) return { look: newLook(), match, found: false };
  const rated = ratings(scores.species);
  const total = look.frames ? look.total.map((sum, i) => sum + rated[i]) : rated;
  const frames = look.frames + 1;
  const guesses = topGuesses(total.map((sum) => sum / frames));
  const leader = match.guesses[0].id;
  const streak = leader === look.leader ? look.streak + 1 : 1;
  const agreed = streak >= 2 && guesses[0].id === leader;
  const lead = guesses[0].score - guesses[1].score;

  return {
    look: { frames, total, leader, streak },
    match: { ...match, guesses },
    found: agreed && (lead >= SURE_MARGIN || streak >= UNSURE_FRAMES),
  };
}
