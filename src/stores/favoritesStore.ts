import { defineStore } from "pinia";

const FAVORITES_STORAGE_KEY = "bd2-l2d-viewer-favorites";

function loadFavorites(): string[] {
    try
    {
        const value: unknown = JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) ?? "[]");

        return Array.isArray(value)
            ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))]
            : [];
    }
    catch
    {
        return [];
    }
}

export const useFavoritesStore = defineStore("favorites", {
    state: () => ({
        ids: loadFavorites(),
        sessionIds: [] as string[]
    }),
    getters: {
        allIds: (state) => new Set([...state.ids, ...state.sessionIds])
    },
    actions: {
        toggle(id: string, sessionOnly = false) {
            const key = sessionOnly ? "sessionIds" : "ids";
            const ids = this[key];

            this[key] = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];

            if (sessionOnly)
                return;

            try
            {
                window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(this.ids));
            }
            catch
            {
                // Favorites still work if browser storage is unavailable.
            }
        }
    }
});
