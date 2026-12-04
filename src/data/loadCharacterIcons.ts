import type { loadStandingPreviewIndex } from "./loadStandingPreviewIndex";

import { readAsset } from "./readAsset";

export async function loadCharacterIcons(standing: Awaited<ReturnType<typeof loadStandingPreviewIndex>>, signal: AbortSignal): Promise<Map<string, string>> {
    const bytes = await readAsset({ url: "data/character-icons.json" }, signal, "no-store");
    const value = JSON.parse(new TextDecoder().decode(bytes));

    if (
        !value || value.schemaVersion !== 1 || value.kind !== "character-icons" ||
        typeof value.revision !== "string" || !/^[a-f0-9]{16}$/.test(value.revision) ||
        value.standingRevision !== standing.revision || !Array.isArray(value.items)
    )
    {
        throw new Error("Character icons are missing or outdated.");
    }

    const owners = new Set(standing.items.map(item => item.id));
    const icons = new Map<string, string>();
    const base = new URL(import.meta.env.BASE_URL, document.baseURI);

    for (const item of value.items)
    {
        const file = item?.file;

        if (
            !item || typeof item.id !== "string" || !owners.has(item.id) || icons.has(item.id) ||
            !file || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256) ||
            file.url !== `assets/portraits/${file.sha256}.png` ||
            !Number.isSafeInteger(file.bytes) || file.bytes <= 0 ||
            !Number.isSafeInteger(item.width) || item.width <= 0 || item.width > 1024 ||
            !Number.isSafeInteger(item.height) || item.height <= 0 || item.height > 1024
        )
        {
            throw new Error("Invalid character icon.");
        }

        icons.set(item.id, new URL(file.url, base).href);
    }

    if (standing.items.some(item => item.kind === "character" && !icons.has(item.id)))
        throw new Error("Character icons are incomplete.");

    signal.throwIfAborted();
    return icons;
}
