import type { AnimationSource } from "@/scene/createAnimationSource";
import type { AnimationExportOptions } from "@/scene/exportAnimation";

import { animationFrameCount, validateAnimationExport } from "@/scene/exportAnimation";

export interface FrameArchiveEstimate {
    bytes: number;
    frames: number;
    samples: number;
}

export function formatArchiveBytes(bytes: number): string {
    const units = ["B", "KiB", "MiB", "GiB"];
    let unit = 0;

    while (bytes >= 1024 && unit < units.length - 1)
    {
        bytes /= 1024;
        unit++;
    }

    return `${bytes.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export async function estimateFrameArchive(
    source: AnimationSource,
    options: AnimationExportOptions,
    signal: AbortSignal,
    progress: (value: number, label: string) => void
): Promise<FrameArchiveEstimate> {
    validateAnimationExport(options, source.canvas.width, source.canvas.height);
    signal.throwIfAborted();

    if (options.kind !== "frames")
        throw new Error("Choose Frames (ZIP) to estimate the archive size.");

    const frames = animationFrameCount(options);
    const samples = Math.min(5, frames);
    let total = 0;

    for (let sample = 0; sample < samples; sample++)
    {
        signal.throwIfAborted();

        const frame = Math.floor((sample + 0.5) * frames / samples);
        source.render(frame / options.fps * options.speed);

        const blob = await new Promise<Blob>((resolve, reject) => {
            source.canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not encode a sample frame.")), "image/png");
        });
        signal.throwIfAborted();

        total += blob.size;
        progress((sample + 1) / samples, `Estimating frame ${sample + 1} of ${samples}`);

        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }

    signal.throwIfAborted();

    return { bytes: Math.round(total / samples * frames) + frames * 256 + 4096, frames, samples };
}
