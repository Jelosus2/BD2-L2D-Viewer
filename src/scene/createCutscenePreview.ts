import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { CutsceneVoiceLanguage, CutsceneAudioResources } from "@/audio/loadCutsceneAudio";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { AnimationSource } from "./createAnimationSource";

import { loadCutsceneMedia } from "@/spine/loadCutsceneMedia";
import { createCutsceneGraph } from "@/spine/createCutsceneGraph";
import { createCutsceneTimeline } from "@/scene/createCutsceneTimeline";
import { loadCutsceneAudio } from "@/audio/loadCutsceneAudio";
import { createCutsceneAudioPlayback } from "@/audio/createCutsceneAudioPlayback";
import { createSceneMediaPool } from "./createSceneMediaPool";
import { sceneGraphKey, sceneVisualKey } from "./sceneGraphKey";
import { captureScreenshot } from "@/scene/captureScreenshot";
import { createAnimationSource } from "./createAnimationSource";
import { createSceneLayers, type SceneLayers } from "./createSceneLayers";
import { bindCanvasGestures } from "./bindCanvasGestures";
import { createVolumeControl } from "@/audio/createVolumeControl";
import { clampCanvasZoom } from "./clampCanvasZoom";
import { getLoopDuration } from "./getLoopDuration";
import { Application, Renderer, Container } from "pixi.js";

export interface CutscenePreviewSnapshot {
    time: number;
    duration: number | null;
    playing: boolean;
    cycleDuration?: number;
}

export interface CutscenePreview {
    readonly snapshot: CutscenePreviewSnapshot;
    readonly layers: SceneLayers;
    readonly zoom: number;
    play(automatic?: boolean): Promise<void>;
    pause(): void;
    replay(): Promise<void>;
    seek(timeSeconds: number, preview?: boolean): void;
    dispose(): void;
    setSpeed(value: number): void;
    zoomBy(factor: number): void;
    resetView(): void;
    setScene(scene: CutsceneScene, signal: AbortSignal, language?: CutsceneVoiceLanguage): Promise<void>;
    capture(options: ScreenshotOptions): Promise<Blob>;
    createExport(options: ScreenshotOptions, signal: AbortSignal): Promise<AnimationSource>;
    setLooping(value: boolean): void;
    setVolume(value: number): void;
    setStopAfterCycle(value: boolean): void;
}

export async function createCutscenePreview(
    host: HTMLElement,
    scene: CutsceneScene,
    signal: AbortSignal,
    onChange: (snapshot: CutscenePreviewSnapshot) => void,
    onError: (error: unknown) => void,
    language: CutsceneVoiceLanguage = "JP",
    onZoomChange?: (value: number) => void,
    deferScene = false,
    onComplete?: () => void
): Promise<CutscenePreview> {
    const controller = new AbortController();
    const mediaPool = createSceneMediaPool();
    const audioCache = new Map<string, AudioBuffer>();
    let resources: Awaited<ReturnType<typeof loadCutsceneMedia>> | undefined;
    let graph: ReturnType<typeof createCutsceneGraph> | undefined;
    let timeline: ReturnType<typeof createCutsceneTimeline> | undefined;
    let app: Application<HTMLCanvasElement> | undefined;
    let observer: ResizeObserver | undefined;
    let frame = 0;
    let last = 0;
    let playing = false;
    let disposed = false;
    let previous: CutscenePreviewSnapshot | undefined;
    let audioContext: AudioContext | undefined;
    let volumeControl: ReturnType<typeof createVolumeControl> | undefined;
    let volume = 1;
    let audioResources: CutsceneAudioResources | undefined;
    let audio: ReturnType<typeof createCutsceneAudioPlayback> | undefined;
    let audioRunning = false;
    let commandVersion = 0;
    let wasHidden = document.hidden;
    let speed = 1;
    let removeInteraction: (() => void) | undefined;
    let activeLoad: AbortController | undefined;
    let graphKey: string | undefined;
    let layers: SceneLayers | undefined;
    let looping = false;
    let stopAfterCycle = false;
    let cycleEnd: number | undefined;
    let completed = false;

    function dispose() {
        if (disposed)
            return;

        disposed = true;
        commandVersion++;

        activeLoad?.abort();
        cancelAnimationFrame(frame);
        observer?.disconnect();
        removeInteraction?.();
        signal.removeEventListener("abort", dispose);
        document.removeEventListener("visibilitychange", visibility);
        document.removeEventListener("pointerup", unlockAudio, true);
        document.removeEventListener("keydown", unlockAudio, true);

        controller.abort(signal.aborted ? signal.reason : undefined);
        audioRunning = false;
        audio?.dispose();
        audio = undefined;
        audioResources?.dispose();
        audioResources = undefined;

        const context = audioContext;
        audioContext = undefined;

        volumeControl?.dispose();
        volumeControl = undefined;

        if (context && context.state !== "closed")
            void context.close().catch(() => {});

        timeline?.dispose();
        timeline = undefined;

        graph?.dispose();
        graph = undefined;

        layers?.dispose();

        app?.destroy(true, { children: true, texture: false, baseTexture: false });
        app = undefined;

        resources?.dispose();
        resources = undefined;

        mediaPool.dispose();
        audioCache.clear();
    }

    function publish() {
        const snapshot = {
            time: timeline!.time,
            duration: timeline!.duration,
            playing,
            cycleDuration: timeline!.duration === null ? getLoopDuration(scene, graph!) : undefined
        };


        if (previous?.time === snapshot.time && previous.playing === playing)
            return;

        previous = snapshot;
        onChange(snapshot);
    }

    function resetCycleEnd() {
        const period = stopAfterCycle && timeline?.duration === null
            ? getLoopDuration(scene, graph!)
            : undefined;

        cycleEnd = period === undefined
            ? undefined
            : (Math.floor(timeline!.time / period + 1e-10) + 1) * period;
    }

    function advance(natural = false) {
        const now = performance.now();

        if (!playing)
        {
            last = now;
            return;
        }

        const delta = audioRunning && audio
            ? Math.max(0, audio.time - timeline!.time)
            : Math.max(0, now - last) / 1000 * speed;

        const nextTime = timeline!.time + delta;
        const duration = timeline!.duration;
        const end = duration ?? cycleEnd;

        timeline!.advance(end === undefined
            ? delta
            : Math.max(0, Math.min(delta, end - timeline!.time)));

        last = now;

        if (playing && end !== undefined && timeline!.time >= end)
        {
            if (looping && !stopAfterCycle && duration !== null && duration > 0)
            {
                timeline!.seek(nextTime % duration);
                timeline!.resume();
                beginAudio(true);
            }
            else
            {
                playing = false;
                timeline!.pause();
                completed = natural && stopAfterCycle;

                if (stopAfterCycle)
                {
                    audio?.pause();
                    audioRunning = false;
                }
            }
        }
    }

    function draw() {
        if (!app || !timeline)
            return;

        app.render();
        publish();
    }

    function tick() {
        if (disposed || document.hidden)
            return;

        try
        {
            advance(true);
            draw();

            if (completed)
            {
                completed = false;
                onComplete?.();
            }

            if (!disposed)
                frame = requestAnimationFrame(tick);
        }
        catch (error)
        {
            dispose();
            onError(error);
        }
    }

    function visibility() {
        cancelAnimationFrame(frame);
        if (disposed)
            return;

        try
        {
            if (document.hidden)
            {
                audio?.pause();
                if (!wasHidden)
                    advance(true);

                wasHidden = true;
                last = performance.now();
                return;
            }

            if (wasHidden && audioRunning)
            {
                audio!.play(audio!.time, speed);
                const version = commandVersion;

                void audioContext!.resume().catch((error) => {
                    if (!disposed && !document.hidden && version === commandVersion)
                    {
                        dispose();
                        onError(error);
                    }
                });
            }

            wasHidden = false;
            last = performance.now();
            frame = requestAnimationFrame(tick);
        }
        catch (error)
        {
            dispose();
            onError(error);
        }
    }

    function command(action: () => void) {
        if (disposed)
            throw new Error("Cutscene preview has been disposed.");

        completed = false;

        action();
        draw();

        last = performance.now();
    }

    function beginAudio(reroll = false) {
        audio?.pause();
        audioRunning = audio !== undefined && audioContext?.state === "running";

        if (audioRunning)
        {
            audio!.play(timeline!.time, speed, reroll);

            if (document.hidden)
                audio!.pause();
        }
    }

    function joinAudio(context: AudioContext, version: number) {
        if (disposed || version !== commandVersion || context !== audioContext || !playing || audioRunning || context.state !== "running")
            return;

        try
        {
            command(() => {
                if (!document.hidden)
                    advance();

                if (playing && !audioRunning)
                    beginAudio();
            });
        }
        catch (error)
        {
            dispose();
            onError(error);
        }
    }

    function unlockAudio(event: Event) {
        const context = audioContext;

        if (!event.isTrusted || disposed || document.hidden || !context || context.state === "closed" || context.state === "running")
            return;
        if (event instanceof KeyboardEvent && event.repeat)
            return;

        const version = commandVersion;
        void context.resume().then(() => joinAudio(context, version), () => {});
    }

    async function start(restart: boolean, automatic = false) {
        if (disposed)
            throw new Error("Cutscene preview has been disposed.");

        if (playing && !restart)
            return;

        const version = ++commandVersion;
        const context = audioContext;
        let reroll = restart;

        command(() => {
            audio?.pause();
            audioRunning = false;

            const end = timeline!.duration ?? cycleEnd;

            if (restart || (end !== undefined && timeline!.time >= end))
            {
                reroll = true;
                timeline!.seek(0);
            }

            resetCycleEnd();
            timeline!.pause();
            playing = false;
        });

        if (disposed || version !== commandVersion)
            return;

        if (context)
        {
            const resumed = context.resume();

            if (automatic)
            {
                void resumed.then(() => joinAudio(context, version), () => {});
            }
            else
            {
                await resumed;
            }
        }

        if (disposed || version !== commandVersion)
            return;

        if (!automatic && context && context.state !== "running")
            throw new Error("Could not start cutscene audio playback.");

        command(() => {
            beginAudio(reroll);

            timeline!.resume();
            playing = true;
        });
    }

    signal.addEventListener("abort", dispose, { once: true });

    try
    {
        signal.throwIfAborted();

        app = new Application<HTMLCanvasElement>({
            autoStart: false,
            sharedTicker: false,
            backgroundAlpha: 0,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2)
        });

        const renderer = app.renderer;
        if (!(renderer instanceof Renderer))
            throw new Error("Cutscene preview requires WebGL rendering.");

        const textureSystem = renderer.texture;

        const application = app;
        const camera = new Container();
        const view = { x: 0, y: 0, zoom: 1 };

        application.stage.addChild(camera);

        function updateCamera(width = host.clientWidth, height = host.clientHeight, currentCamera = true, render = true) {
            camera.pivot.set(width / 2, height / 2);
            camera.position.set(
                width / 2 + (currentCamera ? view.x * width / Math.max(1, host.clientWidth) : 0),
                height / 2 + (currentCamera ? view.y * height / Math.max(1, host.clientHeight) : 0)
            );
            camera.scale.set(currentCamera ? view.zoom : 1);

            if (render)
            {
                draw();
                onZoomChange?.(view.zoom);
            }
        }

        removeInteraction = bindCanvasGestures(application.view, view, updateCamera, () => layers?.cancelGesture());

        app.view.setAttribute("aria-label", "Cutscene preview");
        app.view.setAttribute("role", "img");

        host.appendChild(app.view);
        layers = createSceneLayers(application);

        function layout(width: number, height: number, currentCamera: boolean) {
            const reference = width >= height
                ? scene.layout.landscapeReferenceSize ?? scene.layout.referenceSize
                : scene.layout.referenceSize;

            const presentation = scene.layout.presentation;
            const viewportReference = width >= height
                ? presentation?.landscapeReferenceSize
                : presentation?.referenceSize;

            const viewportWidth = viewportReference
                ? height * viewportReference.x / viewportReference.y
                : width;

            const ratios = [viewportWidth / reference.x, height / reference.y];
            const scale = scene.layout.screenMatch?.mode === "shrink"
                ? Math.max(...ratios)
                : Math.min(...ratios);

            graph!.root.position.set(width / 2, height / 2);
            graph!.root.scale.set(scale);
            graph!.resize({ x: viewportWidth / scale, y: height / scale });

            updateCamera(width, height, currentCamera, false);
        }

        function resize() {
            if (disposed || !graph)
                return;

            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);

            application.renderer.resize(width, height);
            layout(width, height, true);
            draw();
        }

        async function setScene(nextScene: CutsceneScene, selection: AbortSignal, nextLanguage: CutsceneVoiceLanguage = "JP") {
            if (disposed)
                throw new Error("Cutscene player has been disposed.");

            selection.throwIfAborted();
            activeLoad?.abort();

            if (graph && scene === nextScene && language === nextLanguage && timeline?.time === 0 && !playing)
                return;

            const request = new AbortController();
            activeLoad = request;

            const abortRoot = () => request.abort(controller.signal.reason);
            const abortSelection = () => request.abort(selection.reason);

            controller.signal.addEventListener("abort", abortRoot, { once: true });
            selection.addEventListener("abort", abortSelection, { once: true });

            let nextResources: typeof resources;
            let nextGraph: typeof graph;
            let nextTimeline: typeof timeline;
            let nextAudioResources: CutsceneAudioResources | undefined;
            let nextAudio: typeof audio;
            let reused = false;

            const loading: Promise<void>[] = [];

            commandVersion++;
            completed = false;
            audio?.pause();
            audioRunning = false;
            playing = false;
            timeline?.pause();

            try
            {
                controller.signal.throwIfAborted();
                selection.throwIfAborted();

                loading.push(loadCutsceneMedia(nextScene, request.signal, mediaPool).then((value) => { nextResources = value; }));

                loading.push((async () => {
                    if (nextScene.timeline.audioCues.length === 0)
                        return;

                    const context = audioContext ??= new AudioContext();
                    volumeControl ??= createVolumeControl(context, volume);
                    nextAudioResources = await loadCutsceneAudio(nextScene, nextLanguage, context, request.signal, audioCache);

                    request.signal.throwIfAborted();

                    const cues = nextScene.timeline.audioCues.filter((cue) => nextAudioResources!.buffers.has(cue.mediaId));
                    nextAudio = cues.length > 0
                        ? createCutsceneAudioPlayback(cues, nextAudioResources.buffers, context, volumeControl.output)
                        : undefined;
                })());

                await Promise.all(loading);
                request.signal.throwIfAborted();

                if (!nextResources)
                    throw new Error("Scene media did not finish loading.");

                if (graph && timeline?.duration === null && sceneVisualKey(scene) === sceneVisualKey(nextScene))
                {
                    audio?.dispose();
                    audioResources?.dispose();
                    nextResources.dispose();

                    nextResources = undefined;
                    audioResources = nextAudioResources;
                    audio = nextAudio;
                    nextAudioResources = undefined;
                    nextAudio = undefined;
                    scene = nextScene;
                    language = nextLanguage;
                    previous = undefined;
                    last = performance.now();

                    return;
                }

                const key = sceneGraphKey(nextScene);
                reused = !!graph && key !== undefined && key === graphKey &&
                    [...graph.spines.values()].every((spine) => spine.skeleton.data.physicsConstraints.length === 0);

                if (reused)
                {
                    timeline!.dispose();
                    timeline = undefined;

                    for (const node of structuredClone(nextScene.nodes))
                        Object.assign(graph!.nodes.get(node.id)!, node);

                    nextGraph = graph;
                }
                else
                {
                    nextGraph = createCutsceneGraph(nextScene, nextResources);
                }

                nextTimeline = createCutsceneTimeline(nextScene, nextGraph!);
                nextTimeline.pause();

                for (const texture of nextResources.textures)
                    textureSystem.bind(texture);

                timeline?.dispose();

                if (!reused)
                {
                    graph?.dispose();
                    camera.addChild(nextGraph!.root);
                }

                audio?.dispose();
                audioResources?.dispose();
                resources?.dispose();

                if (JSON.stringify(scene.layout) !== JSON.stringify(nextScene.layout))
                    Object.assign(view, { x: 0, y: 0, zoom: 1 });

                scene = nextScene;
                language = nextLanguage;
                graphKey = key;
                graph = nextGraph;
                timeline = nextTimeline;

                resetCycleEnd();

                resources = nextResources;
                audioResources = nextAudioResources;
                audio = nextAudio;
                previous = undefined;

                nextGraph = undefined;
                nextTimeline = undefined;
                nextResources = undefined;
                nextAudioResources = undefined;
                nextAudio = undefined;

                last = performance.now();

                layers!.bind(graph!.spines, graph!.layerImages);
                resize();
            }
            catch (error)
            {
                request.abort(error);
                await Promise.allSettled(loading);

                nextAudio?.dispose();
                nextAudioResources?.dispose();
                nextTimeline?.dispose();

                if (!reused)
                    nextGraph?.dispose();

                nextResources?.dispose();

                if (reused)
                    dispose();

                throw error;
            }
            finally
            {
                controller.signal.removeEventListener("abort", abortRoot);
                selection.removeEventListener("abort", abortSelection);

                if (activeLoad === request)
                    activeLoad = undefined;
            }
        }

        observer = new ResizeObserver(resize);
        observer.observe(host);

        if (!deferScene)
            await setScene(scene, signal, language);

        controller.signal.throwIfAborted();
        document.addEventListener("visibilitychange", visibility);
        document.addEventListener("pointerup", unlockAudio, true);
        document.addEventListener("keydown", unlockAudio, true);
        visibility();

        return {
            get snapshot() {
                return {
                    time: timeline!.time,
                    duration: timeline!.duration,
                    playing,
                    cycleDuration: timeline!.duration === null ? getLoopDuration(scene, graph!) : undefined
                };
            },
            get zoom() {
                return view.zoom;
            },
            layers,
            setScene,
            play(automatic = false) {
                return start(false, automatic);
            },
            pause() {
                commandVersion++;

                if (!timeline)
                    return;

                command(() => {
                    audio?.pause();

                    if (!document.hidden)
                        advance();

                    audioRunning = false;
                    timeline!.pause();
                    playing = false;
                });
            },
            replay() {
                return start(true);
            },
            seek(timeSeconds, preview = false) {
                commandVersion++;

                command(() => {
                    timeline!.seek(timeSeconds, preview && !playing);
                    audio?.pause();
                    audioRunning = false;

                    const duration = timeline!.duration;
                    if (stopAfterCycle && duration === null)
                        cycleEnd = getLoopDuration(scene, graph!);

                    const end = duration ?? cycleEnd;

                    if (end !== undefined && timeline!.time >= end)
                    {
                        timeline!.pause();
                        playing = false;
                    }

                    if (playing)
                        beginAudio();
                });
            },
            setSpeed(value) {
                if (!Number.isFinite(value) || value < 0.1 || value > 4)
                    throw new Error("Invalid cutscene speed.");

                if (value === speed)
                    return;

                command(() => {
                    if (!document.hidden)
                        advance();

                    const audioTime = audio?.time;
                    audio?.pause();
                    speed = value;

                    if (audio && audioRunning)
                    {
                        audio.play(audioTime!, speed);

                        if (document.hidden)
                            audio.pause();
                    }
                });
            },
            zoomBy(factor) {
                if (disposed)
                    return;

                if (!Number.isFinite(factor) || factor <= 0)
                    throw new Error("Invalid zoom factor.");

                view.zoom = clampCanvasZoom(view.zoom * factor);
                updateCamera();
            },
            resetView() {
                if (disposed)
                    return;

                Object.assign(view, { x: 0, y: 0, zoom: 1 });
                updateCamera();
            },
            dispose,
            capture(options) {
                if (disposed || !graph)
                    throw new Error("Cutscene player is unavailable.");

                return captureScreenshot(application, options, () => layout(options.width, options.height, options.currentCamera), resize);
            },
            async createExport(options, selection) {
                if (disposed || !resources)
                    throw new Error("The cutscene player is unavailable.");

                return createAnimationSource(
                    scene,
                    resources,
                    options,
                    {
                        x: view.x / Math.max(1, host.clientWidth),
                        y: view.y / Math.max(1, host.clientHeight),
                        zoom: view.zoom
                    },
                    [controller.signal, selection],
                    audioResources?.buffers,
                    undefined,
                    undefined,
                    layers!.snapshot()
                );
            },
            setLooping(value) {
                command(() => { looping = value; });
            },
            setVolume(value) {
                if (!Number.isFinite(value) || value < 0 || value > 1)
                    throw new Error("Volume must be between zero and one.");

                volume = value;
                volumeControl?.setVolume(value);
            },
            setStopAfterCycle(value) {
                if (value === stopAfterCycle)
                    return;

                command(() => {
                    if (!document.hidden)
                        advance();

                    stopAfterCycle = value;
                    resetCycleEnd();
                });
            }
        };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
}
