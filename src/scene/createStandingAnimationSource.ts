import type { StandingScene } from "@/data/loadStandingScene";
import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { ScreenshotOptions } from "./captureScreenshot";
import type { ExportCamera } from "./createAnimationSource";
import type { SceneMedia } from "@/spine/loadSceneMedia";
import type { SkeletonData } from "@esotericsoftware/spine-pixi-v7";

import { createAnimationSource } from "./createAnimationSource";

export function createStandingAnimationSource(
    standing: StandingScene,
    data: SkeletonData,
    animation: string,
    options: ScreenshotOptions,
    view: ExportCamera,
    signals: readonly AbortSignal[],
    hiddenLayers: readonly string[] = []
) {
    const sequence = animation
        ? [{ animation, loop: true }]
        : standing.component.startupSequence ?? [{ animation: standing.component.initialAnimation, loop: standing.component.initialLoop }];

    const component = {
        ...standing.component,
        id: "export-spine",
        mediaId: "export-model",
        initialAnimation: sequence[0]?.animation ?? null
    };

    const scene: CutsceneScene = {
        schemaVersion: 1,
        revision: "export",
        id: "standing-export",
        variant: "standing-export",
        layout: {
            rootMode: "stretch-to-host",
            referenceSize: standing.referenceSize,
            referencePixelsPerUnit: standing.referencePixelsPerUnit,
            scaleMode: "scale-with-screen-size",
            screenMatch: { mode: standing.screenMatch }
        },
        layoutProfiles: standing.layoutProfiles,
        media: { "export-model": standing.media },
        nodes: standing.nodes.map((node, index) => ({
            ...structuredClone(node),
            parentId: index === 0 ? null : standing.nodes[index - 1].id,
            order: 0,
            components: index === standing.nodes.length - 1 ? [component] : []
        })),
        timeline: { durationSeconds: null, spineTracks: [], activationTracks: [], propertyTracks: [], audioCues: [] },
        coverage: { excluded: [], unresolved: [] }
    };

    const resources: SceneMedia = {
        items: new Map([["export-model", { kind: "spine", data }]]),
        textures: new Set(),
        dispose() {}
    };

    let duration = sequence.reduce((sum, entry) => {
        const clip = data.findAnimation(entry.animation);
        if (!clip)
            throw new Error(`Missing export animation: ${entry.animation}`);

        return sum + clip.duration;
    }, 0);

    return createAnimationSource(scene, resources, options, view, signals, undefined, (graph) => {
        const spine = graph.spines.get(component.id)!;
        spine.state.clearTracks();
        spine.skeleton.setToSetupPose();
        spine.skeleton.physicsConstraints.forEach((constraint) => constraint.reset());

        sequence.forEach((entry, index) => {
            if (index === 0)
                spine.state.setAnimation(0, entry.animation, entry.loop);
            else
                spine.state.addAnimation(0, entry.animation, entry.loop, 0);
        });

        spine.update(0);
        spine.applyPose();

        let entry = spine.state.getCurrent(0);
        duration = 0;

        while (entry?.next)
        {
            duration += entry.next.delay;
            entry = entry.next;
        }

        duration += entry?.animation?.duration ?? 0;
    }, () => Math.max(1 / 60, duration), hiddenLayers);
}
