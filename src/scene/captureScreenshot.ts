import { Application, Renderer, RenderTexture, MSAA_QUALITY } from "pixi.js";

export interface ScreenshotOptions {
    width: number;
    height: number;
    transparent: boolean;
    background: string;
    currentCamera: boolean;
    preview?: boolean;
}

export function validateScreenshotSize(width: number, height: number) {
    if (![width, height].every((value) => Number.isInteger(value) && value >= 1 && value <= 4096))
        throw new Error("Width and height must be whole pixels between 1 and 4096.");
}

export async function captureScreenshot(
    app: Application<HTMLCanvasElement>,
    options: ScreenshotOptions,
    layout: () => void,
    restore: () => void
): Promise<Blob> {
    validateScreenshotSize(options.width, options.height);

    if (!/^#[0-9a-f]{6}$/i.test(options.background))
        throw new Error("Invalid screenshot background color.");

    const renderer = app.renderer;
    if (!(renderer instanceof Renderer) || renderer.gl.isContextLost())
        throw new Error("The renderer is unavailable. Reload the model and try again.");

    const gl = renderer.gl;
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    const resolution = options.preview
        ? Math.min(1, Math.max(960 / Math.max(options.width, options.height), 1 / Math.min(options.width, options.height)))
        : 1;

    if (Math.round(options.width * resolution) > limit || Math.round(options.height * resolution) > limit)
        throw new Error(`This device supports screenshots up to ${limit} pixels per side.`);

    const target = RenderTexture.create({
        width: options.width,
        height: options.height,
        resolution,
        multisample: MSAA_QUALITY.LOW
    });
    let canvas: HTMLCanvasElement;

    try
    {
        layout();
        renderer.render(app.stage, { renderTexture: target, clear: true, blit: true });

        const extracted = renderer.extract.canvas(target);
        if (!(extracted instanceof HTMLCanvasElement))
            throw new Error("This browser could not create a screenshot canvas.");

        canvas = extracted;
    }
    finally
    {
        target.destroy(true);
        restore();
    }

    if (!options.transparent)
    {
        const context = canvas.getContext("2d");
        if (!context)
            throw new Error("Could not prepare the screenshot background.");

        context.save();
        context.globalCompositeOperation = "destination-over";
        context.fillStyle = options.background;
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.restore();
    }

    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            canvas.width = 0;
            canvas.height = 0;

            if (blob)
                resolve(blob);
            else
                reject(new Error("Could not encode the screenshot."));
        }, "image/png");
    });
}
