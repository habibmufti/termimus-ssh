declare global {
  interface Window {
    /** Set by the backend before any app script runs (see `lib.rs`). */
    __TERMIMUS_PROFILE_ID__?: string;
  }
}

export const DEFAULT_PROFILE_ID = "default";

/** Profile this app instance runs with; fixed until the app restarts. */
export const activeProfileId = window.__TERMIMUS_PROFILE_ID__ ?? DEFAULT_PROFILE_ID;

/** localStorage entries a profile owns; deleted together with the profile. */
export const PROFILE_STORAGE_KEYS = ["termimus_settings", "termimus_sync_config"] as const;

/**
 * localStorage key for data that belongs to one profile (e.g. its sync server).
 * The default profile keeps the original unscoped key so existing installs
 * keep their settings.
 */
export function profileStorageKey(key: string, profileId: string = activeProfileId): string {
  return profileId === DEFAULT_PROFILE_ID ? key : `${key}:${profileId}`;
}
