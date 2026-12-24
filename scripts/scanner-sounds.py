"""Synthesizes the figure scanner's sound effects in assets/sounds/. Python standard library only.

  python3 scripts/scanner-sounds.py
"""
import math
import pathlib
import struct
import wave

RATE = 22050
DEST = pathlib.Path(__file__).resolve().parents[1] / 'assets' / 'sounds'


def note(start, length, hertz, to=None, level=0.3):
    """One rounded square-ish beep, optionally sliding to another pitch."""
    samples, phase = [], 0.0
    count = int(RATE * length)
    for i in range(count):
        t = i / count
        phase += (hertz + ((to or hertz) - hertz) * t) / RATE
        tone = sum(math.sin(2 * math.pi * phase * n) / n for n in (1, 3, 5)) * 0.8
        samples.append(tone * level * min(1, i / 110) * min(1, (count - i) / 330) * (1 - 0.45 * t))
    return int(RATE * start), samples


SOUNDS = {
    # The lid opens: a rising chirp and a two-note hello.
    'dex-open': [note(0, 0.09, 520, 1040, 0.22), note(0.12, 0.09, 1175), note(0.22, 0.2, 1568)],
    # A figure is recognized: three quick beeps and a held one.
    'dex-found': [note(0, 0.055, 1319), note(0.085, 0.055, 1319), note(0.17, 0.055, 1319), note(0.255, 0.26, 1760)],
    # Nothing in the database: two low falling tones.
    'dex-unknown': [note(0, 0.13, 392, 370), note(0.17, 0.26, 311, 277)],
}

DEST.mkdir(parents=True, exist_ok=True)
for name, notes in SOUNDS.items():
    mix = [0.0] * (max(start + len(samples) for start, samples in notes) + 400)
    for start, samples in notes:
        for i, value in enumerate(samples):
            mix[start + i] += value
    with wave.open(str(DEST / f'{name}.wav'), 'wb') as out:
        out.setparams((1, 2, RATE, 0, 'NONE', ''))
        out.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32000)) for v in mix))
    print(f'{name}.wav {len(mix) / RATE:.2f} s')
