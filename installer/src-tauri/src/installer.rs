use crate::detector::CREATE_NO_WINDOW;
use crate::models::{
    DependencyId, InstallEventPayload, InstallerRuntimeState, LogLevel, RunInstallationRequest,
};
use crate::shortcut;
use flate2::read::GzDecoder;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

const EMBEDDED_CODIT_GZ: &[u8] = include_bytes!("../payload/codit.exe.gz");

const WINGET_UPDATE_NOT_APPLICABLE: i32 = -1_978_335_189; // 0x8A15002B
const WINGET_ALREADY_INSTALLED: i32 = -1_978_335_135; // 0x8A150061
const WINGET_NO_APPLICABLE_INSTALLER: i32 = -1_978_335_184; // 0x8A150030

struct InstallingGuard<'a>(&'a InstallerRuntimeState);

impl<'a> Drop for InstallingGuard<'a> {
    fn drop(&mut self) {
        self.0.is_installing.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn run_installation(
    app: AppHandle,
    state: State<'_, InstallerRuntimeState>,
    request: RunInstallationRequest,
) -> Result<(), String> {
    if state
        .is_installing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Uma instalação já está em andamento.".to_string());
    }
    let _guard = InstallingGuard(state.inner());

    let install_dir = request.install_dir.trim();
    if install_dir.is_empty() {
        return Err("Selecione um diretório de destino válido.".to_string());
    }

    let target_dir = PathBuf::from(install_dir);
    let total_steps = 1 + request.selected_dependencies.len();

    emit_event(
        &app,
        "Codit",
        2,
        LogLevel::Info,
        format!("Preparando diretório de destino: {}", target_dir.display()),
    );

    emit_event(
        &app,
        "Codit",
        6,
        LogLevel::Processo,
        format!("Extraindo aplicativo Codit.exe em {}...", target_dir.display()),
    );

    let extracted_exe = extract_codit_binary(&target_dir)?;

    let after_core_percent = step_percent(1, total_steps);
    emit_event(
        &app,
        "Codit",
        after_core_percent,
        LogLevel::Ok,
        format!(
            "Codit instalado em {} e registrado no Menu Iniciar.",
            extracted_exe.display()
        ),
    );

    if !request.selected_dependencies.is_empty() {
        let winget_bin = resolve_winget_binary().ok_or_else(|| {
            let msg = "winget não encontrado neste Windows. Instale o 'App Installer' pela Microsoft Store ou instale as ferramentas manualmente.";
            emit_event(&app, "winget", after_core_percent, LogLevel::Erro, msg);
            msg.to_string()
        })?;

        for (index, dep) in request.selected_dependencies.iter().copied().enumerate() {
            let step_index = index + 1;
            let start_pct = step_percent(step_index, total_steps);
            let end_pct = step_percent(step_index + 1, total_steps).min(98);

            emit_event(
                &app,
                dep.display_name(),
                start_pct,
                LogLevel::Processo,
                format!("Instalando {} ({}) via winget...", dep.display_name(), dep.winget_id()),
            );

            run_winget_package(&app, &winget_bin, dep, start_pct, end_pct).await?;

            emit_event(
                &app,
                dep.display_name(),
                end_pct,
                LogLevel::Ok,
                format!("{} instalado e pronto.", dep.display_name()),
            );
        }
    }

    emit_event(
        &app,
        "Concluído",
        100,
        LogLevel::Ok,
        "Instalação finalizada com sucesso!",
    );

    Ok(())
}

pub fn extract_codit_binary(target_dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(target_dir)
        .map_err(|err| format!("Não foi possível criar o diretório de instalação: {err}"))?;

    let tmp_path = target_dir.join("Codit.exe.tmp");
    let final_path = target_dir.join("Codit.exe");

    {
        let mut decoder = GzDecoder::new(Cursor::new(EMBEDDED_CODIT_GZ));
        let mut out_file = std::fs::File::create(&tmp_path)
            .map_err(|err| format!("Falha ao preparar arquivo temporário Codit.exe: {err}"))?;
        std::io::copy(&mut decoder, &mut out_file)
            .map_err(|err| format!("Falha ao descompactar Codit.exe: {err}"))?;
    }

    let mut last_err = None;
    for attempt in 0..25 {
        // Na atualização o Codit já está saindo; guardado na bandeja, não sairia.
        if attempt == 5 {
            close_running_codit();
        }
        if final_path.exists() {
            let _ = std::fs::remove_file(&final_path);
        }
        match std::fs::rename(&tmp_path, &final_path) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(err) => {
                last_err = Some(err);
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    }

    if let Some(err) = last_err {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!(
            "Não foi possível gravar Codit.exe (feche instâncias abertas do Codit): {err}"
        ));
    }

    let _ = shortcut::create_start_menu_shortcut(&final_path, target_dir);
    let _ = shortcut::register_uninstall_entry(target_dir, &final_path);

    Ok(final_path)
}

/// O Windows não troca um executável em uso. Sem `/T`: o instalador aberto pela
/// atualização é filho do Codit e seria encerrado junto.
#[cfg(windows)]
fn close_running_codit() {
    use std::os::windows::process::CommandExt;

    let system_root = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let _ = std::process::Command::new(Path::new(&system_root).join(r"System32\taskkill.exe"))
        .args(["/F", "/IM", "Codit.exe"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(not(windows))]
fn close_running_codit() {}

async fn run_winget_package(
    app: &AppHandle,
    winget_bin: &Path,
    dep: DependencyId,
    start_pct: u8,
    end_pct: u8,
) -> Result<(), String> {
    let user_scope_args = vec![
        "install",
        "--id",
        dep.winget_id(),
        "-e",
        "--silent",
        "--disable-interactivity",
        "--scope",
        "user",
        "--accept-package-agreements",
        "--accept-source-agreements",
    ];

    let exit_code = spawn_winget_and_stream(
        app,
        winget_bin,
        &user_scope_args,
        dep.display_name(),
        start_pct,
        end_pct,
    )
    .await?;

    if is_winget_success_code(exit_code) {
        return Ok(());
    }

    if exit_code == WINGET_NO_APPLICABLE_INSTALLER {
        emit_event(
            app,
            dep.display_name(),
            start_pct.saturating_add(2).min(end_pct),
            LogLevel::Info,
            format!(
                "Escopo de usuário indisponível para {}. Tentando escopo padrão...",
                dep.display_name()
            ),
        );

        let default_scope_args = vec![
            "install",
            "--id",
            dep.winget_id(),
            "-e",
            "--silent",
            "--disable-interactivity",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ];

        let retry_code = spawn_winget_and_stream(
            app,
            winget_bin,
            &default_scope_args,
            dep.display_name(),
            start_pct,
            end_pct,
        )
        .await?;

        if is_winget_success_code(retry_code) {
            return Ok(());
        }

        let err_msg = format!(
            "Falha ao instalar {} (código winget: {retry_code}). Baixe manualmente em: {}",
            dep.display_name(),
            dep.fallback_url()
        );
        emit_event(app, dep.display_name(), start_pct, LogLevel::Erro, &err_msg);
        return Err(err_msg);
    }

    let err_msg = format!(
        "Falha ao instalar {} (código winget: {exit_code}). Baixe manualmente em: {}",
        dep.display_name(),
        dep.fallback_url()
    );
    emit_event(app, dep.display_name(), start_pct, LogLevel::Erro, &err_msg);
    Err(err_msg)
}

async fn spawn_winget_and_stream(
    app: &AppHandle,
    winget_bin: &Path,
    args: &[&str],
    step_name: &str,
    start_pct: u8,
    end_pct: u8,
) -> Result<i32, String> {
    let mut cmd = Command::new(winget_bin);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|err| format!("Falha ao iniciar winget para {step_name}: {err}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mid_pct = start_pct.saturating_add(end_pct.saturating_sub(start_pct) / 2);

    let app_out = app.clone();
    let step_out = step_name.to_string();
    let out_task = tokio::spawn(async move {
        if let Some(reader) = stdout {
            stream_output(reader, &app_out, &step_out, mid_pct, LogLevel::Processo).await;
        }
    });

    let app_err = app.clone();
    let step_err = step_name.to_string();
    let err_task = tokio::spawn(async move {
        if let Some(reader) = stderr {
            stream_output(reader, &app_err, &step_err, mid_pct, LogLevel::Info).await;
        }
    });

    let status = child
        .wait()
        .await
        .map_err(|err| format!("Erro ao aguardar conclusão de {step_name}: {err}"))?;

    let _ = tokio::join!(out_task, err_task);
    Ok(status.code().unwrap_or(-1))
}

async fn stream_output<R: AsyncRead + Unpin>(
    mut reader: R,
    app: &AppHandle,
    step_name: &str,
    percent: u8,
    level: LogLevel,
) {
    let mut chunk = [0u8; 1024];
    let mut pending = Vec::with_capacity(512);

    loop {
        let Ok(bytes_read) = reader.read(&mut chunk).await else {
            break;
        };
        if bytes_read == 0 {
            break;
        }

        for &byte in &chunk[..bytes_read] {
            if byte == b'\n' || byte == b'\r' {
                flush_stream_line(&mut pending, app, step_name, percent, level);
            } else {
                pending.push(byte);
            }
        }
    }

    flush_stream_line(&mut pending, app, step_name, percent, level);
}

fn flush_stream_line(
    pending: &mut Vec<u8>,
    app: &AppHandle,
    step_name: &str,
    percent: u8,
    level: LogLevel,
) {
    if pending.is_empty() {
        return;
    }
    let raw = String::from_utf8_lossy(pending);
    if let Some(clean) = normalize_stream_line(&raw) {
        emit_event(app, step_name, percent, level, clean);
    }
    pending.clear();
}

fn resolve_winget_binary() -> Option<PathBuf> {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let candidate = Path::new(&local)
            .join("Microsoft")
            .join("WindowsApps")
            .join("winget.exe");
        if candidate.exists() {
            return Some(candidate);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(if cfg!(windows) { "winget.exe" } else { "winget" });
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }

    None
}

fn emit_event(
    app: &AppHandle,
    step: &str,
    percent: u8,
    level: LogLevel,
    message: impl Into<String>,
) {
    let payload = InstallEventPayload {
        step: step.to_string(),
        percent: percent.min(100),
        level,
        message: message.into(),
    };
    let _ = app.emit("install-log", &payload);
    let _ = app.emit("install-progress", &payload);
}

fn step_percent(completed: usize, total: usize) -> u8 {
    if total == 0 {
        return 100;
    }
    ((completed.saturating_mul(100)) / total).min(100) as u8
}

pub fn is_winget_success_code(code: i32) -> bool {
    code == 0 || code == WINGET_UPDATE_NOT_APPLICABLE || code == WINGET_ALREADY_INSTALLED
}

pub fn normalize_stream_line(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || is_spinner_noise(trimmed) {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn is_spinner_noise(line: &str) -> bool {
    line.chars()
        .all(|c| matches!(c, '-' | '\\' | '|' | '/' | ' ' | '█' | '▒' | '░'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_benign_winget_exit_codes() {
        assert!(is_winget_success_code(0));
        assert!(is_winget_success_code(WINGET_UPDATE_NOT_APPLICABLE));
        assert!(is_winget_success_code(WINGET_ALREADY_INSTALLED));
        assert!(!is_winget_success_code(1));
    }

    #[test]
    fn filters_winget_spinner_and_keeps_real_logs() {
        assert_eq!(normalize_stream_line("  \\  "), None);
        assert_eq!(normalize_stream_line("████▒▒░░"), None);
        assert_eq!(
            normalize_stream_line("  Successfully installed  "),
            Some("Successfully installed".to_string())
        );
    }
}
