//! Segundo plano: fechar guarda o Codit na bandeja, abrir de novo mostra a mesma
//! janela e a chamada recebida avisa por fora dela.

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex, PoisonError,
};

use notify_rust::{Notification, NotificationResponse, Timeout};
use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, UserAttentionType, Webview, WebviewWindow, Window,
    WindowEvent, Wry,
};

pub const MAIN_WINDOW: &str = "main";
const HIDDEN_TO_TRAY_EVENT: &str = "codit:hidden-to-tray";
const CALL_ALERT_EVENT: &str = "codit:call-alert";
/// No Windows o aviso comum some em 5 s; a partir de 25 s ele usa a duração longa.
const CALL_ALERT_MS: u32 = 25_000;

struct TrayMenu {
    open: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

#[derive(Default)]
pub struct BackgroundState {
    tray: Mutex<Option<TrayMenu>>,
    quit_on_close: AtomicBool,
}

/// Sem o ícone não haveria como trazer a janela de volta.
fn keeps_running(has_tray: bool, quit_on_close: bool) -> bool {
    has_tray && !quit_on_close
}

impl BackgroundState {
    fn tray(&self) -> std::sync::MutexGuard<'_, Option<TrayMenu>> {
        self.tray.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn keeps_running(&self) -> bool {
        keeps_running(
            self.tray().is_some(),
            self.quit_on_close.load(Ordering::Relaxed),
        )
    }
}

pub fn show_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let page: &Webview = window.as_ref();
    let _ = page.show();
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// Fechar a janela principal só a esconde; sem a bandeja, encerra. A página é
/// escondida junto, senão o WebView2 seguiria desenhando e ela se acharia à vista.
pub fn hide_on_close(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.label() != MAIN_WINDOW {
        return;
    }
    if !window.state::<BackgroundState>().keeps_running() {
        // Uma janela auxiliar aberta deixaria o app vivo e sem a principal.
        window.app_handle().exit(0);
        return;
    }
    api.prevent_close();
    let _ = window.hide();
    if let Some(main) = window.get_webview_window(MAIN_WINDOW) {
        let page: &Webview = main.as_ref();
        let _ = page.hide();
    }
    let _ = window.emit_to(MAIN_WINDOW, HIDDEN_TO_TRAY_EVENT, ());
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir o Codit", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair do Codit", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::with_id("codit")
        .tooltip("Codit")
        .menu(&Menu::with_items(app, &[&open, &quit])?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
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
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    *app.state::<BackgroundState>().tray() = Some(TrayMenu { open, quit });
    Ok(())
}

#[tauri::command]
pub fn set_tray_labels(
    open: String,
    quit: String,
    state: State<'_, BackgroundState>,
) -> Result<(), String> {
    if let Some(menu) = state.tray().as_ref() {
        menu.open.set_text(open).map_err(|error| error.to_string())?;
        menu.quit.set_text(quit).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_close_to_tray(enabled: bool, state: State<'_, BackgroundState>) {
    state.quit_on_close.store(!enabled, Ordering::Relaxed);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CallAlertAction {
    action: &'static str,
    conversation_id: String,
}

fn call_alert_action(response: &NotificationResponse) -> Option<&'static str> {
    match response {
        NotificationResponse::Default => Some("open"),
        NotificationResponse::Action(action) => match action.as_str() {
            "answer" => Some("answer"),
            "decline" => Some("decline"),
            _ => None,
        },
        _ => None,
    }
}

/// Aviso de chamada com Atender e Recusar. A página confere se ela ainda toca.
#[tauri::command]
pub fn show_call_alert(
    window: WebviewWindow,
    title: String,
    body: String,
    conversation_id: String,
) {
    let _ = window.request_user_attention(Some(UserAttentionType::Critical));
    let app = window.app_handle().clone();
    std::thread::spawn(move || {
        let mut alert = Notification::new();
        alert
            .summary(&title)
            .body(&body)
            .timeout(Timeout::Milliseconds(CALL_ALERT_MS))
            .action("answer", "Atender")
            .action("decline", "Recusar");
        // Fora do app instalado, o Windows não conhece esta identidade.
        #[cfg(all(windows, not(debug_assertions)))]
        alert.app_id(&app.config().identifier);
        let Ok(handle) = alert.show() else {
            return;
        };
        let _ = handle.wait_for_response(|response: &NotificationResponse| {
            let Some(action) = call_alert_action(response) else {
                return;
            };
            if action != "decline" {
                show_main_window(&app);
            }
            let _ = app.emit_to(
                MAIN_WINDOW,
                CALL_ALERT_EVENT,
                CallAlertAction {
                    action,
                    conversation_id: conversation_id.clone(),
                },
            );
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify_rust::CloseReason;

    #[test]
    fn only_known_buttons_reach_the_page() {
        let action = |id: &str| call_alert_action(&NotificationResponse::Action(id.into()));
        assert_eq!(action("answer"), Some("answer"));
        assert_eq!(action("decline"), Some("decline"));
        assert_eq!(action("outro"), None);
        assert_eq!(
            call_alert_action(&NotificationResponse::Default),
            Some("open")
        );
        assert_eq!(
            call_alert_action(&NotificationResponse::Closed(CloseReason::Expired)),
            None
        );
    }

    #[test]
    fn closing_quits_without_a_tray_or_by_choice() {
        assert!(!BackgroundState::default().keeps_running());
        assert!(keeps_running(true, false));
        assert!(!keeps_running(true, true));
        assert!(!keeps_running(false, false));
    }
}
