import type { StandingScene } from "@/data/loadStandingScene";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { AnimationSource } from "@/scene/createAnimationSource";

import { readAsset } from "@/data/readAsset";
import { resolveRectLayout } from "./resolveRectLayout";
import { SceneSlotMesh } from "./SceneSlotMesh";
import { captureScreenshot } from "@/scene/captureScreenshot";
import { createStandingAnimationSource } from "@/scene/createStandingAnimationSource";
import { LayeredSpine } from "./LayeredSpine";
import { createSceneLayers, type SceneLayers } from "@/scene/createSceneLayers";
import { parseSpineSkeleton } from "./parseSpineSkeleton";
import { bindCanvasGestures } from "@/scene/bindCanvasGestures";
import { clampCanvasZoom } from "@/scene/clampCanvasZoom";
import { seekStandingAnimation } from "./seekStandingAnimation";
import { ALPHA_MODES, Application, BaseTexture, Container, extensions, type FederatedPointerEvent } from "pixi.js";
import { DarkTintRenderer, SpineTexture, TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

extensions.add(DarkTintRenderer);

export interface StandingPlayer {
    animations: string[];
    readonly layers: SceneLayers;
    readonly zoom: number;
    dispose(): void;
    setAnimation(name: string): void;
    setPlaying(value: boolean): void;
    setSpeed(value: number): void;
    zoomBy(factor: number): void;
    resetView(): void;
    capture(options: ScreenshotOptions): Promise<Blob>;
    createExport(options: ScreenshotOptions, signal: AbortSignal): Promise<AnimationSource>;
    seek(time: number): void;
}

export interface StandingPlaybackSnapshot {
    time: number;
    duration: number | null;
}

export async function createStandingPreview(
    host: HTMLElement,
    scene: StandingScene,
    signal: AbortSignal,
    onInteract?: () => boolean | void,
    onZoomChange?: (value: number) => void,
    onChange?: (value: StandingPlaybackSnapshot) => void
): Promise<StandingPlayer> {
    const controller = new AbortController();
    const textures: BaseTexture[] = [];
    let atlas: TextureAtlas | undefined;
    let app: Application<HTMLCanvasElement> | undefined;
    let observer: ResizeObserver | undefined;
    let onVisibility: (() => void) | undefined;
    let removeInteraction: (() => void) | undefined;
    let disposed = false;
    let playing = true;
    let speed = 1;
    let selectedAnimation = "";
    let layers: SceneLayers | undefined;
    let seekTime: number | undefined;

    function dispose() {
        if (disposed)
            return;

        disposed = true;

        controller.abort();
        signal.removeEventListener("abort", dispose);
        observer?.disconnect();
        removeInteraction?.();

        if (onVisibility)
            document.removeEventListener("visibilitychange", onVisibility);

        layers?.dispose();

        app?.destroy(true, {
            children: true,
            texture: false,
            baseTexture: false
        });
        app = undefined;

        atlas?.dispose();
        atlas = undefined;

        for (const texture of textures)
            texture.destroy();

        textures.length = 0;
    }

    signal.addEventListener("abort", dispose, { once: true });

    try
    {
        signal.throwIfAborted();

        const { media, component } = scene;
        const [binary, atlasBytes] = await Promise.all([
            readAsset(media.skeleton, controller.signal),
            readAsset(media.atlas, controller.signal)
        ]);

        controller.signal.throwIfAborted();
        atlas = new TextureAtlas(new TextDecoder().decode(atlasBytes));

        const pageNames = new Set(atlas.pages.map((page) => page.name));
        if (pageNames.size !== atlas.pages.length ||
            pageNames.size !== Object.keys(media.pages).length)
            throw new Error("Atlas pages do not match scene media.");

        for (const page of atlas.pages)
        {
            if (!Object.prototype.hasOwnProperty.call(media.pages, page.name))
                throw new Error(`Atlas page not declared: ${page.name}`);

            const bytes = await readAsset(media.pages[page.name], controller.signal);
            const blob = new Blob([bytes]);
            controller.signal.throwIfAborted();

            const objectUrl = URL.createObjectURL(blob);
            const image = new Image();
            image.src = objectUrl;

            try
            {
                await image.decode();
            }
            finally
            {
                URL.revokeObjectURL(objectUrl);
            }

            controller.signal.throwIfAborted();

            if (!Number.isSafeInteger(page.width) || page.width <= 0 ||
                !Number.isSafeInteger(page.height) || page.height <= 0)
                throw new Error(`Invalid atlas page dimensions: ${page.name}`);

            if (image.naturalWidth <= 0 || image.naturalHeight <= 0)
                throw new Error(`Invalid texture dimensions: ${page.name}`);

            const texture = new BaseTexture(image, {
                alphaMode: page.pma ? ALPHA_MODES.PMA : ALPHA_MODES.UNPACK
            });

            textures.push(texture);

            const spineTexture = SpineTexture.from(texture);
            const uvSize = new Image(page.width, page.height);

            spineTexture.getImage = () => uvSize;
            page.setTexture(spineTexture);
        }

        const data = parseSpineSkeleton(binary, atlas, media.format, media.parseScale);
        if (data.version !== media.version)
            throw new Error(`Spine version mismatch: ${data.version}`);

        const animationName = (name: string) => scene.animationMap?.[name] ?? name;
        const startupSequence = component.startupSequence ?? [{
            animation: component.initialAnimation,
            loop: component.initialLoop
        }];

        for (const entry of startupSequence)
        {
            if (!data.findAnimation(entry.animation))
                throw new Error(`Animation not found: ${entry.animation}`);
        }

        if (!data.findSkin(component.skin))
            throw new Error(`Skin not found: ${component.skin}`);

        const application = new Application<HTMLCanvasElement>({
            autoStart: false,
            sharedTicker: false,
            backgroundAlpha: 0,
            antialias: true,
            autoDensity: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2)
        });

        app = application;
        host.appendChild(application.view);

        const spine = new LayeredSpine(data, {
            autoUpdate: false,
            slotMeshFactory: () => new SceneSlotMesh()
        });

        const camera = new Container();
        const canvasRoot = new Container();

        application.stage.addChild(camera);
        camera.addChild(canvasRoot);

        const view = { x: 0, y: 0, zoom: 1 };

        function updateCamera(width = host.clientWidth, height = host.clientHeight, currentCamera = true, render = true) {
            camera.pivot.set(width / 2, height / 2);
            camera.position.set(
                width / 2 + (currentCamera ? view.x * width / Math.max(1, host.clientWidth) : 0),
                height / 2 + (currentCamera ? view.y * height / Math.max(1, host.clientHeight) : 0)
            );
            camera.scale.set(currentCamera ? view.zoom : 1);

            if (render)
            {
                application.render();
                onZoomChange?.(view.zoom);
            }
        }

        function zoomBy(factor: number) {
            if (disposed)
                return;

            if (!Number.isFinite(factor) || factor <= 0)
                throw new Error("Invalid zoom factor.");

            view.zoom = clampCanvasZoom(view.zoom * factor);
            updateCamera();
        }

        function resetView() {
            if (disposed)
                return;

            Object.assign(view, { x: 0, y: 0, zoom: 1 });
            updateCamera();
        }

        let parent = canvasRoot;
        const containers = scene.nodes.map((node) => {
            const container = new Container();
            container.alpha = node.opacity;
            container.visible = node.active;

            parent.addChild(container);
            parent = container;

            return container;
        });

        parent.addChild(spine);
        spine.scale.set(scene.referencePixelsPerUnit * component.renderScale);

        spine.skeleton.setSkinByName(component.skin);
        spine.skeleton.setSlotsToSetupPose();
        spine.skeleton.scaleX = component.flipX ? -1 : 1;
        spine.skeleton.scaleY = component.flipY ? -1 : 1;

        const { r, g, b, a } = component.color;
        spine.skeleton.color.set(r, g, b, a);
        spine.visible = component.enabled;
        spine.state.data.defaultMix = media.defaultMixSeconds;

        for (const mix of media.mixes)
            spine.state.data.setMix(mix.from, mix.to, mix.seconds);

        function snapshot(): StandingPlaybackSnapshot {
            const entry = spine.state.getCurrent(0);
            const duration = entry ? entry.animationEnd - entry.animationStart : 0;

            return {
                time: seekTime ?? (entry ? entry.getAnimationTime() - entry.animationStart : 0),
                duration
            };
        }

        function setAnimation(name: string) {
            if (disposed)
                return;

            name = animationName(name);

            if (name && !data.findAnimation(name))
                throw new Error(`Animation not found: ${name}`);

            selectedAnimation = name;
            seekTime = undefined;

            spine.state.clearTracks();
            spine.skeleton.setToSetupPose();
            spine.skeleton.physicsConstraints.forEach((constraint) => constraint.reset());

            const sequence = name
                ? [{ animation: name, loop: true }]
                : startupSequence;

            sequence.forEach((entry, index) => {
                if (index === 0)
                    spine.state.setAnimation(0, entry.animation, entry.loop);
                else
                    spine.state.addAnimation(0, entry.animation, entry.loop, 0);
            });

            spine.update(0);
            application.render();
            onChange?.(snapshot());
        }

        layers = createSceneLayers(application);
        layers.bind(new Map([["export-spine", spine]]));

        setAnimation("");

        let gesture: { id: number; x: number; y: number } | undefined;

        function clearGesture() {
            gesture = undefined;
        }

        spine.eventMode = "static";
        spine.on("pointerdown", (event: FederatedPointerEvent) => {
            gesture = event.button === 0 && event.isPrimary
                ? { id: event.pointerId, x: event.clientX, y: event.clientY }
                : undefined;
        });

        spine.on("pointertap", (event: FederatedPointerEvent) => {
            const click = gesture;
            gesture = undefined;

            const current = spine.state.getCurrent(0);
            const idleName = animationName("idle");
            const motionName = animationName("motion");
            const motion = data.findAnimation(motionName);

            if (
                layers!.state.picking || !playing || !click || click.id !== event.pointerId ||
                Math.hypot(event.clientX - click.x, event.clientY - click.y) > 8 ||
                current?.animation?.name !== idleName || current.next || !motion ||
                !data.findAnimation(idleName) || onInteract?.() === false
            )
            {
                return;
            }

            spine.state.setAnimation(0, motionName, false);
            spine.state.addAnimation(0, idleName, true, motion.duration);

            seekTime = undefined;
            onChange?.(snapshot());
        });

        const removeGestures = bindCanvasGestures(application.view, view, updateCamera, () => {
            gesture = undefined;
            layers?.cancelGesture();
        });

        window.addEventListener("pointerup", clearGesture);
        window.addEventListener("pointercancel", clearGesture);
        window.addEventListener("blur", clearGesture);

        removeInteraction = () => {
            removeGestures();
            window.removeEventListener("pointerup", clearGesture);
            window.removeEventListener("pointercancel", clearGesture);
            window.removeEventListener("blur", clearGesture);
            gesture = undefined;
        };

        function layout(width: number, height: number, currentCamera: boolean) {
            const orientation = width >= height ? "landscape" : "portrait";
            const profile = scene.layoutProfiles.find((value) => value.orientation === orientation);
            const referenceSize = profile?.referenceSize ?? scene.referenceSize;
            const xRatio = width / referenceSize.x;
            const yRatio = height / referenceSize.y;
            const fit = scene.screenMatch === "expand"
                ? Math.min(xRatio, yRatio)
                : Math.max(xRatio, yRatio);

            canvasRoot.position.set(width / 2, height / 2);
            canvasRoot.scale.set(fit);

            let parentSize = { x: width / fit, y: height / fit };
            let parentPivot = { x: 0.5, y: 0.5 };

            scene.nodes.forEach((node, index) => {
                const layout = profile?.nodeLayouts[node.id] ?? node.layout;
                const resolved = resolveRectLayout(layout, parentSize, parentPivot);
                const container = containers[index];

                container.position.set(resolved.position.x, -resolved.position.y);
                container.scale.set(layout.scale.x, layout.scale.y);
                container.rotation = -layout.rotationDegrees * Math.PI / 180;

                parentSize = resolved.size;
                parentPivot = layout.pivot;
            });

            updateCamera(width, height, currentCamera, false);
        }

        function resize() {
            if (disposed)
                return;

            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);

            application.renderer.resize(width, height);
            layout(width, height, true);
            application.render();
        }

        observer = new ResizeObserver(resize);
        observer.observe(host);
        resize();

        application.ticker.add(() => {
            spine.update(Math.min(application.ticker.deltaMS / 1000, 0.05) * speed);
            seekTime = undefined;
            onChange?.(snapshot());
        });

        onVisibility = () => {
            if (document.hidden || !playing)
                application.stop();
            else
                application.start();
        };

        document.addEventListener("visibilitychange", onVisibility);
        application.render();
        onVisibility();

        return {
            animations: scene.animationMap ? Object.keys(scene.animationMap) : data.animations.map((animation) => animation.name),
            layers,
            get zoom() {
                return view.zoom;
            },
            dispose,
            setAnimation,
            seek(time) {
                if (disposed)
                    return;

                seekStandingAnimation(spine, time);
                seekTime = time;

                application.render();
                onChange?.(snapshot());
            },
            setPlaying(value) {
                if (disposed)
                    return;

                playing = value;
                onVisibility?.();
            },
            setSpeed(value) {
                if (!Number.isFinite(value) || value < 0.1 || value > 4)
                    throw new Error("Invalid animation speed.");

                speed = value;
            },
            zoomBy,
            resetView,
            capture(options) {
                if (disposed)
                    throw new Error("Standing player has been disposed.");

                return captureScreenshot(application, options, () => layout(options.width, options.height, options.currentCamera), resize);
            },
            async createExport(options, selection) {
                if (disposed)
                    throw new Error("The standing player is unavailable.");

                return createStandingAnimationSource(
                    scene,
                    data,
                    selectedAnimation,
                    options,
                    {
                        x: view.x / Math.max(1, host.clientWidth),
                        y: view.y / Math.max(1, host.clientHeight),
                        zoom: view.zoom
                    },
                    [controller.signal, selection],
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
