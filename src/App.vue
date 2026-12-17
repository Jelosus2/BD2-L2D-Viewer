<script setup lang="ts">
import type { CutscenePreviewEntry } from "@/data/loadCutscenePreviewIndex";
import type { ScreenshotOptions } from "@/scene/captureScreenshot";
import type { ImportedSpine, SpineMatch } from "@/data/importSpineModel";
import type { ImportedSpinePreset } from "@/data/applyImportedSpine";

import unknownCharacterIcon from "@/assets/unknown-character.png";
import SettingsModal from "@/components/SettingsModal.vue";
import ModelLoading from "@/components/ModelLoading.vue";
import ScreenshotModal from "@/components/ScreenshotModal.vue";
import AnimationExportModal from "@/components/AnimationExportModal.vue";
import LayerPanel from "@/components/LayerPanel.vue";
import ImportSpineModal from "@/components/ImportSpineModal.vue";
import AnimationPicker from "@/components/AnimationPicker.vue";
import PlusIcon from "@/components/icons/PlusIcon.vue";
import KoFiIcon from "@/components/icons/KoFiIcon.vue";
import PatreonIcon from "@/components/icons/PatreonIcon.vue";
import SettingsIcon from "@/components/icons/SettingsIcon.vue";
import ChangelogIcon from "@/components/icons/ChangelogIcon.vue";
import GithubIcon from "@/components/icons/GithubIcon.vue";
import MenuIcon from "@/components/icons/MenuIcon.vue";
import MinusIcon from "@/components/icons/MinusIcon.vue";
import InspectAnimationIcon from "@/components/icons/InspectAnimationIcon.vue";
import LayerSelectIcon from "@/components/icons/LayerSelectIcon.vue";
import FullscreenIcon from "@/components/icons/FullscreenIcon.vue";
import PlayIcon from "@/components/icons/PlayIcon.vue";
import PauseIcon from "@/components/icons/PauseIcon.vue";
import HeartIcon from "@/components/icons/HeartIcon.vue";

import { loadStandingPreviewIndex, type StandingPreviewEntry } from "@/data/loadStandingPreviewIndex";
import { loadUltimateOptions } from "@/data/loadUltimateOptions";
import { loadFatedGuestOptions, type FatedGuestOption } from "@/data/loadFatedGuestOptions";
import { useStandingPlayer } from "@/composables/useStandingPlayer";
import { useCutscenePlayer } from "@/composables/useCutscenePlayer";
import { useViewerStore } from "@/stores/viewerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useCanvasFullscreen } from "@/composables/useCanvasFullscreen";
import { loadModelReleaseDates } from "@/data/loadModelReleaseDates";
import { loadContentRelease, type ContentBadge } from "@/data/loadContentRelease";
import { loadOtherPreviewIndex } from "@/data/loadOtherPreviewIndex";
import { loadCharacterVersions, characterVersions, isCharacterVersion, type CharacterVersion, type CharacterVersions } from "@/data/loadCharacterVersions";
import { loadCharacterIcons } from "@/data/loadCharacterIcons";
import { MIN_CANVAS_ZOOM } from "@/scene/clampCanvasZoom";
import { useFavoritesStore } from "@/stores/favoritesStore";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, nextTick, defineAsyncComponent } from "vue";

const ChangelogModal = defineAsyncComponent(() => import("@/components/ChangelogModal.vue"));
const SupportersModal = defineAsyncComponent(() => import("@/components/SupportersModal.vue"));
const siteHomeUrl = import.meta.env.BASE_URL;
const siteIconUrl = `${siteHomeUrl}favicon.ico`;
const seekStep = 0.001;

const host = ref<HTMLDivElement | null>(null);
const items = ref<StandingPreviewEntry[]>([]);
const aliases = ref<Record<string, string>>({});
const category = ref("all");
const catalogError = ref("");
const settingsOpen = ref(false);
const changelogOpen = ref(false);
const mobilePanel = ref<"controls" | "characters" | null>(null);
const background = ref("#1f2937");
const colorInput = ref<HTMLInputElement | null>(null);
const filtersDialog = ref<HTMLDialogElement | null>(null);
const ultimateById = ref(new Map<string, CutscenePreviewEntry[]>());
const ultimateOnly = ref(false);
const position = ref(0);
const scrubbing = ref(false);
const fatedById = ref(new Map<string, FatedGuestOption[]>());
const fatedOnly = ref(false);
const animationSearch = ref("");
const screenshotOpen = ref(false);
const screenshotSize = ref({ width: 1, height: 1 });
const animationExportOpen = ref(false);
const canvasFrame = ref<HTMLDivElement | null>(null);
const sidebarTab = ref("controls");
const controlsHidden = ref(false);
const showControlsButton = ref<HTMLButtonElement | null>(null);
const importOpen = ref(false);
const importedModels = shallowRef<ImportedSpine[]>([]);
const sortOrders = ref({ characters: "name-asc", other: "name-asc" });
const releaseDates = ref(new Map<string, string>());
const contentBadges = ref(new Map<string, ContentBadge>());
const librarySection = ref<"characters" | "other">("characters");
const searches = ref({ characters: "", other: "" });
const otherError = ref("");
const versionItems = shallowRef(new Map<string, CharacterVersions>());
const characterIcons = shallowRef(new Map<string, string>());
const animationPickerOpen = ref(false);
const supportersOpen = ref(false);
const favoritesOnly = ref(false);

const nameOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const viewerStore = useViewerStore();
const settingsStore = useSettingsStore();
const favoritesStore = useFavoritesStore();

let request: AbortController | undefined;
let scrubFrame: number | undefined;
let scrubPointer: number | undefined;
let resumeAfterScrub = false;
let nextScrubPreview = 0;

const selected = computed(() => items.value.find((item) => item.id === viewerStore.selectedId));
const importedById = computed(() => new Map(importedModels.value.map(model => [model.entry.id, model])));
const selectedImport = computed(() => importedById.value.get(viewerStore.selectedId));
const sourceId = computed(() => selectedImport.value?.preset?.ownerId ?? viewerStore.selectedId);
const versionDefinition = computed(() => versionItems.value.get(sourceId.value));
const ultimateOptions = computed(() => hasMode(viewerStore.selectedId, "ultimate")
    ? versionDefinition.value?.ultimate[viewerStore.characterVersion] ?? ultimateById.value.get(sourceId.value) ?? []
    : []);

const isUltimate = computed(() => viewerStore.mode === "ultimate");
const isDating = computed(() => viewerStore.mode === "dating");
const isCinematic = computed(() => viewerStore.mode !== "character");
const fatedOptions = computed(() => {
    const options = hasMode(viewerStore.selectedId, "dating")
        ? versionDefinition.value?.dating[viewerStore.characterVersion] ?? fatedById.value.get(sourceId.value) ?? []
        : [];

    return [...options].sort((a, b) => {
        if (a.animation === null)
            return b.animation === null ? 0 : -1;
        if (b.animation === null)
            return 1;

        return nameOrder.compare(a.animation, b.animation);
    });
});

const filteredFatedOptions = computed(() => {
    const terms = animationSearch.value.toLowerCase().trim().split(/\s+/).filter(Boolean);

    return fatedOptions.value.filter((option) => terms.every((term) => option.label.toLowerCase().includes(term)));
});

const standingSelection = computed(() => versionDefinition.value?.standing[viewerStore.characterVersion]);
const standingEntry = computed(() => {
    if (isCinematic.value || !selected.value)
        return undefined;

    const choice = standingSelection.value;

    return choice && Object.keys(choice.animations).length
        ? { ...selected.value, catalogUrl: choice.catalogUrl, animationMap: choice.animations }
        : selected.value;
});

const captureFilename = computed(() => ((selected.value?.label ?? "animation") +
    (viewerStore.characterVersion === "original" ? "" : `-${viewerStore.characterVersion}`))
    .replace(/[^a-z0-9_-]+/gi, "-"));

const cinematicEntry = computed(() => isDating.value
    ? fatedOptions.value.find((item) => item.id === viewerStore.fatedId)
    : isUltimate.value ? ultimateOptions.value.find((item) => item.id === viewerStore.ultimateId) : undefined);

const localScene = computed(() => selectedImport.value?.preset ? undefined : selectedImport.value?.scene);
const activePreset = computed<ImportedSpinePreset | undefined>(() => {
    const model = selectedImport.value;
    return model?.preset && model.preset.mode === viewerStore.mode ? { model, match: model.preset } : undefined;
});

const standing = useStandingPlayer(host, standingEntry, localScene, activePreset);
const cutscene = useCutscenePlayer(host, cinematicEntry, activePreset, advanceFatedAnimation);
const { active: fullscreen, toggle: toggleFullscreen } = useCanvasFullscreen(canvasFrame);

const { animations, voiceLoading } = standing;

const status = computed(() => isCinematic.value ? cutscene.status.value : standing.status.value);
const error = computed(() => isCinematic.value ? cutscene.error.value : standing.error.value);
const ready = computed(() => status.value === "Ready");
const playing = computed(() => isCinematic.value ? cutscene.state.value.playing : viewerStore.playing);
const duration = computed(() => isCinematic.value
    ? cutscene.state.value.duration ?? cutscene.state.value.cycleDuration ?? null
    : standing.state.value.duration);

const playbackTime = computed(() => {
    if (!isCinematic.value)
        return standing.state.value.time;

    const state = cutscene.state.value;
    const cycle = state.cycleDuration;

    return state.duration === null && cycle && state.time !== cycle
        ? state.time % cycle
        : state.time;
});

const player = {
    reload: () => isCinematic.value ? cutscene.reload() : standing.reload(),
    zoomBy: (factor: number) => isCinematic.value ? cutscene.zoomBy(factor) : standing.zoomBy(factor),
    resetView: () => isCinematic.value ? cutscene.resetView() : standing.resetView(),
    seek: (time: number, preview = false) => isCinematic.value ? cutscene.seek(time, preview) : standing.seek(time)
};

const filtered = computed(() => {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);

    return items.value.filter((item) => {
        if (favoritesOnly.value && !favoritesStore.allIds.has(item.id))
            return false;
        if ((item.kind === "other") !== (librarySection.value === "other"))
            return false;
        if (librarySection.value === "characters" && category.value !== "all" && item.kind !== category.value)
            return false;
        if (librarySection.value === "characters" && ultimateOnly.value && !hasMode(item.id, "ultimate"))
            return false;
        if (librarySection.value === "characters" && fatedOnly.value && !hasMode(item.id, "dating"))
            return false;

        const ownerId = sourceIdFor(item.id);
        const owner = items.value.find(value => value.id === ownerId);
        const oldIds = Object.keys(aliases.value).filter((id) => aliases.value[id] === ownerId);
        const text = `${item.label} ${item.group ?? ""} ${item.id} ${ownerId} ${owner?.label ?? ""} ${importedById.value.get(item.id)?.filename ?? ""} ${oldIds.join(" ")}`.toLowerCase();

        return terms.every((term) => text.includes(term));
    }).sort(compareEntries);
});

const layers = computed(() => isCinematic.value ? cutscene.layers.value : standing.layers.value);
const selectedLayer = computed(() => layers.value?.state.items.find((item) => item.id === layers.value?.state.selected)?.label ?? "");
const fullscreenAnimations = computed(() => isDating.value ? fatedOptions.value : isUltimate.value
    ? ultimateOptions.value.map((option) => ({ id: option.id, label: optionLabel(option) }))
    : [{ id: "", label: "Default playback" }, ...animations.value.map((name) => ({ id: name, label: name }))]);

const fullscreenAnimation = computed({
    get: () => isDating.value ? viewerStore.fatedId : isUltimate.value ? viewerStore.ultimateId : viewerStore.animation,
    set: (id: string) => {
        if (isDating.value)
            viewerStore.fatedId = id;
        else if (isUltimate.value)
            viewerStore.ultimateId = id;
        else
            viewerStore.animation = id;
    }
});

const zoom = computed(() => isCinematic.value ? cutscene.zoom.value : standing.zoom.value);
const search = computed({
    get: () => searches.value[librarySection.value],
    set: (value: string) => { searches.value[librarySection.value] = value; }
});

const sortOrder = computed({
    get: () => sortOrders.value[librarySection.value],
    set: (value: string) => { sortOrders.value[librarySection.value] = value; }
});

const selectedAnimationLabel = computed(() => fullscreenAnimations.value.find((option) => option.id === fullscreenAnimation.value)?.label ?? "Animation");
const selectedAnimationPosition = computed(() => fullscreenAnimations.value.findIndex(option => option.id === fullscreenAnimation.value) + 1);

function sourceIdFor(id: string) {
    return importedById.value.get(id)?.preset?.ownerId ?? id;
}

function hasMode(id: string, mode: "character" | "ultimate" | "dating") {
    const model = importedById.value.get(id);
    if (model)
        return (model.preset?.mode ?? "character") === mode;

    return mode === "character" || (mode === "ultimate" ? ultimateById.value : fatedById.value).has(id);
}

function versionEnabled(version: CharacterVersion) {
    const model = selectedImport.value;
    const match = model?.preset;
    const definition = versionDefinition.value;

    if (!model || !match || !definition)
        return true;

    const options = match.mode === "dating" ? definition.dating[version] : definition.ultimate[version];
    const choice = match.mode === "character"
        ? definition.standing[version]
        : options.find(option => option.id === (isDating.value ? viewerStore.fatedId : viewerStore.ultimateId)) ?? options[0];

    if (!choice)
        return false;
    if (!choice.requirements)
        return true;

    const required = choice.requirements[match.skeletonSha256];

    return required !== undefined &&
        required.animations.every(name => model.animations.includes(name)) &&
        required.skins.every(name => model.skins.includes(name)) &&
        required.bones.every(name => model.bones.includes(name)) &&
        (match.mode !== "character" || Object.values(definition.standing[version].animations).every(name => model.animations.includes(name)));
}

function selectModel(id: string) {
    librarySection.value = items.value.find(item => item.id === id)?.kind === "other" ? "other" : "characters";

    if (viewerStore.selectedId !== id)
    {
        viewerStore.select(id);
        const preset = importedById.value.get(id)?.preset;

        if (preset)
        {
            viewerStore.characterVersion = preset.characterVersion ?? "original";
            viewerStore.mode = preset.mode;

            if (preset.mode === "ultimate")
                viewerStore.ultimateId = preset.optionId;
            else if (preset.mode === "dating")
                viewerStore.fatedId = preset.optionId;
        }
    }

    mobilePanel.value = null;
}

function showLoenCelebrityBunny() {
    const id = "003203";
    if (!items.value.some(item => item.id === id && item.kind === "character"))
        return;

    selectModel(id);
    selectMode("character");

    viewerStore.animation = "";
    viewerStore.playing = true;
    search.value = "";

    resetFilters();
}

function importModel(model: ImportedSpine, match?: SpineMatch) {
    if (match)
    {
        const owner = items.value.find(item => item.id === match.ownerId && item.kind !== "custom");
        const options = match.mode === "ultimate"
            ? ultimateById.value.get(match.ownerId)
            : match.mode === "dating"
                ? fatedById.value.get(match.ownerId)
                : undefined;

        if (!owner || match.mode !== "character" && !options?.some(option => option.id === match.optionId))
            throw new Error("This BD2 setup is no longer available. Regenerate the model index.");

        model.preset = match;
        model.entry.catalogUrl = owner.catalogUrl;
        model.entry.voices = match.mode === "character" ? owner.voices : null;
    }

    importedModels.value = [...importedModels.value, model];
    items.value = [model.entry, ...items.value];
    selectModel(model.entry.id);

    search.value = "";
    resetFilters();
    mobilePanel.value = null;
}

function useOriginalModel() {
    const preset = selectedImport.value?.preset;
    if (!preset)
        return;

    const { mode, ultimateId, fatedId, animation } = viewerStore;

    selectModel(preset.ownerId);
    viewerStore.$patch({ mode, ultimateId, fatedId, animation });
}

function selectMode(value: string) {
    if (selectedImport.value && value !== (selectedImport.value.preset?.mode ?? "character"))
        return;

    animationSearch.value = "";

    if (value === "dating" && fatedOptions.value.length > 0)
    {
        viewerStore.fatedId = fatedOptions.value[0].id;
        viewerStore.mode = "dating";
    }
    else if (value === "ultimate" && ultimateOptions.value.length > 0)
    {
        viewerStore.ultimateId = ultimateOptions.value[0].id;
        viewerStore.mode = "ultimate";
    }
    else
    {
        viewerStore.mode = "character";
    }

    mobilePanel.value = null;
}

function optionLabel(option: CutscenePreviewEntry) {
    if (option.variant === "cutscene")
        return "Full cutscene";

    const loops = ultimateOptions.value.filter((item) => item.variant === "loop");
    return `Loop ${loops.findIndex((item) => item.id === option.id) + 1}`;
}

function selectUltimate(id: string) {
    viewerStore.ultimateId = id;
    mobilePanel.value = null;
}

function resetFilters() {
    category.value = "all";
    ultimateOnly.value = false;
    fatedOnly.value = false;
    favoritesOnly.value = false;
}

function toggle() {
    if (isCinematic.value)
        void cutscene.toggle();
    else
        viewerStore.playing = !viewerStore.playing;
}

function clearScrubbing() {
    if (scrubFrame !== undefined)
        cancelAnimationFrame(scrubFrame);

    scrubFrame = undefined;
    scrubPointer = undefined;
    resumeAfterScrub = false;
    nextScrubPreview = 0;
    scrubbing.value = false;

    window.removeEventListener("pointerup", finishPointerScrubbing);
    window.removeEventListener("pointercancel", finishPointerScrubbing);
    window.removeEventListener("blur", finishScrubbing);
}

function beginScrubbing(event?: PointerEvent) {
    if (event && (event.button !== 0 || !event.isPrimary))
        return;
    if (scrubbing.value || !ready.value || !duration.value)
        return;

    resumeAfterScrub = playing.value;
    position.value = playbackTime.value;
    scrubPointer = event?.pointerId;
    scrubbing.value = true;

    if (isCinematic.value)
    {
        void cutscene.pause();
    }
    else
    {
        viewerStore.playing = false;
        standing.stopVoice();
    }

    window.addEventListener("pointerup", finishPointerScrubbing);
    window.addEventListener("pointercancel", finishPointerScrubbing);
    window.addEventListener("blur", finishScrubbing);
}

function scrub(event: Event) {
    beginScrubbing();

    if (!scrubbing.value)
        return;

    const time = (event.target as HTMLInputElement).valueAsNumber;
    position.value = duration.value !== null && duration.value - time < seekStep ? duration.value : time;

    if (scrubFrame !== undefined)
        return;

    scrubFrame = requestAnimationFrame(previewScrub);
}

function previewScrub(now: number) {
    scrubFrame = undefined;

    if (!scrubbing.value || !ready.value)
        return;

    if (now < nextScrubPreview)
    {
        scrubFrame = requestAnimationFrame(previewScrub);
        return;
    }

    const start = performance.now();
    void player.seek(position.value, true);
    const cost = performance.now() - start;

    nextScrubPreview = performance.now() + Math.max(1000 / 30 - cost, cost);
}

function finishScrubbing() {
    if (!scrubbing.value)
        return;

    const time = position.value;
    const resume = resumeAfterScrub && ready.value && (!isCinematic.value || cutscene.state.value.duration === null || duration.value !== null && time < duration.value);

    clearScrubbing();
    void player.seek(time, true);

    if (resume)
    {
        if (isCinematic.value)
            void cutscene.play();
        else
            viewerStore.playing = true;
    }
}

function finishPointerScrubbing(event: PointerEvent) {
    if (scrubPointer === undefined || event.pointerId === scrubPointer)
        finishScrubbing();
}

async function initialize() {
    request?.abort();

    const current = new AbortController();
    request = current;
    catalogError.value = "";
    otherError.value = "";

    try
    {
        const index = await loadStandingPreviewIndex(current.signal);
        current.signal.throwIfAborted();

        const [options, fated, dates, release, other, portraits] = await Promise.all([
            loadUltimateOptions(index, current.signal),
            loadFatedGuestOptions(index, current.signal),
            loadModelReleaseDates(index, current.signal).catch(() => null),
            loadContentRelease(index, current.signal).catch(() => null),
            loadOtherPreviewIndex(current.signal).catch((reason) => {
                if (!current.signal.aborted)
                    otherError.value = reason instanceof Error ? reason.message : String(reason);

                return [];
            }),
            loadCharacterIcons(index, current.signal).catch(() => new Map<string, string>())
        ]);
        current.signal.throwIfAborted();

        const versions = await loadCharacterVersions({
            "standing-previews": index.revision,
            "cutscene-previews": options.cutsceneRevision,
            "ultimate-options": options.revision,
            "fated-guest-options": fated.revision
        }, index.items.map(item => item.id), current.signal);

        current.signal.throwIfAborted();

        versionItems.value = versions.items;
        characterIcons.value = portraits;
        releaseDates.value = dates ?? new Map<string, string>();
        contentBadges.value = release &&
            release.sources["character-version-options"] === versions.revision &&
            release.sources["ultimate-options"] === options.revision &&
            release.sources["cutscene-previews"] === options.cutsceneRevision &&
            release.sources["fated-guest-options"] === fated.revision
                ? release.badges
                : new Map<string, ContentBadge>();

        const params = new URLSearchParams(window.location.search);
        const id = params.get("char") ?? "";
        const canonical = index.aliases[id] ?? id;
        const requestedEntry = [...index.items, ...other].find(item => item.id === canonical);

        librarySection.value = requestedEntry?.kind === "other" ? "other" : "characters";

        const selectedId = requestedEntry?.id ?? index.items.slice().sort(compareEntries)[0].id;
        const requestedVersion = params.get("version");
        const characterVersion = requestedEntry && isCharacterVersion(requestedVersion)
            ? requestedVersion
            : "original";

        const choices = versions.items.get(selectedId)?.ultimate[characterVersion] ?? options.items.get(selectedId) ?? [];
        const requested = requestedEntry ? params.get("anim") : null;
        const mode = requestedEntry ? params.get("type") : null;
        const full = choices.find((item) => item.variant === "cutscene");
        const loop = choices.find((item) => item.variant === "loop");
        const choice = choices.find((item) => item.id === requested) ?? (requested === "loop" ? loop : full);
        const ultimate = mode === "ultimate" && choice !== undefined;
        const fatedChoices = versions.items.get(selectedId)?.dating[characterVersion] ?? fated.items.get(selectedId) ?? [];
        const fatedChoice = fatedChoices.find((item) => item.id === requested || item.animation === requested) ?? fatedChoices[0];
        const dating = mode === "dating" && fatedChoice !== undefined;

        viewerStore.$patch({
            selectedId,
            characterVersion,
            mode: dating ? "dating" : ultimate ? "ultimate" : "character",
            fatedId: dating ? fatedChoice.id : "",
            ultimateId: ultimate ? choice.id : "",
            animation: ultimate || dating ? "" : requested ?? ""
        });

        ultimateById.value = options.items;
        fatedById.value = fated.items;
        aliases.value = index.aliases;
        items.value = [...items.value.filter(item => item.kind === "custom"), ...index.items, ...other];
    }
    catch (reason)
    {
        if (!current.signal.aborted)
            catalogError.value = reason instanceof Error ? reason.message : String(reason);
    }
}

async function openCapture(kind: "screenshot" | "animation") {
    if (!ready.value)
        return;

    if (isCinematic.value)
        await cutscene.pause();
    else
        viewerStore.playing = false;

    mobilePanel.value = null;
    await nextTick();

    const canvas = host.value?.querySelector("canvas");
    if (!ready.value || !canvas)
        return;

    const resolution = Math.min(window.devicePixelRatio || 1, 2);

    screenshotSize.value = {
        width: Math.max(1, Math.round(host.value!.clientWidth * resolution)),
        height: Math.max(1, Math.round(host.value!.clientHeight * resolution))
    };
    screenshotOpen.value = kind === "screenshot";
    animationExportOpen.value = kind === "animation";
}

function capture(options: ScreenshotOptions) {
    return isCinematic.value ? cutscene.capture(options) : standing.capture(options);
}

function createExportSource(options: ScreenshotOptions, signal: AbortSignal) {
    return isCinematic.value
        ? cutscene.createExport(options, signal)
        : standing.createExport(options, signal);
}

async function hideFullscreenControls() {
    if (!fullscreen.value || !ready.value)
        return;

    controlsHidden.value = true;
    await nextTick();

    if (controlsHidden.value)
        showControlsButton.value?.focus({ preventScroll: true });
}

function zoomWithWheel(event: WheelEvent) {
    if (!ready.value || controlsHidden.value || event.ctrlKey || event.metaKey || event.defaultPrevented)
        return;

    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? Math.max(1, host.value?.clientHeight ?? 1)
            : 1;

    const delta = event.deltaY * unit;
    if (!Number.isFinite(delta) || delta === 0)
        return;

    event.preventDefault();
    player.zoomBy(Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.0015));
}

function compareEntries(a: StandingPreviewEntry, b: StandingPreviewEntry) {
    const priority = (entry: StandingPreviewEntry) => {
        const badge = entry.kind === "custom" ? undefined : contentBadges.value.get(entry.id);
        return badge === "new" ? 2 : badge === "updated" ? 1 : 0;
    };

    const favoritePriority = Number(favoritesStore.allIds.has(b.id)) - Number(favoritesStore.allIds.has(a.id));
    if (favoritePriority)
        return favoritePriority;

    const badgePriority = priority(b) - priority(a);
    if (badgePriority)
        return badgePriority;

    const alphabetical = nameOrder.compare(a.label, b.label) || nameOrder.compare(a.id, b.id);

    if (sortOrder.value.startsWith("release-"))
    {
        const first = releaseDates.value.get(sourceIdFor(a.id));
        const second = releaseDates.value.get(sourceIdFor(b.id));

        if (first && second)
            return (sortOrder.value === "release-desc" ? second.localeCompare(first) : first.localeCompare(second)) || alphabetical;
        if (first || second)
            return first ? -1 : 1;

        return alphabetical;
    }

    return sortOrder.value === "name-desc" ? -alphabetical : alphabetical;
}

function advanceFatedAnimation(): boolean {
    if (
        !isDating.value || !settingsStore.autoAdvanceFatedGuests || animationPickerOpen.value ||
        settingsOpen.value || screenshotOpen.value || animationExportOpen.value || scrubbing.value
    )
    {
        return false;
    }

    const options = fatedOptions.value;
    const index = options.findIndex(option => option.id === viewerStore.fatedId);

    if (index < 0 || !options.length)
        return false;

    const next = options[(index + 1) % options.length];

    if (next.id === viewerStore.fatedId)
    {
        void cutscene.play(true);
        return false;
    }

    viewerStore.fatedId = next.id;
    return true;
}

function selectAnimation(id: string) {
    fullscreenAnimation.value = id;
    animationPickerOpen.value = false;
}

function prepareAudioTest() {
    void cutscene.pause();
    standing.stopVoice();
}

watch(playbackTime, (time) => {
    if (!scrubbing.value)
        position.value = time;
});

watch([ultimateOptions, fatedOptions], () => {
    if (isUltimate.value && !ultimateOptions.value.some(option => option.id === viewerStore.ultimateId))
        viewerStore.ultimateId = ultimateOptions.value[0]?.id ?? "";

    if (isDating.value && !fatedOptions.value.some(option => option.id === viewerStore.fatedId))
        viewerStore.fatedId = fatedOptions.value[0]?.id ?? "";
});

watch(cinematicEntry, () => {
    clearScrubbing();

    screenshotOpen.value = false;
    animationExportOpen.value = false;
}, { flush: "sync" });

watch([
    () => viewerStore.selectedId,
    () => viewerStore.animation,
    () => viewerStore.mode,
    () => viewerStore.ultimateId,
    () => viewerStore.fatedId,
    () => viewerStore.characterVersion
], () => {
    clearScrubbing();

    if (!selected.value)
        return;

    screenshotOpen.value = false;
    animationExportOpen.value = false;

    const url = new URL(window.location.href);

    if (selected.value.kind === "custom")
    {
        for (const key of ["char", "type", "anim", "skin", "version"])
            url.searchParams.delete(key);

        history.replaceState(history.state, "", url);
        return;
    }

    url.searchParams.set("char", viewerStore.selectedId);
    url.searchParams.set("type", viewerStore.mode);

    const animation = isDating.value ? viewerStore.fatedId : isUltimate.value ? viewerStore.ultimateId : viewerStore.animation;

    if (animation)
        url.searchParams.set("anim", animation);
    else
        url.searchParams.delete("anim");

    url.searchParams.delete("skin");

    if (viewerStore.characterVersion === "original")
        url.searchParams.delete("version");
    else
        url.searchParams.set("version", viewerStore.characterVersion);

    history.replaceState(history.state, "", url);
}, { flush: "post" });

watch([() => settingsStore.audioLanguage, () => settingsStore.loadBackgrounds, () => settingsStore.loadAudio], () => {
    screenshotOpen.value = false;
    animationExportOpen.value = false;
});

watch([fullscreen, playing, ready], ([active, isPlaying, isReady]) => {
    if (!active || !isPlaying || !isReady)
        controlsHidden.value = false;
}, { flush: "sync" });

watch([
    ready,
    fullscreen,
    mobilePanel,
    controlsHidden,
    () => viewerStore.selectedId,
    () => viewerStore.mode,
    () => viewerStore.characterVersion
], () => {
    animationPickerOpen.value = false;
});

watch(ready, (value) => {
    if (!value)
        clearScrubbing();
}, { flush: "sync" });

onMounted(initialize);

onBeforeUnmount(() => {
    clearScrubbing();
    request?.abort();
    importedModels.value.forEach(model => model.dispose());
});
</script>

<template>
    <main class="viewer grid h-dvh grid-rows-[auto_minmax(0,1fr)] bg-gray-900 font-sans text-white">
        <header class="navbar flex items-center justify-between gap-4 p-4 max-lg:gap-2 max-lg:p-2">
            <div class="navbar-brand">
                <button class="brand-logo" type="button" :disabled="!items.length" aria-label="Load Loen: Celebrity Bunny" @click="showLoenCelebrityBunny">
                    <img class="brand-icon" :src="siteIconUrl" alt="" width="36" height="36" aria-hidden="true">
                </button>
                <a class="brand-home" :href="siteHomeUrl" title="Reload viewer">
                    <h1 class="brand-title" aria-label="BD2 L2D Viewer">
                        <span class="brand-name">BD2</span>
                        <span class="brand-format">L2D</span>
                        <span class="brand-viewer">Viewer</span>
                    </h1>
                </a>
            </div>
            <nav class="nav-actions flex items-center gap-3" aria-label="Site navigation">
                <button class="desktop-action" type="button" aria-label="Import Spine model" title="Import Spine model" @click="importOpen = true"><PlusIcon /></button>
                <a class="desktop-action" href="https://ko-fi.com/jelosus1" target="_blank" rel="noopener" aria-label="Ko-fi"><KoFiIcon /></a>
                <a class="desktop-action" href="https://www.patreon.com/cw/jelosus1" target="_blank" rel="noopener" aria-label="Patreon"><PatreonIcon /></a>
                <button
                    class="mobile-toggle"
                    type="button"
                    :aria-label="mobilePanel === 'characters' ? 'Close characters' : 'Open characters'"
                    :aria-expanded="mobilePanel === 'characters'"
                    aria-controls="character-library"
                    @click="mobilePanel = mobilePanel === 'characters' ? null : 'characters'"
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                    </svg>
                </button>
                <button type="button" aria-label="Settings" @click="settingsOpen = true"><SettingsIcon /></button>
                <button class="desktop-action" type="button" aria-label="Supporters" title="Supporters" @click="supportersOpen = true"><HeartIcon /></button>
                <button class="desktop-action" type="button" aria-label="Changelog" @click="changelogOpen = true"><ChangelogIcon /></button>
                <a class="desktop-action" href="https://github.com/Jelosus2/BD2-L2D-Viewer" target="_blank" rel="noopener" aria-label="GitHub"><GithubIcon /></a>
                <button
                    class="mobile-toggle"
                    type="button"
                    :aria-label="mobilePanel === 'controls' ? 'Close controls' : 'Open controls'"
                    :aria-expanded="mobilePanel === 'controls'"
                    aria-controls="animation-controls"
                    @click="mobilePanel = mobilePanel === 'controls' ? null : 'controls'"
                >
                    <svg v-if="mobilePanel === 'controls'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
                        <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                    <MenuIcon v-else />
                </button>
            </nav>
        </header>

        <div
            class="workspace grid min-h-0 grid-cols-[16rem_minmax(0,1fr)_20rem] max-lg:grid-cols-1"
            :class="{
                'mobile-controls': mobilePanel === 'controls',
                'mobile-characters': mobilePanel === 'characters'
            }"
        >
            <aside id="animation-controls" class="controls-sidebar flex min-h-0 min-w-0 flex-col gap-3 bg-gray-800 p-2" aria-label="Animation controls">
                <nav class="mobile-links" aria-label="Site links">
                    <span class="mobile-links-title">Site links</span>
                    <div class="mobile-links-grid">
                        <button class="mobile-link import-link" type="button" @click="importOpen = true">
                            <PlusIcon aria-hidden="true" />
                            <span>Import Spine</span>
                        </button>
                        <a class="mobile-link" href="https://ko-fi.com/jelosus1" target="_blank" rel="noopener" aria-label="Ko-fi">
                            <KoFiIcon aria-hidden="true" />
                            <span>Ko-fi</span>
                        </a>
                        <a class="mobile-link" href="https://www.patreon.com/cw/jelosus1" target="_blank" rel="noopener" aria-label="Patreon">
                            <PatreonIcon aria-hidden="true" />
                            <span>Patreon</span>
                        </a>
                        <button class="mobile-link" type="button" @click="supportersOpen = true">
                            <HeartIcon />
                            <span>Supporters</span>
                        </button>
                        <button class="mobile-link" type="button" @click="changelogOpen = true">
                            <ChangelogIcon aria-hidden="true" />
                            <span>Changelog</span>
                        </button>
                        <a class="mobile-link" href="https://github.com/Jelosus2/BD2-L2D-Viewer" target="_blank" rel="noopener" aria-label="GitHub">
                            <GithubIcon aria-hidden="true" />
                            <span>GitHub</span>
                        </a>
                    </div>
                </nav>

                <div class="sidebar-tabs tabs flex self-start gap-1 rounded-md bg-gray-700 p-1">
                    <button :class="{ active: sidebarTab === 'controls' }" type="button" @click="sidebarTab = 'controls'">Controls</button>
                    <button :class="{ active: sidebarTab === 'layers' }" type="button" @click="sidebarTab = 'layers'">Layers</button>
                </div>

                <div v-if="activePreset" class="flex shrink-0 flex-col items-start gap-1 rounded border border-violet-400/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-200">
                    <span>Imported model active</span>
                    <button type="button" class="text-slate-200 underline underline-offset-2" @click="useOriginalModel">Use original model</button>
                </div>

                <LayerPanel
                    class="sidebar-layers"
                    :class="{ 'sidebar-layers-hidden': sidebarTab !== 'layers' }"
                    :layers="layers"
                    :disabled="!ready"
                />

                <div v-if="sidebarTab !== 'layers'" class="animation-section flex min-h-0 flex-1 flex-col gap-2">
                    <span>Animations</span>
                    <input v-if="isDating" v-model="animationSearch" class="animation-search" type="search" placeholder="Search animations..." aria-label="Search animations">

                    <div class="animation-list overflow-y-auto sidebar-scroll" role="group" aria-label="Animations">
                        <template v-if="isDating">
                            <button
                                v-for="option in filteredFatedOptions"
                                :key="option.id" type="button"
                                :aria-pressed="viewerStore.fatedId === option.id"
                                @click="viewerStore.fatedId = option.id; mobilePanel = null"
                            >
                                {{ option.label }}
                            </button>
                            <p v-if="!filteredFatedOptions.length">No animations found.</p>
                        </template>
                        <template v-else-if="isUltimate">
                            <button v-for="option in ultimateOptions" :key="option.id" type="button" :aria-pressed="viewerStore.ultimateId === option.id" @click="selectUltimate(option.id)">{{ optionLabel(option) }}</button>
                        </template>
                        <template v-else>
                            <button type="button" :disabled="!ready" :aria-pressed="viewerStore.animation === ''" @click="viewerStore.animation = ''">Default playback</button>
                            <button v-for="animation in animations" :key="animation" type="button" :disabled="!ready" :aria-pressed="viewerStore.animation === animation" @click="viewerStore.animation = animation">{{ animation }}</button>
                        </template>
                    </div>
                </div>

                <div class="controls-bottom mt-auto flex flex-col gap-2">
                    <label class="field flex flex-col gap-2">
                        Animation Category
                        <select
                            v-memo="[viewerStore.selectedId, viewerStore.mode, ultimateOptions.length, fatedOptions.length]"
                            :value="viewerStore.mode"
                            aria-label="Animation category"
                            @change="selectMode(($event.target as HTMLSelectElement).value)"
                        >
                            <option
                                value="character"
                                :disabled="!hasMode(viewerStore.selectedId, 'character')"
                            >
                                {{ selected?.kind === "other" ? "Spine" : "Character" }}
                            </option>
                            <option value="ultimate" :disabled="!ultimateOptions.length">Ultimate</option>
                            <option value="dating" :disabled="!fatedOptions.length">Fated Guest</option>
                        </select>
                    </label>

                    <label
                        v-if="versionDefinition && (selected?.kind === 'character' || selectedImport?.preset)"
                        class="field flex flex-col gap-2"
                    >
                        Animation Version
                        <select
                            v-model="viewerStore.characterVersion"
                            v-memo="[versionDefinition, viewerStore.characterVersion, selectedImport, viewerStore.mode, viewerStore.ultimateId, viewerStore.fatedId]"
                            aria-label="Animation version"
                        >
                            <option
                                v-for="version in characterVersions"
                                :key="version.id"
                                :value="version.id"
                                :disabled="!versionEnabled(version.id)"
                            >
                                {{ version.label }}
                            </option>
                        </select>
                    </label>

                    <label class="field flex flex-col gap-2">
                        Animation Speed
                        <span class="speed-control flex items-center gap-2">
                            <input v-model.number="viewerStore.speed" :disabled="!ready" type="range" min="0.1" max="2" step="0.05">
                            <span>{{ viewerStore.speed.toFixed(2) }}x</span>
                        </span>
                    </label>

                    <div class="button-row flex items-center gap-2">
                        <button class="primary" type="button" :disabled="!ready" @click="toggle">{{ playing ? "Pause" : "Play" }}</button>
                    </div>

                    <button type="button" @click="colorInput?.click()">BG Color</button>
                    <input ref="colorInput" v-model="background" type="color" aria-label="Background color" hidden>

                    <button type="button" :disabled="!ready" @click="openCapture('screenshot')">Screenshot</button>
                    <button type="button" :disabled="!ready" @click="openCapture('animation')">Export Animation</button>
                </div>
            </aside>

            <section class="stage min-h-0 min-w-0 p-2" :aria-label="selected?.label ?? 'Animation viewer'">
                <div
                    ref="canvasFrame"
                    :data-fullscreen="fullscreen"
                    :class="{ 'fullscreen-view': fullscreen, 'controls-hidden': controlsHidden }"
                    class="canvas-frame relative h-full w-full overflow-hidden"
                    :style="{ backgroundColor: background }"
                >
                    <div ref="host" class="canvas-host absolute inset-0" @wheel="zoomWithWheel"></div>

                    <div v-show="!controlsHidden" class="canvas-tools absolute top-2 left-3 z-40 flex items-center gap-2">
                        <button type="button" :aria-label="fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'" :aria-pressed="fullscreen" @click="toggleFullscreen">
                            <FullscreenIcon :active="fullscreen" />
                        </button>
                        <button
                            v-if="fullscreen"
                            type="button"
                            :disabled="!ready"
                            aria-label="Hide controls"
                            title="Hide controls; click the canvas to show them"
                            @click="hideFullscreenControls"
                        >
                            <InspectAnimationIcon :active="false" />
                        </button>
                        <button type="button" :disabled="!ready" aria-label="Select layers" :aria-pressed="layers?.state.picking ?? false" @click="layers?.setPicking(!layers.state.picking)">
                            <LayerSelectIcon :active="layers?.state.picking ?? false" />
                        </button>
                    </div>

                    <div v-show="!controlsHidden" class="canvas-zoom" role="group" aria-label="View zoom">
                        <button type="button" :disabled="!ready || zoom <= MIN_CANVAS_ZOOM" aria-label="Zoom out" @click="player.zoomBy(1 / 1.2)">
                            <MinusIcon />
                        </button>
                        <button type="button" class="zoom-reset" :disabled="!ready" aria-label="Reset view" title="Reset zoom and position" @click="player.resetView">
                            {{ Math.round(zoom * 100) }}%
                        </button>
                        <button type="button" :disabled="!ready" aria-label="Zoom in" @click="player.zoomBy(1.2)">
                            <PlusIcon />
                        </button>
                    </div>

                    <aside v-show="!controlsHidden" v-if="layers?.state.picking && ready" class="layer-hint" aria-label="Layer selection">
                        <div class="layer-selected" aria-live="polite">
                            <LayerSelectIcon :active="true" />
                            <strong :title="selectedLayer">{{ selectedLayer || "Select a layer" }}</strong>
                        </div>
                        <div class="layer-actions" role="group" aria-label="Layer actions">
                            <button type="button" :disabled="!layers.state.selected" aria-label="Hide selected layer" title="Hide selected layer (H)" @click="layers.setVisible(layers.state.selected, false)">
                                <InspectAnimationIcon :active="false" aria-hidden="true" />
                            </button>
                            <button type="button" :disabled="!layers.state.hidden.length" aria-label="Undo layer change" title="Undo (U)" @click="layers.undo()">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="m9 5-5 5 5 5M4 10h9a7 7 0 0 1 7 7v2" />
                                </svg>
                            </button>
                            <button type="button" :disabled="!layers.state.hidden.length && !layers.state.selected" aria-label="Reset layers" :title="fullscreen ? 'Reset layers' : 'Reset layers (Esc)'" @click="layers.reset()">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M3 11a9 9 0 1 1 2.64 6.36M3 11V5m0 6h6" />
                                </svg>
                            </button>
                        </div>
                    </aside>

                    <div v-if="fullscreen" v-show="!controlsHidden" class="fullscreen-controls">
                        <button
                            type="button"
                            class="fullscreen-play"
                            :disabled="!ready"
                            :aria-label="playing ? 'Pause animation' : 'Play animation'"
                            :title="playing ? 'Pause animation' : 'Play animation'"
                            @click="toggle"
                        >
                            <PauseIcon v-if="playing" aria-hidden="true" />
                            <PlayIcon v-else aria-hidden="true" />
                        </button>

                        <button
                            type="button"
                            class="fullscreen-animation"
                            :disabled="!ready || !fullscreenAnimations.length"
                            :aria-label="`Choose animation: ${selectedAnimationLabel}`"
                            aria-haspopup="dialog"
                            aria-controls="animation-dialog"
                            :aria-expanded="animationPickerOpen"
                            @click="animationPickerOpen = true"
                        >
                            <span>Animation <small>{{ selectedAnimationPosition }} / {{ fullscreenAnimations.length }}</small></span>
                            <strong>{{ selectedAnimationLabel }}</strong>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                                <path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
                            </svg>
                        </button>
                    </div>

                    <ModelLoading
                        v-if="!ready"
                        :error="error || catalogError"
                        @retry="player.reload"
                    />

                    <div
                        v-if="ready"
                        v-show="!controlsHidden"
                        class="canvas-playback"
                        :class="{
                            'has-timeline': duration !== null && duration > 0,
                            'is-cinematic': isCinematic
                        }"
                    >
                        <button
                            type="button"
                            class="canvas-play"
                            :aria-label="playing ? 'Pause animation' : 'Play animation'"
                            :title="playing ? 'Pause animation' : 'Play animation'"
                            @click="toggle"
                        >
                            <PauseIcon v-if="playing" aria-hidden="true" />
                            <PlayIcon v-else aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            class="canvas-animation"
                            :disabled="!fullscreenAnimations.length"
                            :aria-label="`Choose animation: ${selectedAnimationLabel}`"
                            aria-haspopup="dialog"
                            aria-controls="animation-dialog"
                            :aria-expanded="animationPickerOpen"
                            @click="animationPickerOpen = true"
                        >
                            <span>{{ selectedAnimationLabel }}</span>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                                <path d="m6 15 6-6 6 6" />
                            </svg>
                        </button>
                        <div v-if="duration !== null && duration > 0" class="canvas-timeline">
                            <input
                                v-model.number="position"
                                class="accent-purple-400"
                                type="range"
                                min="0"
                                :max="duration"
                                :step="seekStep"
                                aria-label="Animation position"
                                @pointerdown="beginScrubbing"
                                @input="scrub"
                                @change="finishScrubbing"
                                @blur="finishScrubbing"
                            >
                            <span class="canvas-time" aria-label="Animation time">
                                {{ (scrubbing ? position : playbackTime).toFixed(2) }} / {{ duration.toFixed(2) }} s
                            </span>
                        </div>
                    </div>

                    <AnimationPicker
                        v-if="animationPickerOpen"
                        :options="fullscreenAnimations"
                        :selected="fullscreenAnimation"
                        :fullscreen="fullscreen"
                        @close="animationPickerOpen = false"
                        @select="selectAnimation"
                    />

                    <button
                        v-if="controlsHidden"
                        ref="showControlsButton"
                        type="button"
                        class="show-controls"
                        aria-label="Show controls"
                        @pointerdown.stop
                        @pointerup.stop
                        @click.stop="controlsHidden = false"
                        @dblclick.stop
                        @wheel.prevent
                        @keydown.stop
                        @keydown.tab.prevent="controlsHidden = false"
                    ></button>
                </div>

                <span class="sr-only" role="status">{{ voiceLoading ? "Loading voices" : status }}</span>
            </section>

            <aside id="character-library" class="character-sidebar flex min-h-0 min-w-0 flex-col bg-gray-800" aria-label="Standing models">
                <div class="library-tabs" role="group" aria-label="Asset library">
                    <button type="button" :aria-pressed="librarySection === 'characters'" @click="librarySection = 'characters'">Characters</button>
                    <button type="button" :aria-pressed="librarySection === 'other'" @click="librarySection = 'other'">Other</button>
                </div>

                <div class="search-row mb-2 flex gap-2">
                    <input v-model="search" type="search" placeholder="Search..." aria-label="Search models">
                    <button
                        type="button"
                        aria-label="Filter models"
                        :class="{ filtered: favoritesOnly || librarySection === 'characters' && (category !== 'all' || ultimateOnly || fatedOnly) }"
                        @click="filtersDialog?.showModal()"
                    >
                        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h18M6 12h12M10 19h4" /></svg>
                    </button>
                </div>

                <p v-if="catalogError" class="catalog-error p-2" role="alert">
                    {{ catalogError }}
                    <button type="button" @click="initialize">Retry catalog</button>
                </p>

                <p v-if="librarySection === 'other' && otherError" class="catalog-error p-2" role="alert">
                    {{ otherError }}
                    <button type="button" @click="initialize">Retry catalog</button>
                </p>

                <div class="model-list flex-1 overflow-y-auto px-2 sidebar-scroll">
                    <div v-for="item in filtered" :key="item.id" class="character-row" :class="{ selected: item.id === viewerStore.selectedId }">
                        <button class="character-select" type="button" :aria-pressed="item.id === viewerStore.selectedId" @click="selectModel(item.id)">
                            <span
                                v-if="item.kind !== 'custom' && contentBadges.has(item.id)"
                                class="pointer-events-none absolute -left-7 top-2.5 z-10 w-24 -rotate-45 py-0.5 text-center text-[10px] font-black tracking-wider text-white shadow-md shadow-black/40"
                                :class="contentBadges.get(item.id) === 'updated' ? 'bg-amber-500' : 'bg-emerald-500'"
                                role="img"
                                :aria-label="contentBadges.get(item.id) === 'updated' ? 'Updated entry' : 'New entry'"
                            >
                                {{ contentBadges.get(item.id) === "updated" ? "UPDATED" : "NEW" }}
                            </span>
                            <span v-if="item.kind === 'other'" class="other-icon" aria-hidden="true">
                                <LayerSelectIcon :active="true" />
                            </span>
                            <img v-else :src="characterIcons.get(sourceIdFor(item.id)) || unknownCharacterIcon" class="size-16 shrink-0 rounded-full object-cover" alt="" width="64" height="64" loading="lazy" decoding="async">
                            <span class="character-details">
                                <span class="text-lg">{{ item.label }}</span>
                                <span v-if="hasMode(item.id, 'dating') || hasMode(item.id, 'ultimate')" class="character-badges">
                                    <span v-if="hasMode(item.id, 'dating')" class="rounded bg-blue-500 px-2 text-xs font-bold">FG</span>
                                    <span v-if="hasMode(item.id, 'ultimate')" class="rounded bg-purple-500 px-2 text-xs font-bold">U</span>
                                </span>
                            </span>
                        </button>
                        <button
                            type="button"
                            class="favorite-toggle"
                            :aria-pressed="favoritesStore.allIds.has(item.id)"
                            :aria-label="(favoritesStore.allIds.has(item.id) ? 'Remove from favorites: ' : 'Add to favorites: ') + item.label"
                            :title="favoritesStore.allIds.has(item.id) ? 'Remove from favorites' : 'Add to favorites'"
                            @click="favoritesStore.toggle(item.id, item.kind === 'custom')"
                        >
                            <HeartIcon />
                        </button>
                    </div>
                    <p v-if="items.length && !filtered.length" class="p-2 text-sm text-gray-400">
                        {{ favoritesOnly ? "No matching favorites." : "No matching entries." }}
                    </p>
                </div>
            </aside>
        </div>

        <dialog ref="filtersDialog" class="filters m-auto rounded border border-gray-700 bg-gray-800 p-4 text-white shadow-xl" aria-labelledby="filters-title">
            <div class="mb-4 flex items-center justify-between gap-3">
                <h2 id="filters-title" class="text-lg font-semibold">Filters</h2>
                <button type="button" class="filters-close flex size-8 items-center justify-center rounded transition-colors hover:bg-gray-700" aria-label="Close filters" @click="filtersDialog?.close()">
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>
            </div>

            <label class="mb-4 grid gap-2 text-sm">
                Sort by
                <select v-model="sortOrder" class="rounded border border-gray-600 px-3 py-2">
                    <option value="name-asc">Name: A–Z</option>
                    <option value="name-desc">Name: Z–A</option>
                    <option v-if="librarySection === 'characters'" value="release-desc" :disabled="!releaseDates.size">Release date: newest first</option>
                    <option v-if="librarySection === 'characters'" value="release-asc" :disabled="!releaseDates.size">Release date: oldest first</option>
                </select>
            </label>

            <p v-if="librarySection === 'characters' && !releaseDates.size" class="mb-4 text-sm text-gray-400">Release-date sorting is unavailable.</p>
            <p v-else-if="librarySection === 'characters' && sortOrder.startsWith('release-')" class="mb-4 text-sm text-gray-400">
                Release dates from
                <a href="https://browndust2.miraheze.org" target="_blank" rel="noopener noreferrer" class="underline">Brown Dust 2 Wiki</a>.
                Entries without a date appear last.
            </p>

            <button
                type="button"
                class="favorites-filter mb-4"
                :aria-pressed="favoritesOnly"
                @click="favoritesOnly = !favoritesOnly"
            >
                <span>Favorites only</span>
                <HeartIcon />
            </button>

            <div v-if="librarySection === 'characters'" class="space-y-3">
                <button
                    type="button"
                    class="flex w-full items-center justify-between gap-3 rounded border px-3 py-3 text-left transition-colors"
                    :class="fatedOnly ? 'border-blue-400 bg-blue-500/15' : 'border-gray-700 hover:bg-gray-700/70'"
                    :aria-pressed="fatedOnly"
                    @click="fatedOnly = !fatedOnly"
                >
                    <span class="text-sm text-gray-100">Fated Guest animations</span>
                    <span class="flex h-6 shrink-0 items-center justify-center rounded bg-blue-500 px-2 text-xs font-bold text-white">FG</span>
                </button>

                <button
                    type="button"
                    class="flex w-full items-center justify-between gap-3 rounded border px-3 py-3 text-left transition-colors"
                    :class="ultimateOnly ? 'border-purple-400 bg-purple-500/15' : 'border-gray-700 hover:bg-gray-700/70'"
                    :aria-pressed="ultimateOnly"
                    @click="ultimateOnly = !ultimateOnly"
                >
                    <span class="text-sm text-gray-100">Ultimate animations</span>
                    <span class="flex h-6 shrink-0 items-center justify-center rounded bg-purple-500 px-2 text-xs font-bold text-white">U</span>
                </button>

                <button
                    type="button"
                    class="flex w-full items-center justify-between gap-3 rounded border px-3 py-3 text-left transition-colors"
                    :class="category === 'character' ? 'border-emerald-400 bg-emerald-500/15' : 'border-gray-700 hover:bg-gray-700/70'"
                    :aria-pressed="category === 'character'"
                    @click="category = category === 'character' ? 'all' : 'character'"
                >
                    <span class="text-sm text-gray-100">Playable characters</span>
                    <span class="flex h-6 shrink-0 items-center justify-center rounded bg-emerald-500 px-2 text-xs font-bold text-white">PC</span>
                </button>

                <button
                    type="button"
                    class="flex w-full items-center justify-between gap-3 rounded border px-3 py-3 text-left transition-colors"
                    :class="category === 'npc' ? 'border-amber-400 bg-amber-500/15' : 'border-gray-700 hover:bg-gray-700/70'"
                    :aria-pressed="category === 'npc'"
                    @click="category = category === 'npc' ? 'all' : 'npc'"
                >
                    <span class="text-sm text-gray-100">NPCs</span>
                    <span class="flex h-6 shrink-0 items-center justify-center rounded bg-amber-500 px-2 text-xs font-bold text-white">NPC</span>
                </button>

                <button
                    type="button"
                    class="flex w-full items-center justify-between gap-3 rounded border px-3 py-3 text-left transition-colors"
                    :class="category === 'custom' ? 'border-slate-400 bg-slate-500/15' : 'border-gray-700 hover:bg-gray-700/70'"
                    :aria-pressed="category === 'custom'"
                    @click="category = category === 'custom' ? 'all' : 'custom'"
                >
                    <span class="text-sm text-gray-100">Imported models</span>
                    <span class="flex h-6 shrink-0 items-center justify-center rounded bg-slate-500 px-2 text-xs font-bold text-white">IM</span>
                </button>
            </div>

            <div class="mt-5 flex justify-end">
                <button
                    type="button"
                    class="rounded bg-gray-700 px-3 py-2 text-sm transition-colors enabled:hover:bg-gray-600"
                    :disabled="!favoritesOnly && (librarySection !== 'characters' || category === 'all' && !ultimateOnly && !fatedOnly)"
                    @click="resetFilters"
                >
                    Reset filters
                </button>
            </div>
        </dialog>

        <ImportSpineModal v-if="importOpen" :import-model="importModel" @close="importOpen = false" />

        <ScreenshotModal
            v-if="screenshotOpen"
            :capture="capture"
            :width="screenshotSize.width"
            :height="screenshotSize.height"
            :background="background"
            :filename="captureFilename"
            @close="screenshotOpen = false"
        />

        <AnimationExportModal
            v-if="animationExportOpen"
            :create-source="createExportSource"
            :width="screenshotSize.width"
            :height="screenshotSize.height"
            :background="background"
            :filename="captureFilename"
            :speed="viewerStore.speed"
            @close="animationExportOpen = false"
        />

        <SettingsModal
            v-if="settingsOpen"
            :test-voices="items.find(item => item.id === '067804')?.voices"
            @test-audio="prepareAudioTest"
            @close="settingsOpen = false"
        />

        <SupportersModal v-if="supportersOpen" @close="supportersOpen = false" />
        <ChangelogModal v-if="changelogOpen" @close="changelogOpen = false" />
    </main>
</template>

<style scoped>
.navbar {
    border-bottom: 1px solid #334155;
}

.navbar-brand {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 0.75rem;
}

.brand-icon {
    flex-shrink: 0;
    width: 2.25rem;
    height: 2.25rem;
    object-fit: contain;
    border-radius: 50%;
    box-shadow: 0 0 0 3px #ffffff;
}

.brand-title {
    display: flex;
    align-items: baseline;
    gap: 0.3em;
    margin: 0;
    font-size: 1.875rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.035em;
    white-space: nowrap;
}

.brand-name {
    color: #c4b5fd;
}

.brand-format {
    color: #7dd3fc;
}

.brand-viewer {
    color: #f0abfc;
}

.brand-logo {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
}

.brand-home {
    display: block;
    border-radius: 0.375rem;
    text-decoration: none;
}

.brand-logo:focus-visible,
.brand-home:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: 6px;
}

.nav-actions button,
.nav-actions a,
.canvas-tools button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
}

svg {
    width: 1.5rem;
    height: 1.5rem;
}

.nav-actions :deep(svg) {
    width: 1.75rem;
    height: 1.75rem;
}

.tabs button {
    padding: 0.25rem 0.75rem;
    border-radius: 0.25rem;
    font-size: 0.875rem;
}

.tabs .active {
    background: #4b5563;
}

.animation-list button {
    display: block;
    width: 100%;
    padding: 0.5rem;
    text-align: left;
}

.animation-list button[aria-pressed="true"],
.character-row.selected {
    background: #374151;
}

select,
.search-row input,
.animation-search {
    min-width: 0;
    width: 100%;
    background: #374151;
    color: white;
}

.animation-search {
    padding: 0.5rem;
    border-radius: 0.25rem;
}

.speed-control input {
    flex: 1;
    min-width: 0;
    accent-color: #facc15;
}

.speed-control span {
    min-width: 3rem;
    text-align: right;
}

.controls-bottom button {
    padding: 0.5rem 0.75rem;
    border-radius: 0.25rem;
    background: #4b5563;
}

.button-row button {
    flex: 1;
}

.controls-bottom .primary {
    background: #4f35f4;
}

.canvas-host :deep(canvas) {
    display: block;
}

.message,
.catalog-error,
.character-row span {
    overflow-wrap: anywhere;
}

.search-row input {
    flex: 1;
    padding: 0.5rem;
}

.search-row button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    background: #374151;
    border-radius: 0.25rem;
}

.filtered {
    color: #a5b4fc;
}

.filters {
    width: min(24rem, calc(100% - 2rem));
}

.filters::backdrop {
    background: rgb(0 0 0 / 60%);
}

.filters-close svg {
    width: 1.25rem;
    height: 1.25rem;
}

button {
    cursor: pointer;
}

button:disabled {
    opacity: 0.45;
    cursor: default;
}

button:focus-visible,
a:focus-visible,
input:focus-visible,
select:focus-visible {
    outline: 2px solid #a5b4fc;
    outline-offset: 2px;
}

.mobile-toggle,
.mobile-links {
    display: none !important;
}

.canvas-frame.fullscreen-view {
    position: fixed;
    inset: 0;
    z-index: 100;
    width: 100vw;
    height: 100dvh;
}

.canvas-playback {
    position: absolute;
    right: 0.75rem;
    bottom: 0.5rem;
    left: 0.75rem;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.canvas-play,
.canvas-animation {
    display: none;
}

.canvas-timeline {
    position: relative;
    flex: 1;
    min-width: 0;
}

.canvas-timeline input {
    display: block;
    width: 100%;
    min-width: 0;
    margin: 0;
}

.canvas-time {
    position: absolute;
    right: 0;
    bottom: 1.5rem;
    padding: 0 0.5rem;
    border-radius: 0.25rem;
    background: rgb(0 0 0 / 60%);
    font-size: 0.75rem;
    line-height: 1rem;
    white-space: nowrap;
    pointer-events: none;
}

.fullscreen-controls {
    position: absolute;
    left: max(0.75rem, env(safe-area-inset-left));
    bottom: max(3.5rem, calc(env(safe-area-inset-bottom) + 2.5rem));
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: min(24rem, calc(100% - 1.5rem));
    padding: 0.375rem;
    border: 1px solid rgb(148 163 184 / 25%);
    border-radius: 0.875rem;
    background: rgb(15 23 42 / 88%);
    box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
    backdrop-filter: blur(8px);
}

.fullscreen-play {
    display: flex;
    flex: 0 0 2.75rem;
    align-items: center;
    justify-content: center;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 50%;
    background: #7c3aed;
    color: #ffffff;
    transition: background-color 120ms;
}

.fullscreen-play:not(:disabled):hover {
    background: #8b5cf6;
}

.fullscreen-animation {
    position: relative;
    display: block;
    flex: 1;
    min-width: 0;
    min-height: 2.75rem;
    border-radius: 0.625rem;
    background: rgb(51 65 85 / 65%);
    text-align: left;
    cursor: pointer;
}

.fullscreen-animation span {
    position: absolute;
    top: 0.25rem;
    left: 0.625rem;
    color: #cbd5e1;
    font-size: 0.6875rem;
    line-height: 0.75rem;
    pointer-events: none;
}

.fullscreen-animation strong {
    display: block;
    padding: 1rem 2rem 0.25rem 0.625rem;
    overflow: hidden;
    color: #f8fafc;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.25rem;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.fullscreen-animation small {
    margin-left: 0.375rem;
    color: #c4b5fd;
    font-size: inherit;
    font-variant-numeric: tabular-nums;
}

.fullscreen-animation:disabled {
    opacity: 0.5;
    cursor: default;
}

.fullscreen-animation[aria-expanded="true"] {
    box-shadow: inset 0 0 0 1px #a78bfa;
}

.fullscreen-animation svg {
    position: absolute;
    top: 50%;
    right: 0.625rem;
    width: 1rem;
    height: 1rem;
    transform: translateY(-50%);
    color: #cbd5e1;
    pointer-events: none;
}

.fullscreen-play:focus-visible,
.fullscreen-animation:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: 3px;
}

.layer-hint {
    position: absolute;
    top: 3.75rem;
    right: 0.75rem;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: min(22rem, calc(100% - 1.5rem));
    padding: 0.25rem;
    border: 1px solid rgb(148 163 184 / 25%);
    border-radius: 0.625rem;
    background: rgb(15 23 42 / 88%);
    box-shadow: 0 6px 20px rgb(0 0 0 / 20%);
    backdrop-filter: blur(8px);
    pointer-events: auto;
}

.layer-selected {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    color: #f1f5f9;
}

.layer-selected :deep(svg) {
    width: 1rem;
    height: 1rem;
    flex-shrink: 0;
    color: #c4b5fd;
}

.layer-selected strong {
    overflow: hidden;
    font-size: 0.75rem;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.canvas-tools {
    gap: 0.25rem;
    padding: 0.25rem;
    border: 1px solid rgb(148 163 184 / 25%);
    border-radius: 0.625rem;
    background: rgb(15 23 42 / 88%);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
    backdrop-filter: blur(8px);
}

.canvas-tools button {
    border-radius: 0.375rem;
    color: #f8fafc;
    transition: background-color 120ms, color 120ms;
}

.canvas-tools button:not(:disabled):hover {
    background: rgb(148 163 184 / 20%);
}

.canvas-tools button[aria-pressed="true"] {
    background: rgb(139 92 246 / 30%);
    color: #ddd6fe;
}

.controls-hidden .canvas-host :deep(.scene-layer-overlay) {
    display: none;
}

.show-controls {
    position: absolute;
    inset: 0;
    z-index: 50;
    padding: 0;
    border: 0;
    background: transparent;
    outline: none;
    cursor: none;
    touch-action: none;
}

.canvas-zoom {
    position: absolute;
    top: 0.5rem;
    right: 0.75rem;
    z-index: 40;
    display: flex;
    overflow: hidden;
    border: 1px solid rgb(148 163 184 / 25%);
    border-radius: 0.625rem;
    background: rgb(15 23 42 / 88%);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
    backdrop-filter: blur(8px);
}

.canvas-zoom button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    color: #f8fafc;
    transition: background-color 120ms;
}

.canvas-zoom button + button {
    border-left: 1px solid rgb(148 163 184 / 25%);
}

.canvas-zoom .zoom-reset {
    width: auto;
    min-width: 4rem;
    padding: 0 0.5rem;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
}

.canvas-zoom :deep(svg) {
    width: 1rem;
    height: 1rem;
}

.canvas-zoom button:not(:disabled):hover {
    background: rgb(148 163 184 / 20%);
}

.canvas-zoom button:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: -3px;
}

.layer-actions {
    display: flex;
    flex-shrink: 0;
    gap: 0.125rem;
    padding-left: 0.375rem;
    border-left: 1px solid rgb(148 163 184 / 20%);
}

.layer-actions button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    border-radius: 0.375rem;
    background: transparent;
    color: #f8fafc;
    touch-action: manipulation;
}

.layer-actions button:not(:disabled):hover {
    background: rgb(139 92 246 / 20%);
}

.layer-actions :deep(svg) {
    width: 1.125rem;
    height: 1.125rem;
}

.layer-actions button:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: -2px;
}

.mobile-links {
    flex-shrink: 0;
    padding: 0.5rem;
    border: 1px solid rgb(148 163 184 / 20%);
    border-radius: 0.75rem;
    background: rgb(15 23 42 / 65%);
}

.mobile-links-title {
    display: block;
    margin-bottom: 0.5rem;
    padding: 0 0.25rem;
    color: #94a3b8;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    line-height: 0.875rem;
    text-transform: uppercase;
}

.mobile-links-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.25rem;
}

.mobile-link {
    display: grid;
    grid-template-rows: 1.25rem auto;
    align-content: center;
    justify-items: center;
    gap: 0.25rem;
    min-width: 0;
    min-height: 4.25rem;
    padding: 0.375rem 0.125rem;
    border-radius: 0.5rem;
    background: rgb(51 65 85 / 45%);
    color: #e2e8f0;
    text-align: center;
    text-decoration: none;
    touch-action: manipulation;
    transition: background-color 120ms, color 120ms;
}

.mobile-link :deep(svg) {
    display: block;
    align-self: center;
    width: 1.25rem;
    height: 1.25rem;
}

.mobile-link > span {
    display: block;
    align-self: start;
    width: 100%;
    min-width: 0;
    font-size: 0.625rem;
    line-height: 0.875rem;
}

.mobile-link.import-link {
    background: rgb(139 92 246 / 18%);
    color: #ddd6fe;
}

.mobile-link:hover {
    background: rgb(139 92 246 / 28%);
    color: #ffffff;
}

.library-tabs {
    display: grid;
    flex-shrink: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.25rem;
    margin: 0.5rem;
    padding: 0.25rem;
    border: 1px solid #374151;
    border-radius: 0.625rem;
    background: #111827;
}

.library-tabs button {
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: 0.375rem;
    color: #cbd5e1;
    font-size: 0.875rem;
    transition: background-color 120ms, color 120ms;
}

.library-tabs button[aria-pressed="true"] {
    background: #374151;
    color: #ffffff;
}

.library-tabs button:not([aria-pressed="true"]):hover {
    background: rgb(148 163 184 / 10%);
}

.other-icon {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 4rem;
    height: 4rem;
    border-radius: 0.75rem;
    background: rgb(139 92 246 / 15%);
    color: #c4b5fd;
}

.other-icon :deep(svg) {
    width: 1.75rem;
    height: 1.75rem;
}

.sidebar-layers-hidden {
    display: none;
}

.character-row {
    display: flex;
    align-items: center;
    overflow: hidden;
    border-radius: 0.25rem;
}

.character-select {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1;
    min-width: 0;
    min-height: 5rem;
    padding: 0.5rem;
    text-align: left;
}

.character-details {
    display: grid;
    gap: 0.375rem;
    min-width: 0;
}

.character-badges {
    display: flex;
    gap: 0.25rem;
}

.favorite-toggle {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 0.375rem;
    color: #9ca3af;
}

.favorite-toggle svg,
.favorites-filter svg {
    width: 1.25rem;
    height: 1.25rem;
}

.favorite-toggle[aria-pressed="true"],
.favorites-filter[aria-pressed="true"] {
    color: #f9a8d4;
}

.favorite-toggle[aria-pressed="true"] svg,
.favorites-filter[aria-pressed="true"] svg {
    fill: currentColor;
}

.favorite-toggle:hover,
.favorite-toggle:focus-visible {
    background: rgb(244 114 182 / 12%);
}

.character-select:focus-visible,
.favorite-toggle:focus-visible,
.favorites-filter:focus-visible {
    outline: 2px solid #c4b5fd;
    outline-offset: -2px;
}

.favorites-filter {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    width: 100%;
    padding: 0.75rem;
    border: 1px solid #374151;
    border-radius: 0.25rem;
    font-size: 0.875rem;
    text-align: left;
}

.favorites-filter[aria-pressed="true"] {
    border-color: #f9a8d4;
    background: rgb(244 114 182 / 10%);
}

@media (max-width: 1151px) {
    .navbar-brand {
        gap: 0.5rem;
    }

    .brand-icon {
        width: 1.75rem;
        height: 1.75rem;
    }

    .brand-title {
        font-size: clamp(1rem, 3.8vw, 1.5rem);
    }

    .desktop-action {
        display: none !important;
    }

    .mobile-toggle {
        display: flex !important;
    }

    .mobile-links {
        display: block !important;
    }

    .controls-sidebar,
    .character-sidebar {
        display: none;
    }

    .workspace {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
    }

    .mobile-controls .controls-sidebar,
    .mobile-characters .character-sidebar {
        display: flex;
    }

    .mobile-controls .stage,
    .mobile-characters .stage {
        display: none;
    }

    .controls-sidebar {
        overflow-y: auto;
    }

    .sidebar-tabs,
    .animation-section {
        display: none;
    }

    .sidebar-layers {
        display: flex;
    }

    .animation-list {
        max-height: min(45dvh, 24rem);
    }

    .pending-control {
        display: none !important;
    }

    .nav-actions :deep(svg) {
        width: 1.25rem;
        height: 1.25rem;
    }

    .layer-hint {
        top: 4.5rem;
    }

    .layer-actions button {
        width: 2.75rem;
        height: 2.75rem;
    }

    .canvas-tools button {
        width: 2.75rem;
        height: 2.75rem;
    }

    .canvas-playback {
        right: auto;
        bottom: max(0.5rem, env(safe-area-inset-bottom));
        left: max(0.75rem, env(safe-area-inset-left));
        max-width: calc(100% - 1.5rem);
        padding: 0.25rem;
        border: 1px solid rgb(148 163 184 / 25%);
        border-radius: 0.875rem;
        background: rgb(15 23 42 / 88%);
        box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
        backdrop-filter: blur(8px);
    }

    .canvas-playback.has-timeline {
        right: max(0.75rem, env(safe-area-inset-right));
    }

    .canvas-play {
        display: flex;
        flex: 0 0 2.75rem;
        align-items: center;
        justify-content: center;
        width: 2.75rem;
        height: 2.75rem;
        border-radius: 50%;
        background: #7c3aed;
        color: #ffffff;
        touch-action: manipulation;
    }

    .canvas-play:not(:disabled):hover {
        background: #8b5cf6;
    }

    .canvas-play :deep(svg) {
        width: 1.25rem;
        height: 1.25rem;
    }

    .canvas-timeline {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 0.125rem;
        padding-right: 0.5rem;
    }

    .canvas-timeline input {
        height: 1.25rem;
        touch-action: none;
    }

    .canvas-time {
        position: static;
        order: -1;
        align-self: flex-end;
        padding: 0;
        background: transparent;
        color: #cbd5e1;
        font-size: 0.6875rem;
        line-height: 0.875rem;
        font-variant-numeric: tabular-nums;
    }

    .fullscreen-controls {
        display: none;
    }

    .fullscreen-play {
        display: none;
    }

    .nav-actions {
        flex-shrink: 0;
        gap: 0.25rem;
    }

    .nav-actions button,
    .nav-actions a {
        width: 2.75rem;
        height: 2.75rem;
        border-radius: 0.5rem;
        touch-action: manipulation;
    }

    .mobile-toggle[aria-expanded="true"] {
        background: rgb(139 92 246 / 20%);
        color: #ddd6fe;
    }

    .controls-bottom .button-row {
        display: none;
    }

    .canvas-animation {
        display: flex;
        flex: 0 1 11rem;
        align-items: center;
        justify-content: space-between;
        gap: 0.375rem;
        min-width: 0;
        max-width: 42%;
        min-height: 2.75rem;
        padding: 0.25rem 0.5rem;
        border-radius: 0.5rem;
        background: rgb(148 163 184 / 10%);
        color: #e2e8f0;
        font-size: 0.8125rem;
        text-align: left;
        touch-action: manipulation;
    }

    .canvas-playback:not(.is-cinematic) .canvas-animation {
        flex: 0 0 auto;
        max-width: min(16rem, calc(100vw - 7rem));
    }

    .canvas-animation span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .canvas-animation svg {
        flex: 0 0 0.875rem;
        width: 0.875rem;
        height: 0.875rem;
    }

    .canvas-animation:focus-visible {
        outline: 2px solid #c4b5fd;
        outline-offset: 2px;
    }
}
</style>
