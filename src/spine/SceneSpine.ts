import { LayeredSpine } from "./LayeredSpine";
import { correctSpineAppliedTransforms } from "./correctSpineAppliedTransforms";
import { Physics, Spine } from "@esotericsoftware/spine-pixi-v7";

export class SceneSpine extends LayeredSpine {
    constructor(...args: ConstructorParameters<typeof Spine>) {
        super(...args);

        correctSpineAppliedTransforms(this.skeleton);
        super.internalUpdate(0, 0);
    }

    override update(deltaSeconds: number): void {
        this.state.update(deltaSeconds);
        this.skeleton.update(deltaSeconds * this.state.timeScale);
    }

    applyPose(updateWorld = true): void {
        this.state.apply(this.skeleton);

        if (updateWorld)
            this.skeleton.updateWorldTransform(Physics.update);
    }

    initializePose(
        animation: string | null,
        loop: boolean,
        mixSeconds?: number,
        tracks: Array<{ animation: string; trackIndex: number; loop: boolean }> = []
    ): void {
        if (animation !== null)
            this.state.setAnimation(0, animation, loop);

        for (const track of tracks)
            this.state.setAnimation(track.trackIndex, track.animation, track.loop);

        this.update(0);
        this.applyPose();

        if (animation !== null && mixSeconds !== undefined)
        {
            const entry = this.state.setAnimation(0, animation, loop);
            entry.mixDuration = mixSeconds;
            entry.eventThreshold = entry.mixAttachmentThreshold = entry.mixDrawOrderThreshold = 0.5;

            this.update(0);
            this.applyPose();
        }
    }
}
