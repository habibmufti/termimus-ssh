import { create } from "zustand";
import { persist } from "zustand/middleware";
import i18n, { SupportedLanguage } from "../i18n";
import { profileStorageKey } from "../lib/profile";

const DEFAULT_PROFILE_SETTINGS_KEY = "termimus_settings";
// Settings belong to a profile: a work profile must not inherit OS-keyring
// auto-unlock, biometrics or a laxer auto-lock policy enabled in another one.
const SETTINGS_KEY = profileStorageKey(DEFAULT_PROFILE_SETTINGS_KEY);

/**
 * A profile opened for the first time starts with the default profile's
 * display preferences, while every security setting keeps its default.
 */
function seedNewProfileSettings() {
  if (SETTINGS_KEY === DEFAULT_PROFILE_SETTINGS_KEY) return;
  try {
    if (localStorage.getItem(SETTINGS_KEY) !== null) return;
    const base = JSON.parse(localStorage.getItem(DEFAULT_PROFILE_SETTINGS_KEY) ?? "null")?.state;
    if (!base) return;
    const { language, selectToCopyPaste, useOscTitleAsTabName } = base;
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ state: { language, selectToCopyPaste, useOscTitleAsTabName }, version: 0 })
    );
  } catch {
    // Unreadable default settings: the new profile just starts from defaults.
  }
}
seedNewProfileSettings();

export type AutoLockPolicy =
  | "never"
  | "on_close"
  | "15min"
  | "1hour"
  | "on_focus_loss";

export const AUTO_LOCK_LABELS: Record<AutoLockPolicy, string> = {
  never: "Never (manual lock only)",
  on_close: "When app closes",
  "15min": "After 15 minutes idle",
  "1hour": "After 1 hour idle",
  on_focus_loss: "When app loses focus",
};

interface SettingsState {
  useOsKeyring: boolean;
  useBiometrics: boolean;
  autoLockPolicy: AutoLockPolicy;
  language: SupportedLanguage;
  selectToCopyPaste: boolean;
  useOscTitleAsTabName: boolean;
  setUseOsKeyring: (v: boolean) => void;
  setUseBiometrics: (v: boolean) => void;
  setAutoLockPolicy: (v: AutoLockPolicy) => void;
  setLanguage: (lang: SupportedLanguage) => void;
  setSelectToCopyPaste: (v: boolean) => void;
  setUseOscTitleAsTabName: (v: boolean) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      useOsKeyring: false,
      useBiometrics: false,
      autoLockPolicy: "on_close",
      language: "en",
      selectToCopyPaste: false,
      useOscTitleAsTabName: false,
      setUseOsKeyring: (v) => set({ useOsKeyring: v }),
      setUseBiometrics: (v) => set({ useBiometrics: v }),
      setAutoLockPolicy: (v) => set({ autoLockPolicy: v }),
      setSelectToCopyPaste: (v) => set({ selectToCopyPaste: v }),
      setUseOscTitleAsTabName: (v) => set({ useOscTitleAsTabName: v }),
      setLanguage: (lang) => {
        set({ language: lang });
        void i18n.changeLanguage(lang);
      },
    }),
    {
      name: SETTINGS_KEY,
      onRehydrateStorage: () => (state) => {
        if (state?.language) {
          void i18n.changeLanguage(state.language);
        }
      },
    }
  )
);
