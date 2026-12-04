import type { AnimationSource } from "./createAnimationSource";

export async function renderAnimationAudio(audio: AnimationSource["audio"], duration: number, speed: number, signal: AbortSignal): Promise<AudioBuffer> {
    signal.throwIfAborted();

    const context = new OfflineAudioContext(2, Math.ceil(duration * 48000), 48000);
    let count = 0;

    for (const cue of audio.cues)
    {
        if (cue.clipEndPolicy.mode === "fade")
            throw new Error("Audio fades require separate export support.");

        const buffer = audio.buffers.get(cue.mediaId)!;
        const length = Math.max(0, Math.min(buffer.duration - cue.offsetSeconds, cue.clipEndPolicy.mode === "stop" ? cue.sourceWindowSeconds : Infinity));
        const period = cue.repeatEverySeconds;

        for (let start = cue.start; start < duration * speed; start += period ?? Infinity)
        {
            if (++count > 20000)
                throw new Error("The export contains too many audio instances.");

            signal.throwIfAborted();
            if (length === 0)
                continue;

            const source = context.createBufferSource();
            const gain = context.createGain();
            source.buffer = buffer;
            source.playbackRate.value = speed;
            gain.gain.value = cue.gain;

            source.connect(gain);
            gain.connect(context.destination);
            source.start(start / speed, cue.offsetSeconds, length);
        }
    }

    const result = await context.startRendering();
    signal.throwIfAborted();

    return result;
}
