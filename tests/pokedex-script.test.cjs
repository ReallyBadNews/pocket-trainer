const { test } = require('node:test');

const assert = require('node:assert/strict');

const {
  fullReading,
  greeting,
  noDataLine,
  pokedexScript,
  readingText,
  sentenceAt,
} = require('../.test-build/lib/pokedex-script');

const { secondEntry } = require('../.test-build/lib/species-details');

const { species } = require('../.test-build/lib/catalog');

const TOPICS = ['entry', 'type', 'size', 'family'];

const topic = (id, name) => pokedexScript(id).find((section) => section.topic === name).sentences;

const reading = (id) => fullReading(id).map((sentence) => sentence.text);

test('every species has four topics of sentences a voice can read', () => {
  for (const { id, en } of species) {
    const script = pokedexScript(id);
    assert.deepEqual(
      script.map((section) => section.topic),
      TOPICS,
      en,
    );

    for (const sentence of script.flatMap((section) => section.sentences)) {
      assert.match(sentence, /^[“A-Z].*[.!?]”?$/, `${en}: ${sentence}`);
      // Letters, digits and ordinary punctuation only: no ♀ ♂ — – − % ° or leftover line breaks.
      assert.match(sentence, /^[A-Za-zé\d ,.!?:’“”-]+$/, `${en}: ${sentence}`);
      assert.doesNotMatch(
        sentence,
        / {2}| [,.!?:]|,,|(?<!\.)\.\.(?!\.)|--|\bundefined\b|\bNaN\b/,
        `${en}: ${sentence}`,
      );
      assert.doesNotMatch(sentence, /\ba (?:Electric|Ice|[aeio])|\ban [^AEIOUaeiouh]/, `${en}: ${sentence}`);
    }
  }
});

test('a full reading says everything once, in the order of the show', () => {
  for (const { id, en } of species) {
    const sentences = fullReading(id);
    const texts = sentences.map((sentence) => sentence.text);
    assert.equal(new Set(texts).size, texts.length, en);
    assert.deepEqual(
      [...texts].sort(),
      pokedexScript(id)
        .flatMap((section) => section.sentences)
        .sort(),
      en,
    );
    assert.deepEqual(
      sentences.map((sentence) => sentence.topic).filter((name, i, all) => name !== all[i - 1]),
      ['entry', 'type', 'family', 'entry', 'size', 'type'],
      en,
    );

    for (const sentence of sentences) assert.ok(topic(id, sentence.topic).includes(sentence.text), en);
  }

  assert.deepEqual(fullReading(25), [
    { topic: 'entry', text: 'Pikachu, the Mouse Pokémon.' },
    { topic: 'type', text: 'It is an Electric type.' },
    { topic: 'family', text: 'It is the evolved form of Pichu.' },
    { topic: 'family', text: 'It can evolve into Raichu.' },
    ...topic(25, 'entry')
      .slice(1)
      .map((text) => ({ topic: 'entry', text })),
    { topic: 'size', text: 'It is 1 foot 4 inches tall and weighs 13.2 pounds.' },
    { topic: 'size', text: 'It is about as tall as a bowling pin.' },
    { topic: 'type', text: 'It is weak to Ground moves.' },
    { topic: 'type', text: 'It is strong against Flying and Water types.' },
    { topic: 'type', text: 'It can have an ability called Static.' },
  ]);
});

test('entries tell both stories, then whether the Pokémon is Legendary or Mythical', () => {
  assert.equal(topic(150, 'entry').at(-1), 'It is a Legendary Pokémon.');
  assert.equal(topic(151, 'entry').at(-1), 'It is a Mythical Pokémon.');
  assert.ok(!reading(25).some((sentence) => /Legendary|Mythical/.test(sentence)));
  assert.ok(readingText(topic(131, 'entry')).endsWith(secondEntry(131)));
  // Genesect's games all say the same thing, so it has one entry.
  assert.equal(secondEntry(649), undefined);
  assert.equal(topic(649, 'entry').length, 4);
});

test('names and entries avoid symbols, and abbreviations do not end a sentence', () => {
  assert.equal(reading(29)[0], 'Nidoran female, the Poison Pin Pokémon.');
  assert.equal(reading(32)[0], 'Nidoran male, the Poison Pin Pokémon.');
  assert.equal(reading(122)[0], 'Mr. Mime, the Barrier Pokémon.');
  assert.equal(reading(965)[0], 'Varoom, the Single-Cylinder Pokémon.');
  assert.ok(!reading(29).some((sentence) => sentence.includes('♀')));
  // Mime Jr.'s entry mentions "a Mr. Rime" mid-sentence.
  assert.ok(topic(439, 'entry').some((sentence) => /^It looks for a Mr\. Rime .+\.$/.test(sentence)));

  for (const { id, en } of species) {
    for (const sentence of topic(id, 'entry')) assert.doesNotMatch(sentence, /\bMr\.$|\b(?:mph|lbs)\b/, en);
  }
});

test('types name weaknesses from worst to mildest, strengths and an ability', () => {
  assert.deepEqual(topic(130, 'type'), [
    'It is a Water and Flying type.',
    'Electric moves hit it hardest, doing four times the damage.',
    'It is also weak to Rock moves.',
    'It is strong against Fighting, Ground, Rock, Bug, Fire, and Grass types.',
    'Ground moves do nothing to it.',
    'It can have an ability called Intimidate.',
  ]);
  assert.ok(topic(6, 'type').includes('It is also weak to Water and Electric moves.'));
  // Normal moves are strong against nothing, so Eevee's strengths are left out.
  assert.ok(!topic(133, 'type').some((sentence) => sentence.includes('strong against')));
});

test('an ability that cancels a listed weakness says so', () => {
  // Haunter is part Poison, which is weak to Ground, but it floats.
  assert.match(topic(93, 'type')[1], /^It is weak to Ground,/);
  assert.equal(
    topic(93, 'type').at(-1),
    'It can have an ability called Levitate, which protects it from Ground moves.',
  );
  // Rhyhorn already ignores Electric moves, so Lightning Rod adds nothing.
  assert.equal(topic(111, 'type').at(-1), 'It can have an ability called Lightning Rod.');
});

test('sizes read naturally, with a comparison only when one is close', () => {
  assert.deepEqual(topic(133, 'size'), [
    'It is 1 foot tall and weighs 14.3 pounds.',
    'It is about as tall as a school ruler.',
  ]);
  assert.deepEqual(topic(790, 'size'), [
    'It is 4 inches tall and weighs 2,204.4 pounds.',
    'It weighs about as much as a small car.',
  ]);
  assert.deepEqual(topic(321, 'size'), [
    'It is 47 feet 7 inches tall and weighs 877.4 pounds.',
    'It is longer than a school bus.',
  ]);
  assert.deepEqual(topic(137, 'size'), ['It is 2 feet 7 inches tall and weighs 80.5 pounds.']);
});

test('families cover first, middle, final and branching stages', () => {
  assert.deepEqual(topic(4, 'family'), ['It can evolve into Charmeleon, and then into Charizard.']);
  assert.deepEqual(topic(5, 'family'), ['It is the evolved form of Charmander.', 'It can evolve into Charizard.']);
  assert.deepEqual(topic(6, 'family'), [
    'It is the evolved form of Charmeleon, which evolves from Charmander.',
    'It does not evolve any further.',
  ]);
  assert.deepEqual(topic(133, 'family'), [
    'It can evolve into eight different Pokémon: Vaporeon, Jolteon, Flareon, Espeon, Umbreon, Leafeon, Glaceon, and Sylveon.',
  ]);
  assert.deepEqual(topic(236, 'family'), [
    'It can evolve into three different Pokémon: Hitmonlee, Hitmonchan, and Hitmontop.',
  ]);
  assert.deepEqual(topic(43, 'family'), ['It can evolve into Gloom, and then into Vileplume or Bellossom.']);
  assert.deepEqual(topic(265, 'family'), ['It can evolve into Silcoon or Cascoon.']);
  assert.deepEqual(topic(122, 'family'), ['It is the evolved form of Mime Jr.', 'It can evolve into Mr. Rime.']);

  for (const id of [131, 150, 151]) assert.deepEqual(topic(id, 'family'), ['It does not evolve.']);
});

test('a spoken character index finds its sentence', () => {
  for (const id of [25, 122, 133]) {
    const sentences = reading(id);
    const text = readingText(sentences);
    let start = 0;

    sentences.forEach((sentence, i) => {
      assert.equal(text.slice(start, start + sentence.length), sentence);
      assert.equal(sentenceAt(sentences, start), i);
      assert.equal(sentenceAt(sentences, start + sentence.length - 1), i);
      start += sentence.length + 1;
    });
    assert.equal(sentenceAt(sentences, text.length + 50), sentences.length - 1);
  }

  assert.equal(sentenceAt([], 0), -1);
});

test('the Pokédex greets its trainer, and admits when it has no data', () => {
  assert.match(greeting(' Ash '), /^Hello, Ash! I am your Pokédex/);
  assert.match(greeting('  '), /^Hello, Trainer!/);
  assert.match(noDataLine(), /no data.*discovered\.$/);
  assert.deepEqual(pokedexScript(0), []);
  assert.deepEqual(fullReading(99999), []);
});
