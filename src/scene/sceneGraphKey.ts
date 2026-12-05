import type { CutsceneScene } from "@/data/loadCutsceneScene";

import { sceneMediaKey } from "./sceneMediaKey";

export function sceneGraphKey(scene: CutsceneScene): string | undefined {
    if (scene.nodes.some((node) => node.components.some((component) => component.kind !== "spine" || component.dissolve)))
        return undefined;

    return sceneMediaKey({
        layout: scene.layout,
        profiles: scene.layoutProfiles,
        media: Object.fromEntries(Object.entries(scene.media).filter(([, media]) => media.kind !== "audio")),
        sizes: scene.timeline.propertyTracks
            .filter((track) => track.target.kind === "node" && track.target.property.startsWith("layout.sizeDelta."))
            .map((track) => track.target)
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
        nodes: scene.nodes.map((node) => ({
            ...node,
            components: node.components.map((component) => {
                if (component.kind !== "spine")
                    return component;

                return Object.fromEntries(Object.entries(component).filter(([key]) => ![
                    "skin",
                    "initialAnimation",
                    "initialLoop",
                    "initialTracks",
                    "initialMixSeconds"
                ].includes(key)));
            })
        }))
    });
}

export function sceneVisualKey(scene: CutsceneScene): string {
    return sceneMediaKey({
        ...scene,
        media: Object.fromEntries(Object.entries(scene.media).filter(([, media]) => media.kind !== "audio")),
        timeline: { ...scene.timeline, audioCues: [] }
    });
}
