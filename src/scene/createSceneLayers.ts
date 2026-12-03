import type { LayeredSpine } from "@/spine/LayeredSpine";

import { Application, Container, Mesh, Point, type DisplayObject } from "pixi.js";
import { reactive } from "vue";

export type SceneLayers = ReturnType<typeof createSceneLayers>;

export const layerKey = (component: string, slot?: string) => JSON.stringify(slot === undefined ? [component] : [component, slot]);

export function hideSceneLayers(spines: ReadonlyMap<string, LayeredSpine>, images: ReadonlyMap<string, Mesh>, hidden: readonly string[]) {
    const keys = new Set(hidden);

    for (const [id, spine] of spines)
    {
        spine.hiddenSlots.clear();

        for (const slot of spine.skeleton.slots)
        {
            if (keys.has(layerKey(id, slot.data.name)))
                spine.hiddenSlots.add(slot.data.name);
        }
    }

    for (const [id, image] of images)
    {
        if (keys.has(layerKey(id)))
            image.renderable = false;
    }
}

export function createSceneLayers(app: Application<HTMLCanvasElement>) {
    const state = reactive({
        items: [] as Array<{ id: string; label: string }>,
        hidden: [] as string[],
        selected: "",
        picking: false
    });

    const overlay = document.createElement("canvas");
    overlay.className = "scene-layer-overlay";

    Object.assign(overlay.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        pointerEvents: "none"
    });

    overlay.setAttribute("aria-hidden", "true");
    app.view.parentElement!.appendChild(overlay);

    let spines: ReadonlyMap<string, LayeredSpine> = new Map();
    let images: ReadonlyMap<string, Mesh> = new Map();
    let original = new Map<Mesh, boolean>();
    let pointer: { id: number; x: number; y: number; moved: boolean } | undefined;
    let disposed = false;

    function meshes() {
        const result = new Map<DisplayObject, string>();

        for (const [id, spine] of spines)
        {
            for (const [slot, mesh] of spine.getLayerMeshes())
                result.set(mesh, layerKey(id, slot));
        }

        for (const [id, mesh] of images)
            result.set(mesh, layerKey(id));

        return result;
    }

    function apply() {
        for (const [image, renderable] of original)
            image.renderable = renderable;

        hideSceneLayers(spines, images, state.hidden);
    }

    function draw() {
        const context = overlay.getContext("2d");
        if (!context)
            return;

        const ratio = app.renderer.resolution;
        const width = Math.max(1, app.view.clientWidth);
        const height = Math.max(1, app.view.clientHeight);

        if (overlay.width !== Math.round(width * ratio) || overlay.height !== Math.round(height * ratio))
        {
            overlay.width = Math.round(width * ratio);
            overlay.height = Math.round(height * ratio);
        }

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);

        if (!state.picking || !state.selected)
            return;

        const mesh = [...meshes()].find(([, id]) => id === state.selected)?.[0];
        if (!(mesh instanceof Mesh) || !mesh.worldVisible || !mesh.renderable || mesh.worldAlpha <= 0)
            return;

        const vertices = mesh.geometry.getBuffer("aVertexPosition").data;
        const indices = mesh.geometry.getIndex().data;
        context.beginPath();

        for (let index = 0; index < indices.length; index += 3)
        {
            for (let corner = 0; corner < 3; corner++)
            {
                const offset = indices[index + corner] * 2;
                const point = mesh.worldTransform.apply(new Point(vertices[offset], vertices[offset + 1]));

                if (corner === 0)
                    context.moveTo(point.x, point.y);
                else
                    context.lineTo(point.x, point.y);
            }

            context.closePath();
        }

        context.fillStyle = "rgba(129, 140, 248, 0.25)";
        context.strokeStyle = "#a5b4fc";
        context.lineWidth = 0.75;
        context.fill();
        context.stroke();
    }

    function setVisible(id: string, visible: boolean) {
        if (disposed || !state.items.some((item) => item.id === id))
            return;

        state.hidden = state.hidden.filter((key) => key !== id);

        if (!visible)
        {
            state.hidden.push(id);

            if (state.selected === id)
                state.selected = "";
        }

        apply();
        app.render();
    }

    function undo() {
        const id = state.hidden[state.hidden.length - 1];
        if (disposed || !id)
            return;

        state.selected = id;
        setVisible(id, true);
    }

    function reset() {
        state.hidden = [];
        state.selected = "";

        apply();
        app.render();
    }

    function pointerDown(event: PointerEvent) {
        pointer = state.picking && event.button === 0 && event.isPrimary
            ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
            : undefined;
    }

    function pointerMove(event: PointerEvent) {
        if (pointer?.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8)
            pointer.moved = true;
    }

    function pointerUp(event: PointerEvent) {
        const start = pointer;
        pointer = undefined;

        if (!state.picking || !start || start.moved || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8)
            return;

        const rect = app.view.getBoundingClientRect();
        const point = new Point((event.clientX - rect.left) * app.screen.width / rect.width, (event.clientY - rect.top) * app.screen.height / rect.height);
        const candidates = meshes();

        function pick(object: DisplayObject): string | undefined {
            if (!object.worldVisible || !object.renderable || object.worldAlpha <= 0)
                return;

            if (object instanceof Container)
            {
                for (const child of [...object.children].reverse())
                {
                    const found = pick(child);
                    if (found)
                        return found;
                }
            }

            return object instanceof Mesh && candidates.has(object) && object.containsPoint(point)
                ? candidates.get(object)
                : undefined;
        }

        const found = pick(app.stage) ?? "";
        state.selected = found === state.selected ? "" : found;

        app.render();
    }

    function cancelPointer() {
        pointer = undefined;
    }

    function keyDown(event: KeyboardEvent) {
        if (
            event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open], [role=dialog][aria-modal=true]") ||
            event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]")
        )
        {
            return;
        }

        if (event.key.toLowerCase() === "h" && state.selected)
        {
            setVisible(state.selected, false);
        }
        else if (event.key.toLowerCase() === "u" && state.hidden.length)
        {
            undo();
        }
        else if (event.key === "Escape" && !app.view.closest("[data-fullscreen=true]") && (state.hidden.length || state.selected))
        {
            reset();
        }
        else
        {
            return;
        }

        event.preventDefault();
    }

    app.renderer.on("postrender", draw);
    app.view.addEventListener("pointerdown", pointerDown, true);
    window.addEventListener("pointermove", pointerMove, true);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("blur", cancelPointer);
    window.addEventListener("keydown", keyDown);

    return {
        state,
        setVisible,
        undo,
        reset,
        cancelGesture: cancelPointer,
        snapshot: () => [...state.hidden],
        setPicking(value: boolean) {
            cancelPointer();

            state.picking = value;
            state.selected = "";

            app.render();
        },
        bind(nextSpines: ReadonlyMap<string, LayeredSpine>, nextImages: ReadonlyMap<string, Mesh> = new Map()) {
            spines = nextSpines;
            images = nextImages;
            original = new Map([...images.values()].map((image) => [image, original.get(image) ?? image.renderable]));
            pointer = undefined;

            state.items = [...spines].flatMap(([id, spine], index) => spine.skeleton.slots.map((slot) => ({
                id: layerKey(id, slot.data.name),
                label: `${spines.size > 1 ? `Model ${index + 1} · ` : ""}${slot.data.name}`
            }))).concat([...images.keys()].map((id, index) => ({
                id: layerKey(id),
                label: `Background ${index + 1}`
            })));

            const ids = new Set(state.items.map((item) => item.id));
            state.hidden = state.hidden.filter((id) => ids.has(id));

            if (!ids.has(state.selected))
                state.selected = "";

            apply();
        },
        dispose() {
            if (disposed)
                return;

            disposed = true;

            app.renderer.off("postrender", draw);
            app.view.removeEventListener("pointerdown", pointerDown, true);
            window.removeEventListener("pointermove", pointerMove, true);
            window.removeEventListener("pointerup", pointerUp);
            window.removeEventListener("pointercancel", cancelPointer);
            window.removeEventListener("blur", cancelPointer);
            window.removeEventListener("keydown", keyDown);
            overlay.remove();

            state.items = [];
            original.clear();

            spines = new Map();
            images = new Map();
        }
    };
}
