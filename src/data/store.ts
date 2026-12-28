import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppSettings,
  BackupData,
  PriceAlert,
  WidgetConfig,
  WidgetRect,
  WidgetSettings,
} from "../types";

export async function loadWidgets(): Promise<WidgetConfig[]> {
  return invoke<WidgetConfig[]>("load_widgets");
}

export async function upsertWidget(
  widget: WidgetConfig
): Promise<WidgetConfig[]> {
  return invoke<WidgetConfig[]>("upsert_widget", { widget });
}

export async function updateWidgetBounds(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number
): Promise<void> {
  return invoke("update_widget_bounds", { id, x, y, width, height });
}

export async function updateWidgetSettings(
  id: string,
  settings: WidgetSettings
): Promise<WidgetConfig[]> {
  return invoke<WidgetConfig[]>("update_widget_settings", { id, settings });
}

export async function removeWidgetFromStore(
  id: string
): Promise<WidgetConfig[]> {
  return invoke<WidgetConfig[]>("remove_widget", { id });
}

export async function loadSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("load_settings");
}

export async function saveSettings(
  settings: AppSettings
): Promise<AppSettings> {
  return invoke<AppSettings>("save_settings", { settings });
}

export function onWidgetsChanged(
  handler: (widgets: WidgetConfig[]) => void
): Promise<UnlistenFn> {
  return listen<WidgetConfig[]>("slick://widgets-changed", (event) => {
    handler(event.payload);
  });
}

export function onSettingsChanged(
  handler: (settings: AppSettings) => void
): Promise<UnlistenFn> {
  return listen<AppSettings>("slick://settings-changed", (event) => {
    handler(event.payload);
  });
}

export function onEditWidgetRequested(
  handler: (id: string) => void
): Promise<UnlistenFn> {
  return listen<string>("slick://edit-widget", (event) => {
    handler(event.payload);
  });
}

export async function openWidgetEditor(id: string): Promise<void> {
  return invoke("open_widget_editor", { id });
}

export async function getWidgetRects(
  excludeId: string
): Promise<WidgetRect[]> {
  return invoke<WidgetRect[]>("get_widget_rects", { excludeId });
}

export async function loadAlerts(): Promise<PriceAlert[]> {
  return invoke<PriceAlert[]>("load_alerts");
}

export async function upsertAlert(alert: PriceAlert): Promise<PriceAlert[]> {
  return invoke<PriceAlert[]>("upsert_alert", { alert });
}

export async function setAlertArmed(
  id: string,
  armed: boolean
): Promise<PriceAlert[]> {
  return invoke<PriceAlert[]>("set_alert_armed", { id, armed });
}

export async function setAlertEnabled(
  id: string,
  enabled: boolean
): Promise<PriceAlert[]> {
  return invoke<PriceAlert[]>("set_alert_enabled", { id, enabled });
}

export async function removeAlertFromStore(id: string): Promise<PriceAlert[]> {
  return invoke<PriceAlert[]>("remove_alert", { id });
}

export function onAlertsChanged(
  handler: (alerts: PriceAlert[]) => void
): Promise<UnlistenFn> {
  return listen<PriceAlert[]>("slick://alerts-changed", (event) => {
    handler(event.payload);
  });
}

export async function exportBackup(): Promise<string> {
  return invoke<string>("export_backup");
}

export async function importBackup(json: string): Promise<BackupData> {
  return invoke<BackupData>("import_backup", { json });
}
