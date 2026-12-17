import type { CutscenePreviewEntry } from "@/data/loadCutscenePreviewIndex";
import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { CutscenePreview, CutscenePreviewSnapshot } from "@/scene/createCutscenePreview";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { ImportedSpinePreset } from "@/data/applyImportedSpine";
import type { Ref } from "vue";

import { loadCutsceneScene } from "@/data/loadCutsceneScene";
import { createCutscenePreview } from "@/scene/createCutscenePreview";
import { useSettingsStore } from "@/stores/settingsStore";
import { useViewerStore } from "@/stores/viewerStore";
import { applyImportedCutscene } from "@/data/applyImportedSpine";
import { applyLoadingPreferences } from "@/scene/applyLoadingPreferences";
import { onBeforeUnmount, ref, shallowRef, watch, computed } from "vue";

export function useCutscenePlayer(
    host: Ref<HTMLDivElement | null>,
    entry: Readonly<Ref<CutscenePreviewEntry | undefined>>,
    preset?: Readonly<Ref<ImportedSpinePreset | undefined>>,
    onComplete?: () => boolean
) {
    const settings = useSettingsStore();
    const store = useViewerStore();
    const status = ref("Loading");
    const error = ref("");
    const state = ref<CutscenePreviewSnapshot>({ time: 0, duration: null, playing: false });
    const selectionVersion = ref(0);
    const layers = shallowRef<CutscenePreview["layers"]>();
    const zoom = ref(1);
    const scenes = new Map<string, CutsceneScene>();
    const autoAdvance = computed(() => store.mode === "dating" && settings.autoAdvanceFatedGuests);

    let lifetime: AbortController | undefined;
    let request: AbortController | undefined;
    let element: HTMLElement | undefined;
    let player: CutscenePreview | undefined;
    let creating: Promise<CutscenePreview> | undefined;
    let currentScene: CutsceneScene | undefined;
    let appliedPreset: ImportedSpinePreset | undefined;
    let continuePlayback = false;

    function invalidate() {
        request?.abort();
        request = undefined;
        player?.pause();

        status.value = "Loading";
        state.value = { time: 0, duration: null, playing: false };
    }

    function close() {
        continuePlayback = false;
        request?.abort();
        request = undefined;
        lifetime?.abort();
        lifetime = undefined;
        player?.dispose();
        player = undefined;
        layers.value = undefined;
        zoom.value = 1;
        creating = undefined;
        currentScene = undefined;
        appliedPreset = undefined;
        element = undefined;
        scenes.clear();

        status.value = "Loading";
        state.value = { time: 0, duration: null, playing: false };
    }

    function fail(reason: unknown, current: AbortController) {
        if (request !== current || current.signal.aborted)
            return;

        close();

        error.value = reason instanceof Error ? reason.message : String(reason);
        status.value = "Failed";
    }

    async function control(action: (current: CutscenePreview) => void | Promise<void>) {
        const current = request;

        if (!player || !current || status.value !== "Ready")
            return;

        try
        {
            await action(player);
        }
        catch (reason)
        {
            fail(reason, current);
        }
    }

    async function load(preserve = false) {
        const continuation = continuePlayback && autoAdvance.value;
        continuePlayback = false;
        const previous = preserve && status.value === "Ready" ? { ...state.value } : undefined;

        invalidate();
        error.value = "";

        const target = host.value;
        const selected = entry.value;

        if (!target || !selected)
        {
            close();
            return;
        }

        if (element !== target)
            close();

        element = target;
        lifetime ??= new AbortController();

        const owner = lifetime;
        const current = new AbortController();
        const abort = () => current.abort(owner.signal.reason);

        owner.signal.addEventListener("abort", abort, { once: true });
        request = current;

        const language = settings.audioLanguage;

        try
        {
            const key = `${selected.catalogUrl}:${selected.variant}`;
            let scene = scenes.get(key);

            if (!scene)
            {
                scene = (await loadCutsceneScene(selected.catalogUrl, current.signal, selected.variant)).scene;
                current.signal.throwIfAborted();

                scenes.set(key, scene);

                if (scenes.size > 32)
                    scenes.delete(scenes.keys().next().value!);
            }
            else
            {
                scenes.delete(key);
                scenes.set(key, scene);
            }

            const selectedPreset = preset?.value;
            scene = applyLoadingPreferences(applyImportedCutscene(scene, selectedPreset), settings.loadBackgrounds, settings.loadAudio);

            current.signal.throwIfAborted();

            if (!creating)
            {
                creating = createCutscenePreview(target, scene, owner.signal, (snapshot) => {
                    if (lifetime === owner && status.value === "Ready")
                        state.value = snapshot;
                }, (reason) => {
                    if (lifetime === owner && request)
                        fail(reason, request);
                }, language, (value) => {
                    if (lifetime === owner && !owner.signal.aborted)
                        zoom.value = value;
                }, true, () => {
                    if (lifetime !== owner || status.value !== "Ready" || !autoAdvance.value)
                        return;

                    continuePlayback = true;

                    if (!onComplete?.())
                        continuePlayback = false;
                }).then((created) => {
                    if (lifetime !== owner || owner.signal.aborted)
                    {
                        created.dispose();
                        throw owner.signal.reason;
                    }

                    player = created;
                    return created;
                });
            }

            const created = await creating;
            current.signal.throwIfAborted();

            await created.setScene(scene, current.signal, language);
            current.signal.throwIfAborted();

            created.setSpeed(store.speed);
            created.setVolume(settings.volume);
            created.setLooping(settings.autoPlayAndLoop && !autoAdvance.value);
            created.setStopAfterCycle(autoAdvance.value);

            if (selectedPreset !== appliedPreset)
                created.resetView();

            appliedPreset = selectedPreset;

            if (previous && created.snapshot.duration !== null)
                created.seek(previous.time);

            currentScene = scene;
            state.value = created.snapshot;
            layers.value = created.layers;
            zoom.value = created.zoom;
            status.value = "Ready";

            if (continuation || (previous ? previous.playing : settings.autoPlayAndLoop))
                await created.play(true);
        }
        catch (reason)
        {
            fail(reason, current);
        }
        finally
        {
            owner.signal.removeEventListener("abort", abort);
        }
    }

    watch(() => store.selectedId, close, { flush: "sync" });

    watch([entry, () => preset?.value], () => {
        if (entry.value)
            invalidate();
        else
            close();

        selectionVersion.value++;
    }, { flush: "sync" });

    watch([host, selectionVersion, () => settings.audioLanguage, () => settings.loadBackgrounds, () => settings.loadAudio], (value, previous) => {
        const preserve = entry.value !== undefined && value[1] === previous?.[1] && value[0] === previous?.[0];
        const languageOnly = preserve && value[3] === previous?.[3] && value[4] === previous?.[4];

        if (languageOnly && status.value === "Ready" && currentScene?.timeline.audioCues.length === 0)
            return;

        void load(preserve);
    }, { immediate: true, flush: "post" });

    watch(() => store.speed, (value) => {
        void control((current) => current.setSpeed(value));
    });

    watch([() => settings.autoPlayAndLoop, autoAdvance], ([repeat, next]) => {
        void control((current) => {
            current.setLooping(repeat && !next);
            current.setStopAfterCycle(next);
        });
    });

    watch(() => settings.volume, (value) => player?.setVolume(value));

    onBeforeUnmount(close);

    return {
        status,
        error,
        state,
        layers,
        zoom,
        reload: () => {
            close();
            return load();
        },
        toggle: () => control((current) => state.value.playing ? current.pause() : current.play()),
        play: (automatic = false) => control((current) => current.play(automatic)),
        pause: () => control((current) => current.pause()),
        seek: (time: number, preview = false) => control((current) => current.seek(time, preview)),
        zoomBy: (factor: number) => {
            void control((current) => {
                current.zoomBy(factor);
                zoom.value = current.zoom;
            });
        },
        resetView: () => {
            void control((current) => {
                current.resetView();
                zoom.value = current.zoom;
            });
        },
        capture(options: ScreenshotOptions) {
            if (!player || status.value !== "Ready")
                throw new Error("The model is not ready for a screenshot.");

            return player.capture(options);
        },
        createExport(options: ScreenshotOptions, signal: AbortSignal) {
            if (!player || status.value !== "Ready")
                throw new Error("The model is not ready for export.");

            return player.createExport(options, signal);
        }
    };
}
