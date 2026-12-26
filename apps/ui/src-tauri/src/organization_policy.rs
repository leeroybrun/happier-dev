use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(super) struct OrganizationPolicyReadError {
    pub path: String,
    pub code: &'static str,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(super) enum ManagedPolicyObservation {
    Present { raw: String },
    Invalid { error: OrganizationPolicyReadError },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(super) enum PolicyFileObservation {
    Present { raw: Vec<u8>, path: String },
    Unreadable { path: String },
    PathUnavailable,
}

#[cfg(target_os = "macos")]
fn read_managed_policy_at(path: &Path) -> Option<ManagedPolicyObservation> {
    use std::io::Write;
    use std::process::Stdio;

    let raw = match std::fs::read(path) {
        Ok(raw) => raw,
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => return None,
        Err(_) => return invalid_managed_policy("file_unreadable"),
    };
    let Ok(mut child) = crate::background_command::background_command("/usr/bin/plutil")
        .args(["-convert", "json", "-o", "-", "--", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return invalid_managed_policy("managed_preferences_unreadable");
    };
    let written = child.stdin.take().expect("piped plutil stdin").write_all(&raw);
    let Ok(converted) = child.wait_with_output() else {
        return invalid_managed_policy("managed_preferences_unreadable");
    };
    if written.is_err() || !converted.status.success() {
        return invalid_managed_policy("managed_preferences_unreadable");
    }
    let Ok(mut preferences) =
        serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&converted.stdout)
    else {
        return invalid_managed_policy("managed_preferences_invalid");
    };
    match preferences.remove("OrganizationPolicy") {
        None => None,
        Some(serde_json::Value::String(raw)) => Some(ManagedPolicyObservation::Present { raw }),
        Some(_) => invalid_managed_policy("managed_payload_type_invalid"),
    }
}

#[cfg(target_os = "macos")]
fn invalid_managed_policy(code: &'static str) -> Option<ManagedPolicyObservation> {
    Some(ManagedPolicyObservation::Invalid { error: OrganizationPolicyReadError { path: "$".to_string(), code } })
}

pub(super) fn read_machine_managed_policy() -> Option<ManagedPolicyObservation> {
    #[cfg(target_os = "macos")]
    {
        // All channels read the stable application domain used by the CLI template.
        read_managed_policy_at(Path::new("/Library/Managed Preferences/dev.happier.app.plist"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

fn read_policy_file(path: &Path) -> Option<PolicyFileObservation> {
    match std::fs::read(path) {
        Ok(raw) => Some(PolicyFileObservation::Present {
            raw,
            path: path.to_string_lossy().into_owned(),
        }),
        Err(cause) if cause.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => Some(PolicyFileObservation::Unreadable {
            path: path.to_string_lossy().into_owned(),
        }),
    }
}

pub(super) fn read_machine_policy() -> Option<PolicyFileObservation> {
    match machine_policy_path() {
        Some(path) => read_policy_file(&path),
        None => Some(PolicyFileObservation::PathUnavailable),
    }
}

#[cfg(target_os = "macos")]
fn machine_policy_path() -> Option<PathBuf> {
    Some(PathBuf::from(
        "/Library/Application Support/Happier/policy.json",
    ))
}

#[cfg(target_os = "linux")]
fn machine_policy_path() -> Option<PathBuf> {
    Some(PathBuf::from("/etc/happier/policy.json"))
}

#[cfg(target_os = "windows")]
fn machine_policy_path() -> Option<PathBuf> {
    use std::os::windows::ffi::OsStringExt;

    // Shell KnownFolder lookup, without verifying directory existence. These Win32
    // ABI declarations also keep the source-only native tests independent of Tauri.
    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }
    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHGetKnownFolderPath(
            folder: *const Guid,
            flags: u32,
            token: *mut std::ffi::c_void,
            path: *mut *mut u16,
        ) -> i32;
    }
    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoTaskMemFree(pointer: *const std::ffi::c_void);
    }
    const PROGRAM_FILES: Guid = Guid {
        data1: 0x905e63b6,
        data2: 0xc1bf,
        data3: 0x494e,
        data4: [0xb2, 0x9c, 0x65, 0xb7, 0x32, 0xd3, 0xd2, 0x1a],
    };
    const DONT_VERIFY: u32 = 0x4000;
    let mut pointer = std::ptr::null_mut();
    // The Shell allocates a nul-terminated UTF-16 string; its allocation is released
    // with CoTaskMemFree on both success and failure, as required by the native API.
    let result = unsafe {
        SHGetKnownFolderPath(
            &PROGRAM_FILES,
            DONT_VERIFY,
            std::ptr::null_mut(),
            &mut pointer,
        )
    };
    if result < 0 || pointer.is_null() {
        unsafe { CoTaskMemFree(pointer.cast()) };
        return None;
    }
    let path = unsafe {
        let mut length = 0;
        while *pointer.add(length) != 0 {
            length += 1;
        }
        let path = std::ffi::OsString::from_wide(std::slice::from_raw_parts(pointer, length));
        CoTaskMemFree(pointer.cast());
        path
    };
    Some(PathBuf::from(path).join("Happier").join("policy.json"))
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn machine_policy_path() -> Option<PathBuf> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn reads_shared_managed_preference_fixture_as_raw_json() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("managed.plist");
        let fixture = include_str!("../../../../packages/protocol/src/organizationPolicy/fixtures/macos-managed-policy.plist");
        std::fs::write(&path, fixture).unwrap();
        let Some(ManagedPolicyObservation::Present { raw }) = read_managed_policy_at(&path)
            else { panic!("expected managed policy bytes"); };
        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed["organization"], "Managed & Tested");
        assert_eq!(parsed["limits"]["permissionCeiling"], "read-only");
        let changed = std::process::Command::new("/usr/bin/plutil")
            .args(["-replace", "OrganizationPolicy", "-integer", "1", "--"])
            .arg(&path).status().unwrap();
        assert!(changed.success());
        assert_eq!(read_managed_policy_at(&path), invalid_managed_policy("managed_payload_type_invalid"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn reports_managed_plist_read_failure_before_conversion() {
        let directory = tempfile::tempdir().unwrap();
        assert_eq!(read_managed_policy_at(directory.path()), invalid_managed_policy("file_unreadable"));
    }

    #[test]
    fn absent_file_is_unmanaged() {
        let directory = tempfile::tempdir().unwrap();
        assert_eq!(
            read_policy_file(&directory.path().join("policy.json")),
            None
        );
    }

    #[test]
    fn returns_raw_bytes_without_parsing_or_normalizing_them() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("policy.json");
        let raw = "  {\"futureOrInvalidSchema\":true}\n";
        std::fs::write(&path, raw).unwrap();
        assert_eq!(read_policy_file(&path), Some(PolicyFileObservation::Present {
            raw: raw.as_bytes().to_vec(), path: path.to_string_lossy().into_owned(),
        }));
    }

    #[test]
    fn leaves_malformed_bytes_for_the_renderer_decoder() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("policy.json");
        std::fs::write(&path, [0xff]).unwrap();
        assert_eq!(
            read_policy_file(&path),
            Some(PolicyFileObservation::Present {
                raw: vec![0xff],
                path: path.to_string_lossy().into_owned(),
            })
        );
    }

    #[test]
    fn unreadable_file_is_an_error_instead_of_unmanaged() {
        let directory = tempfile::tempdir().unwrap();
        // Opening a directory as policy content fails on all supported desktop OSs.
        let path = directory.path();
        assert_eq!(
            read_policy_file(path),
            Some(PolicyFileObservation::Unreadable {
                path: path.to_string_lossy().into_owned(),
            })
        );
    }
}
