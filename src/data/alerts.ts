import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import type { PriceAlert } from "../types";

export interface AlertEvaluation {
  triggered: boolean;
  nextArmed: boolean;
}

/**
 * Evaluates a single price alert against a fresh (non-stale) price in alert.currency.
 * - Notifies once when crossed.
 * - Re-arms only after the price moves back across the target.
 */
export function evaluateAlert(
  alert: PriceAlert,
  price: number
): AlertEvaluation {
  if (alert.direction === "above") {
    if (alert.armed && price >= alert.target) {
      return { triggered: true, nextArmed: false };
    }
    if (!alert.armed && price < alert.target) {
      return { triggered: false, nextArmed: true };
    }
  } else {
    if (alert.armed && price <= alert.target) {
      return { triggered: true, nextArmed: false };
    }
    if (!alert.armed && price > alert.target) {
      return { triggered: false, nextArmed: true };
    }
  }

  return { triggered: false, nextArmed: alert.armed };
}

const MARKET_CLOSED_THRESHOLD_MS = 15 * 60 * 1000;

function formatAsOf(timestampMs: number): string {
  const date = new Date(timestampMs);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export async function notifyPriceAlert(
  alert: PriceAlert,
  price: number,
  asOfMs?: number
): Promise<void> {
  let granted = await isPermissionGranted();
  if (!granted) {
    const permission = await requestPermission();
    granted = permission === "granted";
  }
  if (!granted) return;

  const formattedPrice = price.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(price) >= 100 ? 2 : 4,
  });
  const formattedTarget = alert.target.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(alert.target) >= 100 ? 2 : 4,
  });

  const marketClosed =
    typeof asOfMs === "number" &&
    Date.now() - asOfMs > MARKET_CLOSED_THRESHOLD_MS;
  const body = marketClosed
    ? `Current price: ${formattedPrice} ${alert.currency} (market closed, as of ${formatAsOf(asOfMs)})`
    : `Current price: ${formattedPrice} ${alert.currency}`;

  sendNotification({
    title: `${alert.symbol} ${alert.direction} ${formattedTarget} ${alert.currency}`,
    body,
  });
}
