import type { AudioCue } from "@/types/audio";

export interface CutsceneAudioPlayback {
    readonly time: number;
    play(timeSeconds: number, speed?: number, reroll?: boolean): void;
    pause(): void;
    dispose(): void;
}

export function createCutsceneAudioPlayback(
    cues: readonly AudioCue[],
    buffers: ReadonlyMap<string, AudioBuffer>,
    context: BaseAudioContext,
    output: AudioNode = context.destination
): CutsceneAudioPlayback {
    const clips = cues.map((cue) => {
        const buffer = buffers.get(cue.mediaId);

        if (!buffer)
            throw new Error(`Missing cutscene audio buffer: ${cue.mediaId}`);
        if (cue.clipEndPolicy.mode === "fade")
            throw new Error("Cutscene audio fades require separate support.");

        const choice = cue.choices ? Math.floor(Math.random() * cue.choices.length) : 0;
        const selected = cue.choices?.[choice];
        const offset = selected?.offsetSeconds ?? cue.offsetSeconds;
        const length = selected?.durationSeconds ?? Math.max(0, buffer.duration - offset);
        const period = cue.repeatEverySeconds;

        if (period !== undefined && (!Number.isFinite(period) || period < 1 / 120 ||
            cue.start !== 0 || cue.offsetSeconds !== 0 || cue.clipEndPolicy.mode !== "let-finish" || length / period > 128))
        {
            throw new Error("Invalid repeating audio cadence or overlap.");
        }

        return {
            buffer,
            start: cue.start,
            offset,
            choices: cue.choices,
            choice,
            window: cue.sourceWindowSeconds,
            stop: cue.clipEndPolicy.mode === "stop",
            gain: cue.gain,
            duration: cue.clipEndPolicy.mode === "stop" ? Math.min(length, cue.sourceWindowSeconds) : length,
            period,
            next: 0
        };
    });

    const repeating = clips.filter((clip) => clip.period !== undefined);
    const voices = new Set<{ source: AudioBufferSourceNode; gain: GainNode }>();
    let position = 0;
    let rate = 1;
    let startedAt = 0;
    let running = false;
    let disposed = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let failure: { error: unknown } | undefined;

    function check() {
        if (disposed)
            throw new Error("Cutscene audio playback has been disposed.");
        if (failure)
            throw failure.error;
    }

    function time() {
        return position + (running ? Math.max(0, context.currentTime - startedAt) * rate : 0);
    }

    function release(voice: { source: AudioBufferSourceNode; gain: GainNode }) {
        voice.source.onended = null;
        voice.source.disconnect();
        voice.gain.disconnect();
        voices.delete(voice);
    }

    function stopVoices() {
        if (timer !== undefined)
        {
            clearInterval(timer);
            timer = undefined;
        }

        for (const voice of voices)
        {
            voice.source.stop();
            release(voice);
        }
    }

    function schedule(clip: typeof clips[number], start: number, current: number) {
        const end = start + clip.duration;
        if (current >= end)
            return;

        const source = context.createBufferSource();
        const gain = context.createGain();
        const voice = { source, gain };

        source.buffer = clip.buffer;
        source.playbackRate.value = rate;
        gain.gain.value = clip.gain;
        source.onended = () => release(voice);

        try
        {
            source.connect(gain);
            gain.connect(output);
            source.start(
                startedAt + Math.max(0, start - position) / rate,
                clip.offset + Math.max(0, current - start),
                end - Math.max(current, start)
            );
            voices.add(voice);
        }
        catch (error)
        {
            release(voice);
            throw error;
        }
    }

    function scheduleRepeats(current = time()) {
        const horizon = current + 0.2 * rate;

        for (const clip of repeating)
        {
            const period = clip.period!;
            clip.next = Math.max(clip.next, 0, Math.floor((current - clip.start - clip.duration) / period) + 1);
            let count = 0;

            while (clip.start + clip.next * period <= horizon)
            {
                if (++count > 256)
                    throw new Error("Repeating audio exceeds the scheduling budget.");

                schedule(clip, clip.start + clip.next * period, current);
                clip.next++;
            }
        }
    }

    return {
        get time() {
            if (failure)
                throw failure.error;

            return time();
        },
        play(timeSeconds, speed = rate, reroll = false) {
            check();

            if (!Number.isFinite(timeSeconds) || timeSeconds < 0)
                throw new Error("Invalid cutscene audio time.");
            if (!Number.isFinite(speed) || speed < 0.1 || speed > 4)
                throw new Error("Invalid cutscene audio speed.");
            if (context.state === "closed")
                throw new Error("Cutscene audio context has been closed.");

            stopVoices();

            if (reroll)
            {
                for (const clip of clips)
                {
                    if (!clip.choices || clip.choices.length < 2)
                        continue;

                    let index = Math.floor(Math.random() * (clip.choices.length - 1));
                    if (index >= clip.choice)
                        index++;

                    const selected = clip.choices[index];

                    clip.choice = index;
                    clip.offset = selected.offsetSeconds;
                    clip.duration = clip.stop ? Math.min(selected.durationSeconds, clip.window) : selected.durationSeconds;
                }
            }

            rate = speed;
            position = timeSeconds;
            startedAt = context.currentTime;
            running = true;

            try
            {
                for (const clip of clips)
                {
                    if (clip.period === undefined)
                        schedule(clip, clip.start, timeSeconds);
                    else
                        clip.next = Math.max(0, Math.floor((timeSeconds - clip.start - clip.duration) / clip.period) + 1);
                }

                scheduleRepeats(timeSeconds);

                if (repeating.length)
                {
                    timer = setInterval(() => {
                        if (!running || disposed)
                            return;

                        try
                        {
                            scheduleRepeats();
                        }
                        catch (error)
                        {
                            position = time();
                            running = false;
                            failure = { error };

                            stopVoices();
                        }
                    }, 50);
                }
            }
            catch (error)
            {
                position = time();
                running = false;

                stopVoices();
                throw error;
            }
        },
        pause() {
            check();

            position = time();
            running = false;

            stopVoices();
        },
        dispose() {
            if (disposed)
                return;

            position = time();
            running = false;
            disposed = true;

            stopVoices();

            repeating.length = 0;
            clips.length = 0;
        }
    };
}
