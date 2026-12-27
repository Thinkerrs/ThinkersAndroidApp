export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Zoom = Point & { scale: number };
export const initialZoom: Zoom = { scale: 1, x: 0, y: 0 };
export const maxZoom = 5;

function bound(value: number, scaled: number, viewport: number) {
  const limit = Math.max(0, (scaled - viewport) / 2);
  return Math.max(-limit, Math.min(limit, value));
}

// All touch positions are relative to the center of the untransformed viewport.
// Clamp to the actual contained photo, excluding letterboxing on either axis.
export function movePhoto(
  view: Size,
  photo: Size,
  from: Zoom,
  scale: number,
  anchor: Point,
  target = anchor,
): Zoom {
  const next = Math.max(1, Math.min(maxZoom, scale));
  if (next === 1) return initialZoom;
  const fit =
    photo.width > 0 && photo.height > 0
      ? Math.min(view.width / photo.width, view.height / photo.height)
      : 0;
  const width = fit ? photo.width * fit : view.width;
  const height = fit ? photo.height * fit : view.height;
  return {
    scale: next,
    x: bound(
      target.x + ((from.x - anchor.x) * next) / from.scale,
      width * next,
      view.width,
    ),
    y: bound(
      target.y + ((from.y - anchor.y) * next) / from.scale,
      height * next,
      view.height,
    ),
  };
}

type Touch = { locationX: number; locationY: number };
export function touchFrame(touches: readonly Touch[], view: Size) {
  if (!touches.length || touches.length > 2) return;
  const [a, b] = touches;
  const dx = b ? b.locationX - a.locationX : 0,
    dy = b ? b.locationY - a.locationY : 0;
  return {
    x: a.locationX + dx / 2 - view.width / 2,
    y: a.locationY + dy / 2 - view.height / 2,
    span: b ? Math.hypot(dx, dy) : 0,
    count: touches.length,
  };
}
