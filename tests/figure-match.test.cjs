const { test } = require('node:test');

const assert = require('node:assert/strict');

const { addFrame, matchFigure, newLook, popIds } = require('../.test-build/lib/figure-match');

const { species, speciesById } = require('../.test-build/lib/catalog');

// Production recognizer output for photos of real Pocket Pop figures (scripts/figure-eval/identify.swift).
const reads = new Map(require('./fixtures/figure-scores.json').map((read) => [read.photo, read]));

const names = (match) => match.guesses.map((guess) => speciesById.get(guess.id).en);

/** Feeds photos in as camera frames and reports the frame that settled it. */
function watch(...photos) {
  let look = newLook();

  for (const [i, photo] of photos.entries()) {
    const result = addFrame(look, reads.get(photo));
    look = result.look;

    if (result.found) return { frame: i + 1, name: names(result.match)[0] };
  }

  return { frame: 0, look };
}

test('every listed Pop is a real species name', () => {
  assert.equal(popIds.length, 73);
  assert.ok(popIds.includes(25));
});

test('figures are named from their own photos', () => {
  for (const photo of ['Pikachu', 'Pikachu, close', 'Pikachu, closer', 'Lucario', 'Alakazam']) {
    const match = matchFigure(reads.get(photo));
    assert.equal(match.seen, true, photo);
    assert.equal(names(match)[0], photo.split(',')[0]);
    assert.equal(match.guesses.length, 6);
  }
});

test('a lookalike that was never made as a Pop comes second, but is still offered', () => {
  const read = reads.get('Alakazam');
  const plain = read.species.indexOf(Math.max(...read.species)) + 1;
  assert.equal(speciesById.get(plain).en, 'Abra');
  assert.deepEqual(names(matchFigure(read)).slice(0, 1), ['Alakazam']);
  assert.ok(names(matchFigure(read)).includes('Abra'));
});

test('a Pokémon with no Pop still wins when the picture is clearly of it', () => {
  const scores = species.map((pokemon) => (pokemon.en === 'Snorlax' ? 0.2 : 0.02 + (pokemon.id % 7) / 100));
  assert.equal(names(matchFigure({ species: scores, scenes: [0.05] }))[0], 'Snorlax');
});

test('scenes without a Pokémon give no guesses, and a trading card is pointed out', () => {
  for (const photo of ['carpet', 'toy Pokédex'])
    assert.deepEqual(matchFigure(reads.get(photo)), { seen: false, card: false, guesses: [] });
  assert.deepEqual(matchFigure(reads.get('trading card')), { seen: false, card: true, guesses: [] });
});

test('the camera needs two agreeing frames for a clear figure and more for a close call', () => {
  assert.deepEqual(watch('Lucario', 'Lucario'), { frame: 2, name: 'Lucario' });
  assert.deepEqual(watch('Pikachu, close', 'Pikachu, close', 'Pikachu, close', 'Pikachu, close'), {
    frame: 4,
    name: 'Pikachu',
  });
});

test('an empty frame or another figure starts the look again', () => {
  assert.equal(watch('Lucario', 'carpet', 'Lucario').frame, 0);
  assert.equal(watch('Lucario', 'carpet', 'Lucario', 'Lucario').frame, 4);
  assert.equal(watch('Lucario', 'Alakazam', 'Lucario').frame, 0);
  assert.equal(watch('carpet').look.frames, 0);
});
