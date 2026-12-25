#[cfg(desktop)]
mod background;
#[cfg(desktop)]
mod bridge;
#[cfg(desktop)]
mod downloads;
#[cfg(desktop)]
mod oauth;

use tauri::webview::{PermissionKind, PermissionResponse};
#[cfg(desktop)]
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Com o app na bandeja, abrir de novo mostra a janela em vez de uma segunda
    // cópia. Em desenvolvimento, o Codit instalado impediria o `tauri dev`.
    #[cfg(all(desktop, not(debug_assertions)))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        background::show_main_window(app);
    }));

    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .on_permission_request(|webview, kind| {
            let is_trusted_origin = webview
                .url()
                .ok()
                .and_then(|url| {
                    let scheme = url.scheme();
                    let host = url.host_str()?;
                    let trusted = (scheme == "tauri" && host == "localhost")
                        || ((scheme == "http" || scheme == "https") && host == "tauri.localhost")
                        || (cfg!(debug_assertions)
                            && scheme == "http"
                            && (host == "localhost" || host == "127.0.0.1"));
                    Some(trusted)
                })
                .unwrap_or(false);

            match kind {
                PermissionKind::Microphone | PermissionKind::Camera if is_trusted_origin => {
                    PermissionResponse::Allow
                }
                PermissionKind::Microphone | PermissionKind::Camera => PermissionResponse::Deny,
                _ => PermissionResponse::Default,
            }
        });

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(bridge::BridgeState::default())
        .manage(downloads::DownloadState::default())
        .manage(background::BackgroundState::default())
        .on_window_event(|window, event| {
            background::hide_on_close(window, event);
            // Fechar a janela de ferramentas locais (ou a principal) encerra
            // terminais e agentes: nenhum processo fica órfão.
            if (window.label() == background::MAIN_WINDOW || window.label() == bridge::BRIDGE_WINDOW)
                && matches!(event, tauri::WindowEvent::Destroyed)
            {
                bridge::shutdown(&window.state::<bridge::BridgeState>());
            }
        })
        .manage(oauth::DesktopOAuthState::default())
        .invoke_handler(tauri::generate_handler![
            oauth::prepare_desktop_oauth,
            oauth::open_desktop_oauth_url,
            oauth::cancel_desktop_oauth,
            bridge::bridge_pick_folder,
            bridge::bridge_terminal_open,
            bridge::bridge_terminal_write,
            bridge::bridge_terminal_resize,
            bridge::bridge_terminal_close,
            bridge::bridge_reset,
            bridge::bridge_agent_modules_dir,
            bridge::bridge_agent_send,
            downloads::save_download,
            downloads::reveal_download,
            background::set_close_to_tray,
            background::set_tray_labels,
            background::show_call_alert
        ]);

    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                use tauri_plugin_notification::NotificationExt;

                if let Err(error) = background::setup_tray(app.handle()) {
                    eprintln!("sem ícone na bandeja: {error}");
                }
                // A página abre o conteúdo; aqui a janela volta de onde estiver.
                let handle = app.handle().clone();
                app.notification()
                    .on_action(move |_| background::show_main_window(&handle))?;

                let has_updater_pubkey = app
                    .config()
                    .plugins
                    .0
                    .get("updater")
                    .and_then(|value| value.get("pubkey"))
                    .and_then(|value| value.as_str())
                    .map(|key| !key.trim().is_empty())
                    .unwrap_or(false);

                if has_updater_pubkey {
                    app.handle()
                        .plugin(tauri_plugin_updater::Builder::new().build())?;
                }
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            #[cfg(desktop)]
            match event {
                // "Sair" não destrói as janelas: terminais e agentes terminam aqui.
                tauri::RunEvent::Exit => bridge::shutdown(&app.state::<bridge::BridgeState>()),
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => background::show_main_window(app),
                _ => {}
            }
        });
}
