<script setup lang="ts">
import type { StandingPreviewEntry } from "@/data/loadStandingPreviewIndex";

import PlayIcon from "@/components/icons/PlayIcon.vue";

import { useSettingsStore, type AudioLanguage } from "@/stores/settingsStore";
import { useAudioTest } from "@/composables/useAudioTest";
import { nextTick, onBeforeUnmount, onMounted, ref, computed } from "vue";

const props = defineProps<{
    testVoices?: StandingPreviewEntry["voices"]
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "language-change"): void;
    (event: "test-audio"): void;
}>();

const dialog = ref<HTMLElement | null>(null);

const store = useSettingsStore();

const testFile = computed(() => props.testVoices?.[store.audioLanguage]?.find(line => line.line === 1)?.file);
const audioTest = useAudioTest(testFile, computed(() => store.volume), computed(() => store.loadAudio));

const languageOptions: Array<{ value: AudioLanguage; label: string }> = [
    { value: "JP", label: "Japanese" },
    { value: "JP_R18", label: "Japanese (R18)" },
    { value: "KR", label: "Korean" }
];

function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape")
        emit("close");
}

function setAudioLanguage(language: AudioLanguage) {
    store.setAudioLanguage(language);
    emit("language-change");
}

function toggleAudioTest() {
    if (audioTest.state.value !== "idle")
    {
        audioTest.stop();
    }
    else
    {
        emit("test-audio");
        void audioTest.play();
    }
}

onMounted(() => {
    window.addEventListener("keydown", onKeyDown);
    void nextTick(() => dialog.value?.focus());
});

onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKeyDown);
});
</script>

<template>
    <Teleport to="body">
        <div
            class="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
            @click.self="emit('close')"
        >
            <section
                ref="dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="settings-title"
                tabindex="-1"
                class="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl border border-gray-700 bg-gray-900 text-gray-100 shadow-2xl outline-none sm:max-w-md sm:rounded-xl"
            >
                <header class="flex items-center justify-between border-b border-gray-700 px-5 py-4">
                    <div>
                        <h2 id="settings-title" class="text-lg font-semibold">Settings</h2>
                    </div>
                    <button
                        type="button"
                        class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-2xl leading-none text-gray-300 transition-colors hover:bg-gray-700/60 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
                        aria-label="Close settings" @click="emit('close')"
                    >
                        &times;
                    </button>
                </header>

                <div class="space-y-3 px-5 py-5 pb-7 sm:pb-5">
                    <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-700 bg-gray-800/60 p-4">
                        <input
                            type="checkbox"
                            class="mt-1 h-4 w-4 shrink-0 accent-indigo-400"
                            :checked="store.autoPlayAndLoop"
                            @change="store.setAutoPlayAndLoop(($event.target as HTMLInputElement).checked)"
                        >
                        <span>
                            <span class="block font-medium text-white">Autoplay and repeat</span>
                            <span class="mt-1 block text-sm text-gray-400">
                                Automatically play and repeat Ultimate and Fated Guest animations.
                            </span>
                        </span>
                    </label>
                    <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-700 bg-gray-800/60 p-4">
                        <input
                            type="checkbox"
                            class="mt-1 h-4 w-4 shrink-0 accent-indigo-400"
                            :checked="store.autoAdvanceFatedGuests"
                            @change="store.setAutoAdvanceFatedGuests(($event.target as HTMLInputElement).checked)"
                        >
                        <span>
                            <span class="block font-medium text-white">Play next Fated Guest animation</span>
                            <span class="mt-1 block text-sm text-gray-400">
                                Play each animation or loop cycle once, then continue through the list and return to the first entry. Takes priority over repeat for Fated Guests.
                            </span>
                        </span>
                    </label>
                    <fieldset class="space-y-3">
                        <legend class="mb-2 font-medium text-white">Loading</legend>

                        <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-700 bg-gray-800/60 p-4">
                            <input
                                type="checkbox"
                                class="mt-1 h-4 w-4 shrink-0 accent-indigo-400"
                                :checked="store.loadBackgrounds"
                                @change="store.setLoadBackgrounds(($event.target as HTMLInputElement).checked)"
                            >
                            <span>
                                <span class="block font-medium text-white">Load background image layers</span>
                                <span class="mt-1 block text-sm text-gray-400">
                                    Backgrounds embedded in Spine models still load. Masks and character effects are preserved.
                                </span>
                            </span>
                        </label>

                        <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-700 bg-gray-800/60 p-4">
                            <input
                                type="checkbox"
                                class="mt-1 h-4 w-4 shrink-0 accent-indigo-400"
                                :checked="store.loadAudio"
                                @change="store.setLoadAudio(($event.target as HTMLInputElement).checked)"
                            >
                            <span>
                                <span class="block font-medium text-white">Load audio</span>
                                <span class="mt-1 block text-sm text-gray-400">
                                    Voices and sound effects, including standing character voices. Turn off to skip their downloads.
                                </span>
                            </span>
                        </label>
                    </fieldset>
                    <fieldset class="rounded-lg border border-gray-700 bg-gray-800/60 p-4">
                        <legend class="px-1 font-medium text-white">Volume</legend>

                        <div class="flex items-center gap-3">
                            <input
                                type="range"
                                min="0"
                                max="100"
                                step="1"
                                aria-label="Volume"
                                :aria-valuetext="`${Math.round(store.volume * 100)}%`"
                                :value="Math.round(store.volume * 100)"
                                class="min-w-0 flex-1 cursor-pointer accent-indigo-400"
                                @input="store.setVolume(Number(($event.target as HTMLInputElement).value) / 100)"
                            >

                            <span class="w-10 text-right text-sm tabular-nums text-gray-300">
                                {{ Math.round(store.volume * 100) }}%
                            </span>

                            <button
                                type="button"
                                :disabled="!store.loadAudio || !testFile"
                                :aria-label="audioTest.state.value === 'idle' ? 'Play test voice' : 'Stop test voice'"
                                :title="audioTest.state.value === 'idle' ? 'Play test voice' : 'Stop test voice'"
                                :aria-busy="audioTest.state.value === 'loading'"
                                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-indigo-400/40 bg-indigo-500/20 text-indigo-100 transition-colors hover:bg-indigo-500/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                                @click="toggleAudioTest"
                            >
                                <PlayIcon v-if="audioTest.state.value === 'idle'" class="h-5 w-5" />

                                <svg v-else viewBox="0 0 24 24" class="h-5 w-5" fill="currentColor" aria-hidden="true">
                                    <rect x="6" y="6" width="12" height="12" rx="2" />
                                </svg>
                            </button>
                        </div>

                        <p class="mt-2 text-xs leading-relaxed text-gray-400">
                            {{ store.loadAudio ? "Test with Mamonir: Miracle Santa's first voice line in the selected language." : "Enable Load audio to test the volume." }}
                        </p>

                        <p v-if="audioTest.error.value" role="alert" class="mt-2 text-sm text-red-300">
                            {{ audioTest.error.value }}
                        </p>
                    </fieldset>
                    <fieldset>
                        <legend class="font-medium text-white">Audio language</legend>
                        <p class="mt-1 text-sm text-gray-400">Choose which voice language plays with character animations.</p>

                        <div class="mt-4 grid grid-cols-3 gap-2">
                            <label
                                v-for="option in languageOptions" :key="option.value"
                                class="relative flex min-h-20 cursor-pointer flex-col justify-center rounded-lg border px-2 py-3 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-400"
                                :class="store.audioLanguage === option.value
                                    ? 'border-indigo-400 bg-indigo-500/15 text-white'
                                    : 'border-gray-700 bg-gray-800/60 text-gray-300 hover:border-gray-500 hover:bg-gray-800'"
                            >
                                <input
                                    class="sr-only"
                                    type="radio"
                                    name="audio-language"
                                    :value="option.value"
                                    :checked="store.audioLanguage === option.value"
                                    @change="setAudioLanguage(option.value)"
                                />
                                <span class="text-base font-semibold">
                                    {{ option.value === "JP_R18" ? "JP (R18)" : option.value }}
                                </span>
                                <span class="mt-0.5 text-xs text-gray-400">
                                    {{ option.label }}
                                </span>
                                <span
                                    v-if="store.audioLanguage === option.value"
                                    class="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-indigo-400"
                                    aria-hidden="true"
                                />
                            </label>
                        </div>
                        <p class="mt-3 text-xs leading-relaxed text-gray-400">
                            Characters without dedicated R18 Japanese voices use their original Japanese voices.
                        </p>
                    </fieldset>
                </div>
            </section>
        </div>
    </Teleport>
</template>
