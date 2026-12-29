import { useEffect, useRef, useState } from "react";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";
import { evaluateAlert, notifyPriceAlert } from "../data/alerts";
import { searchSymbols, subscribeQuote } from "../data/quotes";
import {
  exportBackup,
  importBackup,
  loadAlerts,
  loadSettings,
  loadWidgets,
  onAlertsChanged,
  onEditWidgetRequested,
  onSettingsChanged,
  onWidgetsChanged,
  removeAlertFromStore,
  removeWidgetFromStore,
  saveSettings,
  setAlertArmed,
  setAlertEnabled,
  updateWidgetSettings,
  upsertAlert,
  upsertWidget,
} from "../data/store";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WIDGET_SETTINGS,
  TIME_RANGES,
  type AlertDirection,
  type AppSettings,
  type PriceAlert,
  type QuoteState,
  type SearchResult,
  type TimeRange,
  type WidgetConfig,
  type WidgetSettings,
} from "../types";

const QUICK_SYMBOLS = [
  { label: "S&P 500", symbol: "^GSPC" },
  { label: "NVIDIA", symbol: "NVDA" },
  { label: "BTC", symbol: "BTC-USD" },
];
const ACCENT_PRESETS = ["#3b82f6", "#34d399", "#fbbf24", "#f87171", "#a78bfa"];
const CURRENCY_PRESETS = ["", "USD", "EUR", "GBP"];
const ALL_CURRENCIES = [
  { code: "USD", name: "US Dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British Pound" },
  { code: "PLN", name: "Polish Zloty" },
  { code: "CHF", name: "Swiss Franc" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "CAD", name: "Canadian Dollar" },
  { code: "AUD", name: "Australian Dollar" },
  { code: "NZD", name: "New Zealand Dollar" },
  { code: "SEK", name: "Swedish Krona" },
  { code: "NOK", name: "Norwegian Krone" },
  { code: "DKK", name: "Danish Krone" },
  { code: "CZK", name: "Czech Koruna" },
  { code: "HUF", name: "Hungarian Forint" },
  { code: "RON", name: "Romanian Leu" },
  { code: "HKD", name: "Hong Kong Dollar" },
  { code: "SGD", name: "Singapore Dollar" },
  { code: "CNY", name: "Chinese Yuan" },
  { code: "TWD", name: "Taiwan Dollar" },
  { code: "KRW", name: "South Korean Won" },
  { code: "INR", name: "Indian Rupee" },
  { code: "BRL", name: "Brazilian Real" },
  { code: "MXN", name: "Mexican Peso" },
  { code: "ZAR", name: "South African Rand" },
  { code: "TRY", name: "Turkish Lira" },
  { code: "ILS", name: "Israeli Shekel" },
  { code: "AED", name: "UAE Dirham" },
  { code: "SAR", name: "Saudi Riyal" },
  { code: "THB", name: "Thai Baht" },
  { code: "MYR", name: "Malaysian Ringgit" },
  { code: "IDR", name: "Indonesian Rupiah" },
  { code: "PHP", name: "Philippine Peso" },
];
const DEFAULT_WIDTH = 260;
const DEFAULT_HEIGHT = 175;

async function spawnWidgetWindow(
  widget: WidgetConfig,
  focus: boolean
): Promise<void> {
  const existing = await WebviewWindow.getByLabel(widget.id);
  if (existing) {
    if (focus) {
      await existing.show();
      await existing.setFocus();
    }
    return;
  }

  const width = Math.max(160, widget.width || DEFAULT_WIDTH);
  const height = Math.max(96, widget.height || DEFAULT_HEIGHT);
  const x = widget.x ?? 120;
  const y = widget.y ?? 120;

  const win = new WebviewWindow(widget.id, {
    url: `/?widget=1&symbol=${encodeURIComponent(widget.symbol)}`,
    title: widget.symbol,
    width,
    height,
    minWidth: 160,
    minHeight: 96,
    x,
    y,
    decorations: false,
    transparent: true,
    alwaysOnTop: widget.alwaysOnTop,
    skipTaskbar: true,
    resizable: true,
    shadow: false,
    focus,
  });

  // Explicitly re-apply saved logical size then position after window creation on Windows
  win.once("tauri://created", () => {
    void (async () => {
      try {
        await win.setSize(new LogicalSize(width, height));
        await win.setPosition(new LogicalPosition(x, y));
        await win.setAlwaysOnTop(widget.alwaysOnTop);
      } catch {
        // Ignore transient window creation errors
      }
    })();
  });
}

export function ControlWindow() {
  const [symbolInput, setSymbolInput] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [widgets, setWidgets] = useState<WidgetConfig[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>(
    DEFAULT_APP_SETTINGS
  );
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertSymbol, setAlertSymbol] = useState("");
  const [alertDirection, setAlertDirection] =
    useState<AlertDirection>("above");
  const [alertTarget, setAlertTarget] = useState("");
  const [alertCurrency, setAlertCurrency] = useState("GBP");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [customCurrency, setCustomCurrency] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const alertsRef = useRef<PriceAlert[]>([]);
  const quoteStatesRef = useRef<Map<string, QuoteState>>(new Map());
  const fxUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  // Load widgets, alerts, and global settings on startup
  useEffect(() => {
    let disposed = false;

    void loadWidgets()
      .then((saved) => {
        if (!disposed) {
          setWidgets(saved);
        }
      })
      .catch((err) => {
        if (!disposed) {
          setError(`Failed to load saved widgets: ${String(err)}`);
        }
      });

    void loadAlerts()
      .then((saved) => {
        if (!disposed) setAlerts(saved);
      })
      .catch((err) => {
        if (!disposed) {
          setError(`Failed to load saved alerts: ${String(err)}`);
        }
      });

    void Promise.all([
      loadSettings().catch(() => DEFAULT_APP_SETTINGS),
      isAutostartEnabled().catch(() => false),
    ]).then(async ([saved, autoEnabled]) => {
      if (disposed) return;

      let effectiveAuto = autoEnabled;
      if (!saved.autostartInitialized) {
        if (!autoEnabled) {
          try {
            await enableAutostart();
            effectiveAuto = true;
          } catch {
            // Keep real state if OS rejects autostart registration
          }
        }
        const initialized: AppSettings = {
          lockAllWidgets: saved.lockAllWidgets,
          startWithComputer: effectiveAuto,
          autostartInitialized: true,
        };
        await saveSettings(initialized).catch(() => {});
        if (!disposed) setAppSettings(initialized);
        return;
      }

      if (!disposed) {
        setAppSettings({
          lockAllWidgets: saved.lockAllWidgets,
          startWithComputer: effectiveAuto,
          autostartInitialized: true,
        });
      }
    });

    const unlistenWidgets = onWidgetsChanged((next) => {
      if (!disposed) setWidgets(next);
    });
    const unlistenAlerts = onAlertsChanged((next) => {
      if (!disposed) setAlerts(next);
    });
    const unlistenSettings = onSettingsChanged((next) => {
      if (!disposed) setAppSettings(next);
    });
    const unlistenEdit = onEditWidgetRequested((id) => {
      if (!disposed) {
        setEditingId(id);
        setWidgets((current) => {
          const match = current.find((w) => w.id === id);
          if (match) setCustomCurrency(match.displayCurrency);
          return current;
        });
      }
    });

    return () => {
      disposed = true;
      void unlistenWidgets.then((u) => u());
      void unlistenAlerts.then((u) => u());
      void unlistenSettings.then((u) => u());
      void unlistenEdit.then((u) => u());
    };
  }, []);

  // Debounced symbol search by name or ticker
  useEffect(() => {
    const q = symbolInput.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchSymbols(q)
        .then((res) => {
          if (!cancelled) {
            setSearchResults(res);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchResults([]);
            setSearching(false);
          }
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [symbolInput]);

  // Alert monitoring (safe against re-entrant synchronous FX cache callbacks)
  useEffect(() => {
    const evaluateForSymbol = (symbol: string) => {
      const state = quoteStatesRef.current.get(symbol);
      if (!state || !state.quote || state.stale) return;

      const baseCurrency = state.quote.currency.toUpperCase();
      const matching = alertsRef.current.filter(
        (a) => a.enabled && a.symbol.toUpperCase() === symbol
      );

      for (const alert of matching) {
        const targetCurrency = alert.currency.toUpperCase();
        let price = state.quote.price;

        if (targetCurrency && targetCurrency !== baseCurrency) {
          const fxSymbol = `${baseCurrency}${targetCurrency}=X`;
          if (!fxUnsubsRef.current.has(fxSymbol)) {
            fxUnsubsRef.current.set(fxSymbol, () => {});
            const unsubFx = subscribeQuote(
              fxSymbol,
              (fxState) => {
                quoteStatesRef.current.set(fxSymbol, fxState);
                if (fxState.quote && !fxState.stale) {
                  queueMicrotask(() => evaluateForSymbol(symbol));
                }
              },
              "1D"
            );
            fxUnsubsRef.current.set(fxSymbol, unsubFx);
          }

          const fxState = quoteStatesRef.current.get(fxSymbol);
          if (!fxState || !fxState.quote || fxState.stale) continue;
          price = state.quote.price * fxState.quote.price;
        }

        const result = evaluateAlert(alert, price);
        if (result.nextArmed !== alert.armed) {
          const updatedAlert = { ...alert, armed: result.nextArmed };
          alertsRef.current = alertsRef.current.map((a) =>
            a.id === alert.id ? updatedAlert : a
          );
          void setAlertArmed(alert.id, result.nextArmed).catch(() => {});
        }
        if (result.triggered) {
          void notifyPriceAlert(alert, price, state.quote.asOf).catch(() => {});
        }
      }
    };

    const uniqueSymbols = Array.from(
      new Set(
        alerts
          .filter((a) => a.enabled)
          .map((a) => a.symbol.toUpperCase())
      )
    );
    const unsubs = uniqueSymbols.map((sym) =>
      subscribeQuote(
        sym,
        (quoteState) => {
          quoteStatesRef.current.set(sym, quoteState);
          evaluateForSymbol(sym);
        },
        "1D"
      )
    );

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [
    alerts
      .filter((a) => a.enabled)
      .map((a) => `${a.symbol}:${a.currency}`)
      .join("|"),
  ]);

  useEffect(() => {
    return () => {
      for (const unsub of fxUnsubsRef.current.values()) {
        unsub();
      }
      fxUnsubsRef.current.clear();
    };
  }, []);

  function flashStatus(message: string) {
    setStatusMsg(message);
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr === message ? null : curr));
    }, 3000);
  }

  async function addWidget(rawSymbol: string) {
    const symbol = rawSymbol.trim().toUpperCase();
    if (!symbol) return;

    setError(null);
    const id = `widget-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const offset = (widgets.length % 6) * 28;
    const widget: WidgetConfig = {
      id,
      symbol,
      x: 120 + offset,
      y: 120 + offset,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      ...DEFAULT_WIDGET_SETTINGS,
    };

    try {
      const updated = await upsertWidget(widget);
      setWidgets(updated);
      await spawnWidgetWindow(widget, true);
      setSymbolInput("");
      setSearchResults([]);
    } catch (err) {
      setError(`Failed to create widget: ${String(err)}`);
    }
  }

  async function patchWidgetSettings(
    widget: WidgetConfig,
    patch: Partial<WidgetSettings>
  ) {
    const next: WidgetSettings = {
      accentColor: patch.accentColor ?? widget.accentColor,
      opacity: patch.opacity ?? widget.opacity,
      alwaysOnTop: patch.alwaysOnTop ?? widget.alwaysOnTop,
      showSparkline: patch.showSparkline ?? widget.showSparkline,
      displayCurrency: (patch.displayCurrency ?? widget.displayCurrency)
        .trim()
        .toUpperCase(),
      timeRange: patch.timeRange ?? widget.timeRange ?? "1D",
      locked: patch.locked ?? widget.locked ?? false,
      textScale: patch.textScale ?? widget.textScale ?? 1,
      textColor: patch.textColor ?? widget.textColor ?? "#eef1f6",
      holdingQty:
        patch.holdingQty !== undefined ? patch.holdingQty : widget.holdingQty,
      holdingCost:
        patch.holdingCost !== undefined
          ? patch.holdingCost
          : widget.holdingCost,
      holdingCurrency: (patch.holdingCurrency ?? widget.holdingCurrency ?? "")
        .trim()
        .toUpperCase(),
    };

    try {
      const updated = await updateWidgetSettings(widget.id, next);
      setWidgets(updated);
      if (patch.alwaysOnTop !== undefined) {
        const win = await WebviewWindow.getByLabel(widget.id);
        if (win) {
          await win.setAlwaysOnTop(next.alwaysOnTop);
        }
      }
    } catch (err) {
      setError(`Failed to save settings: ${String(err)}`);
    }
  }

  async function toggleLockAll() {
    const next: AppSettings = {
      ...appSettings,
      lockAllWidgets: !appSettings.lockAllWidgets,
    };
    try {
      await saveSettings(next);
      setAppSettings(next);
    } catch (err) {
      setError(`Failed to update lock setting: ${String(err)}`);
    }
  }

  async function toggleAutostart() {
    const target = !appSettings.startWithComputer;
    setError(null);
    try {
      if (target) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }
      const next: AppSettings = {
        ...appSettings,
        startWithComputer: target,
        autostartInitialized: true,
      };
      await saveSettings(next);
      setAppSettings(next);
      flashStatus(
        target ? "Enabled start with computer" : "Disabled start with computer"
      );
    } catch (err) {
      setError(`Autostart toggle failed: ${String(err)}`);
    }
  }

  async function handleExportBackup() {
    setError(null);
    try {
      const json = await exportBackup();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "slick-backup.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      flashStatus("Backup saved (slick-backup.json)");
    } catch (err) {
      setError(`Backup failed: ${String(err)}`);
    }
  }

  async function handleImportBackupFile(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;

    setError(null);
    try {
      const text = await file.text();
      const backup = await importBackup(text);
      setWidgets(backup.widgets);
      setAlerts(backup.alerts);
      setAppSettings(backup.settings);
      for (const w of backup.widgets) {
        await spawnWidgetWindow(w, false);
      }
      flashStatus("Backup restored");
    } catch (err) {
      setError(`Restore failed: ${String(err)}`);
    }
  }

  async function focusWidget(id: string) {
    const win = await WebviewWindow.getByLabel(id);
    if (win) {
      await win.show();
      await win.setFocus();
    }
  }

  async function removeWidget(id: string) {
    try {
      const updated = await removeWidgetFromStore(id);
      setWidgets(updated);
      if (editingId === id) setEditingId(null);
    } catch (err) {
      setError(`Failed to remove widget: ${String(err)}`);
    }
    const win = await WebviewWindow.getByLabel(id);
    if (win) {
      await win.close();
    }
  }

  async function addAlert(e: React.FormEvent) {
    e.preventDefault();
    const symbol = alertSymbol.trim().toUpperCase();
    const currency = alertCurrency.trim().toUpperCase();
    const target = Number(alertTarget);
    if (!symbol || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(target)) {
      return;
    }

    setError(null);
    const alert: PriceAlert = {
      id: `alert-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      symbol,
      direction: alertDirection,
      target,
      currency,
      armed: true,
      enabled: true,
    };

    try {
      const updated = await upsertAlert(alert);
      setAlerts(updated);
      setAlertTarget("");
    } catch (err) {
      setError(`Failed to save alert: ${String(err)}`);
    }
  }

  async function toggleAlertEnabled(alert: PriceAlert) {
    try {
      const updated = await setAlertEnabled(alert.id, !alert.enabled);
      setAlerts(updated);
    } catch (err) {
      setError(`Failed to update alert: ${String(err)}`);
    }
  }

  async function removeAlert(id: string) {
    try {
      const updated = await removeAlertFromStore(id);
      setAlerts(updated);
    } catch (err) {
      setError(`Failed to remove alert: ${String(err)}`);
    }
  }

  return (
    <main className="control-shell">
      <header className="control-topbar">
        <div className="control-brand">
          <h1>Slick</h1>
          <span className="control-subtitle">Finance Widgets</span>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className={`pill-toggle${appSettings.lockAllWidgets ? " active" : ""}`}
            onClick={() => void toggleLockAll()}
          >
            {appSettings.lockAllWidgets ? "Widgets Locked" : "Lock All"}
          </button>

          <button
            type="button"
            className={`pill-toggle${appSettings.startWithComputer ? " active" : ""}`}
            onClick={() => void toggleAutostart()}
          >
            {appSettings.startWithComputer
              ? "Auto-start: On"
              : "Auto-start: Off"}
          </button>

          <button
            type="button"
            className="secondary-btn"
            onClick={() => void handleExportBackup()}
          >
            Backup
          </button>

          <button
            type="button"
            className="secondary-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            Restore
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void handleImportBackupFile(e)}
          />
        </div>
      </header>

      {error && <p className="control-error">{error}</p>}
      {statusMsg && <p className="control-status">{statusMsg}</p>}

      <div className="control-grid">
        {/* Column 1: Search & Add */}
        <section className="panel">
          <h2>Add Widget</h2>
          <form
            className="control-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addWidget(symbolInput);
            }}
          >
            <input
              type="text"
              value={symbolInput}
              onChange={(e) => setSymbolInput(e.currentTarget.value)}
              placeholder="Search name or ticker (e.g. Apple, VWRP.L)"
              aria-label="Search symbol by name or ticker"
            />
            <button type="submit" disabled={!symbolInput.trim()}>
              Add
            </button>
          </form>

          <div className="quick-row">
            {QUICK_SYMBOLS.map((item) => (
              <button
                key={item.symbol}
                type="button"
                className="secondary-btn"
                onClick={() => void addWidget(item.symbol)}
              >
                + {item.label}
              </button>
            ))}
          </div>

          {searching && (
            <p className="empty-state">Searching Yahoo Finance…</p>
          )}

          {searchResults.length > 0 && (
            <ul className="search-results">
              {searchResults.map((item) => (
                <li key={`${item.symbol}-${item.exchange}`}>
                  <button
                    type="button"
                    className="search-result-btn"
                    onClick={() => void addWidget(item.symbol)}
                  >
                    <div className="search-result-top">
                      <span className="search-result-symbol">
                        {item.symbol}
                      </span>
                      <span className="search-result-meta">
                        {[item.exchange, item.currency]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <div className="search-result-name">{item.name}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="panel-hint">
            Tip: Right-click any widget for quick actions (edit, range, lock,
            always-on-top, remove). Closing this window keeps Slick in the tray.
          </p>
        </section>

        {/* Column 2: Saved Widgets */}
        <section className="panel panel-scroll">
          <h2>Widgets ({widgets.length})</h2>
          {widgets.length === 0 ? (
            <p className="empty-state">
              No widgets saved yet. Add one from the left panel.
            </p>
          ) : (
            <ul className="widget-list">
              {widgets.map((widget) => {
                const isEditing = editingId === widget.id;
                return (
                  <li key={widget.id} className="widget-list-card">
                    <div className="widget-list-item">
                      <span className="widget-list-symbol">
                        <span
                          className="accent-dot"
                          style={{ backgroundColor: widget.accentColor }}
                        />
                        {widget.symbol}
                        <span className="mini-pill">
                          {widget.timeRange || "1D"}
                        </span>
                        {widget.locked && (
                          <span className="mini-pill locked">locked</span>
                        )}
                      </span>
                      <div className="widget-list-actions">
                        <button
                          type="button"
                          className={`secondary-btn${isEditing ? " active" : ""}`}
                          onClick={() => {
                            if (isEditing) {
                              setEditingId(null);
                            } else {
                              setEditingId(widget.id);
                              setCustomCurrency(widget.displayCurrency);
                            }
                          }}
                        >
                          {isEditing ? "Done" : "Edit"}
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => void focusWidget(widget.id)}
                        >
                          Focus
                        </button>
                        <button
                          type="button"
                          className="danger-btn"
                          onClick={() => void removeWidget(widget.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="widget-settings-panel">
                        <div className="setting-block">
                          <span className="setting-label">Time range</span>
                          <div className="currency-picker">
                            {TIME_RANGES.map((r: TimeRange) => (
                              <button
                                key={r}
                                type="button"
                                className={`currency-chip${(widget.timeRange || "1D") === r ? " selected" : ""}`}
                                onClick={() =>
                                  void patchWidgetSettings(widget, {
                                    timeRange: r,
                                  })
                                }
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="setting-block">
                          <span className="setting-label">Currency</span>
                          <div className="currency-picker">
                            {CURRENCY_PRESETS.map((code) => (
                              <button
                                key={code || "native"}
                                type="button"
                                className={`currency-chip${widget.displayCurrency === code ? " selected" : ""}`}
                                onClick={() => {
                                  setCustomCurrency(code);
                                  void patchWidgetSettings(widget, {
                                    displayCurrency: code,
                                  });
                                }}
                              >
                                {code || "Native"}
                              </button>
                            ))}
                          </div>
                          <form
                            className="currency-custom-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const code = customCurrency.trim().toUpperCase();
                              if (/^[A-Z]{3}$/.test(code) || code === "") {
                                void patchWidgetSettings(widget, {
                                  displayCurrency: code,
                                });
                              }
                            }}
                          >
                            <input
                              type="text"
                              value={customCurrency}
                              onChange={(e) =>
                                setCustomCurrency(
                                  e.currentTarget.value.toUpperCase()
                                )
                              }
                              placeholder="Search currency (e.g. PLN, CHF)"
                              aria-label="Search or enter currency code"
                            />
                            <button
                              type="submit"
                              className="secondary-btn"
                              disabled={
                                !(
                                  customCurrency.trim() === "" ||
                                  /^[A-Z]{3}$/.test(
                                    customCurrency.trim().toUpperCase()
                                  )
                                )
                              }
                            >
                              Apply
                            </button>
                          </form>
                          <div
                            className="currency-scroll-list"
                            role="listbox"
                            aria-label="Available currencies"
                          >
                            {ALL_CURRENCIES.filter((c) => {
                              const q = customCurrency.trim().toUpperCase();
                              if (!q) return true;
                              return (
                                c.code.includes(q) ||
                                c.name.toUpperCase().includes(q)
                              );
                            }).map((c) => (
                              <button
                                key={c.code}
                                type="button"
                                role="option"
                                aria-selected={
                                  widget.displayCurrency === c.code
                                }
                                className={`currency-option${widget.displayCurrency === c.code ? " selected" : ""}`}
                                onClick={() => {
                                  setCustomCurrency(c.code);
                                  void patchWidgetSettings(widget, {
                                    displayCurrency: c.code,
                                  });
                                }}
                              >
                                <span className="currency-option-code">
                                  {c.code}
                                </span>
                                <span className="currency-option-name">
                                  {c.name}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="setting-row">
                          <span className="setting-label">
                            Accent &amp; gradient
                          </span>
                          <div className="accent-picker">
                            {ACCENT_PRESETS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                className={`accent-swatch${widget.accentColor === hex ? " selected" : ""}`}
                                style={{ backgroundColor: hex }}
                                aria-label={`Set accent ${hex}`}
                                onClick={() =>
                                  void patchWidgetSettings(widget, {
                                    accentColor: hex,
                                  })
                                }
                              />
                            ))}
                            <input
                              type="color"
                              value={widget.accentColor}
                              aria-label="Custom accent color"
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  accentColor: e.currentTarget.value,
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="setting-row">
                          <span className="setting-label">Text color</span>
                          <div className="accent-picker">
                            <input
                              type="color"
                              value={widget.textColor || "#eef1f6"}
                              aria-label="Widget text color"
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  textColor: e.currentTarget.value,
                                })
                              }
                            />
                            <button
                              type="button"
                              className="currency-chip"
                              onClick={() =>
                                void patchWidgetSettings(widget, {
                                  textColor: "#eef1f6",
                                })
                              }
                            >
                              Reset
                            </button>
                          </div>
                        </div>

                        <div className="setting-row">
                          <label
                            className="setting-label"
                            htmlFor={`scale-${widget.id}`}
                          >
                            Text size ({Math.round((widget.textScale || 1) * 100)}
                            %)
                          </label>
                          <input
                            id={`scale-${widget.id}`}
                            type="range"
                            min="0.7"
                            max="1.5"
                            step="0.05"
                            value={widget.textScale || 1}
                            onChange={(e) =>
                              void patchWidgetSettings(widget, {
                                textScale: Number(e.currentTarget.value),
                              })
                            }
                          />
                        </div>

                        <div className="setting-row">
                          <label
                            className="setting-label"
                            htmlFor={`opacity-${widget.id}`}
                          >
                            Background ({Math.round(widget.opacity * 100)}%)
                          </label>
                          <input
                            id={`opacity-${widget.id}`}
                            type="range"
                            min="0.2"
                            max="1"
                            step="0.05"
                            value={widget.opacity}
                            onChange={(e) =>
                              void patchWidgetSettings(widget, {
                                opacity: Number(e.currentTarget.value),
                              })
                            }
                          />
                        </div>

                        <div className="setting-checks-row">
                          <label className="setting-check">
                            <input
                              type="checkbox"
                              checked={widget.alwaysOnTop}
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  alwaysOnTop: e.currentTarget.checked,
                                })
                              }
                            />
                            <span>Always on top</span>
                          </label>

                          <label className="setting-check">
                            <input
                              type="checkbox"
                              checked={widget.locked}
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  locked: e.currentTarget.checked,
                                })
                              }
                            />
                            <span>Lock</span>
                          </label>

                          <label className="setting-check">
                            <input
                              type="checkbox"
                              checked={widget.showSparkline}
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  showSparkline: e.currentTarget.checked,
                                })
                              }
                            />
                            <span>Chart</span>
                          </label>
                        </div>

                        <div className="setting-block holdings-block">
                          <span className="setting-label">
                            Holdings (local only)
                          </span>
                          <div className="holdings-grid">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="Qty"
                              value={widget.holdingQty ?? ""}
                              onChange={(e) => {
                                const raw = e.currentTarget.value;
                                void patchWidgetSettings(widget, {
                                  holdingQty: raw === "" ? null : Number(raw),
                                });
                              }}
                              aria-label="Holding quantity"
                            />
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="Avg cost"
                              value={widget.holdingCost ?? ""}
                              onChange={(e) => {
                                const raw = e.currentTarget.value;
                                void patchWidgetSettings(widget, {
                                  holdingCost: raw === "" ? null : Number(raw),
                                });
                              }}
                              aria-label="Average cost per unit"
                            />
                            <input
                              type="text"
                              maxLength={3}
                              placeholder="CCY"
                              value={widget.holdingCurrency ?? ""}
                              onChange={(e) =>
                                void patchWidgetSettings(widget, {
                                  holdingCurrency:
                                    e.currentTarget.value.toUpperCase(),
                                })
                              }
                              aria-label="Holding cost currency"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Column 3: Price Alerts */}
        <section className="panel panel-scroll">
          <h2>Price Alerts ({alerts.length})</h2>
          <form className="alert-form" onSubmit={(e) => void addAlert(e)}>
            <input
              type="text"
              value={alertSymbol}
              onChange={(e) =>
                setAlertSymbol(e.currentTarget.value.toUpperCase())
              }
              placeholder="Symbol"
              aria-label="Alert symbol"
            />
            <select
              value={alertDirection}
              onChange={(e) =>
                setAlertDirection(e.currentTarget.value as AlertDirection)
              }
              aria-label="Alert condition"
            >
              <option value="above">Above</option>
              <option value="below">Below</option>
            </select>
            <input
              type="number"
              step="any"
              value={alertTarget}
              onChange={(e) => setAlertTarget(e.currentTarget.value)}
              placeholder="Target"
              aria-label="Alert target price"
            />
            <input
              type="text"
              maxLength={3}
              value={alertCurrency}
              onChange={(e) =>
                setAlertCurrency(e.currentTarget.value.toUpperCase())
              }
              placeholder="GBP"
              aria-label="Alert currency"
            />
            <button
              type="submit"
              disabled={
                !alertSymbol.trim() ||
                !alertTarget.trim() ||
                !/^[A-Z]{3}$/.test(alertCurrency.trim().toUpperCase())
              }
            >
              Add
            </button>
          </form>

          {alerts.length === 0 ? (
            <p className="empty-state">No price alerts set.</p>
          ) : (
            <ul className="widget-list">
              {alerts.map((alert) => (
                <li key={alert.id} className="widget-list-card">
                  <div className="widget-list-item">
                    <div className="alert-summary">
                      <button
                        type="button"
                        className={`alert-toggle-btn${alert.enabled ? " enabled" : " disabled"}`}
                        onClick={() => void toggleAlertEnabled(alert)}
                        title={
                          alert.enabled
                            ? "Alert enabled — click to disable"
                            : "Alert disabled — click to enable"
                        }
                        aria-label={
                          alert.enabled ? "Disable alert" : "Enable alert"
                        }
                        aria-pressed={alert.enabled}
                      >
                        {alert.enabled ? "✓" : "✕"}
                      </button>
                      <span className="widget-list-symbol">{alert.symbol}</span>
                      <span className="alert-desc">
                        {alert.direction} {alert.target} {alert.currency}
                      </span>
                      {alert.enabled && !alert.armed && (
                        <span className="widget-badge stale">triggered</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => void removeAlert(alert.id)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="panel-hint">
            Alerts notify once when crossed, re-arm when crossed back, and
            ignore stale data. They run while Slick is open in the tray and your
            PC is awake.
          </p>
        </section>
      </div>
    </main>
  );
}
