import type { VideoEncodingConfig } from "mediabunny";

const colorCache = new Map<string, VideoColorSpaceInit>();

export function animationVideoSettings(width: number, height: number, fps: number, mp4: boolean) {
    const bitrate = Math.min(80000000, Math.max(10000000, Math.round(width * height * fps * 0.08)));
    if (!mp4)
        return { bitrate, fullCodecString: undefined };

    const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
    const levels = [
        { level: "28", frame: 8192, second: 245760, bitrate: 25000000 },
        { level: "2a", frame: 8704, second: 522240, bitrate: 62500000 },
        { level: "32", frame: 22080, second: 589824, bitrate: 168750000 },
        { level: "33", frame: 36864, second: 983040, bitrate: 300000000 },
        { level: "34", frame: 36864, second: 2073600, bitrate: 300000000 },
        { level: "3c", frame: 139264, second: 4177920, bitrate: 300000000 }
    ];

    const selected = levels.find((item) => blocks <= item.frame && blocks * fps <= item.second && bitrate <= item.bitrate);

    if (width < 48 || height < 48 || width > 4096 || height > 4096 || !selected)
        throw new Error("This size and FPS exceed the supported MP4 export limits. Try a smaller size, lower FPS, WebM or frames.");

    return { bitrate, fullCodecString: `avc1.6400${selected.level}` };
}

export async function measureAnimationColorSpace(width: number, height: number, fps: number, config: VideoEncodingConfig, signal: AbortSignal): Promise<VideoColorSpaceInit> {
    const key = JSON.stringify([width, height, fps, config.codec, config.quality, config.alpha, config.fullCodecString]);
    const cached = colorCache.get(key);
    signal.throwIfAborted();

    if (cached)
        return cached;

    const {
        Output,
        BufferTarget,
        Mp4OutputFormat,
        WebMOutputFormat,
        CanvasSource,
        Input,
        BufferSource,
        ALL_FORMATS,
        VideoSampleSink
    } = await import("mediabunny");

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const attributes = { alpha: true, antialias: true, preserveDrawingBuffer: true };
    const gl = (canvas.getContext("webgl2", attributes) ?? canvas.getContext("webgl", attributes)) as WebGLRenderingContext | null;

    if (!gl)
        throw new Error("Could not prepare the export color check.");

    const target = new BufferTarget();
    const output = new Output({ format: config.codec === "avc" ? new Mp4OutputFormat() : new WebMOutputFormat(), target });
    let input: InstanceType<typeof Input> | undefined;

    const cancel = () => {
        input?.dispose();
        void output.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });

    const colors = [[220, 30, 30], [30, 220, 30], [30, 30, 220], [32, 32, 32], [128, 128, 128], [224, 224, 224]];
    const samples: number[][] = [];

    try
    {
        const video = new CanvasSource(canvas, {
            ...config,
            onEncodedPacket(_packet, metadata) {
                if (metadata?.decoderConfig)
                    metadata.decoderConfig.colorSpace = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false };
            }
        });
        output.addVideoTrack(video, { frameRate: fps });

        signal.throwIfAborted();
        await output.start();

        for (let index = 0; index < colors.length; index++)
        {
            signal.throwIfAborted();
            const color = colors[index];

            gl.clearColor(color[0] / 255, color[1] / 255, color[2] / 255, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);

            await video.add(index / fps, 1 / fps, { keyFrame: true });
        }

        await output.finalize();
        signal.throwIfAborted();

        input = new Input({ formats: ALL_FORMATS, source: new BufferSource(target.buffer!) });
        const track = await input.getPrimaryVideoTrack();

        if (!track || !await track.canDecode())
            throw new Error("This browser cannot verify the export colors. Try another format or frames.");

        for await (const sample of new VideoSampleSink(track, { hardwareAcceleration: "prefer-software" }).samples())
        {
            try
            {
                signal.throwIfAborted();

                const rgb = ["RGBA", "RGBX", "BGRA", "BGRX"].includes(sample.format ?? "");
                if (!rgb && !["I420", "I420A", "I422", "I444", "NV12"].includes(sample.format ?? ""))
                    throw new Error("This browser cannot verify the export colors. Try another format or frames.");

                const options = { rect: { x: Math.floor(width / 4) * 2, y: Math.floor(height / 4) * 2, width: 2, height: 2 } };
                const data = new Uint8Array(sample.allocationSize(options));
                const planes = await sample.copyTo(data, options);

                if (rgb)
                {
                    const offset = planes[0].offset;
                    const bgr = sample.format!.startsWith("BG");

                    samples.push(rgbToYuv([data[offset + (bgr ? 2 : 0)], data[offset + 1], data[offset + (bgr ? 0 : 2)]], "bt709", false));
                }
                else
                {
                    samples.push([
                        data[planes[0].offset],
                        data[planes[1].offset],
                        sample.format === "NV12" ? data[planes[1].offset + 1] : data[planes[2].offset]
                    ]);
                }
            }
            finally
            {
                sample.close();
            }
        }

        if (samples.length !== colors.length)
            throw new Error("The export color check returned incomplete frames.");

        const candidates: Array<{ matrix: VideoMatrixCoefficients; fullRange: boolean; error: number }> = [];

        for (const matrix of ["bt709", "smpte170m"] as const)
        {
            for (const fullRange of [false, true])
            {
                let error = 0;

                colors.forEach((color, index) => {
                    const expected = rgbToYuv(color, matrix, fullRange);
                    expected.forEach((value, channel) => { error += (samples[index][channel] - value) ** 2; });
                });

                candidates.push({ matrix, fullRange, error: error / (colors.length * 3) });
            }
        }

        candidates.sort((a, b) => a.error - b.error);

        if (candidates[0].error > 16 || candidates[1].error - candidates[0].error < 4)
            throw new Error("The browser's export color conversion could not be verified. Try another format or frames.");

        const result = { matrix: candidates[0].matrix, fullRange: candidates[0].fullRange };
        signal.throwIfAborted();

        if (colorCache.size >= 8)
            colorCache.delete(colorCache.keys().next().value!);

        colorCache.set(key, result);
        return result;
    }
    finally
    {
        signal.removeEventListener("abort", cancel);
        input?.dispose();

        if (output.state !== "finalized" && output.state !== "canceled")
            await output.cancel();

        gl.getExtension("WEBGL_lose_context")?.loseContext();
        canvas.width = canvas.height = 0;
    }
}

function rgbToYuv(color: readonly number[], matrix: VideoMatrixCoefficients, fullRange: boolean) {
    const red = matrix === "bt709" ? 0.2126 : 0.299;
    const blue = matrix === "bt709" ? 0.0722 : 0.114;
    const y = red * color[0] + (1 - red - blue) * color[1] + blue * color[2];

    return [
        fullRange ? y : 16 + y * 219 / 255,
        128 + (color[2] - y) / (2 * (1 - blue)) * (fullRange ? 1 : 224 / 255),
        128 + (color[0] - y) / (2 * (1 - red)) * (fullRange ? 1 : 224 / 255)
    ];
}
