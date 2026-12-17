import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { SceneMedia } from "@/spine/loadSceneMedia";
import type { ScreenshotOptions } from "./captureScreenshot";
import type { AudioCue } from "@/types/audio";

import { createCutsceneGraph } from "@/spine/createCutsceneGraph";
import { createCutsceneTimeline } from "./createCutsceneTimeline";
import { validateScreenshotSize } from "./captureScreenshot";
import { hideSceneLayers } from "./createSceneLayers";
import { getLoopDuration } from "./getLoopDuration";
import { Application, Container, Renderer } from "pixi.js";

export interface AnimationSource {
    readonly canvas: HTMLCanvasElement;
    readonly duration: number;
    readonly finite: boolean;
    readonly audio: {
        cues: readonly AudioCue[];
        buffers: ReadonlyMap<string, AudioBuffer>;
        voiceLines?: ReadonlyArray<{ id: string; label: string }>;
    };
    render(timeSeconds: number): void;
    dispose(): void;
}

export interface ExportCamera {
    x: number;
    y: number;
    zoom: number;
}

export function createAnimationSource(
    scene: CutsceneScene,
    resources: SceneMedia,
    options: ScreenshotOptions,
    view: ExportCamera,
    signals: readonly AbortSignal[],
    buffers: ReadonlyMap<string, AudioBuffer> = new Map(),
    initialize?: (graph: ReturnType<typeof createCutsceneGraph>) => void,
    cycleSeconds?: number | (() => number),
    hiddenLayers: readonly string[] = []
): AnimationSource {
    validateScreenshotSize(options.width, options.height);

    for (const signal of signals)
        signal.throwIfAborted();

    const app = new Application<HTMLCanvasElement>({
        width: options.width,
        height: options.height,
        resolution: 1,
        antialias: true,
        backgroundColor: options.background,
        backgroundAlpha: options.transparent ? 0 : 1,
        autoStart: false,
        sharedTicker: false,
        preserveDrawingBuffer: true
    });

    let graph: ReturnType<typeof createCutsceneGraph> | undefined;
    let timeline: ReturnType<typeof createCutsceneTimeline> | undefined;
    let disposed = false;

    function dispose() {
        if (disposed)
            return;

        disposed = true;

        for (const signal of signals)
            signal.removeEventListener("abort", dispose);

        timeline?.dispose();
        graph?.dispose();
        app.destroy(true, { children: true, texture: false, baseTexture: false });
    }

    try
    {
        if (!(app.renderer instanceof Renderer))
            throw new Error("Animation export requires WebGL.");

        const gl = app.renderer.gl;
        const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));

        if (options.width > limit || options.height > limit)
            throw new Error(`This device supports exports up to ${limit} pixels per side.`);

        graph = createCutsceneGraph(scene, resources);
        const camera = new Container();

        app.stage.addChild(camera);
        camera.addChild(graph.root);
        camera.pivot.set(options.width / 2, options.height / 2);
        camera.position.set(
            options.width / 2 + (options.currentCamera ? view.x * options.width : 0),
            options.height / 2 + (options.currentCamera ? view.y * options.height : 0)
        );
        camera.scale.set(options.currentCamera ? view.zoom : 1);

        const profile = scene.layoutProfiles?.find((item) => item.orientation === (options.width >= options.height ? "landscape" : "portrait"));
        const reference = profile?.referenceSize ?? (options.width >= options.height
            ? scene.layout.landscapeReferenceSize ?? scene.layout.referenceSize
            : scene.layout.referenceSize);

        const presentation = scene.layout.presentation;
        const viewportReference = options.width >= options.height
            ? presentation?.landscapeReferenceSize
            : presentation?.referenceSize;

        const viewportWidth = viewportReference ? options.height * viewportReference.x / viewportReference.y : options.width;
        const ratios = [viewportWidth / reference.x, options.height / reference.y];
        const scale = scene.layout.screenMatch?.mode === "shrink" ? Math.max(...ratios) : Math.min(...ratios);

        graph.root.position.set(options.width / 2, options.height / 2);
        graph.root.scale.set(scale);
        graph.resize({ x: viewportWidth / scale, y: options.height / scale });

        timeline = createCutsceneTimeline(scene, graph);
        initialize?.(graph);

        const cycle = typeof cycleSeconds === "function" ? cycleSeconds() : cycleSeconds;
        const duration = timeline.duration ?? cycle ?? getLoopDuration(scene, graph);

        if (!Number.isFinite(duration) || duration <= 0)
            throw new Error("The animation has no usable duration.");

        const audio = {
            cues: scene.timeline.audioCues.filter((cue) => buffers.has(cue.mediaId)).map(cue => {
                const { choices, ...selected } = structuredClone(cue);
                if (!choices)
                    return selected;

                const choice = choices[Math.floor(Math.random() * choices.length)];

                return {
                    ...selected,
                    offsetSeconds: choice.offsetSeconds,
                    sourceWindowSeconds: selected.clipEndPolicy.mode === "stop"
                        ? Math.min(choice.durationSeconds, selected.sourceWindowSeconds)
                        : choice.durationSeconds,
                    clipEndPolicy: { mode: "stop" as const }
                };
            }),
            buffers: new Map(buffers)
        };

        for (const signal of signals)
            signal.addEventListener("abort", dispose, { once: true });

        function render(timeSeconds: number) {
            if (disposed)
                throw new Error("Animation preview has been closed.");
            if (gl.isContextLost())
                throw new Error("The export renderer was lost. Reduce the output size and try again.");
            if (!Number.isFinite(timeSeconds) || timeSeconds < 0 || timeSeconds > 1200)
                throw new Error("Invalid animation preview time.");

            const time = timeline!.duration === null ? timeSeconds : Math.min(timeSeconds, duration);

            if (time < timeline!.time)
            {
                timeline!.dispose();
                graph!.dispose();

                graph = createCutsceneGraph(scene, resources);

                camera.addChild(graph.root);
                graph.root.position.set(options.width / 2, options.height / 2);
                graph.root.scale.set(scale);
                graph.resize({ x: viewportWidth / scale, y: options.height / scale });

                timeline = createCutsceneTimeline(scene, graph);
                initialize?.(graph!);
            }

            timeline!.resume();
            timeline!.advance(time - timeline!.time);

            hideSceneLayers(graph!.spines, graph!.layerImages, hiddenLayers);
            app.render();
        }

        render(0);
        return { canvas: app.view, duration, finite: timeline.duration !== null, audio, render, dispose };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
}
