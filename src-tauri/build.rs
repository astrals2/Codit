// Declara os comandos próprios do app (SEC-01). Com o manifesto, nenhum comando
// fica liberado por padrão: cada janela só chama o que a sua capability permite.
// - `capabilities/default.json` (janela main): OAuth do desktop, downloads e segundo plano.
// - `capabilities/local-tools.json` (janela bridge): terminal e agentes.
const APP_COMMANDS: &[&str] = &[
    "prepare_desktop_oauth",
    "open_desktop_oauth_url",
    "cancel_desktop_oauth",
    "bridge_pick_folder",
    "bridge_terminal_open",
    "bridge_terminal_write",
    "bridge_terminal_resize",
    "bridge_terminal_close",
    "bridge_reset",
    "bridge_agent_modules_dir",
    "bridge_agent_send",
    "save_download",
    "reveal_download",
    "set_close_to_tray",
    "set_tray_labels",
    "show_call_alert",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
