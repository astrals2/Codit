use crate::models::FinishInstallationRequest;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;
use tauri::AppHandle;

#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

#[tauri::command]
pub async fn finish_installation(
    app: AppHandle,
    request: FinishInstallationRequest,
) -> Result<(), String> {
    let install_dir = PathBuf::from(request.install_dir.trim());
    let target_exe = install_dir.join("Codit.exe");

    if !target_exe.exists() {
        return Err(format!(
            "Codit.exe não encontrado em {}. Tente reinstalar.",
            target_exe.display()
        ));
    }

    if request.create_desktop_shortcut {
        create_desktop_shortcut(&target_exe, &install_dir)?;
    }

    if request.launch_codit {
        spawn_detached(&target_exe, &install_dir)?;
    }

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(80)).await;
        app_handle.exit(0);
    });

    Ok(())
}

pub fn spawn_detached(executable: &Path, working_dir: &Path) -> Result<(), String> {
    let mut cmd = Command::new(executable);
    cmd.current_dir(working_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }

    cmd.spawn()
        .map_err(|err| format!("Não foi possível iniciar o Codit: {err}"))?;
    Ok(())
}

#[cfg(windows)]
pub fn create_desktop_shortcut(target_exe: &Path, working_dir: &Path) -> Result<(), String> {
    use windows::Win32::UI::Shell::FOLDERID_Desktop;
    create_shortcut_in_known_folder(&FOLDERID_Desktop, target_exe, working_dir, "Codit.lnk")
}

#[cfg(windows)]
pub fn create_start_menu_shortcut(target_exe: &Path, working_dir: &Path) -> Result<(), String> {
    use windows::Win32::UI::Shell::FOLDERID_Programs;
    create_shortcut_in_known_folder(&FOLDERID_Programs, target_exe, working_dir, "Codit.lnk")
}

#[cfg(windows)]
pub fn register_uninstall_entry(install_dir: &Path, target_exe: &Path) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let path = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Codit";
    let (key, _) = hkcu
        .create_subkey(path)
        .map_err(|err| format!("Falha ao registrar Codit no Windows: {err}"))?;

    let exe_str = target_exe.to_string_lossy().into_owned();
    let dir_str = install_dir.to_string_lossy().into_owned();

    let _ = key.set_value("DisplayName", &"Codit");
    let _ = key.set_value("DisplayVersion", &env!("CARGO_PKG_VERSION"));
    let _ = key.set_value("Publisher", &"Codit");
    let _ = key.set_value("InstallLocation", &dir_str);
    let _ = key.set_value("DisplayIcon", &exe_str);
    Ok(())
}

/// Mesmo `identifier` do app: o Windows só mostra avisos de quem tem um atalho no
/// Menu Iniciar com a identidade usada neles.
#[cfg(windows)]
const CODIT_APP_ID: &str = "com.codit.app";

#[cfg(windows)]
unsafe fn set_app_identity(
    shell_link: &windows::Win32::UI::Shell::IShellLinkW,
) -> windows::core::Result<()> {
    use windows::core::{Interface, PROPVARIANT};
    use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
    use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, PSCoerceToCanonicalValue};

    let store: IPropertyStore = shell_link.cast()?;
    let mut value = PROPVARIANT::from(CODIT_APP_ID);
    PSCoerceToCanonicalValue(&PKEY_AppUserModel_ID, &mut value)?;
    store.SetValue(&PKEY_AppUserModel_ID, &value)?;
    store.Commit()
}

#[cfg(windows)]
fn create_shortcut_in_known_folder(
    folder_id: &windows::core::GUID,
    target_exe: &Path,
    working_dir: &Path,
    filename: &str,
) -> Result<(), String> {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IPersistFile,
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        IShellLinkW, SHGetKnownFolderPath, ShellLink, KF_FLAG_DEFAULT,
    };

    unsafe {
        let init_hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let should_uninit = init_hr.is_ok();
        if init_hr.is_err() && init_hr != RPC_E_CHANGED_MODE {
            return Err(format!("Falha ao inicializar COM para criar atalho: {init_hr}"));
        }

        let result = (|| -> Result<(), String> {
            let folder_pwstr = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None)
                .map_err(|err| format!("Não foi possível localizar pasta do sistema: {err}"))?;
            let folder_dir = folder_pwstr
                .to_string()
                .map_err(|err| format!("Caminho de pasta do sistema inválido: {err}"))?;
            CoTaskMemFree(Some(folder_pwstr.0 as *const _));

            let shortcut_path = Path::new(&folder_dir).join(filename);
            let shell_link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
                .map_err(|err| format!("Falha ao criar IShellLinkW: {err}"))?;

            let target_h = HSTRING::from(target_exe.as_os_str());
            let workdir_h = HSTRING::from(working_dir.as_os_str());
            let desc_h = HSTRING::from("Codit — Aprendizado e Sandbox de Programação");
            let lnk_h = HSTRING::from(shortcut_path.as_os_str());

            shell_link
                .SetPath(&target_h)
                .map_err(|err| format!("Falha ao definir caminho do atalho: {err}"))?;
            shell_link
                .SetWorkingDirectory(&workdir_h)
                .map_err(|err| format!("Falha ao definir diretório do atalho: {err}"))?;
            shell_link
                .SetDescription(&desc_h)
                .map_err(|err| format!("Falha ao definir descrição do atalho: {err}"))?;
            shell_link
                .SetIconLocation(&target_h, 0)
                .map_err(|err| format!("Falha ao definir ícone do atalho: {err}"))?;

            // Sem ela o atalho ainda abre o Codit; só os avisos não aparecem.
            let _ = set_app_identity(&shell_link);

            let persist_file: IPersistFile = shell_link
                .cast()
                .map_err(|err| format!("Falha ao obter IPersistFile: {err}"))?;
            persist_file
                .Save(&lnk_h, true)
                .map_err(|err| format!("Falha ao salvar {filename}: {err}"))?;

            Ok(())
        })();

        if should_uninit {
            CoUninitialize();
        }

        result
    }
}

#[cfg(not(windows))]
pub fn create_desktop_shortcut(_target_exe: &Path, _working_dir: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn create_start_menu_shortcut(_target_exe: &Path, _working_dir: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn register_uninstall_entry(_install_dir: &Path, _target_exe: &Path) -> Result<(), String> {
    Ok(())
}
