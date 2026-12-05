import type { CutsceneScene } from "@/data/loadCutsceneScene";

const cache = new WeakMap<CutsceneScene, Map<string, CutsceneScene>>();

export function applyLoadingPreferences(scene: CutsceneScene, backgrounds: boolean, audio: boolean): CutsceneScene {
    if (backgrounds && audio)
        return scene;

    const key = `${backgrounds}:${audio}`;
    let entries = cache.get(scene);

    if (!entries)
    {
        entries = new Map();
        cache.set(scene, entries);
    }

    const existing = entries.get(key);
    if (existing)
        return existing;

    const result = structuredClone(scene);
    const masks = new Set(result.nodes.flatMap((node) => node.mask ? [node.mask.imageComponentId] : []));
    const components = new Set<string>();
    const media = new Set<string>();

    for (const node of result.nodes)
    {
        if (!backgrounds)
            node.components = node.components.filter((component) => component.kind !== "image" || masks.has(component.id));

        for (const component of node.components)
        {
            components.add(component.id);
            media.add(component.mediaId);

            if (component.kind === "spine" && component.dissolve?.mode === "directional")
                media.add(component.dissolve.noiseMediaId);
        }

        if (!backgrounds && node.mask)
            node.mask.showGraphic = false;
    }

    if (!audio)
        result.timeline.audioCues = [];

    result.timeline.propertyTracks = result.timeline.propertyTracks.filter((track) => track.target.kind !== "component" || components.has(track.target.id));

    if (result.timeline.propertyTracks.length === 0 && result.timeline.spineTracks.length === 0)
        delete result.timeline.propertyPeriodSeconds;

    result.media = Object.fromEntries(Object.entries(result.media).filter(([id, value]) => value.kind === "audio" ? audio : media.has(id)));
    entries.set(key, result);

    return result;
}
