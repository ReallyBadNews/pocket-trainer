import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Device from 'expo-device';
import { File } from 'expo-file-system';
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { S, Txt } from '@/components/pokedex-ui';
import { closeFocusZoom, guideRegion, type CameraOptics } from '@/lib/live-capture';
import { backCameraOptics } from '@/lib/scanner';
import type { Crop } from '@/lib/scan-types';

export type FigureFrame = { uri: string; crop: Crop };

export type FigureCameraHandle = {
  /** Takes the photo now, or returns null when the camera can't. Discard the file when done with it. */
  shoot: () => Promise<FigureFrame | null>;
};

/** A Pocket Pop on its stand is about 5 cm wide. Bigger figures just need the phone held farther back. */
const FIGURE_WIDTH_MM = 55;

const GUIDE = 0.86;

/** Slower than the card camera: two frames that agree settle it, so they should be two different looks. */
const FRAME_GAP_MS = 350;

export const discardFrame = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    /* Cache files are cleaned up by the system too. */
  }
};

/**
 * The viewfinder inside the Pokédex's main screen. While `active`, it hands over frame after frame; the square guide
 * is the part of each photo that gets looked at.
 */
export function FigureCamera({
  ref,
  width,
  height,
  active,
  torch,
  onFrame,
  onAvailable,
}: {
  ref: Ref<FigureCameraHandle>;
  width: number;
  height: number;
  active: boolean;
  torch: boolean;
  onFrame: (frame: FigureFrame) => Promise<void>;
  /** False when there's no camera to use here, and true again once access is turned on in Settings. */
  onAvailable: (available: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [optics, setOptics] = useState<CameraOptics | null>(null);
  const [failed, setFailed] = useState(!Device.isDevice);
  const busy = useRef(false);
  const side = Math.min(width, height) * GUIDE;
  const denied = !!permission && !permission.granted && !permission.canAskAgain;
  const usable = !!permission?.granted && !failed;

  // Simulators have no camera, so only real devices are asked for access.
  const askForCamera = useEffectEvent(() => {
    if (Device.isDevice && permission && !permission.granted && permission.canAskAgain) void requestPermission();
  });

  useEffect(() => {
    askForCamera();
  }, [permission?.granted]);

  useEffect(() => {
    if (!Device.isDevice) return;

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void getPermission();
    });

    return () => subscription.remove();
  }, [getPermission]);

  const tellAvailable = useEffectEvent(onAvailable);
  useEffect(() => {
    tellAvailable(!failed && !denied);
  }, [failed, denied]);

  async function capture(quality: number, sound: boolean): Promise<FigureFrame | null> {
    if (!camera.current) return null;
    const photo = await camera.current.takePictureAsync({ quality, shutterSound: sound });
    const guide = { x: (width - side) / 2, y: (height - side) / 2, width: side, height: side };

    return { uri: photo.uri, crop: guideRegion(guide, { width, height }, photo) };
  }

  useImperativeHandle(ref, () => ({
    async shoot() {
      if (!ready) return null;

      // Let a frame that's already being taken finish, so the two captures don't overlap.
      for (let i = 0; busy.current && i < 40; i++) await new Promise((resolve) => setTimeout(resolve, 50));

      return capture(0.9, true);
    },
  }));

  const nextFrame = useEffectEvent(async () => {
    if (busy.current) return;
    busy.current = true;
    let frame: FigureFrame | null = null;

    try {
      frame = await capture(0.7, false);

      if (frame) await onFrame(frame);
    } catch {
      /* A dropped frame is retried; the scan button still works. */
    } finally {
      busy.current = false;

      if (frame) discardFrame(frame.uri);
    }
  });

  const running = active && ready && usable;
  useEffect(() => {
    if (!running) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    const loop = async () => {
      await nextFrame();

      if (!stopped) timer = setTimeout(loop, FRAME_GAP_MS);
    };

    timer = setTimeout(loop, 500);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running]);

  const sweep = useSharedValue(0);
  const sweeping = running && !reduced;
  useEffect(() => {
    if (!sweeping) return;
    sweep.set(0);
    sweep.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1, true));

    return () => cancelAnimation(sweep);
  }, [sweeping, sweep]);
  const sweepStyle = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.get() * (side - 3) }] }));

  if (!usable)
    return (
      <View style={[StyleSheet.absoluteFill, s.message]}>
        <Txt variant="label" style={s.messageText}>
          {denied
            ? 'Camera access is off. Turn it on in Settings, or pick a photo.'
            : failed
              ? 'No camera here. Pick a photo instead.'
              : 'Waking up the camera…'}
        </Txt>
      </View>
    );

  return (
    <View style={StyleSheet.absoluteFill}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        zoom={optics ? closeFocusZoom(optics, FIGURE_WIDTH_MM, side / width) : 0}
        animateShutter={false}
        enableTorch={torch}
        onCameraReady={() => {
          setOptics(backCameraOptics());
          setReady(true);
        }}
        onMountError={(e) => {
          console.warn('Figure camera failed to start', e.message);
          setFailed(true);
        }}
      />
      <View pointerEvents="none" style={s.guideArea}>
        <View style={{ width: side, height: side }}>
          {[s.tl, s.tr, s.bl, s.br].map((corner, i) => (
            <View key={i} style={[s.corner, corner]} />
          ))}
          {sweeping && <Animated.View style={[s.sweep, sweepStyle]} />}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  message: { alignItems: 'center', justifyContent: 'center', padding: S.lg },
  messageText: { color: '#CFE8C6', textAlign: 'center' },
  guideArea: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: '#D9FFF6' },
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 8 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 8 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 8 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 8 },
  sweep: {
    position: 'absolute',
    left: 4,
    right: 4,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#7DEBFF',
    shadowColor: '#7DEBFF',
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
});
