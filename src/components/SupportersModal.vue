<script setup lang="ts">
import KoFiIcon from "@/components/icons/KoFiIcon.vue";
import PatreonIcon from "@/components/icons/PatreonIcon.vue";

import { loadSupporters, type Supporters } from "@/data/loadSupporters";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const emit = defineEmits<{
    close: []
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const supporters = ref<Supporters | null>(null);
const loading = ref(true);
const error = ref("");
const search = ref("");

const groups = computed(() => [
    { title: "Patreon members", icon: PatreonIcon, members: supporters.value?.patreon ?? [], className: "patreon" },
    { title: "Ko-fi donors", icon: KoFiIcon, members: (supporters.value?.kofi ?? []).map(name => ({ name, tier: "" })), className: "kofi" }
].map(group => ({
    ...group,
    visible: group.members.filter(member => `${member.name} ${member.tier}`.toLowerCase().includes(search.value.trim().toLowerCase()))
})));

const updated = computed(() => supporters.value ? new Intl.DateTimeFormat("en", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
}).format(new Date(supporters.value.updatedAt)) : "");

let request: AbortController | undefined;
let backdropPress = false;

function isBackdrop(event: MouseEvent) {
    const element = dialog.value;
    if (!element || event.target !== element)
        return false;

    const bounds = element.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
}

function closeOnBackdrop(event: MouseEvent) {
    const startedOutside = backdropPress;
    backdropPress = false;

    if (startedOutside && isBackdrop(event))
        emit("close");
}

async function load() {
    request?.abort();

    const current = new AbortController();
    request = current;
    loading.value = true;
    error.value = "";

    try
    {
        supporters.value = await loadSupporters(current.signal);
    }
    catch
    {
        if (!current.signal.aborted)
            error.value = "The supporter list could not be loaded. Please try again.";
    }
    finally
    {
        if (request === current)
            loading.value = false;
    }
}

onMounted(() => {
    dialog.value?.showModal();
    void load();
});

onBeforeUnmount(() => {
    request?.abort();
    dialog.value?.close();
});
</script>

<template>
    <Teleport to="body">
        <dialog ref="dialog" class="supporters-dialog" aria-labelledby="supporters-title" @cancel.prevent="emit('close')"
            @keydown.stop @pointerdown="backdropPress = $event.button === 0 && isBackdrop($event)"
            @pointercancel="backdropPress = false" @click="closeOnBackdrop">
            <header>
                <div>
                    <h2 id="supporters-title">Supporters</h2>
                    <p>Thank you for helping keep the viewer growing!</p>
                </div>
                <button class="close" type="button" aria-label="Close supporters" autofocus @click="emit('close')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                        <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                </button>
            </header>

            <div class="content sidebar-scroll" :aria-busy="loading">
                <p v-if="loading" class="status" role="status">Loading supporters…</p>
                <div v-else-if="error" class="status" role="alert">
                    <p>{{ error }}</p>
                    <button class="retry" type="button" @click="load">Try again</button>
                </div>
                <template v-else>
                    <label class="search">
                        <span class="sr-only">Search supporters</span>
                        <input v-model="search" type="search" placeholder="Search supporters...">
                    </label>

                    <section v-for="group in groups" :key="group.title" :class="group.className">
                        <div class="group-heading">
                            <component :is="group.icon" aria-hidden="true" />
                            <h3>{{ group.title }}</h3>
                            <span class="count">{{ group.members.length }}</span>
                        </div>
                        <ul v-if="group.visible.length" class="names">
                            <li v-for="member in group.visible" :key="member.name">
                                <span>{{ member.name }}</span>
                                <span v-if="member.tier" class="tier">{{ member.tier }}</span>
                            </li>
                        </ul>
                        <p v-else class="empty">{{ search.trim() ? "No matching names." : "No supporters listed yet." }}</p>
                    </section>

                    <p class="updated">Supporters list updated {{ updated }}.</p>
                </template>
            </div>

            <footer>
                <span>Want to support future updates?</span>
                <div class="support-links">
                    <a href="https://ko-fi.com/jelosus1" target="_blank" rel="noopener noreferrer"><KoFiIcon />Ko-fi</a>
                    <a href="https://www.patreon.com/cw/jelosus1" target="_blank" rel="noopener noreferrer"><PatreonIcon />Patreon</a>
                </div>
            </footer>
        </dialog>
    </Teleport>
</template>

<style scoped>
.supporters-dialog {
    width: min(42rem, calc(100% - 1.5rem));
    max-height: calc(100dvh - 1.5rem);
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid #334155;
    border-radius: 1rem;
    background: #111827;
    color: #f1f5f9;
    box-shadow: 0 24px 80px rgb(0 0 0 / 40%);
}

.supporters-dialog[open] {
    display: flex;
    flex-direction: column;
}

.supporters-dialog::backdrop {
    background: rgb(0 0 0 / 75%);
}

header,
footer,
.group-heading,
.support-links,
.support-links a {
    display: flex;
    align-items: center;
    gap: 0.75rem;
}

header {
    justify-content: space-between;
    padding: 1.25rem;
    border-bottom: 1px solid #334155;
    background: linear-gradient(120deg, rgb(236 72 153 / 12%), transparent);
}

header,
footer {
    flex-shrink: 0;
}

h2 {
    font-size: 1.25rem;
    font-weight: 600;
}

header p,
.updated,
footer,
.empty {
    color: #94a3b8;
    font-size: 0.8125rem;
    line-height: 1.6;
}

header p {
    margin-top: 0.25rem;
}

.close {
    display: grid;
    flex-shrink: 0;
    width: 2.75rem;
    height: 2.75rem;
    place-items: center;
    border-radius: 0.5rem;
    color: #cbd5e1;
}

svg {
    width: 1.25rem;
    height: 1.25rem;
}

.close:hover,
.support-links a:hover,
.retry:hover {
    background: #374151;
    color: white;
}

.content {
    min-height: 0;
    padding: 1.25rem;
    overflow-y: auto;
    overscroll-behavior: contain;
}

.search {
    display: block;
    margin-bottom: 1rem;
}

.search input {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid #475569;
    border-radius: 0.625rem;
    background: #1f2937;
}

section {
    padding: 1rem;
    border: 1px solid #334155;
    border-radius: 0.75rem;
    background: rgb(30 41 59 / 60%);
}

section + section {
    margin-top: 1rem;
}

.patreon .group-heading {
    color: #fda4af;
}

.kofi .group-heading {
    color: #a5b4fc;
}

h3 {
    font-weight: 600;
}

.count {
    margin-left: auto;
    padding: 0.125rem 0.5rem;
    border-radius: 1rem;
    background: rgb(148 163 184 / 12%);
    font-size: 0.75rem;
}

.names {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem 1rem;
    margin-top: 1rem;
    list-style: none;
}

.names li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.625rem;
    min-width: 0;
    color: #e2e8f0;
    font-size: 0.875rem;
    overflow-wrap: anywhere;
}

.tier {
    max-width: 100%;
    padding: 0.125rem 0.5rem;
    border: 1px solid rgb(251 113 133 / 25%);
    border-radius: 1rem;
    background: rgb(251 113 133 / 10%);
    color: #fda4af;
    font-size: 0.75rem;
    line-height: 1.5;
}

.updated,
.empty {
    margin-top: 1rem;
}

.status {
    padding: 2rem 0;
    text-align: center;
}

.retry {
    margin-top: 1rem;
    padding: 0.5rem 1rem;
    border: 1px solid #475569;
    border-radius: 0.5rem;
}

footer {
    flex-wrap: wrap;
    justify-content: space-between;
    padding: 0.75rem 1.25rem;
    border-top: 1px solid #334155;
}

.support-links a {
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: 0.5rem;
    color: #e2e8f0;
}

button:focus-visible,
a:focus-visible,
input:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: 2px;
}

@media (max-width: 480px) {
    .names {
        grid-template-columns: 1fr;
    }
}
</style>
