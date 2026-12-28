import { fetch } from "@tauri-apps/plugin-http";
import type {
  ChartPoint,
  QuoteData,
  QuoteState,
  SearchResult,
  TimeRange,
} from "../types";

export const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const LEASE_TTL_MS = 15 * 1000;
const MIN_BACKOFF_MS = 30 * 1000;
const RATE_LIMIT_BACKOFF_MS = 2 * 60 * 1000;
const MAX_BACKOFF_MS = 15 * 60 * 1000;
const CACHE_PREFIX = "slick:quote:v2:";
const LEASE_PREFIX = "slick:lease:v2:";

const RANGE_PARAMS: Record<TimeRange, { range: string; interval: string }> = {
  "1D": { range: "1d", interval: "5m" },
  "5D": { range: "5d", interval: "15m" },
  "1M": { range: "1mo", interval: "1h" },
  "6M": { range: "6mo", interval: "1d" },
  "1Y": { range: "1y", interval: "1d" },
};

interface CachedEntry {
  quote: QuoteData | null;
  fetchedAt: number;
  failureCount: number;
  backoffUntil: number;
  error: string | null;
  stale: boolean;
}

interface BroadcastMessage {
  cacheKey: string;
  entry: CachedEntry;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        currency?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketTime?: number;
      };
      timestamp?: Array<number | null>;
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }> | null;
    error?: {
      code?: string;
      description?: string;
    } | null;
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    exchDisp?: string;
    exchange?: string;
    currency?: string;
    quoteType?: string;
  }>;
}

class QuoteFetchError extends Error {
  status?: number;
  retryAfterMs?: number;

  constructor(message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.name = "QuoteFetchError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const memoryCache = new Map<string, CachedEntry>();
const inFlight = new Map<string, Promise<CachedEntry>>();
const listeners = new Map<string, Set<(state: QuoteState) => void>>();
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("slick-quotes-v2")
    : null;

function normalizeSymbol(rawSymbol: string): string {
  return rawSymbol.trim().toUpperCase();
}

function makeCacheKey(symbol: string, range: TimeRange): string {
  return `${symbol}::${range}`;
}

function readCached(cacheKey: string): CachedEntry | null {
  const mem = memoryCache.get(cacheKey);
  if (mem) return mem;

  try {
    const raw = localStorage.getItem(CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry;
    memoryCache.set(cacheKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCached(cacheKey: string, entry: CachedEntry): void {
  memoryCache.set(cacheKey, entry);
  try {
    localStorage.setItem(CACHE_PREFIX + cacheKey, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  channel?.postMessage({ cacheKey, entry } satisfies BroadcastMessage);
}

function toQuoteState(entry: CachedEntry | null, loading: boolean): QuoteState {
  if (!entry) {
    return { quote: null, stale: false, loading, error: null };
  }
  return {
    quote: entry.quote,
    stale: entry.stale,
    loading,
    error: entry.error,
  };
}

function notify(cacheKey: string, state: QuoteState): void {
  const set = listeners.get(cacheKey);
  if (!set) return;
  for (const cb of set) {
    cb(state);
  }
}

function tryAcquireLease(cacheKey: string): boolean {
  const key = LEASE_PREFIX + cacheKey;
  const now = Date.now();
  try {
    const raw = localStorage.getItem(key);
    const until = raw ? Number(raw) : 0;
    if (until > now) return false;
    localStorage.setItem(key, String(now + LEASE_TTL_MS));
    return true;
  } catch {
    return true;
  }
}

function releaseLease(cacheKey: string): void {
  try {
    localStorage.removeItem(LEASE_PREFIX + cacheKey);
  } catch {
    // Ignore storage errors
  }
}

function computeBackoffMs(failureCount: number, err: unknown): number {
  if (err instanceof QuoteFetchError) {
    if (err.retryAfterMs && err.retryAfterMs > 0) {
      return Math.min(err.retryAfterMs, MAX_BACKOFF_MS);
    }
    if (err.status === 429) {
      return Math.min(
        RATE_LIMIT_BACKOFF_MS * Math.pow(2, Math.max(0, failureCount - 1)),
        MAX_BACKOFF_MS
      );
    }
  }
  // Retry quickly on startup / transient network-not-ready errors before backing off
  if (failureCount === 1) return 5 * 1000;
  if (failureCount === 2) return 10 * 1000;
  return Math.min(
    MIN_BACKOFF_MS * Math.pow(2, Math.max(0, failureCount - 3)),
    MAX_BACKOFF_MS
  );
}

if (channel) {
  channel.addEventListener("message", (event: MessageEvent<BroadcastMessage>) => {
    const { cacheKey, entry } = event.data;
    if (!cacheKey || !entry) return;
    memoryCache.set(cacheKey, entry);
    notify(cacheKey, toQuoteState(entry, false));
  });
}

/**
 * Provider boundary for fetching a quote & aligned chart series from Yahoo Finance.
 * Replace this implementation to swap data providers.
 */
export async function getQuote(
  rawSymbol: string,
  timeRange: TimeRange = "1D"
): Promise<QuoteData> {
  const symbol = normalizeSymbol(rawSymbol);
  if (!symbol) {
    throw new QuoteFetchError("Symbol is required");
  }

  const { range, interval } = RANGE_PARAMS[timeRange] ?? RANGE_PARAMS["1D"];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0",
    },
  });

  if (!response.ok) {
    const retryAfterHeader = response.headers.get("retry-after");
    const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const retryAfterMs = Number.isFinite(retryAfterSeconds)
      ? retryAfterSeconds * 1000
      : undefined;

    if (response.status === 429) {
      throw new QuoteFetchError(
        "Rate limited (429). Backing off…",
        429,
        retryAfterMs
      );
    }
    if (response.status === 404) {
      throw new QuoteFetchError(`Symbol "${symbol}" not found`, 404);
    }
    throw new QuoteFetchError(
      `HTTP ${response.status} fetching ${symbol}`,
      response.status,
      retryAfterMs
    );
  }

  const data = (await response.json()) as YahooChartResponse;
  const chartError = data.chart?.error;
  if (chartError) {
    throw new QuoteFetchError(
      chartError.description || chartError.code || `Error for ${symbol}`
    );
  }

  const result = data.chart?.result?.[0];
  const meta = result?.meta;
  if (!result || !meta || typeof meta.regularMarketPrice !== "number") {
    throw new QuoteFetchError(`No quote data for "${symbol}"`);
  }

  const isPence = meta.currency === "GBp";
  const divisor = isPence ? 100 : 1;
  const currency = isPence ? "GBP" : meta.currency || "USD";

  const price = meta.regularMarketPrice / divisor;
  const rawPrevClose = meta.chartPreviousClose ?? meta.previousClose;
  const previousClose =
    typeof rawPrevClose === "number" ? rawPrevClose / divisor : price;

  const change = price - previousClose;
  const changePercent = previousClose !== 0 ? (change / previousClose) * 100 : 0;

  const asOf =
    typeof meta.regularMarketTime === "number"
      ? meta.regularMarketTime * 1000
      : Date.now();

  const rawClose = result.indicators?.quote?.[0]?.close ?? [];
  const rawTimestamps = result.timestamp ?? [];
  const points: ChartPoint[] = [];
  const sparkline: number[] = [];

  for (let i = 0; i < rawClose.length; i++) {
    const c = rawClose[i];
    if (typeof c !== "number" || !Number.isFinite(c)) continue;
    const val = c / divisor;
    sparkline.push(val);
    const ts = rawTimestamps[i];
    if (typeof ts === "number" && Number.isFinite(ts)) {
      points.push({ time: ts * 1000, price: val });
    }
  }

  return {
    symbol: meta.symbol || symbol,
    price,
    currency,
    previousClose,
    change,
    changePercent,
    asOf,
    sparkline,
    points,
  };
}

/**
 * Search Yahoo Finance symbols by name or ticker.
 */
export async function searchSymbols(query: string): Promise<SearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 1) return [];

  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(trimmed)}&quotesCount=8&newsCount=0`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0",
    },
  });

  if (!response.ok) {
    throw new Error(`Search failed (HTTP ${response.status})`);
  }

  const data = (await response.json()) as YahooSearchResponse;
  const rawQuotes = data.quotes ?? [];

  return rawQuotes
    .filter((q): q is NonNullable<typeof q> & { symbol: string } =>
      Boolean(q.symbol)
    )
    .map((q) => ({
      symbol: q.symbol,
      name: q.shortname || q.longname || q.symbol,
      exchange: q.exchDisp || q.exchange || "",
      currency: q.currency || "",
      quoteType: q.quoteType || "",
    }));
}

async function refreshKey(
  symbol: string,
  timeRange: TimeRange,
  force = false
): Promise<CachedEntry> {
  const cacheKey = makeCacheKey(symbol, timeRange);
  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const cached = readCached(cacheKey);
  const now = Date.now();

  if (!force && cached) {
    const isFresh =
      !cached.stale && now - cached.fetchedAt < REFRESH_INTERVAL_MS;
    const isBackingOff = cached.backoffUntil > now;
    if (isFresh || isBackingOff) {
      return cached;
    }
  }

  if (!force && !tryAcquireLease(cacheKey)) {
    return (
      cached ?? {
        quote: null,
        fetchedAt: 0,
        failureCount: 0,
        backoffUntil: 0,
        error: null,
        stale: false,
      }
    );
  }

  const task = (async () => {
    notify(cacheKey, toQuoteState(cached, true));
    try {
      const quote = await getQuote(symbol, timeRange);
      const entry: CachedEntry = {
        quote,
        fetchedAt: Date.now(),
        failureCount: 0,
        backoffUntil: 0,
        error: null,
        stale: false,
      };
      writeCached(cacheKey, entry);
      notify(cacheKey, toQuoteState(entry, false));
      return entry;
    } catch (err) {
      const prevFailures = cached?.failureCount ?? 0;
      const failureCount = prevFailures + 1;
      const backoffMs = computeBackoffMs(failureCount, err);
      const message = err instanceof Error ? err.message : String(err);

      const entry: CachedEntry = {
        quote: cached?.quote ?? null,
        fetchedAt: cached?.fetchedAt ?? 0,
        failureCount,
        backoffUntil: Date.now() + backoffMs,
        error: message,
        stale: cached?.quote != null,
      };
      writeCached(cacheKey, entry);
      notify(cacheKey, toQuoteState(entry, false));
      return entry;
    } finally {
      releaseLease(cacheKey);
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, task);
  return task;
}

export function subscribeQuote(
  rawSymbol: string,
  onUpdate: (state: QuoteState) => void,
  timeRange: TimeRange = "1D"
): () => void {
  const symbol = normalizeSymbol(rawSymbol);
  if (!symbol) {
    onUpdate({
      quote: null,
      stale: false,
      loading: false,
      error: "Invalid symbol",
    });
    return () => {};
  }

  const cacheKey = makeCacheKey(symbol, timeRange);
  let set = listeners.get(cacheKey);
  if (!set) {
    set = new Set();
    listeners.set(cacheKey, set);
  }
  set.add(onUpdate);

  const cached = readCached(cacheKey);
  const now = Date.now();
  const isFresh =
    cached !== null &&
    !cached.stale &&
    now - cached.fetchedAt < REFRESH_INTERVAL_MS;

  onUpdate(toQuoteState(cached, !cached));

  if (!isFresh) {
    void refreshKey(symbol, timeRange);
  }

  let timerId: number | undefined;
  let disposed = false;

  const scheduleNext = () => {
    if (disposed) return;
    const current = readCached(cacheKey);
    const currentNow = Date.now();
    let delay = REFRESH_INTERVAL_MS;

    if (current) {
      if (current.backoffUntil > currentNow) {
        delay = current.backoffUntil - currentNow;
      } else if (current.fetchedAt > 0 && !current.stale) {
        delay = Math.max(
          1000,
          current.fetchedAt + REFRESH_INTERVAL_MS - currentNow
        );
      }
    }

    timerId = window.setTimeout(async () => {
      await refreshKey(symbol, timeRange);
      scheduleNext();
    }, delay);
  };

  scheduleNext();

  return () => {
    disposed = true;
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
    const currentSet = listeners.get(cacheKey);
    if (currentSet) {
      currentSet.delete(onUpdate);
      if (currentSet.size === 0) {
        listeners.delete(cacheKey);
      }
    }
  };
}
