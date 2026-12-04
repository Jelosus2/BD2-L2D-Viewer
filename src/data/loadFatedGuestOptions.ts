import type { CutscenePreviewEntry } from "./loadCutscenePreviewIndex";
import type { loadStandingPreviewIndex } from "./loadStandingPreviewIndex";

import { readAsset } from "./readAsset";

export interface FatedGuestOption extends CutscenePreviewEntry {
    animation: string | null;
}

export async function loadFatedGuestOptions(
    standing: Awaited<ReturnType<typeof loadStandingPreviewIndex>>,
    signal: AbortSignal
): Promise<{ revision: string; items: Map<string, FatedGuestOption[]> }> {
    const bytes = await readAsset({ url: "data/fated-guest-options.json" }, signal, "no-store");
    const value = JSON.parse(new TextDecoder().decode(bytes));

    if (
        !value || value.schemaVersion !== 1 || value.kind !== "fated-guest-options" ||
        !/^[a-f0-9]{16}$/.test(value.revision) || value.standingRevision !== standing.revision || !Array.isArray(value.items))
    {
        throw new Error("Fated Guest options are stale; republish them.");
    }

    const owners = new Set(standing.items.map((item) => item.id));
    const ids = new Set<string>();
    const result = new Map<string, FatedGuestOption[]>();

    for (const item of value.items)
    {
        if (!item || !owners.has(item.id) || result.has(item.id) || !Array.isArray(item.options) || item.options.length === 0)
            throw new Error("Invalid Fated Guest owner.");

        const options = item.options.map((option: FatedGuestOption, index: number): FatedGuestOption => {
            if (
                !option || typeof option.id !== "string" || !/^FG\d+_(?:complete|[a-f0-9]{16})$/.test(option.id) || ids.has(option.id) ||
                typeof option.label !== "string" || !option.label.trim() ||
                (index === 0 ? option.animation !== null || !option.id.endsWith("_complete") : typeof option.animation !== "string" || !option.animation) ||
                (option.variant !== "cutscene" && option.variant !== "loop") ||
                !new RegExp(`^data/fated-guests/[a-f0-9]{16}/${option.id}\\.json$`).test(option.catalogUrl))
            {
                throw new Error("Invalid Fated Guest animation.");
            }

            ids.add(option.id);

            return {
                id: option.id,
                label: option.label,
                animation: option.animation,
                variant: option.variant,
                catalogUrl: option.catalogUrl
            };
        });

        result.set(item.id, options);
    }

    signal.throwIfAborted();

    return { revision: value.revision, items: result };
}
