<script setup lang="ts">
import type { SceneLayers } from "@/scene/createSceneLayers";

import { computed, ref, watch } from "vue";

const props = defineProps<{
    layers?: SceneLayers;
    disabled: boolean
}>();

const filter = ref("");

const items = computed(() => {
    const terms = filter.value.toLowerCase().trim().split(/\s+/).filter(Boolean);

    return (props.layers?.state.items ?? []).filter((item) => terms.every((term) => item.label.toLowerCase().includes(term)));
});

watch(() => props.layers, () => {
    filter.value = "";
});
</script>

<template>
    <div class="layer-panel flex min-h-0 flex-1 flex-col gap-2">
        <label class="flex flex-col gap-2">
            Layers
            <input v-model="filter" :disabled="disabled" type="search" placeholder="Filter layers..." aria-label="Filter layers">
        </label>
        <button type="button" :disabled="disabled" @click="layers?.reset()">Show all</button>
        <div class="min-h-0 flex-1 overflow-y-auto sidebar-scroll">
            <p v-if="!items.length">No layers found.</p>
            <label v-for="item in items" :key="item.id" :class="{ selected: layers?.state.selected === item.id }">
                <input type="checkbox" :disabled="disabled" :checked="!layers?.state.hidden.includes(item.id)" @change="layers?.setVisible(item.id, ($event.target as HTMLInputElement).checked)">
                <span :title="item.label">{{ item.label }}</span>
            </label>
        </div>
    </div>
</template>

<style scoped>
.layer-panel > label,
.layer-panel > button {
    flex-shrink: 0;
}

.layer-panel input[type="search"],
.layer-panel button {
    min-width: 0;
    padding: 0.5rem;
    border-radius: 0.25rem;
    background: #374151;
    color: white;
}

.layer-panel > div > label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem;
    border-radius: 0.25rem;
    cursor: pointer;
}

.layer-panel span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.layer-panel .selected {
    background: #374151;
}

@media (max-width: 1151px) {
    .layer-panel {
        flex: none;
    }

    .layer-panel > div {
        max-height: 10rem;
    }
}
</style>
