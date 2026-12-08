import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { useProfileStore } from "../../stores/useProfileStore";
import { CustomSelect } from "../ui/CustomSelect";

/**
 * Compact profile switcher for the unlock screens, so a different profile can
 * be opened without unlocking this one first. Hidden with a single profile.
 * Confirms inline: these screens sit above the global ConfirmModal.
 */
export function ProfilePicker() {
  const { t } = useTranslation();
  const { profiles, activeId, isSwitching, switchTo } = useProfileStore(
    useShallow((s) => ({
      profiles: s.profiles,
      activeId: s.activeId,
      isSwitching: s.isSwitching,
      switchTo: s.switchTo,
    }))
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (profiles.length < 2) return null;
  const pending = profiles.find((p) => p.id === pendingId);

  async function handleConfirm() {
    if (!pending) return;
    setError(null);
    try {
      await switchTo(pending.id);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="mb-4 space-y-2">
      <label className="block text-xs font-medium text-[var(--text-muted)]">{t("settings.profiles.pickerLabel")}</label>
      <CustomSelect
        value={pendingId ?? activeId}
        onChange={(id) => setPendingId(id === activeId ? null : id)}
        disabled={isSwitching}
        options={profiles.map((p) => ({ value: p.id, label: p.name }))}
      />
      {pending && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-container)] p-3 text-xs text-[var(--text-muted)] leading-relaxed space-y-2.5">
          <p>{t("settings.profiles.switchConfirmMessage", { name: pending.name })}</p>
          {error && <p className="text-[var(--danger)]">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isSwitching}
              onClick={() => setPendingId(null)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-3 py-1.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-highest)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {t("settings.profiles.cancel")}
            </button>
            <button
              type="button"
              disabled={isSwitching}
              onClick={handleConfirm}
              className="rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isSwitching ? t("settings.profiles.switching") : t("settings.profiles.switchConfirm")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
