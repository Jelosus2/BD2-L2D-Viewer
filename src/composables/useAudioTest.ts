import type { MediaFile } from "@/types/media";
import type { Ref } from "vue";

import { readAsset } from "@/data/readAsset";
import { createVolumeControl } from "@/audio/createVolumeControl";
import { onBeforeUnmount, ref, watch } from "vue";

export function useAudioTest(file: Readonly<Ref<MediaFile | undefined>>, volume: Readonly<Ref<number>>, enabled: Readonly<Ref<boolean>>) {
    const state = ref<"idle" | "loading" | "playing">("idle");
    const error = ref("");
    const cache = new Map<string, AudioBuffer>();

    let request: AbortController | undefined;
    let context: AudioContext | undefined;
    let control: ReturnType<typeof createVolumeControl> | undefined;
    let source: AudioBufferSourceNode | undefined;

    function stop() {
        request?.abort();
        request = undefined;

        if (source)
        {
            source.onended = null;
            source.stop();
            source.disconnect();
            source = undefined;
        }

        control?.dispose();
        control = undefined;

        if (context && context.state !== "closed")
            void context.close().catch(() => {});

        context = undefined;
        state.value = "idle";
    }

    async function play() {
        stop();

        error.value = "";
        const selected = file.value;

        if (!enabled.value || !selected)
            return;

        const current = new AbortController();
        request = current;
        state.value = "loading";

        try
        {
            const audio = new AudioContext();
            context = audio;
            control = createVolumeControl(audio, volume.value);

            const key = `${selected.sha256}:${audio.sampleRate}`;
            const [, buffer] = await Promise.all([
                audio.resume(),
                cache.get(key) ?? readAsset(selected, current.signal).then(bytes => audio.decodeAudioData(bytes))
            ]);

            current.signal.throwIfAborted();
            cache.set(key, buffer);

            if (cache.size > 3)
                cache.delete(cache.keys().next().value!);

            source = audio.createBufferSource();
            source.buffer = buffer;
            source.connect(control!.output);
            source.onended = stop;
            state.value = "playing";
            source.start();
        }
        catch (reason)
        {
            if (request === current && !current.signal.aborted)
            {
                stop();
                error.value = reason instanceof Error ? reason.message : String(reason);
            }
        }
    }

    watch(volume, value => control?.setVolume(value));
    watch([file, enabled], () => {
        stop();
        error.value = "";
    }, { flush: "sync" });

    onBeforeUnmount(stop);

    return { state, error, play, stop };
}
