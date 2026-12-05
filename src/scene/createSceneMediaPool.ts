import type { ImageMedia, SpineMedia } from "@/types/media";
import type { LoadedMedia, SceneMedia } from "@/spine/loadSceneMedia";
import type { BaseTexture } from "pixi.js";

import { loadSceneMedia } from "@/spine/loadSceneMedia";
import { sceneMediaKey } from "./sceneMediaKey";

interface Entry {
    key: string;
    promise: Promise<SceneMedia>;
    controller: AbortController;
    resources?: SceneMedia;
    references: number;
    touched: number;
    bytes: number;
}

export function createSceneMediaPool() {
    const entries = new Map<string, Entry>();
    let disposed = false;
    let clock = 0;

    function prune() {
        if (disposed)
            return;

        let bytes = [...entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
        const unused = [...entries].filter(([, entry]) => entry.resources && entry.references === 0).sort((a, b) => a[1].touched - b[1].touched);

        for (const [key, entry] of unused)
        {
            if (bytes <= 256 * 1024 * 1024 && entries.size <= 64)
                break;

            entries.delete(key);
            entry.resources!.dispose();

            bytes -= entry.bytes;
        }
    }

    async function pending(entry: Entry, signal: AbortSignal): Promise<SceneMedia> {
        signal.throwIfAborted();

        let onAbort: () => void = () => {};
        const aborted = new Promise<never>((_, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener("abort", onAbort, { once: true });
        });

        try
        {
            return await Promise.race([entry.promise, aborted]);
        }
        finally
        {
            signal.removeEventListener("abort", onAbort);
        }
    }

    return {
        async load(media: Readonly<Record<string, ImageMedia | SpineMedia>>, signal: AbortSignal, raw: ReadonlySet<string>): Promise<SceneMedia> {
            if (disposed)
                throw new Error("Scene media pool has been disposed.");

            const held: Entry[] = [];
            const items = new Map<string, LoadedMedia>();
            const textures = new Set<BaseTexture>();
            let released = false;

            function release() {
                if (released)
                    return;

                released = true;

                for (const entry of held)
                {
                    entry.references--;

                    if (entry.references === 0 && !entry.resources)
                    {
                        if (entries.get(entry.key) === entry)
                            entries.delete(entry.key);

                        entry.controller.abort();
                    }
                }

                items.clear();
                textures.clear();
                prune();
            }

            try
            {
                await Promise.all(Object.entries(media).map(async ([id, value]) => {
                    signal.throwIfAborted();

                    const key = sceneMediaKey({ value, raw: raw.has(id) });
                    let entry = entries.get(key);

                    if (!entry)
                    {
                        const controller = new AbortController();
                        const created: Entry = {
                            key,
                            controller,
                            references: 0,
                            touched: ++clock,
                            bytes: 0,
                            promise: loadSceneMedia({ asset: value }, controller.signal, raw.has(id) ? new Set(["asset"]) : new Set())
                        };

                        created.promise = created.promise
                            .then((resources) => {
                                if (disposed || controller.signal.aborted)
                                {
                                    resources.dispose();
                                    throw controller.signal.reason;
                                }

                                created.resources = resources;
                                created.bytes = [...resources.textures].reduce((sum, texture) => sum + texture.width * texture.height * 4, 0);

                                prune();
                                return resources;
                            })
                            .catch((error) => {
                                if (entries.get(key) === created)
                                    entries.delete(key);

                                throw error;
                            });

                        entries.set(key, created);
                        entry = created;
                    }

                    entry.references++;
                    entry.touched = ++clock;

                    held.push(entry);

                    const resources = await pending(entry, signal);
                    signal.throwIfAborted();

                    if (disposed || released)
                        throw new Error("Scene media pool has been disposed.");

                    items.set(id, resources.items.get("asset")!);

                    for (const texture of resources.textures)
                        textures.add(texture);
                }));

                return { items, textures, dispose: release };
            }
            catch (error)
            {
                release();
                throw error;
            }
        },
        dispose() {
            if (disposed)
                return;

            disposed = true;

            for (const entry of entries.values())
            {
                entry.controller.abort();
                entry.resources?.dispose();
            }

            entries.clear();
        }
    };
}
