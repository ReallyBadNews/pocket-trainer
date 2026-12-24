"""Builds modules/card-scanner/ios/PokemonFigures.mlmodelc, which names a Pokémon figure from its picture.

SigLIP 2 (ViT-B/16, Apache 2.0, by Google) compares pictures with words. This bakes the words into the picture half:
one row for each species in src/data/species.json, then one for each everyday scene in SCENES. The model that ships
takes a 224 px square and returns a similarity per row. Matching rules live in src/lib/figure-match.ts.

  uv run --no-project --python 3.12 --with torch==2.7.0 --with torchvision==0.22.0 --with open_clip_torch --with transformers \
    --with coremltools --with scikit-learn==1.5.1 --with 'numpy<2.3' scripts/figure-eval/build-model.py

Needs a Mac with Xcode. The first run downloads about 1.5 GB. Rebuild it when species.json gains Pokémon. A new model
is a native change, so it reaches phones in a new build, not an EAS Update.
"""
import json
import pathlib
import shutil
import subprocess
import tempfile

import coremltools as ct
import coremltools.optimize.coreml as cto
import open_clip
import torch
from torch.nn.functional import normalize

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEST = ROOT / 'modules' / 'card-scanner' / 'ios' / 'PokemonFigures.mlmodelc'
MODEL = 'ViT-B-16-SigLIP2'
PROMPTS = ('a Funko Pop figure of the Pokémon {}', 'a photo of a {} Pokémon toy figure', '{}, the Pokémon')
# Pointing at one of these means there is no Pokémon to name. CARD_SCENE in figure-match.ts is the trading card's
# place in this list, so add new scenes at the end.
SCENES = (
    'an empty carpet', 'a carpeted floor', 'an empty table', 'a wooden desk', 'a blank wall', 'a blanket',
    'a couch cushion', 'a bean bag chair', 'a bedroom', 'a window', 'a sheet of paper', 'a hand', 'a person',
    "a child's face", 'a cat', 'a dog', 'a shoe', 'a book', 'a box', 'a calendar with numbers', 'a phone screen',
    'a computer keyboard', 'a television', 'a toy car', 'Lego bricks', 'a red Pokédex toy', 'a Poké Ball',
    'a Pokémon trading card', 'a poster on the wall', 'a drawing on paper', 'a blurry photo of nothing', 'a dark room',
    'a rubber band', 'a cup', 'a lamp', 'a door', 'a bookshelf', 'the ceiling', 'grass outside',
)

species = json.loads((ROOT / 'src' / 'data' / 'species.json').read_text())
if [s['id'] for s in species] != list(range(1, len(species) + 1)) or len(species) != 1025:
    raise RuntimeError('FigureVision.speciesCount and the app expect species 1 to 1025 in order')

model, _, _ = open_clip.create_model_and_transforms(MODEL, pretrained='webli')
tokenizer = open_clip.get_tokenizer(MODEL)
model.eval()
device = 'mps' if torch.backends.mps.is_available() else 'cpu'


def describe(texts):
    with torch.no_grad():
        rows = [normalize(model.encode_text(tokenizer(texts[i:i + 128]).to(device)).float(), dim=-1).cpu()
                for i in range(0, len(texts), 128)]
    return torch.cat(rows)


model.to(device)
names = normalize(sum(describe([prompt.format(s['en']) for s in species]) for prompt in PROMPTS), dim=-1)
table = torch.cat([names, describe([f'a photo of {scene}' for scene in SCENES])])
model.to('cpu')


class Figures(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.picture = model.visual
        self.register_buffer('table', table)

    def forward(self, image):
        return normalize(self.picture(image), dim=-1) @ self.table.T


example = torch.rand(1, 3, 224, 224) * 2 - 1
with torch.no_grad():
    traced = torch.jit.trace(Figures().eval(), example)
full = ct.convert(
    traced,
    inputs=[ct.ImageType(name='image', shape=example.shape, scale=1 / 127.5, bias=[-1, -1, -1],
                         color_layout=ct.colorlayout.RGB)],
    outputs=[ct.TensorType(name='scores')],
    minimum_deployment_target=ct.target.iOS16,
    compute_precision=ct.precision.FLOAT16,
)
full.author = 'Google (SigLIP 2), packaged for Pocket Pokédex'
full.license = 'Apache-2.0'
full.short_description = 'Similarity of a picture to each Pokémon, then to scenes without one.'

# 6-bit weights shrink it from 178 MB to 69 MB. The word table, the patch embedding and the position table stay in full:
# compressing those too got clear figures wrong, and 4-bit weights broke matching altogether.
weights = cto.get_weights_metadata(full, weight_threshold=2048)
keep = [name for name, w in weights.items() if len(table) in w.val.shape or 196 in w.val.shape or w.val.ndim == 4]
if len(keep) != 3:
    raise RuntimeError(f'Expected three tables to leave alone, found {keep}')
small = cto.palettize_weights(full, cto.OptimizationConfig(
    global_config=cto.OpPalettizerConfig(mode='kmeans', nbits=6), op_name_configs={name: None for name in keep}))

with tempfile.TemporaryDirectory() as folder:
    small.save(f'{folder}/PokemonFigures.mlpackage')
    subprocess.run(['xcrun', 'coremlcompiler', 'compile', f'{folder}/PokemonFigures.mlpackage', folder,
                    '--platform', 'ios', '--deployment-target', '16.4'], check=True, stdout=subprocess.DEVNULL)
    shutil.rmtree(DEST, ignore_errors=True)
    shutil.copytree(f'{folder}/PokemonFigures.mlmodelc', DEST)
size = sum(f.stat().st_size for f in DEST.rglob('*') if f.is_file())
print(f'{DEST.relative_to(ROOT)}: {len(species)} species, {len(SCENES)} scenes, {size / 1e6:.0f} MB')
