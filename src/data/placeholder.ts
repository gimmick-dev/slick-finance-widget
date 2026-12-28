import type { QuoteData } from "../types";

const PLACEHOLDER_MAP: Record<
  string,
  Omit<QuoteData, "asOf" | "change" | "changePercent" | "points">
> = {
  "VWRP.L": {
    symbol: "VWRP.L",
    price: 108.42,
    currency: "GBP",
    previousClose: 107.15,
    sparkline: [
      107.15, 107.28, 107.19, 107.45, 107.62, 107.55, 107.88, 108.05, 107.94,
      108.12, 108.31, 108.42,
    ],
  },
  "ETH-GBP": {
    symbol: "ETH-GBP",
    price: 2418.75,
    currency: "GBP",
    previousClose: 2465.2,
    sparkline: [
      2465.2, 2472.1, 2458.4, 2449.0, 2453.6, 2441.2, 2436.8, 2429.5, 2434.1,
      2422.9, 2415.4, 2418.75,
    ],
  },
};

function hashSymbol(symbol: string): number {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) {
    hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getPlaceholderQuote(rawSymbol: string): QuoteData {
  const symbol = rawSymbol.trim().toUpperCase() || "VWRP.L";
  const preset = PLACEHOLDER_MAP[symbol];

  if (preset) {
    const change = preset.price - preset.previousClose;
    const changePercent = (change / preset.previousClose) * 100;
    return {
      ...preset,
      change,
      changePercent,
      asOf: Date.now(),
      points: preset.sparkline.map((price, idx) => ({
        time: Date.now() - (preset.sparkline.length - 1 - idx) * 300_000,
        price,
      })),
    };
  }

  const seed = hashSymbol(symbol);
  const basePrice = 20 + (seed % 480) + ((seed >> 4) % 100) / 100;
  const isPositive = seed % 2 === 0;
  const deltaRatio = (((seed >> 2) % 35) + 5) / 1000;
  const change = basePrice * deltaRatio * (isPositive ? 1 : -1);
  const previousClose = basePrice - change;
  const sparkline = Array.from({ length: 12 }, (_, idx) => {
    const progress = idx / 11;
    const wave = Math.sin(idx * 1.1 + (seed % 7)) * basePrice * 0.004;
    return Number((previousClose + change * progress + wave).toFixed(2));
  });
  sparkline[sparkline.length - 1] = basePrice;

  return {
    symbol,
    price: basePrice,
    currency: "USD",
    previousClose,
    change,
    changePercent: (change / previousClose) * 100,
    asOf: Date.now(),
    sparkline,
    points: sparkline.map((price, idx) => ({
      time: Date.now() - (sparkline.length - 1 - idx) * 300_000,
      price,
    })),
  };
}
