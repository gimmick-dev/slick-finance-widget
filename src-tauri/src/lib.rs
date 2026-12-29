use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::MacosLauncher;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WidgetRect {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn default_accent_color() -> String {
    "#3b82f6".to_string()
}

fn default_opacity() -> f64 {
    0.92
}

fn default_show_sparkline() -> bool {
    true
}

fn default_time_range() -> String {
    "1D".to_string()
}

fn default_text_scale() -> f64 {
    1.0
}

fn default_text_color() -> String {
    "#eef1f6".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetConfig {
    pub id: String,
    pub symbol: String,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default = "default_show_sparkline")]
    pub show_sparkline: bool,
    #[serde(default)]
    pub display_currency: String,
    #[serde(default = "default_time_range")]
    pub time_range: String,
    #[serde(default)]
    pub locked: bool,
    #[serde(default = "default_text_scale")]
    pub text_scale: f64,
    #[serde(default = "default_text_color")]
    pub text_color: String,
    #[serde(default)]
    pub holding_qty: Option<f64>,
    #[serde(default)]
    pub holding_cost: Option<f64>,
    #[serde(default)]
    pub holding_currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSettingsPatch {
    pub accent_color: String,
    pub opacity: f64,
    pub always_on_top: bool,
    pub show_sparkline: bool,
    pub display_currency: String,
    pub time_range: String,
    pub locked: bool,
    pub text_scale: f64,
    pub text_color: String,
    pub holding_qty: Option<f64>,
    pub holding_cost: Option<f64>,
    pub holding_currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub lock_all_widgets: bool,
    #[serde(default = "default_true")]
    pub start_with_computer: bool,
    #[serde(default)]
    pub autostart_initialized: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            lock_all_widgets: false,
            start_with_computer: true,
            autostart_initialized: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceAlert {
    pub id: String,
    pub symbol: String,
    pub direction: String,
    pub target: f64,
    pub currency: String,
    #[serde(default = "default_true")]
    pub armed: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupData {
    #[serde(default)]
    pub widgets: Vec<WidgetConfig>,
    #[serde(default)]
    pub alerts: Vec<PriceAlert>,
    #[serde(default)]
    pub settings: AppSettings,
}

struct StoreLock(Mutex<()>);

fn data_file_path(app: &AppHandle, file_name: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    Ok(dir.join(file_name))
}

fn read_widgets_unlocked(app: &AppHandle) -> Vec<WidgetConfig> {
    let Ok(path) = data_file_path(app, "widgets.json") else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<WidgetConfig>>(&raw).unwrap_or_default()
}

fn write_widgets_unlocked(app: &AppHandle, widgets: &[WidgetConfig]) -> Result<(), String> {
    let path = data_file_path(app, "widgets.json")?;
    let json =
        serde_json::to_string_pretty(widgets).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Write error: {e}"))?;
    let _ = app.emit("slick://widgets-changed", widgets);
    Ok(())
}

fn read_alerts_unlocked(app: &AppHandle) -> Vec<PriceAlert> {
    let Ok(path) = data_file_path(app, "alerts.json") else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<PriceAlert>>(&raw).unwrap_or_default()
}

fn write_alerts_unlocked(app: &AppHandle, alerts: &[PriceAlert]) -> Result<(), String> {
    let path = data_file_path(app, "alerts.json")?;
    let json = serde_json::to_string_pretty(alerts).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Write error: {e}"))?;
    let _ = app.emit("slick://alerts-changed", alerts);
    Ok(())
}

fn read_settings_unlocked(app: &AppHandle) -> AppSettings {
    let Ok(path) = data_file_path(app, "settings.json") else {
        return AppSettings::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return AppSettings::default();
    };
    serde_json::from_str::<AppSettings>(&raw).unwrap_or_default()
}

fn write_settings_unlocked(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let path = data_file_path(app, "settings.json")?;
    let json =
        serde_json::to_string_pretty(settings).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Write error: {e}"))?;
    let _ = app.emit("slick://settings-changed", settings);
    Ok(())
}

fn normalize_time_range(value: &str) -> String {
    match value.trim().to_uppercase().as_str() {
        "1D" | "5D" | "1M" | "6M" | "1Y" => value.trim().to_uppercase(),
        _ => "1D".to_string(),
    }
}

/// Ensures saved widgets stay visible if a monitor was disconnected.
fn clamp_widgets_to_monitors(app: &AppHandle, widgets: &mut [WidgetConfig]) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return false;
    };
    if monitors.is_empty() {
        return false;
    }

    let bounds: Vec<(f64, f64, f64, f64)> = monitors
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let pos = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            (pos.x, pos.y, size.width, size.height)
        })
        .collect();

    let primary = bounds[0];
    let mut changed = false;

    for w in widgets.iter_mut() {
        let Some(wx) = w.x else { continue };
        let Some(wy) = w.y else { continue };
        let ww = w.width.max(160.0);
        let wh = w.height.max(96.0);

        let visible_on_any = bounds.iter().any(|&(mx, my, mw, mh)| {
            let overlap_x = (wx + ww).min(mx + mw) - wx.max(mx);
            let overlap_y = (wy + wh).min(my + mh) - wy.max(my);
            overlap_x >= 40.0 && overlap_y >= 40.0
        });

        if !visible_on_any {
            let (px, py, pw, ph) = primary;
            let clamped_w = ww.min(pw);
            let clamped_h = wh.min(ph);
            let new_x = wx.clamp(px, (px + pw - clamped_w).max(px));
            let new_y = wy.clamp(py, (py + ph - clamped_h).max(py));
            w.x = Some(new_x.round());
            w.y = Some(new_y.round());
            w.width = clamped_w;
            w.height = clamped_h;
            changed = true;
        }
    }

    changed
}

#[tauri::command]
fn load_widgets(app: AppHandle, lock: State<'_, StoreLock>) -> Result<Vec<WidgetConfig>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut widgets = read_widgets_unlocked(&app);
    if clamp_widgets_to_monitors(&app, &mut widgets) {
        let _ = write_widgets_unlocked(&app, &widgets);
    }
    Ok(widgets)
}

#[tauri::command]
fn upsert_widget(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    widget: WidgetConfig,
) -> Result<Vec<WidgetConfig>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut widgets = read_widgets_unlocked(&app);
    if let Some(existing) = widgets.iter_mut().find(|w| w.id == widget.id) {
        *existing = widget;
    } else {
        widgets.push(widget);
    }
    write_widgets_unlocked(&app, &widgets)?;
    Ok(widgets)
}

#[tauri::command]
fn update_widget_bounds(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut widgets = read_widgets_unlocked(&app);
    if let Some(existing) = widgets.iter_mut().find(|w| w.id == id) {
        existing.x = Some(x);
        existing.y = Some(y);
        existing.width = width;
        existing.height = height;
        write_widgets_unlocked(&app, &widgets)?;
    }
    Ok(())
}

#[tauri::command]
fn update_widget_settings(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
    settings: WidgetSettingsPatch,
) -> Result<Vec<WidgetConfig>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut widgets = read_widgets_unlocked(&app);
    if let Some(existing) = widgets.iter_mut().find(|w| w.id == id) {
        existing.accent_color = settings.accent_color;
        existing.opacity = settings.opacity.clamp(0.2, 1.0);
        existing.always_on_top = settings.always_on_top;
        existing.show_sparkline = settings.show_sparkline;
        existing.display_currency = settings.display_currency.trim().to_uppercase();
        existing.time_range = normalize_time_range(&settings.time_range);
        existing.locked = settings.locked;
        existing.text_scale = settings.text_scale.clamp(0.7, 1.5);
        existing.text_color = if settings.text_color.trim().is_empty() {
            default_text_color()
        } else {
            settings.text_color
        };
        existing.holding_qty = settings.holding_qty.filter(|v| v.is_finite() && *v >= 0.0);
        existing.holding_cost = settings.holding_cost.filter(|v| v.is_finite() && *v >= 0.0);
        existing.holding_currency = settings.holding_currency.trim().to_uppercase();
        write_widgets_unlocked(&app, &widgets)?;
    }
    Ok(widgets)
}

#[tauri::command]
fn remove_widget(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
) -> Result<Vec<WidgetConfig>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut widgets = read_widgets_unlocked(&app);
    widgets.retain(|w| w.id != id);
    write_widgets_unlocked(&app, &widgets)?;
    Ok(widgets)
}

#[tauri::command]
fn load_settings(app: AppHandle, lock: State<'_, StoreLock>) -> Result<AppSettings, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    Ok(read_settings_unlocked(&app))
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    write_settings_unlocked(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
fn load_alerts(app: AppHandle, lock: State<'_, StoreLock>) -> Result<Vec<PriceAlert>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    Ok(read_alerts_unlocked(&app))
}

#[tauri::command]
fn upsert_alert(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    mut alert: PriceAlert,
) -> Result<Vec<PriceAlert>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    alert.symbol = alert.symbol.trim().to_uppercase();
    alert.currency = alert.currency.trim().to_uppercase();
    let mut alerts = read_alerts_unlocked(&app);
    if let Some(existing) = alerts.iter_mut().find(|a| a.id == alert.id) {
        *existing = alert;
    } else {
        alerts.push(alert);
    }
    write_alerts_unlocked(&app, &alerts)?;
    Ok(alerts)
}

#[tauri::command]
fn set_alert_armed(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
    armed: bool,
) -> Result<Vec<PriceAlert>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut alerts = read_alerts_unlocked(&app);
    if let Some(existing) = alerts.iter_mut().find(|a| a.id == id) {
        existing.armed = armed;
        write_alerts_unlocked(&app, &alerts)?;
    }
    Ok(alerts)
}

#[tauri::command]
fn set_alert_enabled(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
    enabled: bool,
) -> Result<Vec<PriceAlert>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut alerts = read_alerts_unlocked(&app);
    if let Some(existing) = alerts.iter_mut().find(|a| a.id == id) {
        existing.enabled = enabled;
        write_alerts_unlocked(&app, &alerts)?;
    }
    Ok(alerts)
}

#[tauri::command]
fn remove_alert(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    id: String,
) -> Result<Vec<PriceAlert>, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut alerts = read_alerts_unlocked(&app);
    alerts.retain(|a| a.id != id);
    write_alerts_unlocked(&app, &alerts)?;
    Ok(alerts)
}

#[tauri::command]
fn get_widget_rects(app: AppHandle, exclude_id: String) -> Vec<WidgetRect> {
    let mut rects = Vec::new();
    for (label, win) in app.webview_windows() {
        if !label.starts_with("widget-") || label == exclude_id {
            continue;
        }
        let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else {
            continue;
        };
        rects.push(WidgetRect {
            id: label,
            x: pos.x as f64,
            y: pos.y as f64,
            width: size.width as f64,
            height: size.height as f64,
        });
    }
    rects
}

#[tauri::command]
fn open_widget_editor(app: AppHandle, id: String) {
    show_control_window(&app);
    let _ = app.emit("slick://edit-widget", id);
}

#[tauri::command]
fn export_backup(app: AppHandle, lock: State<'_, StoreLock>) -> Result<String, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let backup = BackupData {
        widgets: read_widgets_unlocked(&app),
        alerts: read_alerts_unlocked(&app),
        settings: read_settings_unlocked(&app),
    };
    serde_json::to_string_pretty(&backup).map_err(|e| format!("Serialize error: {e}"))
}

#[tauri::command]
fn import_backup(
    app: AppHandle,
    lock: State<'_, StoreLock>,
    json: String,
) -> Result<BackupData, String> {
    let _guard = lock.0.lock().map_err(|e| e.to_string())?;
    let mut backup =
        serde_json::from_str::<BackupData>(&json).map_err(|e| format!("Invalid backup file: {e}"))?;
    clamp_widgets_to_monitors(&app, &mut backup.widgets);
    write_widgets_unlocked(&app, &backup.widgets)?;
    write_alerts_unlocked(&app, &backup.alerts)?;
    write_settings_unlocked(&app, &backup.settings)?;
    Ok(backup)
}

fn encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn spawn_saved_widgets(app: &AppHandle) {
    let mut widgets = read_widgets_unlocked(app);
    if clamp_widgets_to_monitors(app, &mut widgets) {
        let _ = write_widgets_unlocked(app, &widgets);
    }

    for widget in widgets {
        if app.get_webview_window(&widget.id).is_some() {
            continue;
        }
        let width = widget.width.max(160.0);
        let height = widget.height.max(96.0);
        let x = widget.x.unwrap_or(120.0);
        let y = widget.y.unwrap_or(120.0);
        let url_path = PathBuf::from(format!(
            "index.html?widget=1&symbol={}",
            encode_query_component(&widget.symbol)
        ));

        if let Ok(win) = WebviewWindowBuilder::new(app, &widget.id, WebviewUrl::App(url_path))
            .title(&widget.symbol)
            .inner_size(width, height)
            .min_inner_size(160.0, 96.0)
            .position(x, y)
            .decorations(false)
            .transparent(true)
            .always_on_top(widget.always_on_top)
            .skip_taskbar(true)
            .resizable(true)
            .shadow(false)
            .focused(false)
            .build()
        {
            let _ = win.set_size(LogicalSize::new(width, height));
            let _ = win.set_position(LogicalPosition::new(x, y));
            let _ = win.set_always_on_top(widget.always_on_top);
        }
    }
}

fn show_control_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn fit_main_window_to_screen(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let Ok(Some(monitor)) = win.current_monitor() else {
        return;
    };
    let scale = monitor.scale_factor();
    let pos = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);

    // Reserve a bit of space for taskbar/titlebar on smaller displays
    let avail_w = (size.width - 32.0).max(640.0);
    let avail_h = (size.height - 64.0).max(420.0);

    if avail_w < 1200.0 || avail_h < 675.0 {
        let target_w = avail_w.min(1200.0);
        let target_h = avail_h.min(675.0);
        let _ = win.set_min_size(Some(LogicalSize::new(
            target_w.min(960.0),
            target_h.min(540.0),
        )));
        let _ = win.set_size(LogicalSize::new(target_w, target_h));
        let _ = win.set_position(LogicalPosition::new(
            pos.x + (size.width - target_w) / 2.0,
            pos.y + (size.height - target_h) / 2.0,
        ));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_control_window(app);
        }))
        .manage(StoreLock(Mutex::new(())))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .setup(|app| {
            fit_main_window_to_screen(app.handle());
            spawn_saved_widgets(app.handle());

            if std::env::args().any(|a| a == "--autostart") {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            let open_item = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Slick Finance Widget")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_control_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_control_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let has_widgets = app
                        .webview_windows()
                        .keys()
                        .any(|label| label.starts_with("widget-"));
                    if has_widgets {
                        api.prevent_close();
                        let _ = window.hide();
                    } else {
                        app.exit(0);
                    }
                }
            } else if window.label().starts_with("widget-") {
                if let WindowEvent::Destroyed = event {
                    let other_widgets_open = app
                        .webview_windows()
                        .keys()
                        .any(|label| label.starts_with("widget-") && label != window.label());
                    let main_visible = app
                        .get_webview_window("main")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(false);
                    if !other_widgets_open && !main_visible {
                        app.exit(0);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_widgets,
            upsert_widget,
            update_widget_bounds,
            update_widget_settings,
            remove_widget,
            load_settings,
            save_settings,
            load_alerts,
            upsert_alert,
            set_alert_armed,
            set_alert_enabled,
            remove_alert,
            get_widget_rects,
            open_widget_editor,
            export_backup,
            import_backup
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
