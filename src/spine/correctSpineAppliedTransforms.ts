import { Bone, Inherit, MathUtils, type Skeleton } from "@esotericsoftware/spine-pixi-v7";

const originalUpdate = Bone.prototype.updateAppliedTransform;

function updateAppliedTransform(this: Bone): void {
    const parent = this.parent;
    const skeleton = this.skeleton;

    if (
        !parent ||
        (this.inherit !== Inherit.NoScale && this.inherit !== Inherit.NoScaleOrReflection) ||
        (skeleton.scaleX === 1 && skeleton.scaleY === 1)
    )
    {
        originalUpdate.call(this);
        return;
    }

    const parentDeterminant = parent.a * parent.d - parent.b * parent.c;
    const dx = this.worldX - parent.worldX;
    const dy = this.worldY - parent.worldY;

    this.ax = (parent.d * dx - parent.b * dy) / parentDeterminant;
    this.ay = (parent.a * dy - parent.c * dx) / parentDeterminant;

    const cosine = MathUtils.cosDeg(this.rotation);
    const sine = MathUtils.sinDeg(this.rotation);

    let axisX = (parent.a * cosine + parent.b * sine) / skeleton.scaleX;
    let axisY = (parent.c * cosine + parent.d * sine) / skeleton.scaleY;

    const length = Math.sqrt(axisX * axisX + axisY * axisY);
    const inverseLength = length > 0.00001 ? 1 / length : length;

    axisX *= inverseLength;
    axisY *= inverseLength;

    let perpendicularLength = Math.sqrt(axisX * axisX + axisY * axisY);
    if (this.inherit === Inherit.NoScale && (parentDeterminant < 0) !== ((skeleton.scaleX < 0) !== (skeleton.scaleY < 0)))
        perpendicularLength = -perpendicularLength;

    const perpendicularAngle = Math.PI / 2 + Math.atan2(axisY, axisX);

    // Restore the skeleton scale before converting the world matrix back to a local pose.
    const a = axisX * skeleton.scaleX;
    const b = Math.cos(perpendicularAngle) * perpendicularLength * skeleton.scaleX;
    const c = axisY * skeleton.scaleY;
    const d = Math.sin(perpendicularAngle) * perpendicularLength * skeleton.scaleY;
    const determinant = a * d - b * c;
    const localA = (d * this.a - b * this.c) / determinant;
    const localB = (d * this.b - b * this.d) / determinant;
    const localC = (a * this.c - c * this.a) / determinant;
    const localD = (a * this.d - c * this.b) / determinant;

    this.ashearX = 0;
    this.ascaleX = Math.sqrt(localA * localA + localC * localC);

    if (this.ascaleX > 0.0001)
    {
        const localDeterminant = localA * localD - localB * localC;

        this.ascaleY = localDeterminant / this.ascaleX;
        this.ashearY = -Math.atan2(localA * localB + localC * localD, localDeterminant) * MathUtils.radDeg;
        this.arotation = Math.atan2(localC, localA) * MathUtils.radDeg;
    }
    else
    {
        this.ascaleX = 0;
        this.ascaleY = Math.sqrt(localB * localB + localD * localD);
        this.ashearY = 0;
        this.arotation = 90 - Math.atan2(localD, localB) * MathUtils.radDeg;
    }
}

export function correctSpineAppliedTransforms(skeleton: Skeleton): void {
    for (const bone of skeleton.bones)
        bone.updateAppliedTransform = updateAppliedTransform;
}
