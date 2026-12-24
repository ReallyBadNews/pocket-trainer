"""Refresh bundled species types, evolutions, English Pokédex entries, sizes, rarity, abilities and the type chart
from PokéAPI's public CSV data.

Python 3 standard library only; no API key. Output is deterministic, so reruns only change when VERSION does.
"""
import csv
import io
import json
import pathlib
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
DEST = ROOT / 'src' / 'data' / 'species-details.json'
# The July 2026 snapshot. PokéAPI rewrote and added many entries that November and December, which would reword about 700
# of the entries the app already shows. Use 'master' to take them.
VERSION = 'a81dfc349390e4b53fd92e579c588b1204bbb6af'
BASE = f'https://raw.githubusercontent.com/PokeAPI/pokeapi/{VERSION}/data/v2/csv/'
ENGLISH = '9'
FILES = ('pokemon_species', 'types', 'pokemon', 'pokemon_types', 'version_groups', 'versions', 'pokemon_species_flavor_text',
         'pokemon_abilities', 'ability_names', 'type_efficacy')
# Type ids 1-18 are the battle types; stellar, unknown and shadow never appear on a default form.
TYPES = ('normal', 'fighting', 'flying', 'poison', 'ground', 'rock', 'bug', 'ghost', 'steel',
         'fire', 'water', 'grass', 'electric', 'psychic', 'ice', 'dragon', 'dark', 'fairy')

def download(name):
    with urllib.request.urlopen(f'{BASE}{name}.csv', timeout=120) as response:
        return list(csv.DictReader(io.StringIO(response.read().decode('utf-8'))))

with ThreadPoolExecutor(len(FILES)) as pool:
    tables = dict(zip(FILES, pool.map(download, FILES)))
rows = tables.__getitem__

def clean(text):
    # Game text wraps with newlines and page breaks (\f); a soft hyphen or real hyphen at a wrap joins one word.
    text = re.sub(r'­\s*', '', text)
    text = re.sub(r'-[ \t]*[\n\f]\s*', '-', text)
    text = text.replace('POKéMON', 'Pokémon')
    return re.sub(r'\s+', ' ', text).strip()

# Words that say nothing about what an entry is about, left out when two entries are compared.
FILLER = set("""a about after all also an and any are as at be been before but by can do does each even every for from had has have if
in into is it its itself just like may more most much no not of off on one only or other out over own pokémon said so some such than
that the their them then there these they this those to too up very was were what when where which while who will with won would you
your""".split())
# The Game Boy and early DS games print names and items in capitals (PIKACHU, BERRIES), which voices may spell out.
SHOUTING = re.compile(r'\b(?!DNA|UFO|MPH|PSI)[A-Z]{3,}|HO-OH|POKé')
# Entries sharing this much of the shorter one's vocabulary tell the same story twice.
SAME_STORY = 0.5

def vocabulary(text, name):
    # The first five letters match words of one family (electric, electricity) without a real stemmer.
    words = re.findall(r'[a-zé0-9]+', re.sub(r"[’']\w+", '', text.lower()))
    return {w[:5] for w in words if w not in FILLER and w not in name.lower().split('-')}

def overlap(a, b):
    return len(a & b) / max(1, min(len(a), len(b)))

species = sorted(rows('pokemon_species'), key=lambda r: int(r['id']))
ids = [int(r['id']) for r in species]
if ids != list(range(1, len(ids) + 1)) or len(ids) < 1025:
    raise RuntimeError(f'Unexpected species ids: {len(ids)} rows ending at {ids[-1]}')
type_names = {r['id']: r['identifier'] for r in rows('types')}
if [type_names[str(i)] for i in range(1, 19)] != list(TYPES):
    raise RuntimeError('PokéAPI type ids changed')

# Each species' default form carries its types, size and ability (the pokemon id equals the species id through #1025).
forms = {r['species_id']: r for r in rows('pokemon') if r['is_default'] == '1'}
default_form = {species_id: r['id'] for species_id, r in forms.items()}
form_types = {}
for r in sorted(rows('pokemon_types'), key=lambda r: int(r['slot'])):
    form_types.setdefault(r['pokemon_id'], []).append(int(r['type_id']) - 1)

# Most recent main-series game wins, ordered by release (version group order), then version id within a pair
# (Scarlet, Violet). The Legends games read like a researcher's journal, which is harder for young readers and
# odd when read aloud, so they are only used for species with no other English entry.
JOURNALS = {'legends-arceus', 'legends-za'}
group_order = {r['id']: int(r['order']) for r in rows('version_groups')}
version_rank = {r['id']: (r['identifier'] not in JOURNALS, group_order[r['version_group_id']], int(r['id'])) for r in rows('versions')}
entries = {}
for r in rows('pokemon_species_flavor_text'):
    if r['language_id'] == ENGLISH:
        entries.setdefault(r['species_id'], []).append((version_rank[r['version_id']], clean(r['flavor_text'])))

def pick_entries(name, found):
    """The newest entry, then the one from another game that shares the fewest words with it (the newest of equals)."""
    found = sorted(found, reverse=True)
    if not found:
        return '', ''
    (main_series, *_), text = found[0]
    known = vocabulary(text, name)
    # A journal entry is only a second opinion for a species whose first entry had to come from a journal too.
    others = [(overlap(known, vocabulary(other, name)), other) for rank, other in found[1:]
              if rank[0] == main_series and not SHOUTING.search(other)]
    shared, second = min(others, key=lambda o: o[0], default=(1, ''))
    return text, second if shared < SAME_STORY else ''

# Ability 0 is "none". Slot 1 is the first regular ability; hidden abilities are too rare to describe a species by.
ability_names = {r['ability_id']: r['name'] for r in rows('ability_names') if r['local_language_id'] == ENGLISH}
first_ability = {}
for r in sorted(rows('pokemon_abilities'), key=lambda r: int(r['slot'])):
    if r['is_hidden'] == '0':
        first_ability.setdefault(r['pokemon_id'], ability_names[r['ability_id']])
species_abilities = [first_ability.get(default_form.get(r['id'], ''), '') for r in species]
abilities = ['', *sorted(set(species_abilities) - {''})]

# chart[attacker][defender] counts halves, so 0 is no effect, 1 is half, 2 is normal and 4 is double damage.
chart = [[None] * len(TYPES) for _ in TYPES]
for r in rows('type_efficacy'):
    attacker, defender = int(r['damage_type_id']) - 1, int(r['target_type_id']) - 1
    if attacker < len(TYPES) and defender < len(TYPES):
        chart[attacker][defender] = int(r['damage_factor']) // 50
if any(factor not in (0, 1, 2, 4) for row in chart for factor in row):
    raise RuntimeError('PokéAPI type chart is incomplete or has a new damage factor')

types, parents, texts, seconds, heights, weights, rarities = [], [], [], [], [], [], []
for r in species:
    kinds = form_types.get(default_form.get(r['id'], ''), [])
    if not kinds or any(k >= len(TYPES) for k in kinds):
        raise RuntimeError(f"Species {r['id']} has no battle type")
    types.append(kinds)
    # Babies (Pichu, Tyrogue) are roots because their evolved forms point back at them.
    parents.append(int(r['evolves_from_species_id'] or 0))
    text, second = pick_entries(r['identifier'], entries.get(r['id'], []))
    texts.append(text)
    seconds.append(second)
    size = forms[r['id']]
    heights.append(int(size['height']))
    weights.append(int(size['weight']))
    rarities.append(2 if r['is_mythical'] == '1' else 1 if r['is_legendary'] == '1' else 0)
if not all(0 <= p <= len(ids) for p in parents):
    raise RuntimeError('Evolution parent outside the species list')
if min(heights + weights) < 1:
    raise RuntimeError('A species has no height or weight')

# Parallel arrays indexed by species id - 1 keep the bundle compact.
details = {'source': BASE, 'types': TYPES, 't': types, 'from': parents, 'text': texts, 'second': seconds,
           'height': heights, 'weight': weights, 'rarity': rarities,
           'ability': [abilities.index(name) for name in species_abilities], 'abilities': abilities, 'chart': chart}
DEST.write_text(json.dumps(details, ensure_ascii=False, separators=(',', ':')))
print(f'{DEST.relative_to(ROOT)}: {len(ids)} species, {sum(1 for t in texts if t)} entries, '
      f'{sum(1 for t in seconds if t)} second entries, {DEST.stat().st_size:,} bytes')
