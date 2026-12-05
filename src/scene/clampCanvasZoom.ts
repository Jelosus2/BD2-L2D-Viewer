export const MIN_CANVAS_ZOOM = 0.25;

export function clampCanvasZoom(value: number): number {
    if (Number.isNaN(value))
        throw new Error("Invalid zoom value.");

    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(MIN_CANVAS_ZOOM, value));
}
