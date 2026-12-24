import { Image } from 'expo-image';
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import layout from '../../assets/crafted/scanner/layout.json';

/**
 * Where a part sits on its panel's art, as fractions from the top left; the corner radius is a fraction of the panel's
 * width. Measured by scripts/blender-scanner-device.py.
 */
export type PartBox = { x: number; y: number; width: number; height: number; cornerRadius?: number };

export const TOP = layout.top;

export const BOTTOM = layout.bottom;

/** The dark red behind the panels. */
export const SCANNER_ROOM = '#5E1620';

const HINGE = layout.hinge.height / layout.hinge.width;

const CLOSED_MS = 420;

const OPEN_MS = 620;

/**
 * Panel sizes that fill the screen: stacked on a phone, side by side like an open book when there's width for it. Needs
 * a SafeAreaProvider inside the scanner's Modal, because the Modal can be upright while the app behind it is sideways.
 */
export function useScannerSize() {
  const { width, height } = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const room = { width: width - insets.left - insets.right, height: height - insets.top - insets.bottom };
  const topRatio = TOP.height / TOP.width;
  const bottomRatio = BOTTOM.height / BOTTOM.width;
  const beside = room.width > room.height;

  const panel = beside
    ? Math.min(room.width / (2 + HINGE), room.height / topRatio)
    : Math.min(room.width, room.height / (topRatio + HINGE + bottomRatio));

  return {
    beside,
    top: { width: panel, height: panel * topRatio },
    bottom: { width: panel, height: panel * bottomRatio },
    hinge: panel * HINGE,
  };
}

/** Puts app content exactly over a part of the art. */
export function Part({ box, style, children }: { box: PartBox; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { top } = useScannerSize();

  return (
    <View
      style={[
        {
          position: 'absolute',
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.width * 100}%`,
          height: `${box.height * 100}%`,
          borderRadius: box.cornerRadius && box.cornerRadius * top.width,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/**
 * The toy Pokédex. It starts closed and its lid swings open on the hinge once, then `onOpened` runs. With Reduce Motion
 * it is simply open.
 */
export function ScannerDevice({ top, bottom, onOpened }: { top: ReactNode; bottom: ReactNode; onOpened: () => void }) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const size = useScannerSize();
  const turn = useSharedValue(reduced ? 1 : 0);

  const opened = useEffectEvent(onOpened);
  useEffect(() => {
    if (!reduced)
      turn.set(withDelay(CLOSED_MS, withTiming(1, { duration: OPEN_MS, easing: Easing.inOut(Easing.cubic) })));
    const timer = setTimeout(() => opened(), reduced ? 0 : CLOSED_MS + OPEN_MS);

    return () => clearTimeout(timer);
  }, [reduced, turn]);

  // The lid is two pictures back to back: its front for the first quarter turn, then the lower panel for the second.
  // It swings toward the viewer, down from the hinge on a phone and to the right when the panels sit side by side.
  const { beside } = size;

  const lid = useAnimatedStyle(() => {
    const angle = interpolate(turn.get(), [0, 0.5], [0, 90], 'clamp');

    return {
      opacity: turn.get() < 0.5 ? 1 : 0,
      transform: [{ perspective: 1400 }, beside ? { rotateY: `${angle}deg` } : { rotateX: `${-angle}deg` }],
    };
  });

  const panel = useAnimatedStyle(() => {
    const angle = interpolate(turn.get(), [0.5, 1], [90, 0], 'clamp');

    return {
      opacity: turn.get() < 0.5 ? 0 : 1,
      transform: [{ perspective: 1400 }, beside ? { rotateY: `${-angle}deg` } : { rotateX: `${angle}deg` }],
    };
  });

  return (
    <View
      style={[
        s.room,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          flexDirection: size.beside ? 'row' : 'column',
          alignItems: size.beside ? 'flex-end' : 'center',
        },
      ]}
    >
      <View style={size.top}>
        <Image source={require('../../assets/crafted/scanner/top.webp')} style={StyleSheet.absoluteFill} />
        {top}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, { transformOrigin: size.beside ? 'right' : 'bottom' }, lid]}
        >
          <Image source={require('../../assets/crafted/scanner/cover.webp')} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
      {/* One picture for both: beside each other, the barrel stands on end between the panels. */}
      <View style={size.beside ? [s.hinge, { width: size.hinge, height: size.bottom.height }] : null}>
        <Image
          source={require('../../assets/crafted/scanner/hinge.webp')}
          contentFit="fill"
          style={{
            width: size.beside ? size.bottom.height : size.top.width,
            height: size.hinge,
            transform: size.beside ? [{ rotate: '90deg' }] : undefined,
          }}
        />
      </View>
      <Animated.View style={[size.bottom, { transformOrigin: size.beside ? 'left' : 'top' }, panel]}>
        <Image source={require('../../assets/crafted/scanner/bottom.webp')} style={StyleSheet.absoluteFill} />
        {bottom}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  room: { flex: 1, backgroundColor: SCANNER_ROOM, justifyContent: 'center' },
  hinge: { alignItems: 'center', justifyContent: 'center' },
});
