import { useEffect, useRef, useState } from "react";
import {
  currentMonitor,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
} from "@tauri-apps/api/window";
import { subscribeQuote } from "../data/quotes";
import {
  getMoveCandidates,
  getResizeCandidates,
  resolveAxisLock,
  type ScreenBounds,
} from "../data/snap";
import {
  getWidgetRects,
  loadSettings,
  loadWidgets,
  onSettingsChanged,
  onWidgetsChanged,
  openWidgetEditor,
  removeWidgetFromStore,
  updateWidgetBounds,
  updateWidgetSettings,
} from "../data/store";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WIDGET_SETTINGS,
  TIME_RANGES,
  type AppSettings,
  type QuoteState,
  type TimeRange,
  type WidgetRect,
  type WidgetSettings,
} from "../types";
import { Sparkline } from "./Sparkline";

interface WidgetViewProps {
  symbol: string;
}

const MIN_LOGICAL_WIDTH = 160;
const MIN_LOGICAL_HEIGHT = 96;
const LOCK_LOGICAL_PX = 14;
const UNLOCK_LOGICAL_PX = 28;

interface DragSession {
  mode: "move" | "resize";
  pointerId: number;
  startScreenX: number;
  startScreenY: number;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  scale: number;
  minW: number;
  minH: number;
  lockThreshold: number;
  unlockThreshold: number;
  xCandidates: number[];
  yCandidates: number[];
  wCandidates: number[];
  hCandidates: number[];
  lockedX: number | null;
  lockedY: number | null;
  lockedW: number | null;
  lockedH: number | null;
  lastAppliedX: number;
  lastAppliedY: number;
  lastAppliedW: number;
  lastAppliedH: number;
  ready: boolean;
  ended: boolean;
  pendingBounds: { x: number; y: number; width: number; height: number } | null;
  flushing: boolean;
}

function formatPrice(value: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(value) >= 100 ? 2 : 4,
  });
}

function formatTime(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(59, 130, 246, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function WidgetView({ symbol }: WidgetViewProps) {
  const [state, setState] = useState<QuoteState>({
    quote: null,
    stale: false,
    loading: true,
    error: null,
  });
  const [chartState, setChartState] = useState<QuoteState>({
    quote: null,
    stale: false,
    loading: false,
    error: null,
  });
  const [fxState, setFxState] = useState<QuoteState>({
    quote: null,
    stale: false,
    loading: false,
    error: null,
  });
  const [costFxState, setCostFxState] = useState<QuoteState>({
    quote: null,
    stale: false,
    loading: false,
    error: null,
  });
  const [settings, setSettings] = useState<WidgetSettings>(
    DEFAULT_WIDGET_SETTINGS
  );
  const [appSettings, setAppSettings] = useState<AppSettings>(
    DEFAULT_APP_SETTINGS
  );
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const sessionRef = useRef<DragSession | null>(null);
  const isLocked = settings.locked || appSettings.lockAllWidgets;

  // Always subscribe to 1D for live price and daily change
  useEffect(() => {
    return subscribeQuote(symbol, setState, "1D");
  }, [symbol]);

  // Subscribe to selected chart range when different from 1D
  useEffect(() => {
    if (settings.timeRange === "1D") {
      setChartState({ quote: null, stale: false, loading: false, error: null });
      return;
    }
    return subscribeQuote(symbol, setChartState, settings.timeRange);
  }, [symbol, settings.timeRange]);

  // Load and live-sync per-widget and global settings
  useEffect(() => {
    const win = getCurrentWindow();
    const id = win.label;
    let disposed = false;

    const applyWidget = (match: WidgetSettings & { id?: string }) => {
      if (disposed) return;
      const next: WidgetSettings = {
        accentColor: match.accentColor ?? DEFAULT_WIDGET_SETTINGS.accentColor,
        opacity: match.opacity ?? DEFAULT_WIDGET_SETTINGS.opacity,
        alwaysOnTop: match.alwaysOnTop ?? DEFAULT_WIDGET_SETTINGS.alwaysOnTop,
        showSparkline:
          match.showSparkline ?? DEFAULT_WIDGET_SETTINGS.showSparkline,
        displayCurrency: match.displayCurrency ?? "",
        timeRange: match.timeRange ?? "1D",
        locked: match.locked ?? false,
        textScale: match.textScale ?? 1,
        textColor: match.textColor ?? DEFAULT_WIDGET_SETTINGS.textColor,
        holdingQty: match.holdingQty ?? null,
        holdingCost: match.holdingCost ?? null,
        holdingCurrency: match.holdingCurrency ?? "",
      };
      setSettings(next);
      void win.setAlwaysOnTop(next.alwaysOnTop).catch(() => {});
    };

    void loadWidgets()
      .then((list) => {
        const match = list.find((w) => w.id === id);
        if (match) applyWidget(match);
      })
      .catch(() => {});

    void loadSettings()
      .then((s) => {
        if (!disposed) setAppSettings(s);
      })
      .catch(() => {});

    const unlistenWidgets = onWidgetsChanged((list) => {
      const match = list.find((w) => w.id === id);
      if (match) applyWidget(match);
    });

    const unlistenApp = onSettingsChanged((s) => {
      if (!disposed) setAppSettings(s);
    });

    return () => {
      disposed = true;
      void unlistenWidgets.then((u) => u());
      void unlistenApp.then((u) => u());
    };
  }, []);

  // Dismiss context menu on click outside or Escape
  useEffect(() => {
    if (!menuPos) return;
    const close = () => setMenuPos(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuPos]);

  async function patchMySettings(patch: Partial<WidgetSettings>) {
    const win = getCurrentWindow();
    const next: WidgetSettings = { ...settings, ...patch };
    setSettings(next);
    if (patch.alwaysOnTop !== undefined) {
      await win.setAlwaysOnTop(next.alwaysOnTop).catch(() => {});
    }
    await updateWidgetSettings(win.label, next).catch(() => {});
  }

  async function flushBounds(session: DragSession) {
    if (session.flushing) return;
    session.flushing = true;
    const win = getCurrentWindow();

    try {
      while (session.pendingBounds) {
        const next = session.pendingBounds;
        session.pendingBounds = null;

        if (session.mode === "move") {
          if (
            next.x !== session.lastAppliedX ||
            next.y !== session.lastAppliedY
          ) {
            session.lastAppliedX = next.x;
            session.lastAppliedY = next.y;
            await win.setPosition(new PhysicalPosition(next.x, next.y));
          }
        } else {
          if (
            next.width !== session.lastAppliedW ||
            next.height !== session.lastAppliedH
          ) {
            session.lastAppliedW = next.width;
            session.lastAppliedH = next.height;
            await win.setSize(new PhysicalSize(next.width, next.height));
          }
        }
      }
    } catch {
      // Ignore transient window state errors
    } finally {
      session.flushing = false;
    }
  }

  async function startSession(
    e: React.PointerEvent<HTMLElement>,
    mode: "move" | "resize"
  ) {
    if (e.button !== 0 || isLocked) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuPos(null);

    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const session: DragSession = {
      mode,
      pointerId: e.pointerId,
      startScreenX: e.screenX,
      startScreenY: e.screenY,
      startX: 0,
      startY: 0,
      startW: 0,
      startH: 0,
      scale: 1,
      minW: MIN_LOGICAL_WIDTH,
      minH: MIN_LOGICAL_HEIGHT,
      lockThreshold: LOCK_LOGICAL_PX,
      unlockThreshold: UNLOCK_LOGICAL_PX,
      xCandidates: [],
      yCandidates: [],
      wCandidates: [],
      hCandidates: [],
      lockedX: null,
      lockedY: null,
      lockedW: null,
      lockedH: null,
      lastAppliedX: 0,
      lastAppliedY: 0,
      lastAppliedW: 0,
      lastAppliedH: 0,
      ready: false,
      ended: false,
      pendingBounds: null,
      flushing: false,
    };

    sessionRef.current = session;

    const win = getCurrentWindow();
    try {
      const [pos, size, scale, siblings, monitor] = await Promise.all([
        win.outerPosition(),
        win.outerSize(),
        win.scaleFactor(),
        getWidgetRects(win.label),
        currentMonitor().catch(() => null),
      ]);

      if (session.ended || sessionRef.current !== session) return;

      const minW = Math.round(MIN_LOGICAL_WIDTH * scale);
      const minH = Math.round(MIN_LOGICAL_HEIGHT * scale);
      const siblingRects: WidgetRect[] = siblings;
      const screenBounds: ScreenBounds | null = monitor
        ? {
            x: monitor.position.x,
            y: monitor.position.y,
            width: monitor.size.width,
            height: monitor.size.height,
          }
        : null;

      const moveCands = getMoveCandidates(
        size.width,
        size.height,
        siblingRects,
        screenBounds
      );
      const resizeCands = getResizeCandidates(
        pos.x,
        pos.y,
        siblingRects,
        minW,
        minH,
        screenBounds
      );

      session.startX = pos.x;
      session.startY = pos.y;
      session.startW = size.width;
      session.startH = size.height;
      session.lastAppliedX = pos.x;
      session.lastAppliedY = pos.y;
      session.lastAppliedW = size.width;
      session.lastAppliedH = size.height;
      session.scale = scale;
      session.minW = minW;
      session.minH = minH;
      session.lockThreshold = LOCK_LOGICAL_PX * scale;
      session.unlockThreshold = UNLOCK_LOGICAL_PX * scale;
      session.xCandidates = moveCands.x;
      session.yCandidates = moveCands.y;
      session.wCandidates = resizeCands.width;
      session.hCandidates = resizeCands.height;
      session.ready = true;
    } catch {
      session.ended = true;
      sessionRef.current = null;
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const session = sessionRef.current;
    if (!session || session.pointerId !== e.pointerId || !session.ready) return;

    const dx = (e.screenX - session.startScreenX) * session.scale;
    const dy = (e.screenY - session.startScreenY) * session.scale;

    if (session.mode === "move") {
      const rx = resolveAxisLock(
        session.startX + dx,
        session.xCandidates,
        session.lockedX,
        session.lockThreshold,
        session.unlockThreshold
      );
      const ry = resolveAxisLock(
        session.startY + dy,
        session.yCandidates,
        session.lockedY,
        session.lockThreshold,
        session.unlockThreshold
      );

      session.lockedX = rx.lockedTo;
      session.lockedY = ry.lockedTo;
      session.pendingBounds = {
        x: rx.value,
        y: ry.value,
        width: session.startW,
        height: session.startH,
      };
    } else {
      const rw = resolveAxisLock(
        Math.max(session.minW, session.startW + dx),
        session.wCandidates,
        session.lockedW,
        session.lockThreshold,
        session.unlockThreshold
      );
      const rh = resolveAxisLock(
        Math.max(session.minH, session.startH + dy),
        session.hCandidates,
        session.lockedH,
        session.lockThreshold,
        session.unlockThreshold
      );

      session.lockedW = rw.lockedTo;
      session.lockedH = rh.lockedTo;
      session.pendingBounds = {
        x: session.startX,
        y: session.startY,
        width: rw.value,
        height: rh.value,
      };
    }

    void flushBounds(session);
  }

  async function endSession(e: React.PointerEvent<HTMLElement>) {
    const session = sessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    session.ended = true;
    sessionRef.current = null;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!session.ready) return;

    await flushBounds(session);

    const win = getCurrentWindow();
    try {
      const [pos, size, scale] = await Promise.all([
        win.outerPosition(),
        win.outerSize(),
        win.scaleFactor(),
      ]);
      await updateWidgetBounds(
        win.label,
        pos.x / scale,
        pos.y / scale,
        size.width / scale,
        size.height / scale
      );
    } catch {
      // Ignore transient persistence errors
    }
  }

  function handleShellPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (
      target.closest(
        "button, .widget-resize-handle, .chart-container, .widget-context-menu"
      )
    ) {
      return;
    }
    void startSession(e, "move");
  }

  function handleResizePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    void startSession(e, "resize");
  }

  function handleContextMenu(e: React.MouseEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    const menuW = 164;
    const menuH = 220;
    const x = Math.min(e.clientX, Math.max(4, window.innerWidth - menuW - 4));
    const y = Math.min(e.clientY, Math.max(4, window.innerHeight - menuH - 4));
    setMenuPos({ x, y });
  }

  async function handleClose() {
    const win = getCurrentWindow();
    await removeWidgetFromStore(win.label);
    await win.close();
  }

  // Currency conversion for display
  const nativeCurrency = state.quote?.currency?.toUpperCase() ?? "";
  const targetCurrency = settings.displayCurrency.trim().toUpperCase();
  const needsFx =
    Boolean(nativeCurrency) &&
    Boolean(targetCurrency) &&
    targetCurrency !== nativeCurrency;
  const fxSymbol = needsFx ? `${nativeCurrency}${targetCurrency}=X` : "";

  useEffect(() => {
    if (!fxSymbol) {
      setFxState({ quote: null, stale: false, loading: false, error: null });
      return;
    }
    return subscribeQuote(fxSymbol, setFxState, "1D");
  }, [fxSymbol]);

  const { quote: rawQuote, stale: quoteStale, loading, error } = state;
  const fxRate = needsFx ? fxState.quote?.price ?? null : null;
  const fxUnavailable =
    needsFx && !fxState.loading && fxRate === null && fxState.error !== null;
  const activeCurrency = fxRate !== null ? targetCurrency : nativeCurrency;

  // FX conversion for holdings average cost if holding currency differs from active display currency
  const holdingCostCurrency = (
    settings.holdingCurrency ||
    nativeCurrency ||
    ""
  ).toUpperCase();
  const needsCostFx =
    settings.holdingQty !== null &&
    settings.holdingQty > 0 &&
    settings.holdingCost !== null &&
    Boolean(activeCurrency) &&
    Boolean(holdingCostCurrency) &&
    holdingCostCurrency !== activeCurrency;
  const costFxSymbol = needsCostFx
    ? `${holdingCostCurrency}${activeCurrency}=X`
    : "";

  useEffect(() => {
    if (!costFxSymbol) {
      setCostFxState({
        quote: null,
        stale: false,
        loading: false,
        error: null,
      });
      return;
    }
    return subscribeQuote(costFxSymbol, setCostFxState, "1D");
  }, [costFxSymbol]);

  const quote =
    rawQuote && fxRate !== null
      ? {
          ...rawQuote,
          currency: targetCurrency,
          price: rawQuote.price * fxRate,
          previousClose: rawQuote.previousClose * fxRate,
          change: rawQuote.change * fxRate,
        }
      : rawQuote;

  const rawChartPoints =
    settings.timeRange === "1D"
      ? rawQuote?.points ?? []
      : chartState.quote?.points ?? rawQuote?.points ?? [];
  const chartPoints =
    fxRate !== null
      ? rawChartPoints.map((p) => ({ ...p, price: p.price * fxRate }))
      : rawChartPoints;

  const stale =
    quoteStale ||
    (needsFx && fxRate !== null && fxState.stale) ||
    (settings.timeRange !== "1D" && chartState.stale);
  const isPositive = (quote?.change ?? 0) >= 0;
  const chartPositive =
    chartPoints.length >= 2
      ? chartPoints[chartPoints.length - 1].price >= chartPoints[0].price
      : isPositive;
  const sign = isPositive ? "+" : "";

  // Holdings calculation
  let holdingValue: number | null = null;
  let holdingPnL: number | null = null;
  let holdingPnLPct: number | null = null;

  if (quote && settings.holdingQty !== null && settings.holdingQty > 0) {
    holdingValue = settings.holdingQty * quote.price;
    if (settings.holdingCost !== null && settings.holdingCost > 0) {
      const rate = needsCostFx ? costFxState.quote?.price ?? null : 1;
      if (rate !== null) {
        const totalCost = settings.holdingQty * settings.holdingCost * rate;
        holdingPnL = holdingValue - totalCost;
        holdingPnLPct = totalCost > 0 ? (holdingPnL / totalCost) * 100 : null;
      }
    }
  }

  // Accent-derived subtle dark gradient so text & chart stay readable for any color
  const alpha = Math.max(0.2, Math.min(1, settings.opacity));
  const accentGlow = hexToRgba(settings.accentColor, 0.22 * alpha);
  const accentMid = hexToRgba(settings.accentColor, 0.08 * alpha);
  const baseDark = `rgba(18, 21, 28, ${alpha})`;
  const deepDark = `rgba(12, 14, 19, ${alpha})`;

  const shellStyle = {
    "--widget-accent": settings.accentColor,
    "--widget-text": settings.textColor || "#eef1f6",
    "--widget-scale": String(settings.textScale || 1),
    background: `radial-gradient(120% 90% at 0% 0%, ${accentGlow} 0%, ${accentMid} 42%, transparent 72%), linear-gradient(160deg, ${baseDark} 0%, ${deepDark} 100%)`,
    boxShadow: `inset 0 1px 0 ${hexToRgba(settings.accentColor, 0.3)}`,
  } as React.CSSProperties;

  return (
    <div
      className={`widget-shell${isLocked ? " is-locked" : ""}`}
      style={shellStyle}
      onPointerDown={handleShellPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => void endSession(e)}
      onPointerCancel={(e) => void endSession(e)}
      onContextMenu={handleContextMenu}
    >
      <button
        type="button"
        className="widget-close"
        onClick={handleClose}
        title="Remove widget"
        aria-label="Remove widget"
      >
        ×
      </button>

      <div className="widget-header">
        <span className="widget-symbol">
          {quote?.symbol ?? symbol.toUpperCase()}
        </span>
        {quote && <span className="widget-currency">{quote.currency}</span>}
        <span className="widget-range-pill">{settings.timeRange}</span>
        {isLocked && (
          <span className="widget-lock-pill" title="Widget locked">
            locked
          </span>
        )}
      </div>

      {!quote ? (
        <div className="widget-status">
          {loading ? (
            <span>Loading…</span>
          ) : (
            <span className="widget-status-error">
              {error ?? "Unavailable"}
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="widget-price-row">
            <span className="widget-price">{formatPrice(quote.price)}</span>
          </div>

          <div
            className={`widget-change ${isPositive ? "positive" : "negative"}`}
          >
            <span>
              {sign}
              {formatPrice(quote.change)} ({sign}
              {quote.changePercent.toFixed(2)}%)
            </span>
          </div>

          {holdingValue !== null && (
            <div className="widget-holding-row">
              <span>
                {formatPrice(holdingValue)} {quote.currency}
              </span>
              {holdingPnL !== null && (
                <span className={holdingPnL >= 0 ? "positive" : "negative"}>
                  {holdingPnL >= 0 ? "+" : ""}
                  {formatPrice(holdingPnL)}
                  {holdingPnLPct !== null
                    ? ` (${holdingPnL >= 0 ? "+" : ""}${holdingPnLPct.toFixed(1)}%)`
                    : ""}
                </span>
              )}
            </div>
          )}

          {settings.showSparkline && chartPoints.length >= 2 && (
            <div className="widget-sparkline-wrap">
              <Sparkline
                points={chartPoints}
                positive={chartPositive}
                currency={quote.currency}
                timeRange={settings.timeRange}
              />
            </div>
          )}

          <div className="widget-footer">
            <span className="widget-asof">as of {formatTime(quote.asOf)}</span>
            <span className="widget-badges">
              {fxUnavailable && (
                <span
                  className="widget-badge fx-fallback"
                  title={`${fxSymbol} unavailable — showing ${quote.currency}`}
                >
                  {targetCurrency} N/A
                </span>
              )}
              {stale && (
                <span
                  className="widget-badge stale"
                  title={
                    (quoteStale ? error : fxState.error) ??
                    "Using last known value"
                  }
                >
                  stale
                </span>
              )}
            </span>
          </div>
        </>
      )}

      {!isLocked && (
        <div
          className="widget-resize-handle"
          onPointerDown={handleResizePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => void endSession(e)}
          onPointerCancel={(e) => void endSession(e)}
          title="Resize"
          aria-hidden="true"
        />
      )}

      {menuPos && (
        <div
          className="widget-context-menu"
          style={{ left: menuPos.x, top: menuPos.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setMenuPos(null);
              void openWidgetEditor(getCurrentWindow().label);
            }}
          >
            Edit widget
          </button>

          <div className="ctx-divider" />
          <div className="ctx-label">Time range</div>
          <div className="ctx-range-row">
            {TIME_RANGES.map((r: TimeRange) => (
              <button
                key={r}
                type="button"
                className={`ctx-range-btn${settings.timeRange === r ? " active" : ""}`}
                onClick={() => {
                  setMenuPos(null);
                  void patchMySettings({ timeRange: r });
                }}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="ctx-divider" />
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setMenuPos(null);
              void patchMySettings({ locked: !settings.locked });
            }}
          >
            {settings.locked ? "Unlock widget" : "Lock widget"}
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              setMenuPos(null);
              void patchMySettings({ alwaysOnTop: !settings.alwaysOnTop });
            }}
          >
            {settings.alwaysOnTop ? "Disable always on top" : "Always on top"}
          </button>

          <div className="ctx-divider" />
          <button
            type="button"
            className="ctx-item danger"
            onClick={() => {
              setMenuPos(null);
              void handleClose();
            }}
          >
            Remove widget
          </button>
        </div>
      )}
    </div>
  );
}
