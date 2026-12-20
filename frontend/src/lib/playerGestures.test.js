import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  classifyDoubleTap,
  computePreviewTime,
  createLongPressTracker,
} from './playerGestures';
import { classifySwipe } from './swipe';
import { seekByDelta } from './vlcVideo';

describe('Phase 5: Faster Player Gestures', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('Double-tap artwork seek', () => {
    it('classifies left and right double-taps within interval and drift', () => {
      const rect = { rectLeft: 100, rectWidth: 200 };
      expect(
        classifyDoubleTap({
          lastTap: { x: 140, y: 200, time: 1000 },
          now: 1200,
          x: 145,
          y: 205,
          ...rect,
        })
      ).toBe('left');

      expect(
        classifyDoubleTap({
          lastTap: { x: 260, y: 200, time: 1000 },
          now: 1220,
          x: 265,
          y: 198,
          ...rect,
        })
      ).toBe('right');
    });

    it('rejects single taps, expired double-taps, and large finger drift', () => {
      const rect = { rectLeft: 0, rectWidth: 300 };
      expect(classifyDoubleTap({ lastTap: null, now: 1000, x: 50, y: 50, ...rect })).toBeNull();
      expect(
        classifyDoubleTap({
          lastTap: { x: 50, y: 50, time: 1000 },
          now: 1500,
          x: 50,
          y: 50,
          ...rect,
        })
      ).toBeNull();
      expect(
        classifyDoubleTap({
          lastTap: { x: 50, y: 50, time: 1000 },
          now: 1150,
          x: 200,
          y: 50,
          ...rect,
        })
      ).toBeNull();
    });

    it('clamps seek target between 0 and song duration', () => {
      expect(seekByDelta({ currentTime: 4, duration: 200, deltaSec: -10 })).toBe(0);
      expect(seekByDelta({ currentTime: 195, duration: 200, deltaSec: 10 })).toBe(200);
      expect(seekByDelta({ currentTime: 45, duration: 200, deltaSec: 10 })).toBe(55);
    });
  });

  describe('Swipe artwork navigation', () => {
    it('detects horizontal swipes and rejects vertical scrolling gestures', () => {
      expect(classifySwipe({ dx: -80, dy: 5, dt: 220 })).toBe('left');
      expect(classifySwipe({ dx: 85, dy: -6, dt: 240 })).toBe('right');
      expect(classifySwipe({ dx: 12, dy: -90, dt: 240 })).toBe('up');
      expect(classifySwipe({ dx: -15, dy: 20, dt: 200 })).toBeNull();
    });
  });

  describe('Seek-bar time preview', () => {
    it('computes preview time and clamps bubble left percentage inside screen bounds', () => {
      const start = computePreviewTime({ clientX: 0, rectLeft: 50, rectWidth: 200, duration: 200 });
      expect(start.time).toBe(0);
      expect(start.bubbleLeftPercent).toBe(8);

      const mid = computePreviewTime({ clientX: 150, rectLeft: 50, rectWidth: 200, duration: 200 });
      expect(mid.time).toBe(100);
      expect(mid.bubbleLeftPercent).toBe(50);

      const end = computePreviewTime({ clientX: 300, rectLeft: 50, rectWidth: 200, duration: 200 });
      expect(end.time).toBe(200);
      expect(end.bubbleLeftPercent).toBe(92);
    });
  });

  describe('Long-press Next to browse queue', () => {
    it('triggers onTap on short release and keyboard click, never onLongPress', () => {
      const onTap = vi.fn();
      const onLongPress = vi.fn();
      const tracker = createLongPressTracker(() => ({ onTap, onLongPress }), { delay: 480 });

      tracker.onPointerDown({ pointerType: 'touch', clientX: 100, clientY: 100 });
      vi.advanceTimersByTime(150);
      expect(tracker.onPointerUp()).toBe(false);
      expect(tracker.consumeClick()).toBe(true);
      expect(onTap).toHaveBeenCalledTimes(1);
      expect(onLongPress).not.toHaveBeenCalled();
    });

    it('triggers onLongPress after 480ms and suppresses the following click to prevent duplicate action', () => {
      const onTap = vi.fn();
      const onLongPress = vi.fn();
      const tracker = createLongPressTracker(() => ({ onTap, onLongPress }), { delay: 480 });

      tracker.onPointerDown({ pointerType: 'touch', clientX: 100, clientY: 100 });
      vi.advanceTimersByTime(480);
      expect(onLongPress).toHaveBeenCalledTimes(1);
      expect(tracker.onPointerUp()).toBe(true);
      expect(tracker.consumeClick()).toBe(false);
      expect(onTap).not.toHaveBeenCalled();
    });

    it('cancels long-press if pointer moves beyond tolerance', () => {
      const onTap = vi.fn();
      const onLongPress = vi.fn();
      const tracker = createLongPressTracker(() => ({ onTap, onLongPress }), { delay: 480, moveTolerance: 12 });

      tracker.onPointerDown({ pointerType: 'touch', clientX: 100, clientY: 100 });
      vi.advanceTimersByTime(200);
      tracker.onPointerMove({ clientX: 130, clientY: 100 });
      vi.advanceTimersByTime(400);
      expect(onLongPress).not.toHaveBeenCalled();
    });
  });
});
