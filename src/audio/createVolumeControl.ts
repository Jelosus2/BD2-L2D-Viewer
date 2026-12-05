export function createVolumeControl(context: BaseAudioContext, volume = 1) {
    const output = context.createGain();

    function setVolume(value: number) {
        if (!Number.isFinite(value) || value < 0 || value > 1)
            throw new Error("Volume must be between zero and one.");

        output.gain.value = value;
    }

    setVolume(volume);
    output.connect(context.destination);

    return {
        output,
        setVolume,
        dispose() {
            output.disconnect();
        }
    };
}
