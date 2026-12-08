import { create } from "zustand";
import { api, Profile } from "../lib/api";
import { activeProfileId, profileStorageKey, PROFILE_STORAGE_KEYS } from "../lib/profile";

interface ProfileState {
  profiles: Profile[];
  activeId: string;
  /** Set while the app restarts into another profile. */
  isSwitching: boolean;

  load: () => Promise<void>;
  create: (name: string) => Promise<Profile>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  switchTo: (id: string) => Promise<void>;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  activeId: activeProfileId,
  isSwitching: false,

  load: async () => {
    const { activeId, profiles } = await api.listProfiles();
    set({ activeId, profiles });
  },

  create: async (name) => {
    const profile = await api.createProfile(name);
    await get().load();
    return profile;
  },

  rename: async (id, name) => {
    await api.renameProfile(id, name);
    await get().load();
  },

  remove: async (id) => {
    try {
      await api.deleteProfile(id);
      for (const key of PROFILE_STORAGE_KEYS) localStorage.removeItem(profileStorageKey(key, id));
    } finally {
      // A failed delete may still have changed the list; show what is real.
      await get().load();
    }
  },

  switchTo: async (id) => {
    set({ isSwitching: true });
    try {
      // The backend schedules a restart into the new profile and returns.
      await api.switchProfile(id);
    } catch (e) {
      set({ isSwitching: false });
      throw e;
    }
  },
}));

/** Name of the profile the app is running with ("" until loaded). */
export function useActiveProfileName(): string {
  return useProfileStore((s) => s.profiles.find((p) => p.id === s.activeId)?.name ?? "");
}
