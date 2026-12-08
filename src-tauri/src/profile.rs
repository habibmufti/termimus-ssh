//! Profiles: fully isolated sets of local data on one machine.
//!
//! Each profile owns its own SQLite database (hosts, keys, vault, snippets,
//! tunnels, known hosts, AI providers), its own OS keyring entries (saved vault
//! key, sync secrets) and its own sync configuration, so e.g. a work profile
//! and a personal profile can sync to different relays without ever mixing.
//!
//! The running app always uses exactly one profile, chosen at startup from
//! `profiles.json`; switching profiles restarts the app.
//!
//! The built-in `default` profile keeps the pre-profile locations (the
//! `termimus` config dir and the `termimus` keyring service), so existing
//! installs need no migration.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DEFAULT_PROFILE_ID: &str = "default";
const DEFAULT_PROFILE_NAME: &str = "Default";
const REGISTRY_FILE: &str = "profiles.json";
const PROFILES_DIR: &str = "profiles";
const LEGACY_KEYRING_SERVICE: &str = "termimus";
const MAX_NAME_LEN: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Registry {
    /// Profile the app opens on its next start.
    active: String,
    profiles: Vec<Profile>,
}

impl Registry {
    /// Registry of a fresh install: just the default profile.
    fn fallback() -> Self {
        Self {
            active: DEFAULT_PROFILE_ID.to_string(),
            profiles: vec![Self::default_profile()],
        }
    }

    fn default_profile() -> Profile {
        Profile {
            id: DEFAULT_PROFILE_ID.to_string(),
            name: DEFAULT_PROFILE_NAME.to_string(),
        }
    }
}

/// The profile this process is running with. Fixed for the process lifetime.
#[derive(Debug, Clone)]
pub struct ActiveProfile {
    pub id: String,
    pub name: String,
    pub data_dir: PathBuf,
    pub keyring_service: String,
}

impl ActiveProfile {
    pub fn database_path(&self) -> PathBuf {
        self.data_dir.join("termimus.db")
    }
}

/// Reads and writes the profile registry (`<config>/termimus/profiles.json`).
pub struct ProfileStore {
    root: PathBuf,
    /// Serializes read-modify-write cycles on the registry file.
    lock: Mutex<()>,
}

impl ProfileStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root, lock: Mutex::new(()) }
    }

    /// Store rooted at the platform config dir (`~/Library/Application Support/termimus`
    /// on macOS, `~/.config/termimus` on Linux, `%APPDATA%\termimus` on Windows).
    pub fn system() -> Self {
        let root = dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("termimus");
        Self::new(root)
    }

    /// Profiles in the registry; only the default one if it is unreadable.
    pub fn list(&self) -> Vec<Profile> {
        let _guard = self.lock.lock();
        self.load().unwrap_or_else(|_| Registry::fallback()).profiles
    }

    /// Resolve the profile to run with. Falls back to the default profile when
    /// the registry is missing, unreadable, or names an unknown profile.
    pub fn resolve_active(&self) -> ActiveProfile {
        let _guard = self.lock.lock();
        let registry = self.load().unwrap_or_else(|_| Registry::fallback());
        let profile = registry
            .profiles
            .iter()
            .find(|p| p.id == registry.active)
            .or_else(|| registry.profiles.iter().find(|p| p.id == DEFAULT_PROFILE_ID))
            .cloned()
            .expect("registry always contains the default profile");
        ActiveProfile {
            data_dir: self.data_dir(&profile.id),
            keyring_service: keyring_service(&profile.id),
            id: profile.id,
            name: profile.name,
        }
    }

    pub fn create(&self, name: &str) -> Result<Profile, String> {
        let _guard = self.lock.lock();
        let mut registry = self.load()?;
        let name = validate_name(&registry, name, None)?;
        let profile = Profile {
            id: uuid::Uuid::new_v4().simple().to_string(),
            name,
        };
        registry.profiles.push(profile.clone());
        self.save(&registry)?;
        Ok(profile)
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<(), String> {
        let _guard = self.lock.lock();
        let mut registry = self.load()?;
        let name = validate_name(&registry, name, Some(id))?;
        let profile = registry
            .profiles
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| "Profile not found.".to_string())?;
        profile.name = name;
        self.save(&registry)
    }

    /// Mark `id` as the profile to open on the next start.
    pub fn set_active(&self, id: &str) -> Result<(), String> {
        let _guard = self.lock.lock();
        let mut registry = self.load()?;
        if !registry.profiles.iter().any(|p| p.id == id) {
            return Err("Profile not found.".to_string());
        }
        registry.active = id.to_string();
        self.save(&registry)
    }

    /// Remove a profile: first `clear_secrets` (its OS keyring entries), then
    /// its data directory, then its registry entry. Each step aborts the rest
    /// on failure, so a failed delete leaves the profile listed and can simply
    /// be retried; nothing is orphaned. The default profile and the profile
    /// this process is running with cannot be deleted.
    pub fn delete(
        &self,
        id: &str,
        running_id: &str,
        clear_secrets: impl FnOnce(&Profile) -> Result<(), String>,
    ) -> Result<(), String> {
        if id == DEFAULT_PROFILE_ID {
            return Err("The default profile cannot be deleted.".to_string());
        }
        if id == running_id {
            return Err("Switch to another profile before deleting this one.".to_string());
        }
        let _guard = self.lock.lock();
        let mut registry = self.load()?;
        let index = registry
            .profiles
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| "Profile not found.".to_string())?;

        clear_secrets(&registry.profiles[index])?;

        // `id` came from the registry, which only holds validated ids, so the
        // path always stays inside `<root>/profiles/`.
        let dir = self.data_dir(id);
        match std::fs::remove_dir_all(&dir) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                return Err(format!("Could not delete the profile data at {}: {e}", dir.display()))
            }
        }

        registry.profiles.remove(index);
        if registry.active == id {
            registry.active = running_id.to_string();
        }
        self.save(&registry)
    }

    fn data_dir(&self, id: &str) -> PathBuf {
        if id == DEFAULT_PROFILE_ID {
            self.root.clone()
        } else {
            self.root.join(PROFILES_DIR).join(id)
        }
    }

    fn registry_path(&self) -> PathBuf {
        self.root.join(REGISTRY_FILE)
    }

    /// Read the registry. A missing file means a fresh install (default
    /// profile only); an unreadable one is an error, so that mutations never
    /// overwrite it and silently drop every other profile.
    fn load(&self) -> Result<Registry, String> {
        let path = self.registry_path();
        let mut registry = match std::fs::read_to_string(&path) {
            Ok(raw) => serde_json::from_str::<Registry>(&raw).map_err(|e| {
                format!("The profile list at {} is unreadable ({e}). Fix or remove it.", path.display())
            })?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Registry::fallback(),
            Err(e) => return Err(format!("Could not read the profile list at {}: {e}", path.display())),
        };
        // Ids name directories: drop anything a hand-edited file could use to
        // escape the profiles dir.
        registry
            .profiles
            .retain(|p| p.id == DEFAULT_PROFILE_ID || is_valid_generated_id(&p.id));
        if !registry.profiles.iter().any(|p| p.id == DEFAULT_PROFILE_ID) {
            registry.profiles.insert(0, Registry::default_profile());
        }
        Ok(registry)
    }

    fn save(&self, registry: &Registry) -> Result<(), String> {
        write_atomic(&self.registry_path(), registry)
            .map_err(|e| format!("Could not save profiles: {e}"))
    }
}

/// OS keyring service name for a profile. The default profile keeps the
/// pre-profile service so its saved vault key and sync secrets keep working.
pub fn keyring_service(id: &str) -> String {
    if id == DEFAULT_PROFILE_ID {
        LEGACY_KEYRING_SERVICE.to_string()
    } else {
        format!("{LEGACY_KEYRING_SERVICE}-profile-{id}")
    }
}

fn is_valid_generated_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn validate_name(registry: &Registry, name: &str, renaming: Option<&str>) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Profile name cannot be empty.".to_string());
    }
    if name.chars().count() > MAX_NAME_LEN {
        return Err(format!("Profile name must be at most {MAX_NAME_LEN} characters."));
    }
    let taken = registry
        .profiles
        .iter()
        .any(|p| Some(p.id.as_str()) != renaming && p.name.to_lowercase() == name.to_lowercase());
    if taken {
        return Err(format!("A profile named \"{name}\" already exists."));
    }
    Ok(name.to_string())
}

fn write_atomic(path: &Path, registry: &Registry) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(registry)?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempRoot(PathBuf);

    impl TempRoot {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("termimus-profile-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn store(&self) -> ProfileStore {
            ProfileStore::new(self.0.clone())
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn fresh_install_runs_default_profile_at_legacy_locations() {
        let root = TempRoot::new();
        let active = root.store().resolve_active();
        assert_eq!(active.id, DEFAULT_PROFILE_ID);
        assert_eq!(active.database_path(), root.0.join("termimus.db"));
        assert_eq!(active.keyring_service, "termimus");
    }

    #[test]
    fn new_profile_gets_isolated_data_dir_and_keyring_service() {
        let root = TempRoot::new();
        let store = root.store();
        let work = store.create("  Work ").unwrap();
        assert_eq!(work.name, "Work");

        store.set_active(&work.id).unwrap();
        let active = root.store().resolve_active();
        assert_eq!(active.id, work.id);
        assert_eq!(active.data_dir, root.0.join("profiles").join(&work.id));
        assert_ne!(active.keyring_service, keyring_service(DEFAULT_PROFILE_ID));
    }

    #[test]
    fn names_must_be_non_empty_and_unique_case_insensitively() {
        let root = TempRoot::new();
        let store = root.store();
        assert!(store.create("   ").is_err());
        let work = store.create("Work").unwrap();
        assert!(store.create("work").is_err());
        assert!(store.create("default").is_err());
        // Renaming a profile to its own name (different case) is allowed.
        store.rename(&work.id, "WORK").unwrap();
        assert!(store.rename(&work.id, "Default").is_err());
    }

    #[test]
    fn delete_refuses_default_and_running_profile_and_removes_data() {
        let root = TempRoot::new();
        let store = root.store();
        let work = store.create("Work").unwrap();
        let work_dir = root.0.join("profiles").join(&work.id);
        std::fs::create_dir_all(&work_dir).unwrap();
        std::fs::write(work_dir.join("termimus.db"), b"x").unwrap();

        assert!(store.delete(DEFAULT_PROFILE_ID, &work.id, |_| Ok(())).is_err());
        assert!(store.delete(&work.id, &work.id, |_| Ok(())).is_err());

        // Deleting the profile queued for next start falls back to the running one.
        store.set_active(&work.id).unwrap();
        let mut cleared = None;
        store
            .delete(&work.id, DEFAULT_PROFILE_ID, |p| {
                cleared = Some(p.id.clone());
                Ok(())
            })
            .unwrap();
        assert_eq!(cleared, Some(work.id));
        assert!(!work_dir.exists());
        assert_eq!(store.list().len(), 1);
        assert_eq!(store.resolve_active().id, DEFAULT_PROFILE_ID);
    }

    #[test]
    fn failed_secret_cleanup_leaves_profile_intact_for_retry() {
        let root = TempRoot::new();
        let store = root.store();
        let work = store.create("Work").unwrap();
        let work_dir = root.0.join("profiles").join(&work.id);
        std::fs::create_dir_all(&work_dir).unwrap();

        let err = store.delete(&work.id, DEFAULT_PROFILE_ID, |_| Err("keyring locked".into()));
        assert_eq!(err, Err("keyring locked".to_string()));
        assert!(work_dir.exists());
        assert!(store.list().iter().any(|p| p.id == work.id));

        store.delete(&work.id, DEFAULT_PROFILE_ID, |_| Ok(())).unwrap();
        assert!(!work_dir.exists());
    }

    #[test]
    fn corrupt_registry_runs_default_but_is_never_overwritten() {
        let root = TempRoot::new();
        let path = root.0.join(REGISTRY_FILE);
        std::fs::write(&path, b"{not json").unwrap();
        let store = root.store();
        assert_eq!(store.resolve_active().id, DEFAULT_PROFILE_ID);
        assert_eq!(store.list().len(), 1);

        // Mutations refuse instead of replacing the file with a default-only list.
        assert!(store.create("Work").is_err());
        assert!(store.set_active(DEFAULT_PROFILE_ID).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"{not json");
    }

    #[test]
    fn tampered_profile_ids_are_dropped() {
        let root = TempRoot::new();
        let tampered = r#"{"active":"../../etc","profiles":[{"id":"../../etc","name":"Evil"}]}"#;
        std::fs::write(root.0.join(REGISTRY_FILE), tampered).unwrap();
        let store = root.store();
        assert_eq!(store.resolve_active().id, DEFAULT_PROFILE_ID);
        assert_eq!(store.list(), vec![Registry::default_profile()]);
    }
}
