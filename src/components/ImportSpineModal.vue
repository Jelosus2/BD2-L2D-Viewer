<script setup lang="ts">
import type { ImportedSpine, SpineMatch } from "@/data/importSpineModel";

import { findSpineMatches, inspectSpineFiles } from "@/data/importSpineModel";
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";

const props = defineProps<{
    importModel: (model: ImportedSpine, match?: SpineMatch) => void
}>();

const emit = defineEmits<{
    close: []
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const files = ref<File[]>([]);
const name = ref("");
const model = shallowRef<ImportedSpine>();
const matches = ref<SpineMatch[]>([]);
const selected = ref(0);
const busy = ref(false);
const error = ref("");
const warning = ref("");

let request: AbortController | undefined;
let transferred = false;
let backdropPress = false;

async function choose(selectedFiles: File[]) {
    request?.abort();
    model.value?.dispose();

    model.value = undefined;
    files.value = selectedFiles;
    matches.value = [];
    selected.value = 0;
    error.value = warning.value = "";
    busy.value = false;

    if (files.value.length === 0)
        return;

    const current = new AbortController();
    request = current;
    busy.value = true;

    try
    {
        const created = await inspectSpineFiles(files.value, name.value, current.signal);
        model.value = created;

        try
        {
            const result = await findSpineMatches(created, current.signal);
            matches.value = result.matches;

            if (!result.matches.length && result.issues.length)
                warning.value = `${result.issues[0]} You can still import the model on its own.`;
        }
        catch (reason)
        {
            current.signal.throwIfAborted();

            warning.value = "BD2 matching is unavailable. You can still import the model on its own.";
            console.warn("Spine import matching:", reason);
        }
    }
    catch (reason)
    {
        if (!current.signal.aborted)
            error.value = reason instanceof Error ? reason.message : String(reason);
    }
    finally
    {
        if (request === current)
            busy.value = false;
    }
}

function accept(gameSettings: boolean) {
    if (!model.value || busy.value)
        return;

    try
    {
        if (name.value.trim())
        {
            model.value.scene.name = name.value.trim();
            model.value.entry.label = `${name.value.trim()} (Imported)`;
        }

        props.importModel(model.value, gameSettings ? matches.value[selected.value] : undefined);
        transferred = true;

        emit("close");
    }
    catch (reason)
    {
        error.value = reason instanceof Error ? reason.message : String(reason);
    }
}

function isBackdrop(event: MouseEvent) {
    const element = dialog.value;
    if (!element || event.target !== element)
        return false;

    const bounds = element.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
}

function rememberBackdropPress(event: PointerEvent) {
    backdropPress = event.button === 0 && isBackdrop(event);
}

function closeOnBackdrop(event: MouseEvent) {
    const startedOutside = backdropPress;
    backdropPress = false;

    if (startedOutside && isBackdrop(event))
        emit("close");
}

onMounted(() => dialog.value?.showModal());

onBeforeUnmount(() => {
    request?.abort();

    if (!transferred)
        model.value?.dispose();
});
</script>

<template>
    <dialog
        ref="dialog"
        class="spine-import"
        aria-labelledby="spine-import-title"
        @cancel.prevent="emit('close')"
        @pointerdown="rememberBackdropPress"
        @pointercancel="backdropPress = false"
        @click="closeOnBackdrop"
    >
        <header>
            <h2 id="spine-import-title">Import Spine model</h2>
            <button type="button" class="close" aria-label="Close import" @click="emit('close')">&times;</button>
        </header>
        <p>Choose a Spine 4.2 skeleton, its atlas and PNG images. Files stay in this browser session.</p>
        <label class="name">
            Name (optional)
            <input v-model="name" type="text" placeholder="Model name" :disabled="busy">
        </label>
        <div class="drop-zone" :aria-busy="busy" @dragover.prevent @drop.prevent="choose(Array.from($event.dataTransfer?.files ?? []))">
            <input ref="fileInput" type="file" multiple accept=".skel,.json,.atlas,.txt,.png" hidden @change="choose(Array.from(($event.target as HTMLInputElement).files ?? []))">
            <button type="button" :disabled="busy" @click="fileInput?.click()">Choose files</button>
            <span>or drop them here</span>
            <small>.skel or .json · .atlas · .png</small>
        </div>
        <ul v-if="files.length" class="file-list" aria-label="Selected files">
            <li v-for="(file, index) in files" :key="index">{{ file.name }}</li>
        </ul>
        <p v-if="busy" role="status">Checking model and BD2 matches…</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="warning" class="warning">{{ warning }}</p>
        <section v-if="model && !busy">
            <template v-if="matches.length">
                <h3>BD2 setup detected</h3>
                <p>Use its game framing, backgrounds and animation setup, or import it on its own.</p>
                <select v-model.number="selected" aria-label="BD2 setup">
                    <option v-for="(match, index) in matches" :key="`${match.ownerId}:${match.mode}:${match.skeletonSha256}`" :value="index">{{ match.label }}</option>
                </select>
            </template>
            <p v-else-if="!warning">Ready to import. No matching BD2 asset was found.</p>
        </section>
        <footer>
            <button type="button" :disabled="!model || busy" :class="{ primary: !matches.length }" @click="accept(false)">
                {{ matches.length ? "Import on its own" : "Import model" }}
            </button>
            <button v-if="matches.length" type="button" class="primary" :disabled="!model || busy" @click="accept(true)">Use game settings</button>
        </footer>
    </dialog>
</template>

<style scoped>
.spine-import {
    width: min(36rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 1.25rem;
    overflow-y: auto;
    border: 1px solid #475569;
    border-radius: 0.875rem;
    background: #111827;
    color: #f8fafc;
}

.spine-import::backdrop {
    background: rgb(0 0 0 / 65%);
}

header,
footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
}

h2 {
    font-size: 1.125rem;
    font-weight: 600;
}

p {
    margin: 0.75rem 0;
    color: #cbd5e1;
    font-size: 0.875rem;
}

button {
    padding: 0.5rem 0.75rem;
    border-radius: 0.375rem;
    background: #374151;
    cursor: pointer;
}

button:disabled {
    opacity: 0.5;
    cursor: default;
}

.close {
    padding: 0 0.5rem;
    background: transparent;
    font-size: 1.75rem;
}

.name {
    display: grid;
    gap: 0.375rem;
    margin: 1rem 0;
    font-size: 0.875rem;
}

input,
select {
    width: 100%;
    padding: 0.625rem;
    border: 1px solid #64748b;
    border-radius: 0.375rem;
    background: #1f2937;
    color: #f8fafc;
}

.drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 1.25rem;
    border: 1px dashed #64748b;
    border-radius: 0.625rem;
    color: #cbd5e1;
}

.file-list {
    max-height: 7rem;
    margin-top: 0.75rem;
    overflow-y: auto;
    color: #94a3b8;
    font-size: 0.75rem;
    overflow-wrap: anywhere;
}

.error {
    color: #fca5a5;
}

.warning {
    color: #fde68a;
}

footer {
    flex-wrap: wrap;
    justify-content: flex-end;
    margin-top: 1.25rem;
}

.primary {
    background: #4f35f4;
}
</style>
