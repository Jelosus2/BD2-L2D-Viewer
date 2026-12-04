import { computed, onBeforeUnmount, onMounted, ref, type Ref } from "vue";

export function useCanvasFullscreen(target: Ref<HTMLElement | null>) {
    const native = ref(false);
    const fallback = ref(false);

    const active = computed(() => native.value || fallback.value);

    let disposed = false;

    function synchronize() {
        native.value = document.fullscreenElement === target.value && target.value !== null;
    }

    async function toggle() {
        const element = target.value;
        if (!element || disposed)
            return;

        if (document.fullscreenElement === element)
        {
            await document.exitFullscreen().catch(() => {});
        }
        else if (fallback.value)
        {
            fallback.value = false;
        }
        else
        {
            try
            {
                if (!element.requestFullscreen)
                    throw new Error("Fullscreen API unavailable.");

                await element.requestFullscreen();

                if (disposed && document.fullscreenElement === element)
                    await document.exitFullscreen();
            }
            catch
            {
                if (!disposed)
                    fallback.value = true;
            }
        }

        synchronize();
    }

    function keyDown(event: KeyboardEvent) {
        if (event.key === "Escape" && active.value && !document.querySelector("dialog[open], [role=dialog][aria-modal=true]"))
        {
            event.preventDefault();
            event.stopImmediatePropagation();

            void toggle();
        }
    }

    onMounted(() => {
        document.addEventListener("fullscreenchange", synchronize);
        window.addEventListener("keydown", keyDown, true);
    });

    onBeforeUnmount(() => {
        disposed = true;

        document.removeEventListener("fullscreenchange", synchronize);
        window.removeEventListener("keydown", keyDown, true);

        if (target.value && document.fullscreenElement === target.value)
            void document.exitFullscreen().catch(() => {});
    });

    return { active, toggle };
}
