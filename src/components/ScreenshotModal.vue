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
            class="screenshot-dialog capture-dialog"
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

<style scoped src="../assets/captureModal.css"></style>
