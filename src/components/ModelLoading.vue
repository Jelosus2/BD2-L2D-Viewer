<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";

defineProps<{
    error: string
}>();

defineEmits<{
    retry: []
}>();

const visible = ref(false);
const imageFailed = ref(false);
const imageReady = ref(false);

const imageUrl = `${import.meta.env.BASE_URL}assets/ui/loading-circle.png`;
const timer = window.setTimeout(() => {
    visible.value = true;
}, 150);

let disposed = false;

async function imageLoaded(event: Event) {
    const image = event.currentTarget;
    if (!(image instanceof HTMLImageElement))
        return;

    try
    {
        await image.decode();

        if (!disposed)
            imageReady.value = true;
    }
    catch
    {
        if (!disposed)
            imageFailed.value = true;
    }
}

onBeforeUnmount(() => {
    disposed = true;
    window.clearTimeout(timer);
});
</script>

<template>
    <div class="model-loading absolute inset-0 z-20" role="status" aria-live="polite">
        <div v-if="error" class="loading-error">
            <span>{{ error }}</span>
            <button type="button" @click="$emit('retry')">Retry model</button>
        </div>
        <div
            v-else
            v-show="visible && (imageReady || imageFailed)"
            class="loading-content"
        >
            <span class="sr-only">Loading model…</span>
            <img
                v-if="!imageFailed"
                class="loading-circle"
                :src="imageUrl"
                width="64"
                height="64"
                alt=""
                decoding="async"
                fetchpriority="high"
                @error="imageFailed = true"
                @load="imageLoaded"
            >
            <span class="loading-caption" aria-hidden="true">
                Loading<span class="loading-dots"><span>.</span><span>.</span><span>.</span></span>
            </span>
        </div>
    </div>
</template>

<style scoped>
.model-loading {
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 20%);
}

.loading-content {
    position: relative;
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
}

.loading-caption {
    position: absolute;
    top: calc(100% + 0.75rem);
    left: 50%;
    transform: translateX(-50%);
    color: #dbeafe;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.18em;
    line-height: 1.5;
    text-transform: uppercase;
    white-space: nowrap;
    text-shadow: 0 0 12px rgb(96 165 250 / 35%);
}

.loading-dots > span {
    opacity: 0.25;
    animation: loading-dot 1.4s ease-in-out infinite;
}

.loading-dots > span:nth-child(2) {
    animation-delay: 0.2s;
}

.loading-dots > span:nth-child(3) {
    animation-delay: 0.4s;
}

.loading-circle {
    display: block;
    width: 64px;
    height: 64px;
    opacity: 0.705882;
    animation: server-wait 1.2s linear infinite;
}

.loading-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 1rem;
    background: #111827;
    min-width: 0;
    max-width: 100%;
}

.loading-error > span {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    white-space: pre-line;
    text-align: center;
}

@keyframes server-wait {
    to {
        transform: rotate(360deg);
    }
}

@keyframes loading-dot {
    0%,
    80%,
    100% {
        opacity: 0.25;
    }

    40% {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .loading-circle,
    .loading-dots > span {
        animation: none;
    }

    .loading-dots > span {
        opacity: 1;
    }
}
</style>
