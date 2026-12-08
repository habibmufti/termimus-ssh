import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { id } from "./locales/id";
import { zh } from "./locales/zh";
import { profileStorageKey } from "../lib/profile";

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", nativeName: "English" },
  { code: "id", label: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "zh", label: "Chinese (Simplified)", nativeName: "简体中文" },
] as const;

export type SupportedLanguage = "en" | "id" | "zh";

export const resources = {
  en: { translation: en },
  id: { translation: id },
  zh: { translation: zh },
} as const;

// Read persisted language from localStorage if available. Runs before the
// settings store seeds a new profile, so fall back to the default profile's.
function getInitialLanguage(): SupportedLanguage {
  try {
    const raw =
      localStorage.getItem(profileStorageKey("termimus_settings")) ??
      localStorage.getItem("termimus_settings");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.state?.language === "en" ||
        parsed?.state?.language === "id" ||
        parsed?.state?.language === "zh"
      ) {
        return parsed.state.language;
      }
    }
  } catch {
    // fallback
  }
  return "en";
}

void i18n.use(initReactI18next).init({
  resources,
  lng: getInitialLanguage(),
  fallbackLng: "en",
  interpolation: {
    escapeValue: false, // React already escapes values safely
  },
});

export default i18n;
