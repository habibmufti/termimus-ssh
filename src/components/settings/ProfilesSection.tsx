import { useState } from "react";
import { Users, Plus, Pencil, Trash2, ArrowLeftRight, Check, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { useProfileStore } from "../../stores/useProfileStore";
import { useConfirmStore } from "../../stores/useConfirmStore";
import { DEFAULT_PROFILE_ID } from "../../lib/profile";
import type { Profile } from "../../lib/api";

/** Settings → General: create, rename, delete and switch profiles. */
export function ProfilesSection() {
  const { t } = useTranslation();
  const { profiles, activeId, isSwitching, create, rename, remove, switchTo } = useProfileStore(
    useShallow((s) => ({
      profiles: s.profiles,
      activeId: s.activeId,
      isSwitching: s.isSwitching,
      create: s.create,
      rename: s.rename,
      remove: s.remove,
      switchTo: s.switchTo,
    }))
  );

  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => create(newName))) setNewName("");
  }

  async function handleRename(e: React.FormEvent, id: string) {
    e.preventDefault();
    if (await run(() => rename(id, editName))) setEditingId(null);
  }

  function confirmSwitch(profile: Profile) {
    useConfirmStore.getState().confirm({
      title: t("settings.profiles.switchConfirmTitle"),
      message: t("settings.profiles.switchConfirmMessage", { name: profile.name }),
      confirmLabel: t("settings.profiles.switchConfirm"),
      onConfirm: async () => {
        await run(() => switchTo(profile.id));
      },
    });
  }

  function confirmDelete(profile: Profile) {
    useConfirmStore.getState().confirm({
      title: t("settings.profiles.deleteConfirmTitle"),
      message: t("settings.profiles.deleteConfirmMessage", { name: profile.name }),
      confirmLabel: t("settings.profiles.deleteConfirm"),
      isDanger: true,
      onConfirm: async () => {
        await run(() => remove(profile.id));
      },
    });
  }

  const inputClass =
    "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/50 focus:border-[var(--primary)] focus:outline-none";
  const iconButtonClass =
    "rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-high)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors cursor-pointer";

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-low)] p-5 shadow-sm space-y-4">
      <div className="flex items-start gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]">
          <Users size={22} />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t("settings.profiles.title")}</h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">{t("settings.profiles.desc")}</p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 p-3 text-xs text-[var(--danger)] leading-relaxed">
          {error}
        </div>
      )}

      <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-container)]">
        {profiles.map((profile) => {
          const isActive = profile.id === activeId;
          const isEditing = editingId === profile.id;
          return (
            <li key={profile.id} className="flex items-center gap-3 px-3 py-2">
              {isEditing ? (
                <form onSubmit={(e) => handleRename(e, profile.id)} className="flex flex-1 items-center gap-1.5">
                  <input
                    autoFocus
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setEditingId(null)}
                    className={inputClass}
                  />
                  <button type="submit" disabled={!editName.trim()} title={t("settings.profiles.save")} className={iconButtonClass}>
                    <Check size={14} />
                  </button>
                  <button type="button" onClick={() => setEditingId(null)} title={t("settings.profiles.cancel")} className={iconButtonClass}>
                    <X size={14} />
                  </button>
                </form>
              ) : (
                <>
                  <span className="flex-1 truncate text-sm text-[var(--text-primary)]">{profile.name}</span>
                  {isActive ? (
                    <span className="rounded bg-[var(--primary)]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--primary)] border border-[var(--primary)]/30">
                      {t("settings.profiles.active")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isSwitching}
                      onClick={() => confirmSwitch(profile)}
                      className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-high)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-highest)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <ArrowLeftRight size={12} />
                      {isSwitching ? t("settings.profiles.switching") : t("settings.profiles.switch")}
                    </button>
                  )}
                  <button
                    type="button"
                    title={t("settings.profiles.rename")}
                    onClick={() => {
                      setEditingId(profile.id);
                      setEditName(profile.name);
                      setError(null);
                    }}
                    className={iconButtonClass}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    title={t("settings.profiles.delete")}
                    disabled={isActive || profile.id === DEFAULT_PROFILE_ID}
                    onClick={() => confirmDelete(profile)}
                    className={`${iconButtonClass} hover:!text-[var(--danger)]`}
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleCreate} className="flex items-center gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t("settings.profiles.newPlaceholder")}
          maxLength={64}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={!newName.trim()}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-primary)] hover:bg-[var(--primary)]/90 disabled:opacity-50 transition-colors cursor-pointer"
        >
          <Plus size={13} />
          {t("settings.profiles.add")}
        </button>
      </form>
    </div>
  );
}
