import type { CutsceneScene } from "@/data/loadCutsceneScene";
import type { VoiceLanguage } from "@/types/audio";

import { createTaskQueue } from "@/utils/createTaskQueue";
import { readAsset } from "@/data/readAsset";

const loadAudio = createTaskQueue(2);

export type CutsceneVoiceLanguage = VoiceLanguage;

export interface CutsceneAudioResources {
    buffers: ReadonlyMap<string, AudioBuffer>;
    dispose(): void;
}

export async function loadCutsceneAudio(
    scene: CutsceneScene,
    language: CutsceneVoiceLanguage,
    context: BaseAudioContext,
    signal: AbortSignal,
    cache?: Map<string, AudioBuffer>
): Promise<CutsceneAudioResources> {
    signal.throwIfAborted();

    if (!["JP", "JP_R18", "KR"].includes(language))
        throw new Error("Unsupported cutscene voice language.");

    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);

    signal.addEventListener("abort", abort, { once: true });

    const buffers = new Map<string, AudioBuffer>();
    const pending = new Map<string, Promise<AudioBuffer>>();

    try
    {
        await Promise.all(Object.entries(scene.media).map(async ([id, media]) => {
            if (media.kind !== "audio")
                return;

            if (media.role !== "voice" && media.role !== "effect")
                throw new Error(`Unsupported cutscene audio role: ${media.role}`);

            const variant = media.variants[media.role === "voice" ? language : "default"] ?? (media.role === "voice" && language === "JP_R18" ? media.variants.JP : undefined);
            if (media.role === "voice" && variant?.state === "unavailable" && ["native-language-disabled", "not-selected-language"].includes(variant.reason))
                return;

            if (variant?.state !== "ready")
                throw new Error(`Cutscene audio is not prepared: ${id}`);

            const key = `${variant.file.sha256}:${context.sampleRate}`;
            let buffer = cache?.get(key);

            if (!buffer)
            {
                let request = pending.get(key);

                if (!request)
                {
                    request = loadAudio(async () => {
                        controller.signal.throwIfAborted();
                        return context.decodeAudioData(await readAsset(variant.file, controller.signal));
                    });

                    pending.set(key, request);
                }

                buffer = await request;
            }

            controller.signal.throwIfAborted();

            if (Math.abs(buffer.duration - variant.durationSeconds) > 1 / buffer.sampleRate + 1e-9)
                throw new Error(`Decoded audio duration mismatch: ${id}`);

            buffers.set(id, buffer);

            if (cache)
            {
                cache.delete(key);
                cache.set(key, buffer);

                let bytes = [...cache.values()].reduce((sum, item) => sum + item.length * item.numberOfChannels * 4, 0);

                for (const [oldKey, item] of cache)
                {
                    if (bytes <= 64 * 1024 * 1024)
                        break;

                    cache.delete(oldKey);
                    bytes -= item.length * item.numberOfChannels * 4;
                }
            }
        }));

        controller.signal.throwIfAborted();

        return {
            buffers,
            dispose() {
                buffers.clear();
            }
        };
    }
    catch (error)
    {
        controller.abort(error);
        buffers.clear();

        throw error;
    }
    finally
    {
        signal.removeEventListener("abort", abort);
    }
}
