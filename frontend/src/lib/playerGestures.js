import { useEffect, useRef } from 'react';

/**
 * Classify a tap against the previous tap to detect left/right double-tap seeking.
 * Returns 'left' | 'right' | null. Ignores taps that drifted too far or exceeded maxInterval.
 */
export function classifyDoubleTap(
  { lastTap, now, x, y, rectLeft, rectWidth },
  { maxInterval = 320, maxDrift = 28 } = {}
) {
  if (!lastTap || !Number.isFinite(rectWidth) || rectWidth <= 0) return null;
  if (now - lastTap.time > maxInterval) return null;
  if (Math.hypot(x - lastTap.x, y - lastTap.y) > maxDrift) return null;
  const relX = x - rectLeft;
  return relX < rectWidth / 2 ? 'left' : 'right';
}

/**
 * Compute clamped preview playback time and clamped bubble left percentage [6..94]
 * from pointer/finger clientX over a seek bar bounding rect.
 */
export function computePreviewTime({ clientX, rectLeft, rectWidth, duration }) {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (!Number.isFinite(rectWidth) || rectWidth <= 0 || safeDuration <= 0) {
    return { time: 0, percent: 0, bubbleLeftPercent: 8 };
  }
  const ratio = Math.min(1, Math.max(0, (clientX - rectLeft) / rectWidth));
  const percent = ratio * 100;
  return {
    time: ratio * safeDuration,
    percent,
    bubbleLeftPercent: Math.min(92, Math.max(8, percent)),
  };
}

/**
 * Pure long-press state machine for buttons that support tap + hold (e.g., Next -> Queue).
 * Prevents duplicate triggers, cancels on pointer move > moveTolerance or early release,
 * and exposes shouldSuppressClick() so onClick is skipped after a completed long-press.
 */
export function createLongPressTracker(getHandlers, { delay = 480, moveTolerance = 12 } = {}) {
  let timer = null;
  let start = null;
  let longPressed = false;
  let suppressClick = false;

  const clear = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    start = null;
  };

  const onPointerDown = (e) => {
    // Ignore non-primary mouse buttons
    if (e?.pointerType === 'mouse' && e.button !== 0) return;
    clear();
    longPressed = false;
    suppressClick = false;
    start = { x: e?.clientX ?? 0, y: e?.clientY ?? 0 };
    timer = setTimeout(() => {
      timer = null;
      longPressed = true;
      suppressClick = true;
      getHandlers()?.onLongPress?.();
    }, delay);
  };

  const onPointerMove = (e) => {
    if (!start || !timer) return;
    const dx = (e?.clientX ?? 0) - start.x;
    const dy = (e?.clientY ?? 0) - start.y;
    if (Math.hypot(dx, dy) > moveTolerance) {
      clear();
    }
  };

  const onPointerUp = () => {
    const fired = longPressed;
    clear();
    longPressed = false;
    return fired;
  };

  const onPointerCancel = () => {
    clear();
    longPressed = false;
    suppressClick = false;
  };

  const onContextMenu = (e) => {
    if (longPressed || suppressClick) {
      e?.preventDefault?.();
    }
  };

  const consumeClick = () => {
    if (suppressClick) {
      suppressClick = false;
      return false;
    }
    getHandlers()?.onTap?.();
    return true;
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave: onPointerCancel,
    onContextMenu,
    consumeClick,
    dispose: clear,
  };
}

export function useLongPress(handlers, options) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  const trackerRef = useRef(null);
  if (!trackerRef.current) {
    trackerRef.current = createLongPressTracker(() => handlersRef.current, options);
  }
  useEffect(() => () => trackerRef.current?.dispose?.(), []);
  return trackerRef.current;
}
