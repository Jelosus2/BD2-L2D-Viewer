import type { loadStandingPreviewIndex } from "@/data/loadStandingPreviewIndex";

import { readAsset } from "@/data/readAsset";

export type ContentBadge = "new" | "updated";

export async function loadContentRelease(standing: Awaited<ReturnType<typeof loadStandingPreviewIndex>>, signal: AbortSignal): Promise<{ sources: Record<string, string>; badges: Map<string, ContentBadge> }> {
    const bytes = await readAsset({ url: "data/content-release.json" }, signal, "no-store");
    const value = JSON.parse(new TextDecoder().decode(bytes));
    const names = ["standing-previews", "cutscene-previews", "ultimate-options", "fated-guest-options"];

    if (
        !value || value.schemaVersion !== 1 || value.kind !== "content-release" || value.fingerprintVersion !== 1 ||
        typeof value.revision !== "string" || !/^[a-f0-9]{16}$/.test(value.revision) ||
        typeof value.releaseId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value.releaseId) ||
        !value.sources || typeof value.sources !== "object" || Array.isArray(value.sources) ||
        !names.every(name => typeof value.sources[name] === "string" && /^[a-f0-9]{16}$/.test(value.sources[name])) ||
        value.sources["standing-previews"] !== standing.revision || !Array.isArray(value.items))
    {
        throw new Error("Invalid or outdated content release.");
    }

    const owners = new Set(standing.items.map(entry => entry.id));
    const badges = new Map<string, ContentBadge>();

    for (const item of value.items)
    {
        if (
            !item || typeof item.id !== "string" || !owners.has(item.id) || badges.has(item.id) ||
            item.status !== "new" && item.status !== "updated")
        {
            throw new Error("Invalid content badge.");
        }

        badges.set(item.id, item.status);
    }

    signal.throwIfAborted();
    return { sources: value.sources, badges };
}
