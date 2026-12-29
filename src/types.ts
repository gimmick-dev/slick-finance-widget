export type TimeRange = "1D" | "5D" | "1M" | "6M" | "1Y";

export const TIME_RANGES: TimeRange[] = ["1D", "5D", "1M", "6M", "1Y"];

export interface ChartPoint {
  time: number; // ms timestamp
  price: number;
}

export interface WidgetSettings {
  accentColor: string;
  opacity: number;
  alwaysOnTop: boolean;
  showSparkline: boolean;
  displayCurrency: string;
  timeRange: TimeRange;
  locked: boolean;
  textScale: number;
  textColor: string;
  holdingQty: number | null;
  holdingCost: number | null;
  holdingCurrency: string;
}

export interface WidgetConfig extends WidgetSettings {
  id: string;
  symbol: string;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
}

export interface AppSettings {
  lockAllWidgets: boolean;
  startWithComputer: boolean;
  autostartInitialized?: boolean;
}

export interface WidgetRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface QuoteData {
  symbol: string;
  price: number;
  currency: string;
  previousClose: number;
  change: number;
  changePercent: number;
  asOf: number;
  sparkline: number[];
  points: ChartPoint[];
}

export interface QuoteState {
  quote: QuoteData | null;
  stale: boolean;
  loading: boolean;
  error: string | null;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  quoteType: string;
}

export type AlertDirection = "above" | "below";

export interface PriceAlert {
  id: string;
  symbol: string;
  direction: AlertDirection;
  target: number;
  currency: string;
  armed: boolean;
  enabled: boolean;
}

export interface BackupData {
  widgets: WidgetConfig[];
  alerts: PriceAlert[];
  settings: AppSettings;
}

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  accentColor: "#3b82f6",
  opacity: 0.92,
  alwaysOnTop: false,
  showSparkline: true,
  displayCurrency: "",
  timeRange: "1D",
  locked: false,
  textScale: 1,
  textColor: "#eef1f6",
  holdingQty: null,
  holdingCost: null,
  holdingCurrency: "",
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  lockAllWidgets: false,
  startWithComputer: true,
  autostartInitialized: false,
};
