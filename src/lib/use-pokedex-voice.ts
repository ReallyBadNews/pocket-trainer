import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { cryUrl, pokedexLine } from './pokedex-voice';

let voice: Promise<string | undefined> | undefined;

// Prefer a clear, higher-quality US English voice when the device has one installed.
const pickVoice = () =>
  (voice ??= Speech.getAvailableVoicesAsync()
    .then(
      (voices) =>
        voices
          .filter((v) => v.language === 'en-US')
          .sort(
            (a, b) =>
              Number(b.quality === Speech.VoiceQuality.Enhanced) - Number(a.quality === Speech.VoiceQuality.Enhanced),
          )[0]?.identifier,
    )
    .catch(() => undefined));

let scannerVoice: Promise<string | undefined> | undefined;

// The scanner sounds like a machine, as the show's Pokédex does. Fred comes with iOS; without him the clear voice
// reads instead, pitched down.
const FRED = 'com.apple.speech.synthesis.voice.Fred';

const pickScannerVoice = () =>
  (scannerVoice ??= Speech.getAvailableVoicesAsync()
    .then((voices) => voices.find((v) => v.identifier === FRED)?.identifier)
    .catch(() => undefined));

/** `onWord` gets the character each spoken word starts at. `onDone` runs only when the reading reaches its end. */
export type SayOptions = { onWord?: (charIndex: number) => void; onDone?: () => void };

const CRY_LIMIT_MS = 3500;

/** Without this, a sound that ends also silences any speech that started meanwhile: both share one audio session. */
export const SHARES_AUDIO = { keepAudioSessionActive: true };

let audioReady: Promise<void> | undefined;

// Cries are sound effects, so they follow the ring/silent switch and mix with other audio.
export const prepareAudio = () =>
  (audioReady ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {}));

/** Reads Pokédex entries aloud and plays cries; everything stops when the screen closes. */
export function usePokedexVoice() {
  const [speaking, setSpeaking] = useState<number | null>(null);
  const player = useRef<AudioPlayer | null>(null);
  const alive = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
      void Speech.stop();
      player.current?.remove();
      player.current = null;
    };
  }, []);

  /** Resolves true once the cry has played or couldn't, and false when something else interrupted it. */
  async function cry(id: number): Promise<boolean> {
    const url = cryUrl(id);
    const request = ++generation.current;
    setSpeaking(null);
    player.current?.remove();
    player.current = null;
    await Speech.stop();

    if (!url) return alive.current && request === generation.current;
    await prepareAudio();

    if (!alive.current || request !== generation.current) return false;

    try {
      const playing = createAudioPlayer(url, SHARES_AUDIO);
      player.current = playing;
      await new Promise<void>((resolve) => {
        // Offline, or on a slow connection, the reading goes ahead without the cry.
        const limit = setTimeout(resolve, CRY_LIMIT_MS);
        playing.addListener('playbackStatusUpdate', (status) => {
          if (!status.didJustFinish) return;
          clearTimeout(limit);
          resolve();
        });
        playing.play();
      });
    } catch {
      player.current = null;
    }

    return alive.current && request === generation.current;
  }

  /** Reads any text in the scanner's voice. */
  async function say(text: string, { onWord, onDone }: SayOptions = {}) {
    const request = ++generation.current;
    setSpeaking(null);
    player.current?.remove();
    player.current = null;
    await Speech.stop();
    const fred = await pickScannerVoice();
    const identifier = fred ?? (await pickVoice());
    const current = () => alive.current && request === generation.current;

    if (!current()) return;
    Speech.speak(text, {
      language: 'en-US',
      voice: identifier,
      pitch: fred ? 1 : 0.75,
      rate: fred ? 0.98 : 0.95,
      onBoundary: ({ charIndex }: { charIndex: number }) => {
        if (current()) onWord?.(charIndex);
      },
      onDone: () => {
        if (current()) onDone?.();
      },
      onError: () => {
        if (current()) onDone?.();
      },
    });
  }

  async function speak(id: number) {
    const text = pokedexLine(id);

    if (!text) return;
    const request = ++generation.current;
    player.current?.remove();
    player.current = null;
    await Speech.stop();
    const identifier = await pickVoice();

    if (!alive.current || request !== generation.current) return;
    setSpeaking(id);

    const done = () => {
      if (alive.current && request === generation.current) setSpeaking(null);
    };

    Speech.speak(text, {
      language: 'en-US',
      voice: identifier,
      pitch: 1.05,
      rate: 0.92,
      onDone: done,
      onStopped: done,
      onError: done,
    });
  }

  function stop() {
    generation.current++;
    void Speech.stop();
    player.current?.remove();
    player.current = null;
    setSpeaking(null);
  }

  return { speaking, speak, say, stop, cry };
}
