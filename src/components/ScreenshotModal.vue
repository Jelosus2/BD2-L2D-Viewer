<script setup lang="ts">
import type { ScreenshotOptions } from "@/scene/captureScreenshot";

import { validateScreenshotSize } from "@/scene/captureScreenshot";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = defineProps<{
    capture: (options: ScreenshotOptions) => Promise<Blob>;
    width: number;
    height: number;
    background: string;
    filename: string;
}>();

const emit = defineEmits<{
    close: []
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const width = ref(Math.min(4096, props.width));
const height = ref(Math.min(4096, props.height));
const transparent = ref(false);
const currentCamera = ref(true);
const preview = ref("");
const busy = ref(true);
const error = ref("");

let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const validation = computed(() => {
    try
    {
        validateScreenshotSize(width.value, height.value);
        return "";
    }
    catch (reason)
    {
        return reason instanceof Error ? reason.message : String(reason);
    }
});

function clearPreview() {
    if (preview.value)
        URL.revokeObjectURL(preview.value);

    preview.value = "";
}

function update() {
    const current = ++version;

    clearTimeout(timer);
    clearPreview();

    error.value = "";
    busy.value = !validation.value;

    if (validation.value)
        return;

    const options = {
        width: width.value,
        height: height.value,
        transparent: transparent.value,
        background: props.background,
        currentCamera: currentCamera.value
    };

    timer = setTimeout(async () => {
        try
        {
            const blob = await props.capture(options);

            if (version === current)
                preview.value = URL.createObjectURL(blob);
        }
        catch (reason)
        {
            if (version === current)
                error.value = reason instanceof Error ? reason.message : String(reason);
        }
        finally
        {
            if (version === current)
                busy.value = false;
        }
    }, 200);
}

function download() {
    if (!preview.value || busy.value || validation.value || error.value)
        return;

    const link = document.createElement("a");
    link.href = preview.value;
    link.download = `${props.filename}-${width.value}x${height.value}.png`;
    link.click();
}

watch([width, height, transparent, currentCamera], update);

onMounted(() => {
    dialog.value!.showModal();
    update();
});

onBeforeUnmount(() => {
    version++;

    clearTimeout(timer);
    clearPreview();
    dialog.value?.close();
});
</script>

<template>
    <Teleport to="body">
        <dialog
            ref="dialog"
            class="screenshot-dialog"
            aria-labelledby="screenshot-title"
            @cancel.prevent="emit('close')"
        >
            <header>
                <h2 id="screenshot-title">Screenshot</h2>
                <button
                    class="close-button"
                    type="button"
                    aria-label="Close screenshot"
                    @click="emit('close')"
                >
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        aria-hidden="true"
                    >
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>
            </header>

            <div class="preview" :aria-busy="busy">
                <img
                    v-if="preview"
                    :src="preview"
                    alt="Screenshot preview"
                    :width="width"
                    :height="height"
                >
                <p v-else role="status">{{ validation || error || "Preparing preview…" }}</p>
            </div>

            <div class="dimensions">
                <label>
                    Width (px)
                    <input v-model.number="width" type="number" min="1" max="4096" step="1">
                </label>
                <label>
                    Height (px)
                    <input v-model.number="height" type="number" min="1" max="4096" step="1">
                </label>
            </div>

            <div class="options">
                <label><input v-model="transparent" type="checkbox"> Transparent background</label>
                <label><input v-model="currentCamera" type="checkbox"> Use current camera</label>
            </div>

            <p class="hint">Scene backgrounds remain in transparent images.</p>

            <footer>
                <span>{{ width }} × {{ height }} px · PNG</span>
                <button
                    type="button"
                    :disabled="busy || !preview || !!validation || !!error"
                    @click="download"
                >
                    Download
                </button>
            </footer>
        </dialog>
    </Teleport>
</template>

<style scoped>
.screenshot-dialog {
    width: min(60rem, calc(100% - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 1rem;
    overflow-y: auto;
    border: 1px solid #4b5563;
    border-radius: 0.75rem;
    background: #111827;
    color: #f9fafb;
}

.screenshot-dialog::backdrop {
    background: rgb(0 0 0 / 75%);
}

header,
footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
}

h2 {
    font-size: 1.25rem;
    font-weight: 600;
}

.dimensions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    margin-top: 1rem;
}

.dimensions label {
    display: grid;
    gap: 0.375rem;
}

.dimensions input {
    width: 100%;
    min-width: 0;
    padding: 0.5rem;
    border: 1px solid #6b7280;
    border-radius: 0.25rem;
    background: #1f2937;
}

.options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
    margin-top: 1rem;
}

.options input {
    accent-color: #a78bfa;
}

.hint {
    margin: 0.75rem 0;
    color: #9ca3af;
    font-size: 0.875rem;
}

.preview {
    display: grid;
    place-items: center;
    min-height: 10rem;
    margin-top: 1rem;
    padding: 0.75rem;
    overflow: hidden;
    border-radius: 0.375rem;
    background: #0b1220;
}

.preview img {
    display: block;
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 50dvh;
    object-fit: contain;
    background-color: #374151;
    background-image: conic-gradient(#4b5563 25%, transparent 0 50%, #4b5563 0 75%, transparent 0);
    background-size: 1.25rem 1.25rem;
    outline: 1px solid #9ca3af;
    box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 35%);
}

.preview p {
    padding: 0.75rem;
    background: #111827;
}

footer {
    margin-top: 1rem;
    flex-wrap: wrap;
}

button {
    padding: 0.5rem 0.75rem;
    border-radius: 0.25rem;
    background: #4f35f4;
    cursor: pointer;
}

button:disabled {
    opacity: 0.45;
    cursor: default;
}

button:focus-visible,
input:focus-visible {
    outline: 2px solid #a5b4fc;
    outline-offset: 2px;
}

.close-button {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 2rem;
    height: 2rem;
    padding: 0;
    background: transparent;
    color: #d1d5db;
}

.close-button:hover {
    background: #374151;
    color: white;
}

.close-button svg {
    width: 1.25rem;
    height: 1.25rem;
}
</style>
