import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { CutsceneGraph } from "@/spine/createCutsceneGraph";

export function getLoopDuration(scene: CutsceneScene, graph: CutsceneGraph): number {
    const durations = [...graph.spines.values()].map((spine) => {
        const track = [...spine.state.tracks].reverse().find((entry) => entry?.loop);
        const speed = track ? spine.state.timeScale * track.timeScale : 0;

        return track?.animation && speed > 0 ? track.animation.duration / speed : 0;
    });

    const duration = scene.timeline.propertyPeriodSeconds ?? Math.max(1 / 60, ...durations);
    if (!Number.isFinite(duration) || duration <= 0)
        throw new Error("The animation has no usable loop duration.");

    return duration;
}
