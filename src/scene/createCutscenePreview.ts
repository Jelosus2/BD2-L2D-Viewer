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
import { sceneGraphKey } from "./sceneGraphKey";
import { captureScreenshot } from "@/scene/captureScreenshot";
import { createAnimationSource } from "./createAnimationSource";
import { createSceneLayers, type SceneLayers } from "./createSceneLayers";
import { Application, Renderer, Container } from "pixi.js";

export interface CutscenePreviewSnapshot {
    time: number;
    duration: number | null;
    playing: boolean;
}

export interface CutscenePreview {
    readonly snapshot: CutscenePreviewSnapshot;
    readonly layers: SceneLayers;
    readonly zoom: number;
    play(): Promise<void>;
    pause(): void;
    replay(): Promise<void>;
    seek(timeSeconds: number): void;
    dispose(): void;
    setSpeed(value: number): void;
    zoomBy(factor: number): void;
    resetView(): void;
    setScene(scene: CutsceneScene, signal: AbortSignal, language?: CutsceneVoiceLanguage): Promise<void>;
    capture(options: ScreenshotOptions): Promise<Blob>;
    createExport(options: ScreenshotOptions, signal: AbortSignal): Promise<AnimationSource>;
}

export async function createCutscenePreview(
    host: HTMLElement,
    scene: CutsceneScene,
    signal: AbortSignal,
    onChange: (snapshot: CutscenePreviewSnapshot) => void,
    onError: (error: unknown) => void,
    language: CutsceneVoiceLanguage = "JP"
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

        controller.abort(signal.aborted ? signal.reason : undefined);
        audioRunning = false;
        audio?.dispose();
        audio = undefined;
        audioResources?.dispose();
        audioResources = undefined;

        const context = audioContext;
        audioContext = undefined;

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
        const snapshot = { time: timeline!.time, duration: timeline!.duration, playing };
        if (previous?.time === snapshot.time && previous.playing === playing)
            return;

        previous = snapshot;
        onChange(snapshot);
    }

    function advance() {
        const now = performance.now();

        if (!playing)
        {
            last = now;
            return;
        }

        const delta = playing && audio
            ? Math.max(0, audio.time - timeline!.time)
            : Math.max(0, now - last) / 1000 * speed;

        timeline!.advance(delta);
        last = now;

        const duration = timeline!.duration;

        if (playing && duration !== null && timeline!.time >= duration)
        {
            playing = false;
            timeline!.pause();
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
            advance();
            draw();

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
                    advance();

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

        action();
        draw();

        last = performance.now();
    }

    async function start(restart: boolean) {
        if (disposed)
            throw new Error("Cutscene preview has been disposed.");

        if (playing && !restart)
            return;

        const version = ++commandVersion;
        const context = audioContext;

        command(() => {
            audio?.pause();
            audioRunning = false;

            const duration = timeline!.duration;
            if (restart || (duration !== null && timeline!.time >= duration))
                timeline!.seek(0);

            timeline!.pause();
            playing = false;
        });

        if (disposed || version !== commandVersion)
            return;

        if (context)
            await context.resume();

        if (disposed || version !== commandVersion)
            return;

        if (context && context.state !== "running")
            throw new Error("Could not start cutscene audio playback.");

        command(() => {
            audio?.play(timeline!.time, speed);
            audioRunning = audio !== undefined;

            if (document.hidden)
                audio?.pause();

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
                draw();
        }

        let pan: { id: number; x: number; y: number; moved: boolean } | undefined;

        function pointerDown(event: PointerEvent) {
            pan = event.button === 0 && event.isPrimary
                ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
                : undefined;
        }

        function pointerMove(event: PointerEvent) {
            if (!pan || pan.id !== event.pointerId)
                return;

            if (!(event.buttons & 1))
            {
                pan = undefined;
                return;
            }

            if (!pan.moved && Math.hypot(event.clientX - pan.x, event.clientY - pan.y) <= 8)
                return;

            pan.moved = true;

            const bounds = application.view.getBoundingClientRect();

            if (bounds.width > 0 && bounds.height > 0)
            {
                view.x += (event.clientX - pan.x) * host.clientWidth / bounds.width;
                view.y += (event.clientY - pan.y) * host.clientHeight / bounds.height;
            }

            pan.x = event.clientX;
            pan.y = event.clientY;

            updateCamera();
        }

        function clearPan() {
            pan = undefined;
        }

        application.view.style.touchAction = "none";
        application.view.addEventListener("pointerdown", pointerDown);

        window.addEventListener("pointermove", pointerMove, true);
        window.addEventListener("pointerup", clearPan);
        window.addEventListener("pointercancel", clearPan);
        window.addEventListener("blur", clearPan);

        removeInteraction = () => {
            application.view.removeEventListener("pointerdown", pointerDown);
            window.removeEventListener("pointermove", pointerMove, true);
            window.removeEventListener("pointerup", clearPan);
            window.removeEventListener("pointercancel", clearPan);
            window.removeEventListener("blur", clearPan);

            pan = undefined;
        };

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

            commandVersion++;
            audio?.pause();
            audioRunning = false;
            playing = false;
            timeline?.pause();

            try
            {
                controller.signal.throwIfAborted();
                selection.throwIfAborted();

                nextResources = await loadCutsceneMedia(nextScene, request.signal, mediaPool);
                request.signal.throwIfAborted();

                if (nextScene.timeline.audioCues.length > 0)
                {
                    audioContext ??= new AudioContext();
                    nextAudioResources = await loadCutsceneAudio(nextScene, nextLanguage, audioContext, request.signal, audioCache);

                    request.signal.throwIfAborted();

                    const cues = nextScene.timeline.audioCues.filter((cue) => nextAudioResources!.buffers.has(cue.mediaId));
                    nextAudio = cues.length > 0
                        ? createCutsceneAudioPlayback(cues, nextAudioResources.buffers, audioContext)
                        : undefined;
                }

                if (graph && scene === nextScene && language !== nextLanguage && timeline?.duration === null)
                {
                    audio?.dispose();
                    audioResources?.dispose();
                    nextResources.dispose();

                    nextResources = undefined;
                    audioResources = nextAudioResources;
                    audio = nextAudio;
                    nextAudioResources = undefined;
                    nextAudio = undefined;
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

        await setScene(scene, signal, language);
        controller.signal.throwIfAborted();
        document.addEventListener("visibilitychange", visibility);
        visibility();

        return {
            get snapshot() {
                return { time: timeline!.time, duration: timeline!.duration, playing };
            },
            get zoom() {
                return view.zoom;
            },
            layers,
            setScene,
            play() {
                return start(false);
            },
            pause() {
                commandVersion++;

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
            seek(timeSeconds) {
                commandVersion++;

                command(() => {
                    timeline!.seek(timeSeconds);
                    audio?.pause();
                    audioRunning = false;

                    const duration = timeline!.duration;

                    if (duration !== null && timeline!.time >= duration)
                    {
                        timeline!.pause();
                        playing = false;
                    }

                    if (playing && audio)
                    {
                        audio.play(timeline!.time, speed);
                        audioRunning = true;

                        if (document.hidden)
                            audio.pause();
                    }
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

                view.zoom = Math.min(4, Math.max(0.25, view.zoom * factor));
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
            }
        };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
}
