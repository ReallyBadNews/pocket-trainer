import { createAudioPlayer } from 'expo-audio';
import * as Device from 'expo-device';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { discardFrame, FigureCamera, type FigureCameraHandle, type FigureFrame } from '@/components/figure-camera';
import { BOTTOM, Part, ScannerDevice, TOP, useScannerSize, type PartBox } from '@/components/scanner-device';
import { C, Icon, IconButton, mono, R, S, SearchBox, tick, Txt, type IconName } from '@/components/pokedex-ui';
import { Sheet } from '@/components/sheet';
import { matchesSpecies, species, speciesById, speciesImage } from '@/lib/catalog';
import { useCollection } from '@/lib/collection-context';
import { addFrame, matchFigure, newLook, popIds, type FigureGuess, type FigureMatch } from '@/lib/figure-match';
import {
  fullReading,
  greeting,
  noDataLine,
  pokedexScript,
  readingText,
  sentenceAt,
  type ScriptTopic,
} from '@/lib/pokedex-script';
import { canRecognize, closeFigures, identifyFigure, warmUpFigures } from '@/lib/scanner';
import { speciesTypes, TYPE_COLORS, typeLabel } from '@/lib/species-details';
import { prepareAudio, SHARES_AUDIO, usePokedexVoice } from '@/lib/use-pokedex-voice';

type Step =
  | { name: 'looking' }
  | { name: 'reading'; photo?: string }
  | { name: 'found'; id: number; photo?: string; guesses: FigureGuess[] }
  | { name: 'unknown'; photo?: string; card: boolean };

/** What the black screen shows, and which sentence is being spoken (-1 for none). */
type Reading = { sentences: string[]; topics: (ScriptTopic | undefined)[]; at: number };

const TOPICS: { id: ScriptTopic | 'cry'; label: string; icon: IconName }[] = [
  { id: 'entry', label: 'Entry', icon: 'dex' },
  { id: 'type', label: 'Type', icon: 'bolt' },
  { id: 'size', label: 'Size', icon: 'updown' },
  { id: 'family', label: 'Evolves', icon: 'arrow' },
  { id: 'cry', label: 'Cry', icon: 'note' },
];

const SOUNDS = {
  open: require('../../assets/sounds/dex-open.wav'),
  found: require('../../assets/sounds/dex-found.wav'),
  unknown: require('../../assets/sounds/dex-unknown.wav'),
};

const nameOf = (id: number) => speciesById.get(id)?.en ?? `Pokémon ${id}`;

const line = (text: string): Reading => ({ sentences: [text], topics: [undefined], at: -1 });

// The Pokédex introduces itself to each trainer the first time it's opened, not on every trip.
const introduced = new Set<string>();

/** Short effects for the lid, a match and a miss. */
function useEffects() {
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
      player.current?.remove();
      player.current = null;
    };
  }, []);

  return useCallback(async (sound: keyof typeof SOUNDS) => {
    await prepareAudio();

    if (!alive.current) return;

    try {
      player.current?.remove();
      player.current = createAudioPlayer(SOUNDS[sound], SHARES_AUDIO);
      player.current.play();
    } catch {
      player.current = null;
    }
  }, []);
}

/**
 * A toy Pokédex that names Pokémon figures. Point it at one and it shows that Pokémon, plays its cry and reads
 * everything it knows aloud, like the one in the show. Nothing here changes the card collection.
 */
export function FigureScanner({ onClose }: { onClose: () => void }) {
  const { trainer } = useCollection();
  const voice = usePokedexVoice();
  const play = useEffects();
  const size = useScannerSize();
  const reduced = useReducedMotion();
  const camera = useRef<FigureCameraHandle>(null);
  const look = useRef(newLook());
  // Anything slow checks that this hasn't moved on before it shows or says its result.
  const visit = useRef(0);
  const closed = useRef(false);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>({ name: 'looking' });
  const [reading, setReading] = useState<Reading | null>(null);
  const [talking, setTalking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [torch, setTorch] = useState(false);
  const [hasCamera, setHasCamera] = useState(Device.isDevice);
  const [readsFigures, setReadsFigures] = useState(canRecognize);
  // While the photo library is open or a photo is being taken, live frames would talk over it.
  const [busy, setBusy] = useState(false);
  const found = step.name === 'found' ? step : null;

  const leave = useEffectEvent(() => {
    closed.current = true;
    ++visit.current;
    closeFigures();
  });

  useEffect(() => {
    closed.current = false;
    void warmUpFigures().then((ready) => {
      if (!closed.current) setReadsFigures(ready);
    });

    return () => leave();
  }, []);

  useEffect(() => {
    void play('open');
  }, [play]);

  /** Shows sentences and reads them aloud. With VoiceOver on, it speaks for the Pokédex instead. */
  async function tell(next: Reading, whenDone?: () => void) {
    const id = ++visit.current;
    setReading({ ...next, at: -1 });
    const screenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);

    if (visit.current !== id) return;
    const text = readingText(next.sentences);

    if (screenReader) {
      AccessibilityInfo.announceForAccessibility(text);

      return;
    }

    setTalking(true);
    void voice.say(text, {
      onWord: (index) => {
        const at = sentenceAt(next.sentences, index);
        setReading((current) => (current && visit.current === id && current.at !== at ? { ...current, at } : current));
      },
      onDone: () => {
        if (visit.current !== id) return;
        setTalking(false);
        setReading((current) => current && { ...current, at: -1 });
        whenDone?.();
      },
    });
  }

  function hush() {
    ++visit.current;
    voice.stop();
    setTalking(false);
    setReading((current) => current && { ...current, at: -1 });
  }

  const fullEntry = (id: number): Reading => {
    const sentences = fullReading(id);

    return { sentences: sentences.map((s) => s.text), topics: sentences.map((s) => s.topic), at: -1 };
  };

  /** The reveal: beeps, the Pokémon and its cry, then everything the Pokédex knows. */
  async function show(id: number, guesses: FigureGuess[], photo?: string) {
    hush();
    const turn = visit.current;
    void play('found');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setStep({ name: 'found', id, guesses, photo });
    setReading(fullEntry(id));
    await new Promise((resolve) => setTimeout(resolve, 650));

    if (visit.current !== turn || !(await voice.cry(id)) || visit.current !== turn) return;
    void tell(fullEntry(id));
  }

  function miss(match: FigureMatch, photo?: string) {
    void play('unknown');
    setStep({ name: 'unknown', photo, card: match.card });
    void tell(
      line(match.card ? 'That looks like a Pokémon card. Use Card on the Scan screen to read it.' : noDataLine()),
    );
  }

  async function onFrame(frame: FigureFrame) {
    if (closed.current) return;
    const turn = visit.current;
    const read = await identifyFigure(frame.uri, frame.crop);

    if (visit.current !== turn) return;
    const next = addFrame(look.current, read);
    look.current = next.look;

    if (next.found) void show(next.match.guesses[0].id, next.match.guesses, read.photoUri);
  }

  /** Reads one photo now and takes its best guess, however close. */
  async function readPhoto(uri: string, crop?: FigureFrame['crop']) {
    if (closed.current) return;
    hush();
    const turn = visit.current;
    setStep({ name: 'reading' });
    setReading(line('Analyzing…'));

    try {
      const read = await identifyFigure(uri, crop);

      if (visit.current !== turn) return;
      const match = matchFigure(read);

      if (match.seen) void show(match.guesses[0].id, match.guesses, read.photoUri);
      else miss(match, read.photoUri);
    } catch (e) {
      console.warn('Figure scan failed', e);

      if (visit.current !== turn) return;
      setStep({ name: 'unknown', card: false });
      setReading(line("Oops! That didn't work. Try again."));
    }
  }

  function lookAgain() {
    hush();
    look.current = newLook();
    setStep({ name: 'looking' });
    setReading(null);
  }

  async function pressScan() {
    if (step.name === 'reading' || busy) return;

    if (step.name !== 'looking') {
      lookAgain();

      return;
    }

    if (!hasCamera) {
      await pickPhoto();

      return;
    }

    hush();
    setBusy(true);

    try {
      const frame = await camera.current?.shoot();

      if (frame) {
        await readPhoto(frame.uri, frame.crop);
        discardFrame(frame.uri);
      }
    } catch (e) {
      console.warn('Figure photo failed', e);
      setReading(line("Oops! The photo didn't work. Try again."));
    }

    setBusy(false);
  }

  async function pickPhoto() {
    if (busy) return;
    hush();
    setBusy(true);

    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });

      if (!result.canceled) await readPhoto(result.assets[0].uri);
    } catch (e) {
      console.warn('Figure photo failed', e);
      setReading(line("Oops! That photo didn't open. Try another."));
    }

    setBusy(false);
  }

  function pressTopic(topic: ScriptTopic | 'cry') {
    if (!found) return;

    if (topic === 'cry') {
      hush();
      void voice.cry(found.id);

      return;
    }

    const sentences = pokedexScript(found.id).find((section) => section.topic === topic)?.sentences ?? [];
    hush();
    void tell({ sentences, topics: sentences.map(() => topic), at: -1 });
  }

  /** The D-pad steps through the other guesses, wrapping round. */
  function stepGuess(by: number) {
    if (!found) return;
    const ids = found.guesses.map((guess) => guess.id);
    const at = ids.indexOf(found.id);
    const next = ids[(at + by + ids.length) % ids.length];

    if (next && next !== found.id) void show(next, found.guesses, found.photo);
  }

  function whenOpen() {
    setOpen(true);

    if (!readsFigures || introduced.has(trainer.id)) return;
    introduced.add(trainer.id);
    void tell(line(greeting(trainer.name)), () => setReading(null));
  }

  const prompt = !readsFigures
    ? 'I can’t see figures on this device. Press Find to hear about any Pokémon.'
    : hasCamera
      ? 'Point me at a Pokémon figure.'
      : 'Pick a photo of a Pokémon figure.';

  const topic = reading?.topics[reading.at];
  const screen = { width: size.top.width * TOP.screen.width, height: size.top.height * TOP.screen.height };
  const scanning = open && readsFigures && !choosing && !busy && step.name === 'looking';
  const canStep = !!found && found.guesses.length > 1;

  const top = (
    <>
      <Glow box={TOP.lensGlass} color="#9BEBFF" on={scanning || step.name === 'reading' || talking} round />
      <Glow box={TOP.lights[0]} color="#FF7B7B" on={step.name === 'unknown'} round steady />
      <Glow box={TOP.lights[1]} color="#FFE07A" on={scanning || step.name === 'reading'} round />
      <Glow box={TOP.lights[2]} color="#8CF59B" on={!!found} round steady />
      <View style={s.corner}>
        {hasCamera && readsFigures && (
          <IconButton
            round
            dark
            icon="bolt"
            label={torch ? 'Turn off the light' : 'Turn on the light'}
            onPress={() => setTorch((on) => !on)}
          />
        )}
        <IconButton round dark icon="close" label="Close the Pokédex" onPress={onClose} />
      </View>
      <Part box={TOP.screen} style={s.screen}>
        {found ? (
          <Portrait key={found.id} id={found.id} reduced={reduced} />
        ) : step.name === 'unknown' ? (
          <View style={s.unknown}>
            <Txt maxFontSizeMultiplier={1} style={s.question}>
              ?
            </Txt>
          </View>
        ) : (
          open &&
          readsFigures && (
            <FigureCamera
              ref={camera}
              {...screen}
              active={scanning}
              torch={torch}
              onFrame={onFrame}
              onAvailable={(available) => {
                setHasCamera(available);

                if (!available) setTorch(false);
              }}
            />
          )
        )}
      </Part>
      <Part box={TOP.scanButton}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={step.name === 'looking' ? 'Scan now' : 'Scan another figure'}
          disabled={!open || !readsFigures || step.name === 'reading'}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            void pressScan();
          }}
          style={({ pressed }) => [s.fill, s.round, pressed && s.pressed]}
        >
          <Icon name="scan" color="white" size={26} />
        </Pressable>
      </Part>
      <Part box={TOP.miniScreen} style={s.mini}>
        {(step.name === 'found' || step.name === 'unknown') && step.photo ? (
          <Image source={step.photo} style={s.fill} contentFit="cover" accessibilityLabel="Your figure" />
        ) : (
          <Txt maxFontSizeMultiplier={1.1} style={s.miniText}>
            {step.name === 'reading' || !readsFigures ? '…' : 'READY'}
          </Txt>
        )}
      </Part>
      <Part box={TOP.dpad} style={s.dpad}>
        <DpadHalf label="Previous guess" disabled={!canStep} onPress={() => stepGuess(-1)} />
        <DpadHalf label="Next guess" disabled={!canStep} onPress={() => stepGuess(1)} />
      </Part>
    </>
  );

  const bottom = (
    <>
      <Part box={BOTTOM.readout} style={s.readout}>
        {found && <Identity id={found.id} />}
        <Transcript key={found?.id ?? step.name} reading={reading ?? line(prompt)} />
      </Part>
      {TOPICS.map((item, i) => (
        <Part key={item.id} box={BOTTOM.keys[i]}>
          <Key
            label={item.label}
            icon={item.icon}
            lit={!!topic && topic === item.id}
            disabled={!found}
            hint={found ? `Hear about ${nameOf(found.id)}` : undefined}
            onPress={() => pressTopic(item.id)}
          />
        </Part>
      ))}
      <Part box={BOTTOM.whiteKeys[0]}>
        {found ? (
          <Key
            light
            label={talking ? 'Stop' : 'Read all'}
            icon={talking ? 'stop' : 'speaker'}
            onPress={() => (talking ? hush() : void tell(fullEntry(found.id)))}
          />
        ) : (
          <Key
            light
            label="Photos"
            icon="photo"
            disabled={step.name === 'reading' || !readsFigures}
            onPress={() => void pickPhoto()}
          />
        )}
      </Part>
      <Part box={BOTTOM.whiteKeys[1]}>
        <Key
          light
          label={found ? 'Not it?' : 'Find'}
          icon="search"
          disabled={step.name === 'reading'}
          onPress={() => {
            hush();
            setChoosing(true);
          }}
        />
      </Part>
      <Glow box={BOTTOM.voiceLight} color="#FFE07A" on={talking} round />
    </>
  );

  return (
    <View style={{ flex: 1 }} accessibilityViewIsModal>
      <ScannerDevice top={top} bottom={bottom} onOpened={whenOpen} />
      <Modal visible={choosing} transparent animationType="fade" onRequestClose={() => setChoosing(false)}>
        {choosing && (
          <ChooseSpecies
            guesses={found?.guesses ?? []}
            current={found?.id}
            onClose={() => setChoosing(false)}
            onChoose={(id) => {
              setChoosing(false);
              const guesses = found?.guesses ?? [];
              void show(id, guesses.some((g) => g.id === id) ? guesses : [{ id, score: 0 }, ...guesses], found?.photo);
            }}
          />
        )}
      </Modal>
    </View>
  );
}

/** The Pokémon on the main screen, on its type's color. */
function Portrait({ id, reduced }: { id: number; reduced: boolean }) {
  const [type] = speciesTypes(id);

  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(180)}
      style={[s.fill, s.portrait, { backgroundColor: type ? `${TYPE_COLORS[type]}` : C.screen }]}
    >
      <View style={s.halo} />
      <Animated.View entering={reduced ? undefined : ZoomIn.duration(320)} style={s.art}>
        <Image
          accessibilityLabel={nameOf(id)}
          source={speciesImage(id)}
          style={s.fill}
          contentFit="contain"
          cachePolicy="memory-disk"
        />
      </Animated.View>
    </Animated.View>
  );
}

function Identity({ id }: { id: number }) {
  return (
    <View style={s.identity}>
      <Txt accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={s.name}>
        {nameOf(id)}
      </Txt>
      <Txt numberOfLines={1} maxFontSizeMultiplier={1.2} style={s.number}>
        #{String(id).padStart(4, '0')} · {speciesTypes(id).map(typeLabel).join(' / ')}
      </Txt>
    </View>
  );
}

/** The words being read. The current sentence is bright and kept in view. */
function Transcript({ reading }: { reading: Reading }) {
  const scroll = useRef<ScrollView>(null);
  const tops = useRef<number[]>([]);
  const reduced = useReducedMotion();
  useEffect(() => {
    const top = tops.current[reading.at];

    if (top !== undefined) scroll.current?.scrollTo({ y: Math.max(0, top - 6), animated: !reduced });
  }, [reading.at, reduced]);

  return (
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={s.transcript} indicatorStyle="white">
      {reading.sentences.map((sentence, i) => (
        <View key={`${i}:${sentence}`} onLayout={(event) => (tops.current[i] = event.nativeEvent.layout.y)}>
          <Txt style={[s.sentence, reading.at >= 0 && reading.at !== i && s.quiet]}>{sentence}</Txt>
        </View>
      ))}
    </ScrollView>
  );
}

function Key({
  label,
  icon,
  onPress,
  light = false,
  lit = false,
  disabled = false,
  hint,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  light?: boolean;
  lit?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const color = light ? C.ink : 'white';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected: lit }}
      disabled={disabled}
      onPress={() => {
        tick();
        onPress();
      }}
      style={({ pressed }) => [
        s.fill,
        light ? s.whiteKey : s.key,
        lit && s.keyLit,
        disabled && { opacity: 0.45 },
        pressed && s.pressed,
      ]}
    >
      <Icon name={icon} color={color} size={light ? 18 : 20} />
      <Txt
        numberOfLines={1}
        maxFontSizeMultiplier={1.15}
        style={{ color, fontSize: light ? 14 : 12, fontWeight: '700' }}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

function DpadHalf({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        tick();
        onPress();
      }}
      style={({ pressed }) => [{ flex: 1 }, pressed && s.dpadPressed]}
    />
  );
}

/** Lights a lamp in the art. It pulses while the Pokédex is busy; `steady` lamps just come on. */
function Glow({
  box,
  color,
  on,
  round = false,
  steady = false,
}: {
  box: PartBox;
  color: string;
  on: boolean;
  round?: boolean;
  steady?: boolean;
}) {
  const reduced = useReducedMotion();
  const level = useSharedValue(0);
  const pulsing = on && !steady && !reduced;
  useEffect(() => {
    cancelAnimation(level);

    if (pulsing) {
      level.set(0.25);
      level.set(withRepeat(withTiming(0.85, { duration: 620 }), -1, true));
    } else level.set(withTiming(on ? 0.75 : 0, { duration: reduced ? 0 : 180 }));

    return () => cancelAnimation(level);
  }, [level, on, pulsing, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: level.get() }));

  return (
    <Part box={box} style={{ pointerEvents: 'none' }}>
      <Animated.View
        style={[s.fill, { backgroundColor: color, shadowColor: color }, s.glow, round && s.round, style]}
      />
    </Part>
  );
}

/** Other guesses first, then a search of every Pokémon, for when the Pokédex gets it wrong. */
function ChooseSpecies({
  guesses,
  current,
  onChoose,
  onClose,
}: {
  guesses: FigureGuess[];
  current?: number;
  onChoose: (id: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const others = guesses.flatMap((guess) => (guess.id === current ? [] : [guess.id]));

  const ids = useMemo(() => {
    if (!query.trim()) return others.length ? others : popIds;

    return species.flatMap((pokemon) => (matchesSpecies(pokemon, query) ? [pokemon.id] : [])).slice(0, 30);
  }, [query, others]);

  return (
    <Sheet title={current ? 'Which Pokémon is it?' : 'Find a Pokémon'} onClose={onClose}>
      <View style={s.search}>
        <SearchBox value={query} onChange={setQuery} placeholder="Pokémon name" />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.choices}>
        {ids.map((id) => (
          <Choice key={id} id={id} onPress={() => onChoose(id)} />
        ))}
        {!ids.length && <Txt muted>No Pokémon by that name. Check the spelling.</Txt>}
      </ScrollView>
    </Sheet>
  );
}

function Choice({ id, onPress }: { id: number; onPress: () => void }): ReactNode {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={nameOf(id)}
      onPress={() => {
        tick();
        onPress();
      }}
      style={({ pressed }) => [s.choice, pressed && { opacity: 0.7 }]}
    >
      <Image
        source={speciesImage(id)}
        style={{ width: 84, height: 84 }}
        contentFit="contain"
        cachePolicy="memory-disk"
      />
      <Txt variant="label" style={{ textAlign: 'center' }}>
        {nameOf(id)}
      </Txt>
    </Pressable>
  );
}

const s = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  round: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  corner: { position: 'absolute', top: 0, right: S.xl, flexDirection: 'row', gap: S.xs },
  screen: { overflow: 'hidden', backgroundColor: '#0E1A15' },
  portrait: { alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: '78%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#FFFFFF59' },
  art: { width: '92%', height: '92%' },
  unknown: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  question: { fontFamily: mono, fontSize: 96, lineHeight: 116, color: '#8FBF85', fontWeight: '700' },
  mini: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  miniText: { fontFamily: mono, fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#123A1B', letterSpacing: 1 },
  dpad: { flexDirection: 'row', borderRadius: R.md, overflow: 'hidden' },
  dpadPressed: { backgroundColor: '#FFFFFF33' },
  readout: { overflow: 'hidden' },
  identity: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: S.sm,
    paddingHorizontal: S.md,
    paddingTop: S.sm,
  },
  name: { flexShrink: 1, color: '#E9FFE2', fontSize: 20, lineHeight: 26, fontWeight: '700' },
  number: { color: '#9CCB92', fontFamily: mono, fontSize: 12, lineHeight: 18 },
  transcript: { paddingHorizontal: S.md, paddingVertical: S.sm, gap: S.xs },
  sentence: { color: '#D5F5CC', fontSize: 16, lineHeight: 23 },
  quiet: { color: '#7FA678' },
  key: { alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 6 },
  keyLit: { backgroundColor: '#FFFFFF4D' },
  whiteKey: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 6 },
  glow: { borderRadius: 6, shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
  search: { paddingHorizontal: S.lg, paddingTop: S.md },
  choices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: S.sm, padding: S.lg },
  choice: { width: 104, minHeight: 116, alignItems: 'center', gap: S.xs, padding: S.xs },
});
