# Slick Finance Widget

## Agent rules
- The Tauri 2 + React + TypeScript template (npm) is already set up. Do not re-scaffold it.
- Work one milestone at a time, in order. Stop after each so I can test it.
- Keep changes small. No extra features, UI kits or chart libraries.
- **If you need an API key, account, payment or any credential, stop and ask me. Do not search for workarounds.**
- Use only free services and libraries.
- If the same error survives two fix attempts, stop and explain it.

## Data: Yahoo Finance (unofficial, no key, personal use only)
`GET https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=5m` (Milestone 7c adds `5D`, `1M`, `6M`, `1Y` with suitable intervals; daily change stays daily)

- Priority assets: `VWRP.L` and `ETH-GBP`. Get these working first.
- Use `@tauri-apps/plugin-http`, allow only `https://query1.finance.yahoo.com/*`, and send `User-Agent: Mozilla/5.0`.
- From `chart.result[0]`: `meta.regularMarketPrice`, `meta.chartPreviousClose`, `meta.currency`, `meta.regularMarketTime` (seconds).
- Sparkline: `indicators.quote[0].close` (keep timestamps aligned for Milestone 7c tooltips), with nulls removed. Handle it being missing.
- `GBp` means pence: divide prices by 100 and treat as GBP.
- Put all of this behind `getQuote(symbol)` so the provider can be replaced.
- Refresh every 5 minutes. Share one request per symbol across widgets. On errors or 429, keep the last value, mark it stale and back off.

## UI
- Dark mode only.
- Each widget is its own frameless Tauri window: draggable, resizable, with a minimum size.
- Widgets stay on the desktop until explicitly removed, including after restarting the app or computer.
- Snapping: when moved or resized, widgets read other widgets' coordinates/sizes and snap to match each other's edges, alignment, and size, plus screen edges (Milestone 7d).
- Content scales with the window. Hide the sparkline when very small.
- Show symbol, price, currency, daily change (green/red plus a sign), sparkline and "as of" time.
- A control window (also reachable from the tray; default `1200x675`, min `960x540`, multi-column layout in Milestone 7a) adds, edits and removes widgets.
- Always-on-top is a per-widget toggle.

## Milestones
1. **Widgets:** add and remove multiple widget windows, move and resize them, using placeholder data. Add the required window permissions.
2. **Live data:** `getQuote`, VWRP.L and ETH-GBP, then any typed Yahoo symbol.
3. **Persistence:** save each widget's symbol, position, size and settings across app and computer restarts (widgets stay on the desktop until explicitly removed). Add snapping when moving/resizing so widgets align and match each other's edges and sizes.
4. **Customization:** accent color, opacity, always-on-top, show/hide sparkline.
5. **Currencies:** each widget picks a display currency (GBP, PLN, USD, EUR or any typed 3-letter code). Convert with Yahoo FX symbols such as `GBPPLN=X`. If a pair is unavailable, show the native currency and say so.
6. **Price alerts:** "above" or "below" a target, using `@tauri-apps/plugin-notification` (free, local, no server).
   - Each alert stores its currency.
   - Notify once when crossed; re-arm after the price goes back.
   - Ignore stale data.
   - Closing windows keeps the app running in the tray; tray has "Quit".
   - Alerts work only while the app is running and the computer is awake.
   - On Windows, test with an installed build: in development, notifications appear under PowerShell's name and icon.
7. **Polish:** build in order 7a to 7e, one at a time, stopping after each for me to test. Don't break milestones 1-6.

   **7a. Window and tray**
   - Main window defaults to 1200x675 (16:9), minimum 960x540, using the width with a multi-column layout. Fit smaller screens.
   - Widgets don't appear in the taskbar; the app lives in the tray. Closing the main window hides it to the tray. Widgets stay on the desktop until removed. Tray has Open and Quit.
   - "Start with the computer" is off by default, with a toggle.

   **7b. Look**
   - Dark gradient on the main window and widgets, with a polished, modern "vibecoded" style (soft glow, rounded corners).
   - Changing a widget's accent color also changes its gradient. Keep the gradient subtle and derived from the accent, so text, chart and accent stay readable for any color.
   - Gain/loss stay green/red with a +/- sign.

   **7c. Charts**
   - Cleaner line with a soft area fill and a y-axis with a few price labels and faint gridlines, in the display currency. Hide the axis on very small widgets.
   - Hover tooltip: snap to the nearest point; show dot, vertical line, price, currency and time. Keep prices and timestamps aligned, stay inside the widget, and don't start a drag.
   - Time ranges 1D, 5D, 1M, 6M, 1Y with suitable intervals. Daily change stays daily.

   **7d. Widget controls**
   - Symbol search by name or ticker, showing exchange and currency.
   - Right-click menu: edit, time range, lock, always-on-top, remove.
   - Lock all widgets.
   - Snap to other widgets and screen edges.
   - Text size, text color and background transparency.
   - Keep widgets on-screen if a monitor is disconnected.

   **7e. Data extras**
   - Back up and restore settings as a local file.
   - Optional holdings: quantity and average cost (with its currency), showing value and profit/loss, stored only on this computer.

   **Startup & alert reliability**
   - When started automatically, launch to the tray with widgets shown and the main window hidden.
   - Check all alerts as soon as the first prices load, without waiting 5 minutes. If the network isn't ready, retry shortly.
   - If an asset is already past its target, notify once. Save which alerts have fired so restarting doesn't repeat them.
   - If the market is closed, include the price's "as of" time in the notification.

## Done means
It builds, the current milestone works when run with `npm run tauri dev`, and you tell me how to test it.
