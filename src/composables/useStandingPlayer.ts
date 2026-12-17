import type { StandingPreviewEntry } from "@/data/loadStandingPreviewIndex";
import type { StandingVoices } from "@/audio/createStandingVoices";
import type { StandingPlayer, StandingPlaybackSnapshot } from "@/spine/createStandingPreview";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { StandingScene } from "@/data/loadStandingScene";
import type { ImportedSpinePreset } from "@/data/applyImportedSpine";
import type { Ref } from "vue";

import { loadStandingScene } from "@/data/loadStandingScene";
import { createStandingPreview } from "@/spine/createStandingPreview";
import { createStandingVoices } from "@/audio/createStandingVoices";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { applyImportedStanding } from "@/data/applyImportedSpine";
import { onBeforeUnmount, ref, shallowRef, watch } from "vue";

export function useStandingPlayer(
    host: Ref<HTMLDivElement | null>,
    entry: Readonly<Ref<StandingPreviewEntry | undefined>>,
    localScene?: Readonly<Ref<StandingScene | undefined>>,
    preset?: Readonly<Ref<ImportedSpinePreset | undefined>>
) {
    const store = useViewerStore();
    const settings = useSettingsStore();
    const status = ref("Loading");
    const error = ref("");
    const animations = ref<string[]>([]);
    const voiceLoading = ref(false);
    const layers = shallowRef<StandingPlayer["layers"]>();
    const zoom = ref(1);
    const state = ref<StandingPlaybackSnapshot>({ time: 0, duration: null });

    let controller: AbortController | undefined;
    let voiceController: AbortController | undefined;
    let player: StandingPlayer | undefined;
    let voices: StandingVoices | undefined;
    let voicesReady: Promise<void> | undefined;

    function close() {
        controller?.abort();
        controller = undefined;
        voiceController?.abort();
        voiceController = undefined;
        voices?.dispose();
        voices = undefined;
        voicesReady = undefined;
        player?.dispose();
        player = undefined;
        layers.value = undefined;
        zoom.value = 1;
        state.value = { time: 0, duration: null };

        animations.value = [];
        voiceLoading.value = false;
        status.value = "Loading";
    }

    function fail(reason: unknown, current: AbortController) {
        if (controller !== current || current.signal.aborted)
            return;

        close();

        error.value = reason instanceof Error ? reason.message : String(reason);
        status.value = "Failed";
    }

    async function loadVoices() {
        voiceController?.abort();
        voiceController = undefined;
        voices?.dispose();
        voices = undefined;
        voiceLoading.value = false;

        const current = controller;
        const lines = entry.value?.voices?.[settings.audioLanguage];

        if (!current || !player || !lines || !settings.loadAudio)
            return;

        const request = new AbortController();
        voiceController = request;
        voiceLoading.value = true;

        try
        {
            const created = await createStandingVoices(lines, request.signal, settings.volume);

            if (controller !== current || voiceController !== request || request.signal.aborted)
            {
                created.dispose();
                return;
            }

            created.setVolume(settings.volume);
            voices = created;
        }
        catch (reason)
        {
            if (voiceController === request && !request.signal.aborted)
                fail(reason, current);
        }
        finally
        {
            if (voiceController === request)
                voiceLoading.value = false;
        }
    }

    async function reload() {
        close();
        error.value = "";

        const element = host.value;
        const selected = entry.value;

        if (!element || !selected)
            return;

        const current = new AbortController();
        controller = current;

        try
        {
            const scene = localScene?.value ?? applyImportedStanding(await loadStandingScene(selected.catalogUrl, current.signal), preset?.value);
            scene.animationMap = selected.animationMap;

            current.signal.throwIfAborted();

            const created = await createStandingPreview(element, scene, current.signal, () => {
                if (controller !== current || current.signal.aborted || selected.voices && settings.loadAudio && !voices)
                    return false;

                void voices?.playNext().catch((reason) => fail(reason, current));
                return true;
            }, (value) => {
                if (controller === current && !current.signal.aborted)
                    zoom.value = value;
            }, (value) => {
                if (controller === current && !current.signal.aborted)
                    state.value = value;
            });

            if (controller !== current || current.signal.aborted)
            {
                created.dispose();
                return;
            }

            animations.value = created.animations;
            store.animation = created.animations.includes(store.animation) ? store.animation : "";

            player = created;

            created.setAnimation(store.animation);
            created.setSpeed(store.speed);
            created.setPlaying(store.playing);

            layers.value = created.layers;
            zoom.value = created.zoom;
            status.value = "Ready";

            await (voicesReady = loadVoices());
        }
        catch (reason)
        {
            fail(reason, current);
        }
    }

    const selectionVersion = ref(0);

    watch([entry, () => preset?.value], () => {
        close();
        selectionVersion.value++;
    }, { flush: "sync" });

    watch([host, selectionVersion], () => {
        void reload();
    }, { immediate: true, flush: "post" });

    watch([() => settings.audioLanguage, () => settings.loadAudio], () => { voicesReady = loadVoices(); });
    watch(() => store.animation, (name) => player?.setAnimation(name));
    watch(() => store.playing, (value) => player?.setPlaying(value));
    watch(() => store.speed, (value) => player?.setSpeed(value));
    watch(() => settings.volume, (value) => voices?.setVolume(value));

    onBeforeUnmount(close);

    return {
        status,
        error,
        animations,
        voiceLoading,
        layers,
        zoom,
        state,
        seek: (time: number) => player?.seek(time),
        reload,
        zoomBy: (factor: number) => {
            if (!player)
                return;

            player.zoomBy(factor);
            zoom.value = player.zoom;
        },
        resetView: () => {
            if (!player)
                return;

            player.resetView();
            zoom.value = player.zoom;
        },
        capture(options: ScreenshotOptions) {
            if (!player || status.value !== "Ready")
                throw new Error("The model is not ready for a screenshot.");

            return player.capture(options);
        },
        async createExport(options: ScreenshotOptions, signal: AbortSignal) {
            if (!player || status.value !== "Ready")
                throw new Error("The model is not ready for export.");

            const current = player;
            const request = voiceController;
            const language = settings.audioLanguage;
            const check = () => {
                signal.throwIfAborted();

                if (player !== current || voiceController !== request || settings.audioLanguage !== language)
                    throw new Error("The model or voice language changed. Reopen the export dialog.");
            };

            await voicesReady;
            check();

            const lines = await voices?.getExportLines(signal) ?? [];
            check();

            const source = await current.createExport(options, signal);

            try
            {
                check();

                return {
                    ...source,
                    audio: {
                        cues: lines.map(({ line, buffer }) => ({
                            id: `standing-voice-${line}`,
                            mediaId: `standing-voice-${line}`,
                            start: 0,
                            sourceWindowSeconds: buffer.duration,
                            offsetSeconds: 0,
                            gain: 1,
                            clipEndPolicy: { mode: "let-finish" as const }
                        })),
                        buffers: new Map(lines.map(({ line, buffer }) => [`standing-voice-${line}`, buffer])),
                        voiceLines: lines.map(({ line }) => ({
                            id: `standing-voice-${line}`,
                            label: `Line ${line} (${language === "JP_R18" ? "JP (R18)" : language})`
                        }))
                    }
                };
            }
            catch (error)
            {
                source.dispose();
                throw error;
            }
        },
        stopVoice: () => voices?.stop()
    };
}
