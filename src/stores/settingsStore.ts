import type { VoiceLanguage } from "@/types/audio";

import { defineStore } from "pinia";

export type AudioLanguage = VoiceLanguage;

type PersistedSettings = {
    audioLanguage: AudioLanguage;
    autoPlayAndLoop: boolean;
};

const SETTINGS_STORAGE_KEY = "bd2-l2d-viewer-settings";
const DEFAULT_SETTINGS: PersistedSettings = {
    audioLanguage: "JP",
    autoPlayAndLoop: true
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
            autoPlayAndLoop: parsedSettings.autoPlayAndLoop !== false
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

            persistSettings({
                audioLanguage: this.audioLanguage,
                autoPlayAndLoop: this.autoPlayAndLoop
            });
        },
        setAutoPlayAndLoop(value: boolean) {
            this.autoPlayAndLoop = value;

            persistSettings({
                audioLanguage: this.audioLanguage,
                autoPlayAndLoop: this.autoPlayAndLoop
            });
        }
    }
});
