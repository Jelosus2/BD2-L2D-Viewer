import type { loadStandingPreviewIndex } from "@/data/loadStandingPreviewIndex";

import { readAsset } from "@/data/readAsset";

export async function loadModelReleaseDates(standing: Awaited<ReturnType<typeof loadStandingPreviewIndex>>, signal: AbortSignal): Promise<Map<string, string>> {
    const bytes = await readAsset({ url: "data/model-release-dates.json" }, signal, "no-store");
    const value = JSON.parse(new TextDecoder().decode(bytes));

    if (
        !value || value.schemaVersion !== 1 || value.kind !== "model-release-dates" ||
        typeof value.revision !== "string" || !/^[a-f0-9]{16}$/.test(value.revision) ||
        value.standingRevision !== standing.revision || !Array.isArray(value.items))
    {
        throw new Error("Release dates are missing or outdated.");
    }

    const owners = new Set(standing.items.filter(item => item.kind === "character").map(item => item.id));
    const dates = new Map<string, string>();

    for (const item of value.items)
    {
        if (
            !item || typeof item.id !== "string" || !owners.has(item.id) || dates.has(item.id) ||
            typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date))
        {
            throw new Error("Invalid model release date.");
        }

        const time = Date.parse(`${item.date}T00:00:00Z`);
        if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== item.date)
            throw new Error("Invalid model release date.");

        dates.set(item.id, item.date);
    }

    signal.throwIfAborted();
    return dates;
}
