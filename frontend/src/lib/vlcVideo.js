export const ASPECT_MODES = ['fit', 'fill', 'zoom'];

export function nextAspectMode(current) {
  const idx = ASPECT_MODES.indexOf(current);
  return ASPECT_MODES[(idx + 1) % ASPECT_MODES.length];
}

export function aspectLabel(mode) {
  if (mode === 'fill') return 'Fill';
  if (mode === 'zoom') return 'Zoom';
  return 'Fit';
}

export function aspectScale(mode) {
  if (mode === 'zoom') return 1.33;
  if (mode === 'fill') return 1.15;
  return 1;
}

export function seekByDelta({ currentTime = 0, duration = 0, deltaSec = 0 }) {
  const cur = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;
  const max = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : Infinity;
  return Math.max(0, Math.min(max, cur + deltaSec));
}
