import type { WidgetRect } from "../types";

export interface AxisLockResult {
  value: number;
  lockedTo: number | null;
}

export interface ScreenBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Hysteresis snap lock for a single axis (position or size).
 * - If currently locked: stays locked until raw cursor value moves past `unlockThreshold`.
 * - If unlocked: locks onto the closest candidate within `lockThreshold`.
 */
export function resolveAxisLock(
  rawValue: number,
  candidates: number[],
  currentLock: number | null,
  lockThreshold: number,
  unlockThreshold: number
): AxisLockResult {
  if (currentLock !== null) {
    if (Math.abs(rawValue - currentLock) <= unlockThreshold) {
      return { value: currentLock, lockedTo: currentLock };
    }
  }

  let bestTarget: number | null = null;
  let bestDist = lockThreshold + 1;

  for (const target of candidates) {
    const dist = Math.abs(rawValue - target);
    if (dist <= lockThreshold && dist < bestDist) {
      bestDist = dist;
      bestTarget = target;
    }
  }

  if (bestTarget !== null) {
    return { value: Math.round(bestTarget), lockedTo: Math.round(bestTarget) };
  }

  return { value: Math.round(rawValue), lockedTo: null };
}

export function getMoveCandidates(
  width: number,
  height: number,
  siblings: WidgetRect[],
  screen?: ScreenBounds | null
): { x: number[]; y: number[] } {
  const x: number[] = [];
  const y: number[] = [];

  for (const s of siblings) {
    const sRight = s.x + s.width;
    const sBottom = s.y + s.height;
    x.push(s.x, sRight, sRight - width, s.x - width);
    y.push(s.y, sBottom, sBottom - height, s.y - height);
  }

  if (screen) {
    x.push(screen.x, screen.x + screen.width - width);
    y.push(screen.y, screen.y + screen.height - height);
  }

  return { x, y };
}

export function getResizeCandidates(
  x: number,
  y: number,
  siblings: WidgetRect[],
  minWidth: number,
  minHeight: number,
  screen?: ScreenBounds | null
): { width: number[]; height: number[] } {
  const width: number[] = [];
  const height: number[] = [];

  for (const s of siblings) {
    const sRight = s.x + s.width;
    const sBottom = s.y + s.height;

    const wCandidates = [s.width, sRight - x, s.x - x];
    for (const c of wCandidates) {
      if (c >= minWidth) width.push(c);
    }

    const hCandidates = [s.height, sBottom - y, s.y - y];
    for (const c of hCandidates) {
      if (c >= minHeight) height.push(c);
    }
  }

  if (screen) {
    const maxW = screen.x + screen.width - x;
    const maxH = screen.y + screen.height - y;
    if (maxW >= minWidth) width.push(maxW);
    if (maxH >= minHeight) height.push(maxH);
  }

  return { width, height };
}
