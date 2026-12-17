import type { LayeredSpine } from "./LayeredSpine";
import type { TrackEntry } from "@esotericsoftware/spine-pixi-v7";

export function seekStandingAnimation(spine: LayeredSpine, time: number): void {
    const current = spine.state.getCurrent(0);
    const duration = current ? current.animationEnd - current.animationStart : 0;

    if (!current?.animation || !Number.isFinite(time) || time < 0 || time > duration)
        throw new Error("Invalid standing animation position.");

    const sequence = [];

    for (let entry: TrackEntry | null = current; entry; entry = entry.next)
    {
        sequence.push({
            animation: entry.animation!.name,
            loop: entry.loop,
            delay: entry.delay,
            start: entry.animationStart,
            end: entry.animationEnd,
            speed: entry.timeScale,
            mix: entry.mixDuration
        });
    }

    spine.state.clearTracks();
    spine.skeleton.setToSetupPose();
    spine.skeleton.time = 0;
    spine.skeleton.physicsConstraints.forEach((constraint) => constraint.reset());

    const first = sequence[0];
    const active = spine.state.setAnimation(0, first.animation, time === duration ? false : first.loop);

    active.animationStart = first.start;
    active.animationEnd = first.end;
    active.timeScale = 1;

    spine.update(0);

    const steps = Math.ceil(time * 120);

    for (let frame = 1, elapsed = 0; frame <= steps; frame++)
    {
        const next = Math.min(time, frame / 120);
        spine.update(next - elapsed);
        elapsed = next;
    }

    active.loop = first.loop;
    active.timeScale = first.speed;

    for (const queued of sequence.slice(1))
    {
        const entry = spine.state.addAnimation(0, queued.animation, queued.loop, queued.delay);

        entry.animationStart = queued.start;
        entry.animationEnd = queued.end;
        entry.timeScale = queued.speed;
        entry.mixDuration = queued.mix;
    }
}
