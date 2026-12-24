import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Icon, Txt, tick } from './pokedex-ui';

const tips = {
  card: [
    'Fit all four corners in the frame and hold steady.',
    'Tilt shiny cards a little to dodge glare.',
    'Keep the tiny number at the bottom in view.',
    'Try a dark table so the edges stand out.',
  ],
  page: [
    'Choose the pocket count, then fit the whole page.',
    'Hold your phone flat above the sleeves.',
    'Check each match before adding the page.',
  ],
};

function Landscape() {
  return (
    <Svg
      width="100%"
      height="100%"
      style={StyleSheet.absoluteFill}
      viewBox="0 0 340 130"
      preserveAspectRatio="none"
      pointerEvents="none"
    >
      <Defs>
        <LinearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor="#A2E1FF" />
          <Stop offset="100%" stopColor="#EDFFFA" />
        </LinearGradient>
      </Defs>
      <Rect width="340" height="130" fill="url(#sky)" />
      <Circle cx="64" cy="54" r="44" fill="#FFF7CE" />
      <Path
        d="M0 38 Q8 20 22 34 Q33 31 39 42 H0 M255 22 Q263 11 271 16 Q285 -5 301 16 Q317 12 320 22Z"
        fill="#FFFFFF"
        opacity=".85"
      />
      <Path d="M0 87 L26 65 L56 91 L86 49 L120 115 L130 109 L142 130 H0" fill="#7DBDD8" />
      <Path d="M67 76 L86 49 L105 73 L89 67 L84 75 L81 69Z" fill="#FFF" />
      <Path d="M0 94 Q42 75 111 109 T250 116 Q305 109 340 84 V130 H0" fill="#60C5AB" />
      <Path d="M0 108 Q62 90 143 130 H0 M217 130 Q307 96 340 105 V130" fill="#268D85" />
      <Path d="M13 60 l3 8 7 3 -7 2 -3 8 -3 -8 -7 -2 7 -3Z M104 12 l3 7 7 3 -7 2 -3 7 -2 -7 -7 -2 7 -3Z" fill="white" />
    </Svg>
  );
}

export function FieldGuide({
  mode,
  title,
  detail,
  onPress,
}: {
  mode: 'card' | 'page';
  title?: string;
  detail?: string;
  onPress?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const turn = useSharedValue(0);
  const reduced = useReducedMotion();

  const motion = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.abs(turn.get()) * 0.65 }, { rotate: turn.get() + 'deg' }],
  }));

  // One decoded atlas. Move its window on the UI thread so tapping never starts a render loop in JS.
  const spin = useSharedValue(0);

  const frameStyle = useAnimatedStyle(() => {
    const frame = Math.floor(spin.get()) % 24;

    return { left: `${-(frame % 6) * 100}%` as const, top: `${-Math.floor(frame / 6) * 100}%` as const };
  });

  const heading = title ?? (mode === 'card' ? 'Pip’s tips' : 'Page tips');
  const message = detail ?? tips[mode][index % tips[mode].length];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={heading + ', ' + message}
      accessibilityHint={onPress ? undefined : 'Show the next tip'}
      onPress={() => {
        tick();

        if (onPress) {
          onPress();

          return;
        }

        setIndex((n) => n + 1);

        if (!reduced && mode === 'card') {
          spin.set(0);
          spin.set(withTiming(24, { duration: 820, easing: Easing.inOut(Easing.quad) }));
        }

        if (!reduced)
          turn.set(
            withSequence(
              withTiming(-12, { duration: 120 }),
              withTiming(7, { duration: 145 }),
              withTiming(0, { duration: 125 }),
            ),
          );
      }}
      style={({ pressed }) => [styles.scene, pressed && { opacity: 0.84 }]}
    >
      <Landscape />
      <Animated.View style={[styles.art, motion]}>
        {mode === 'card' && !onPress && !reduced ? (
          <Animated.View style={[styles.atlas, frameStyle]}>
            <Image
              source={require('../../assets/crafted/pip-spin.png')}
              style={StyleSheet.absoluteFill}
              contentFit="fill"
            />
          </Animated.View>
        ) : (
          <Image
            source={
              mode === 'card' ? require('../../assets/crafted/pip.png') : require('../../assets/crafted/star-album.png')
            }
            contentFit="contain"
            style={StyleSheet.absoluteFill}
          />
        )}
      </Animated.View>
      <View style={styles.copy}>
        <View style={styles.row}>
          <Txt variant="subtitle" style={{ fontWeight: '800', flex: 1 }}>
            {heading}
          </Txt>
          {onPress ? (
            <Icon name="chevron" size={16} />
          ) : (
            <View style={styles.row}>
              {tips[mode].map((tip, i) => (
                <View
                  key={tip}
                  style={[styles.dot, i === index % tips[mode].length && { backgroundColor: '#173B5D' }]}
                />
              ))}
            </View>
          )}
        </View>
        <Txt accessibilityLiveRegion="polite" variant="label" style={{ color: '#204363' }}>
          {message}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scene: { overflow: 'hidden', borderRadius: 20, minHeight: 126, flexDirection: 'row', alignItems: 'center' },
  atlas: { position: 'absolute', width: '600%', height: '400%' },
  art: { overflow: 'hidden', width: '38%', maxWidth: 150, aspectRatio: 1 },
  copy: { flex: 1, paddingRight: 16, paddingVertical: 18, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#709FB9' },
});
