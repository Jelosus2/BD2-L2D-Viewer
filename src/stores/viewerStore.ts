import type { CharacterVersion } from "@/data/loadCharacterVersions";

import { defineStore } from "pinia";

export const useViewerStore = defineStore("viewer", {
    state: () => ({
        selectedId: "",
        characterVersion: "original" as CharacterVersion,
        mode: "character" as "character" | "ultimate" | "dating",
        fatedId: "",
        ultimateId: "",
        animation: "",
        playing: true,
        speed: 1
    }),
    actions: {
        select(id: string) {
            if (this.selectedId === id)
                return;

            this.$patch({
                selectedId: id,
                mode: "character",
                fatedId: "",
                ultimateId: "",
                animation: "",
                playing: true
            });
        }
    }
});
