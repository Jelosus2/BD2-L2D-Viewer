import type { CutscenePreviewEntry } from "./loadCutscenePreviewIndex";
import type { FatedGuestOption } from "./loadFatedGuestOptions";

import { readAsset } from "./readAsset";

export const characterVersions = [
    { id: "original", label: "Original" },
    { id: "onestore", label: "One Store" },
    { id: "r18", label: "R18" }
] as const;

export type CharacterVersion = typeof characterVersions[number]["id"];
export type ImportRequirements = Record<string, { animations: string[]; skins: string[]; bones: string[] }>;

export interface CharacterVersions {
    standing: Record<CharacterVersion, {
        catalogUrl: string;
        animations: Record<string, string>;
        requirements?: ImportRequirements;
    }>;
    ultimate: Record<CharacterVersion, Array<CutscenePreviewEntry & { requirements?: ImportRequirements }>>;
    dating: Record<CharacterVersion, Array<FatedGuestOption & { requirements?: ImportRequirements }>>;
}

export function isCharacterVersion(value: unknown): value is CharacterVersion {
    return characterVersions.some(version => version.id === value);
}

export async function loadCharacterVersions(
    sources: Record<string, string>,
    owners: string[],
    signal: AbortSignal
): Promise<{ revision: string; items: Map<string, CharacterVersions> }> {
    function check(condition: unknown): asserts condition {
        if (!condition)
            throw new Error("Character versions are missing or outdated. Republish the character library.");
    }

    function object(value: unknown): Record<string, unknown> {
        check(value !== null && typeof value === "object" && !Array.isArray(value));
        return value as Record<string, unknown>;
    }

    function text(value: unknown): string {
        check(typeof value === "string" && value.trim().length > 0);
        return value;
    }

    function catalog(value: unknown): string {
        const path = text(value);
        check(/^data\/[A-Za-z0-9_./-]+\.json$/.test(path) && !path.split("/").includes(".."));

        return path;
    }

    function requirements(value: unknown): ImportRequirements | undefined {
        if (value === undefined)
            return undefined;

        return Object.fromEntries(Object.entries(object(value)).map(([sha, raw]) => {
            check(/^[a-f0-9]{64}$/.test(sha));

            const row = object(raw);
            const names = (key: string) => {
                check(Array.isArray(row[key]));
                return row[key].map(text);
            };

            return [sha, {
                animations: names("animations"),
                skins: names("skins"),
                bones: names("bones")
            }];
        }));
    }

    const cache = new Map<string, unknown>();

    function intern<T>(value: T): T {
        const key = JSON.stringify(value);
        if (!cache.has(key))
            cache.set(key, value);

        return cache.get(key) as T;
    }

    const value = object(JSON.parse(new TextDecoder().decode(await readAsset(
        { url: "data/character-version-options.json" },
        signal,
        "no-store"
    ))));

    check(value.schemaVersion === 1 && value.kind === "character-version-options" && /^[a-f0-9]{16}$/.test(text(value.revision)));

    const bindings = object(value.sources);
    check(Object.entries(sources).every(([name, revision]) => bindings[name] === revision) && Array.isArray(value.items));

    const items = new Map<string, CharacterVersions>();

    for (const raw of value.items)
    {
        const row = object(raw);
        const id = text(row.id);

        check(owners.includes(id) && !items.has(id));

        const standing = object(row.standing);

        function options(value: unknown, dating: boolean) {
            check(Array.isArray(value));

            const ids = new Set<string>();

            return intern(value.map(raw => {
                const option = object(raw);
                const id = text(option.id);

                check(!ids.has(id) && (option.variant === "loop" || option.variant === "cutscene"));
                ids.add(id);

                const result = {
                    id,
                    label: text(option.label),
                    catalogUrl: catalog(option.catalogUrl),
                    variant: option.variant as "loop" | "cutscene",
                    requirements: requirements(option.requirements)
                };

                if (!dating)
                    return intern(result);

                check(option.animation === null || typeof option.animation === "string");
                return intern({ ...result, animation: option.animation });
            }));
        }

        const entry = { standing: {}, ultimate: {}, dating: {} } as CharacterVersions;

        for (const version of characterVersions)
        {
            const selection = object(standing[version.id]);

            entry.standing[version.id] = intern({
                catalogUrl: catalog(selection.catalogUrl),
                animations: Object.fromEntries(
                    Object.entries(object(selection.animations))
                        .map(([name, animation]) => [text(name), text(animation)])
                ),
                requirements: requirements(selection.requirements)
            });

            entry.ultimate[version.id] = options(object(row.ultimate)[version.id], false);
            entry.dating[version.id] = options(
                object(row.dating)[version.id],
                true
            ) as CharacterVersions["dating"][CharacterVersion];
        }

        items.set(id, entry);
    }

    check(items.size === owners.length);
    signal.throwIfAborted();

    return { revision: text(value.revision), items };
}
