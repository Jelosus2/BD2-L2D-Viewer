import { readAsset } from "./readAsset";

export interface Supporters {
    updatedAt: string;
    patreon: Array<{ name: string; tier: string }>;
    kofi: string[];
}

export async function loadSupporters(signal: AbortSignal): Promise<Supporters> {
    const bytes = await readAsset({ url: "data/supporters.json" }, signal, "no-store");
    const value = JSON.parse(new TextDecoder().decode(bytes));

    if (!value || value.schemaVersion !== 2 || value.kind !== "supporters" || typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt)))
        throw new Error("Invalid supporter list.");

    const validLabel = (label: unknown): label is string => typeof label === "string" && label.length > 0 &&
        label.length <= 160 && label.trim() === label && !/[\u0000-\u001f\u007f]/.test(label);

    if (!Array.isArray(value.kofi) || value.kofi.length > 10000 || new Set(value.kofi).size !== value.kofi.length || value.kofi.some((name: unknown) => !validLabel(name)))
        throw new Error("Invalid Ko-fi supporter names.");

    if (
        !Array.isArray(value.patreon) || value.patreon.length > 10000 ||
        value.patreon.some((member: { name?: unknown; tier?: unknown } | null) => !member || !validLabel(member.name) || !validLabel(member.tier)) ||
        new Set(value.patreon.map((member: { name: string }) => member.name)).size !== value.patreon.length
    )
    {
        throw new Error("Invalid Patreon supporters.");
    }

    signal.throwIfAborted();
    return { updatedAt: value.updatedAt, patreon: value.patreon, kofi: value.kofi };
}
