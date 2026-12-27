import React, { useRef, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { initialZoom, maxZoom, movePhoto, touchFrame } from './imageZoom';
import type { Point, Zoom } from './imageZoom';
import { colors } from './theme';

const center = { x: 0, y: 0 };
const emptySize = { width: 0, height: 0 };
type Tap = Point & { time: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
type Props = {
  uri: string;
  onError: () => void;
  onClose: () => void;
  fallback: React.ReactNode;
};

export function ImageViewer({ uri, onError, onClose, fallback }: Props) {
  const [zoom, renderZoom] = useState(initialZoom);
  const current = useRef(initialZoom);
  const viewport = useRef(emptySize);
  const photo = useRef(emptySize);
  const last = useRef<ReturnType<typeof touchFrame>>(undefined);
  const down = useRef<Tap | undefined>(undefined);
  const tap = useRef<Tap | undefined>(undefined);

  function change(next: Zoom) {
    const z = current.current;
    if (z.x === next.x && z.y === next.y && z.scale === next.scale) return;
    current.current = next;
    renderZoom(next);
  }
  function cancel() {
    last.current = undefined;
    tap.current = undefined;
    down.current = undefined;
  }
  function setScale(value: number, focus: Point = center) {
    cancel();
    change(
      movePhoto(viewport.current, photo.current, current.current, value, focus),
    );
  }
  function begin({ nativeEvent: e }: GestureResponderEvent) {
    const point = touchFrame(e.touches, viewport.current);
    last.current = point;
    down.current =
      point?.count === 1 ? { ...point, time: e.timestamp } : undefined;
    if (!down.current) tap.current = undefined;
  }
  function move({ nativeEvent: e }: GestureResponderEvent) {
    const prev = last.current;
    const point = touchFrame(e.touches, viewport.current);
    last.current = point;
    if (!point || !prev || prev.count !== point.count) {
      down.current = tap.current = undefined;
      return;
    }
    if (down.current && distance(point, down.current) > 10)
      down.current = tap.current = undefined;
    const z = current.current;
    if (point.count === 1 && z.scale === 1) return;
    if (point.count === 2 && (prev.span < 1 || point.span < 1)) return;
    const ratio = point.count === 2 ? point.span / prev.span : 1;
    change(
      movePhoto(
        viewport.current,
        photo.current,
        z,
        z.scale * ratio,
        prev,
        point,
      ),
    );
  }
  function end({ nativeEvent: e }: GestureResponderEvent) {
    // When a finger lifts after pinching, rebase the drag on the remaining one.
    last.current = touchFrame(e.touches, viewport.current);
    // Pinch ratios can leave a fractional zoom even when the label reads
    // 100%. Snap only on release so small movements still accumulate.
    if (!e.touches.length && Math.round(current.current.scale * 100) === 100)
      change(initialZoom);
    const first = down.current;
    down.current = undefined;
    const up = touchFrame(e.changedTouches, viewport.current);
    if (
      e.touches.length ||
      !first ||
      !up ||
      e.timestamp - first.time > 300 ||
      distance(first, up) > 10
    ) {
      tap.current = undefined;
      return;
    }
    const old = tap.current;
    if (old && e.timestamp - old.time <= 300 && distance(old, up) <= 32) {
      setScale(current.current.scale > 1 ? 1 : 2.5, up);
    } else tap.current = { ...up, time: e.timestamp };
  }
  function control(
    label: string,
    mark: string,
    action: () => void,
    disabled = false,
  ) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={action}
        style={({ pressed }) => [
          s.button,
          disabled && s.disabled,
          pressed && s.pressed,
        ]}
      >
        <Text style={s.symbol}>{mark}</Text>
      </Pressable>
    );
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView edges={['top']} style={s.status}>
        <SafeAreaView edges={['left', 'right', 'bottom']} style={s.viewer}>
          <View style={s.top}>
            <Text style={s.title}>Photo</Text>
            {control('Close image viewer', '×', onClose)}
          </View>
          <View
            style={s.frame}
            testID="photo-gestures"
            onLayout={({ nativeEvent: { layout } }) => {
              const { width, height } = layout;
              const before = viewport.current;
              viewport.current = { width, height };
              if (before.width !== width || before.height !== height)
                setScale(1);
            }}
            onTouchStart={uri ? begin : undefined}
            onTouchMove={uri ? move : undefined}
            onTouchEnd={uri ? end : undefined}
            onTouchCancel={cancel}
          >
            {uri ? (
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    transform: [
                      { translateX: zoom.x },
                      { translateY: zoom.y },
                      { scale: zoom.scale },
                    ],
                  },
                ]}
              >
                <Image
                  accessibilityLabel="Enlarged photo"
                  accessibilityRole="image"
                  source={{ uri }}
                  resizeMode="contain"
                  style={StyleSheet.absoluteFill}
                  onLoad={({ nativeEvent: { source } }) => {
                    photo.current = {
                      width: source.width,
                      height: source.height,
                    };
                    change(
                      movePhoto(
                        viewport.current,
                        photo.current,
                        current.current,
                        current.current.scale,
                        center,
                      ),
                    );
                  }}
                  onError={onError}
                />
              </View>
            ) : (
              fallback
            )}
          </View>
          {/* Keep the viewport stable while a signed photo URL renews. */}
          <View
            style={[s.footer, !uri && s.hidden]}
            accessibilityElementsHidden={!uri}
            importantForAccessibility={uri ? 'auto' : 'no-hide-descendants'}
            pointerEvents={uri ? 'auto' : 'none'}
          >
            <Text style={s.hint}>
              Pinch or double-tap to zoom. Drag to pan.
            </Text>
            <View style={s.controls}>
              {control(
                'Zoom out',
                '－',
                () => setScale(current.current.scale - 0.5),
                zoom.scale <= 1,
              )}
              <Text style={s.percent}>{Math.round(zoom.scale * 100)}%</Text>
              {control(
                'Zoom in',
                '＋',
                () => setScale(current.current.scale + 0.5),
                zoom.scale >= maxZoom,
              )}
              <Pressable
                onPress={() => setScale(1)}
                style={s.reset}
                accessibilityRole="button"
              >
                <Text style={s.resetLabel}>Reset</Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </SafeAreaView>
    </Modal>
  );
}
const s = StyleSheet.create({
  // The Android activity uses dark status icons, including in modal windows.
  status: { flex: 1, backgroundColor: colors.background },
  viewer: { flex: 1, backgroundColor: '#0C111B' },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  title: { fontSize: 18, fontWeight: '700', color: colors.surface },
  frame: {
    flex: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#05080E',
  },
  hidden: { opacity: 0 },
  footer: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 12, gap: 10 },
  hint: { fontSize: 13, color: '#C9D3E6', textAlign: 'center' },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  button: {
    height: 48,
    width: 48,
    borderRadius: 24,
    backgroundColor: '#27344A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  symbol: { fontSize: 26, color: colors.surface },
  disabled: { opacity: 0.5 },
  pressed: { backgroundColor: colors.primaryDark },
  percent: {
    color: colors.surface,
    fontWeight: '700',
    fontSize: 16,
    minWidth: 62,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  reset: {
    backgroundColor: colors.primaryDark,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 24,
  },
  resetLabel: { fontWeight: '700', fontSize: 15, color: colors.surface },
});
