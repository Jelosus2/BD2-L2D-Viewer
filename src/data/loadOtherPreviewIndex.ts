import type { StandingPreviewEntry } from "./loadStandingPreviewIndex";

import { readAsset } from "./readAsset";

export async function loadOtherPreviewIndex(signal: AbortSignal): Promise<StandingPreviewEntry[]> {
    const data = JSON.parse(new TextDecoder().decode(
        await readAsset({ url: "data/other-previews.json" }, signal, "no-store")
    ));

    if (
        !data || data.schemaVersion !== 1 || data.kind !== "other-preview-index" ||
        typeof data.revision !== "string" || !/^[a-f0-9]{16}$/.test(data.revision) ||
        !Array.isArray(data.items) || data.items.length === 0
    )
    {
        throw new Error("Invalid Other animation catalog.");
    }

    const seen = new Set<string>();

    return data.items.map((item: unknown): StandingPreviewEntry => {
        if (!item || typeof item !== "object")
            throw new Error("Invalid Other animation entry.");

        const entry = item as Record<string, unknown>;

        if (
            typeof entry.id !== "string" || !/^other-[a-z0-9_-]+$/.test(entry.id) || seen.has(entry.id) ||
            typeof entry.label !== "string" || !entry.label.trim() || entry.label !== entry.label.trim() ||
            typeof entry.group !== "string" || !entry.group.trim() ||
            (entry.kind !== "other" && entry.kind !== "npc") || entry.voices !== null ||
            typeof entry.revision !== "string" || !/^[a-f0-9]{16}$/.test(entry.revision) ||
            entry.catalogUrl !== `data/other/${entry.revision}/${entry.id}.json`
        )
        {
            throw new Error("Invalid Other animation entry.");
        }

        seen.add(entry.id);

        return {
            id: entry.id,
            label: entry.label,
            group: entry.group,
            kind: entry.kind,
            voices: null,
            catalogUrl: entry.catalogUrl as string
        };
    });
}
