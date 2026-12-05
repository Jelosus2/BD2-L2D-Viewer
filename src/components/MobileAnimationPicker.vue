<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps<{
    options: ReadonlyArray<{ id: string; label: string }>;
    selected: string;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "select", id: string): void;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const list = ref<HTMLDivElement | null>(null);
const search = ref("");
const offset = ref(0);

const desktop = window.matchMedia("(min-width: 1152px)");

let drag: { id: number; y: number } | undefined;
let dismissFrame = 0;

const filtered = computed(() => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return props.options.filter((option) => terms.every((term) => option.label.toLowerCase().includes(term)));
});

function closeOnDesktop() {
    if (desktop.matches)
        emit("close");
}

function backdrop(event: MouseEvent) {
    if (event.target === dialog.value)
        emit("close");
}

function startDrag(event: TouchEvent) {
    if (event.touches.length !== 1 || (event.target as HTMLElement).closest("button"))
        return;

    const touch = event.touches[0];
    drag = { id: touch.identifier, y: touch.clientY };
}

function moveDrag(event: TouchEvent) {
    const touch = [...event.touches].find((item) => item.identifier === drag?.id);

    if (touch && drag)
        offset.value = Math.max(0, touch.clientY - drag.y);
}

function endDrag(event: TouchEvent) {
    if (!drag || ![...event.changedTouches].some((touch) => touch.identifier === drag?.id))
        return;

    drag = undefined;

    if (offset.value >= 72 && event.type !== "touchcancel")
    {
        dismissFrame = requestAnimationFrame(() => emit("close"));
        return;
    }

    offset.value = 0;
}

function moveFocus(event: KeyboardEvent) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
        return;

    const buttons = [...list.value!.querySelectorAll<HTMLButtonElement>("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));

    event.preventDefault();
    buttons[next]?.focus();
}

onMounted(async () => {
    desktop.addEventListener("change", closeOnDesktop);
    dialog.value!.showModal();

    await nextTick();

    list.value?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
});

onBeforeUnmount(() => {
    cancelAnimationFrame(dismissFrame);
    desktop.removeEventListener("change", closeOnDesktop);
    dialog.value?.close();
});
</script>

<template>
    <dialog
        id="mobile-animation-dialog"
        ref="dialog"
        class="animation-sheet"
        aria-labelledby="mobile-animation-title"
        @click="backdrop"
        @cancel.prevent="emit('close')"
    >
        <section class="sheet-panel" :style="{ transform: `translateY(${offset}px)` }">
            <header
                class="sheet-header"
                @touchstart="startDrag"
                @touchmove.prevent="moveDrag"
                @touchend="endDrag"
                @touchcancel="endDrag"
            >
                <span class="sheet-handle" aria-hidden="true"></span>
                <div class="sheet-heading">
                    <h2 id="mobile-animation-title">Animations <span>{{ options.length }}</span></h2>
                    <button type="button" class="sheet-close" aria-label="Close animations" @click="emit('close')">&times;</button>
                </div>
            </header>

            <div v-if="options.length > 8" class="sheet-search">
                <input v-model="search" type="search" placeholder="Search animations..." aria-label="Search animations">
            </div>

            <div ref="list" class="sheet-list" role="listbox" aria-label="Animations" @keydown="moveFocus">
                <button
                    v-for="option in filtered"
                    :key="option.id"
                    type="button"
                    role="option"
                    :aria-selected="selected === option.id"
                    @click="emit('select', option.id)"
                >
                    <span>{{ option.label }}</span>
                    <svg v-if="selected === option.id" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="m5 12 4 4L19 6" />
                    </svg>
                </button>
                <p v-if="!filtered.length" role="status">No animations found.</p>
            </div>
        </section>
    </dialog>
</template>

<style scoped>
.animation-sheet {
    position: fixed;
    inset: auto 0 0;
    width: 100%;
    max-width: 36rem;
    max-height: 76dvh;
    margin: 0 auto;
    padding: 0;
    overflow: visible;
    border: 0;
    background: transparent;
    color: #f1f5f9;
}

.animation-sheet::backdrop {
    background: rgb(0 0 0 / 55%);
}

.sheet-panel {
    display: flex;
    flex-direction: column;
    max-height: 76dvh;
    overflow: hidden;
    border: 1px solid #374151;
    border-bottom: 0;
    border-radius: 1.25rem 1.25rem 0 0;
    background: #111827;
    box-shadow: 0 -12px 40px rgb(0 0 0 / 30%);
    animation: sheet-enter 160ms ease-out;
}

.sheet-header {
    flex-shrink: 0;
    padding: 0.75rem 1rem 0;
    touch-action: none;
}

.sheet-handle {
    display: block;
    width: 2rem;
    height: 0.25rem;
    margin: 0 auto 0.5rem;
    border-radius: 1rem;
    background: #64748b;
}

.sheet-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.sheet-heading h2 {
    font-size: 1rem;
    font-weight: 600;
}

.sheet-heading h2 span {
    margin-left: 0.375rem;
    color: #94a3b8;
    font-size: 0.75rem;
    font-weight: 400;
}

.sheet-close {
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 0.5rem;
    color: #cbd5e1;
    font-size: 1.5rem;
}

.sheet-search {
    flex-shrink: 0;
    padding: 0.5rem 1rem;
}

.sheet-search input {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid #475569;
    border-radius: 0.625rem;
    background: #1f2937;
    font-size: 1rem;
}

.sheet-list {
    min-height: 0;
    padding: 0.5rem 0.75rem max(0.75rem, env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
}

.sheet-list button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    width: 100%;
    min-height: 3rem;
    padding: 0.75rem;
    border: 1px solid transparent;
    border-radius: 0.625rem;
    text-align: left;
    overflow-wrap: anywhere;
}

.sheet-list button[aria-selected="true"] {
    border-color: #8b5cf6;
    background: rgb(139 92 246 / 20%);
    color: #ddd6fe;
}

.sheet-list svg {
    flex: 0 0 1.125rem;
    width: 1.125rem;
    height: 1.125rem;
}

.sheet-list p {
    padding: 1.5rem 0.75rem;
    color: #94a3b8;
    text-align: center;
}

.sheet-close:focus-visible,
.sheet-search input:focus-visible,
.sheet-list button:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: -2px;
}

@keyframes sheet-enter {
    from {
        transform: translateY(2rem);
        opacity: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .sheet-panel {
        animation: none;
    }
}
</style>
