import type { VoiceLanguage } from "@/types/audio";

import { defineStore } from "pinia";

export type AudioLanguage = VoiceLanguage;

type PersistedSettings = {
    audioLanguage: AudioLanguage;
    autoPlayAndLoop: boolean;
    autoAdvanceFatedGuests: boolean;
    loadBackgrounds: boolean;
    loadAudio: boolean;
    volume: number;
};

const SETTINGS_STORAGE_KEY = "bd2-l2d-viewer-settings";
const DEFAULT_SETTINGS: PersistedSettings = {
    audioLanguage: "JP",
    autoPlayAndLoop: true,
    autoAdvanceFatedGuests: false,
    loadBackgrounds: true,
    loadAudio: true,
    volume: 1
};

function persistSettings(settings: PersistedSettings) {
    if (typeof window === "undefined")
        return;

    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

function loadSettings(): PersistedSettings {
    if (typeof window === "undefined")
        return { ...DEFAULT_SETTINGS };

    try
    {
        const rawSettings = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (!rawSettings)
            return { ...DEFAULT_SETTINGS };

        const parsedSettings = JSON.parse(rawSettings) as Partial<PersistedSettings>;

        return {
            audioLanguage: parsedSettings.audioLanguage === "KR" || parsedSettings.audioLanguage === "JP_R18"
                ? parsedSettings.audioLanguage
                : "JP",
            autoPlayAndLoop: parsedSettings.autoPlayAndLoop !== false,
            autoAdvanceFatedGuests: parsedSettings.autoAdvanceFatedGuests === true,
            loadBackgrounds: parsedSettings.loadBackgrounds !== false,
            loadAudio: parsedSettings.loadAudio !== false,
            volume: typeof parsedSettings.volume === "number" && Number.isFinite(parsedSettings.volume)
                ? Math.min(1, Math.max(0, parsedSettings.volume))
                : 1
        };
    }
    catch
    {
        return { ...DEFAULT_SETTINGS };
    }
}

export const useSettingsStore = defineStore("settingsStore", {
    state: loadSettings,
    actions: {
        setAudioLanguage(language: AudioLanguage) {
            this.audioLanguage = language;

            persistSettings(this.$state);
        },
        setLoadBackgrounds(value: boolean) {
            this.loadBackgrounds = value;

            persistSettings(this.$state);
        },
        setLoadAudio(value: boolean) {
            this.loadAudio = value;

            persistSettings(this.$state);
        },
        setAutoPlayAndLoop(value: boolean) {
            this.autoPlayAndLoop = value;

            persistSettings(this.$state);
        },
        setAutoAdvanceFatedGuests(value: boolean) {
            this.autoAdvanceFatedGuests = value;

            persistSettings(this.$state);
        },
        setVolume(value: number) {
            if (!Number.isFinite(value))
                return;

            this.volume = Math.min(1, Math.max(0, value));
            persistSettings(this.$state);
        }
    }
});
