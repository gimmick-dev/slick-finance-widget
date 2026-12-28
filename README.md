# Slick Finance Widget

**A free, customizable desktop finance widget for stocks and crypto.**

Slick Finance Widget is a lightweight, local-first desktop application that lets you create customizable floating widgets to track stock markets, cryptocurrencies, and other financial assets directly from your desktop.

Monitor prices with automatic 5-minute updates, visualize market movements with interactive charts, and create custom price alerts — all without subscriptions, paid plans, or accounts.

Built with **Tauri 2, React, and TypeScript**, Slick keeps your financial data on your computer.

---

## Screenshots


![Main Widget](screenshots/main-widget.png)


![Multiple Widgets](screenshots/app.png)


![Interactive Charts](screenshots/edit.png)


---

## Features

### Market Tracking
- **Stocks & Crypto:** Track stock assets, cryptocurrencies, and supported financial symbols.
- **Automatic Updates:** Refreshes market prices every 5 minutes.
- **Yahoo Finance:** Retrieves market quotes and historical data through Yahoo Finance.
- **Symbol Search:** Quickly find and add supported financial assets.
- **Smart Caching:** Shared quote caching, request backoff, and stale-data handling.
- **Currency Formatting:** Handles currency display, including `GBp` to `GBP` conversion.

### Custom Desktop Widgets
- **Frameless Design:** Clean, borderless widgets that integrate naturally with your desktop.
- **Drag & Resize:** Freely position and resize widgets.
- **Always on Top:** Keep important market data visible above other windows.
- **Widget Snapping:** Snap widgets to screen edges and to each other.
- **Persistent Layout:** Your widget positions and settings survive application restarts.
- **Taskbar-Free:** Widgets stay out of the Windows taskbar.
- **Individual Customization:** Configure accent colors, gradients, opacity, text size, and text color.
- **Lock Controls:** Lock individual widgets or all widgets to prevent accidental movement.
- **Context Menu:** Access widget actions through a right-click menu.

### Interactive Charts

Visualize asset performance with interactive price charts:

- 1D — One day
- 5D — Five days
- 1M — One month
- 6M — Six months
- 1Y — One year

Charts include area fills, price axes, and hover tooltips. Daily price changes remain based on daily movement rather than the selected chart timeframe.

### Custom Price Alerts
- Create personalized price alerts for supported assets.
- Set target prices above or below the current market price.
- Enable or disable alerts whenever needed.
- Alerts trigger once per price crossing.
- Automatic re-arming allows alerts to trigger again after the price crosses back.
- Stale market data is ignored to prevent unreliable alert triggers.

### Currency & Portfolio Tracking
- Currency conversion using supported Yahoo Finance FX pairs (e.g. `GBPPLN=X`).
- Optional local-only holdings.
- Track holding values and profit/loss without connecting a brokerage account.

### Privacy & Data Management
- **Local-First:** Widgets, holdings, and alerts are stored locally on your computer.
- **No Accounts:** No registration or account required.
- **No Subscriptions:** Every feature is free.
- **Local Backups:** Export and restore your application data using JSON backups.
- **System Tray:** Keep Slick running in the background with Open and Quit controls.
- **Optional Auto-Start:** Configure the application to start automatically.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| [Tauri 2](https://v2.tauri.app/) | Desktop application framework |
| [React](https://react.dev/) | User interface |
| [TypeScript](https://www.typescriptlang.org/) | Type-safe frontend development |
| [Rust](https://www.rust-lang.org/) | Native backend |
| [Yahoo Finance](https://finance.yahoo.com/) | Market data provider |

---

## Installation

### Requirements

- Windows 10 or Windows 11
- Microsoft Edge WebView2 Runtime

### Development Setup

Clone the repository:

```bash
git clone https://github.com/gimmick-dev/slick-finance-widget.git
cd slick-finance-widget
```

Install dependencies:

```bash
npm install
```

Run the application in development mode:

```bash
npm run tauri dev
```

### Build from Source

To create a local Windows build:

```bash
npm run tauri build
```

---

## Releases

Download the latest Windows installer from the [GitHub Releases](https://github.com/gimmick-dev/slick-finance-widget/releases) page.

Both NSIS (`.exe`) and MSI (`.msi`) installers may be provided.

---

## Important Notes & Limitations

- **Yahoo Finance:** Slick currently uses unofficial Yahoo Finance endpoints. No API key is required, but the service may introduce rate limits, restrictions, or breaking changes.
- **Personal Use:** Yahoo Finance data access is subject to Yahoo's applicable terms and conditions. This application is intended for personal use.
- **Update Frequency:** Market data refreshes every 5 minutes. This is not a real-time trading terminal.
- **Alerts:** Price alerts and market updates operate only while Slick is running, including in the system tray, and while your computer is awake.
- **Internet Connection:** An internet connection is required to retrieve market data.
- **Unsigned Installer:** Windows SmartScreen may display a warning when launching an unsigned release.

---

## Privacy

Slick Finance Widget follows a local-first approach.

Your widgets, preferences, holdings, and price alerts stay on your computer. The application does not require an account or subscription.

Market data requests are made to Yahoo Finance to retrieve asset prices and historical data.