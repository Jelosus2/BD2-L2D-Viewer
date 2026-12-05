import { clampCanvasZoom } from "./clampCanvasZoom";

interface CanvasView {
    x: number;
    y: number;
    zoom: number;
}

interface GestureSample {
    x: number;
    y: number;
    distance: number;
    width: number;
    height: number;
}

export function bindCanvasGestures(canvas: HTMLCanvasElement, view: CanvasView, render: () => void, cancelTap: () => void): () => void {
    const touches = new Map<number, { x: number; y: number }>();
    const previousTouchAction = canvas.style.touchAction;
    let pan: { id: number; x: number; y: number; lastX: number; lastY: number; moved: boolean } | undefined;
    let pinch: GestureSample | undefined;
    let frame = 0;

    function sample(): GestureSample | undefined {
        const points = [...touches.values()];
        const bounds = canvas.getBoundingClientRect();
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;

        if (points.length < 2 || bounds.width <= 0 || bounds.height <= 0 || width <= 0 || height <= 0)
            return;

        const [a, b] = points.map(point => ({
            x: (point.x - bounds.left) * width / bounds.width,
            y: (point.y - bounds.top) * height / bounds.height
        }));

        return {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            width,
            height
        };
    }

    function startPinch() {
        pan = undefined;
        pinch = sample();

        cancelTap();
    }

    function apply() {
        if (touches.size >= 2)
        {
            const next = sample();
            if (!next)
                return;

            if (!pinch || pinch.distance < 1 || pinch.width !== next.width || pinch.height !== next.height)
            {
                startPinch();
                return;
            }

            const zoom = clampCanvasZoom(view.zoom * next.distance / pinch.distance);
            const ratio = zoom / view.zoom;

            view.x = next.x - next.width / 2 - (pinch.x - next.width / 2 - view.x) * ratio;
            view.y = next.y - next.height / 2 - (pinch.y - next.height / 2 - view.y) * ratio;
            view.zoom = zoom;
            pinch = next;

            render();
        }
        else if (pan?.moved)
        {
            const bounds = canvas.getBoundingClientRect();
            if (bounds.width <= 0 || bounds.height <= 0)
                return;

            view.x += (pan.x - pan.lastX) * canvas.clientWidth / bounds.width;
            view.y += (pan.y - pan.lastY) * canvas.clientHeight / bounds.height;
            pan.lastX = pan.x;
            pan.lastY = pan.y;

            render();
        }
    }

    function schedule() {
        if (!frame)
            frame = requestAnimationFrame(() => { frame = 0; apply(); });
    }

    function flush() {
        if (frame)
        {
            cancelAnimationFrame(frame);
            frame = 0;
            apply();
        }
    }

    function pointerDown(event: PointerEvent) {
        if (event.button !== 0 || !event.isPrimary && !touches.size)
            return;

        flush();

        if (event.pointerType === "touch")
        {
            touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

            if (touches.size >= 2)
            {
                startPinch();
                return;
            }
        }
        else if (touches.size)
        {
            return;
        }

        pan = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            moved: false
        };
    }

    function pointerMove(event: PointerEvent) {
        if (touches.has(event.pointerId))
        {
            touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

            if (touches.size >= 2)
            {
                schedule();
                return;
            }
        }

        if (!pan || pan.id !== event.pointerId)
            return;

        if (event.pointerType !== "touch" && !(event.buttons & 1))
        {
            cancel();
            return;
        }

        pan.x = event.clientX;
        pan.y = event.clientY;

        if (!pan.moved && Math.hypot(pan.x - pan.lastX, pan.y - pan.lastY) <= 8)
            return;

        if (!pan.moved)
        {
            pan.moved = true;
            cancelTap();
        }

        schedule();
    }

    function pointerUp(event: PointerEvent) {
        if (!touches.has(event.pointerId) && pan?.id !== event.pointerId)
            return;

        flush();
        touches.delete(event.pointerId);

        pinch = undefined;
        pan = undefined;

        if (touches.size >= 2)
        {
            startPinch();
        }
        else if (touches.size === 1)
        {
            const [id, point] = [...touches][0];
            pan = { id, ...point, lastX: point.x, lastY: point.y, moved: true };

            cancelTap();
        }
    }

    function cancel() {
        flush();
        touches.clear();

        pan = undefined;
        pinch = undefined;

        cancelTap();
    }

    function pointerCancel(event: PointerEvent) {
        if (touches.has(event.pointerId) || pan?.id === event.pointerId)
            cancel();
    }

    function visibility() {
        if (document.hidden)
            cancel();
    }

    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("lostpointercapture", pointerCancel);
    window.addEventListener("pointermove", pointerMove, true);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", pointerCancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    document.addEventListener("visibilitychange", visibility);

    return () => {
        cancelAnimationFrame(frame);
        touches.clear();

        pan = undefined;
        pinch = undefined;
        canvas.style.touchAction = previousTouchAction;

        canvas.removeEventListener("pointerdown", pointerDown);
        canvas.removeEventListener("lostpointercapture", pointerCancel);
        window.removeEventListener("pointermove", pointerMove, true);
        window.removeEventListener("pointerup", pointerUp);
        window.removeEventListener("pointercancel", pointerCancel);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("resize", cancel);
        document.removeEventListener("visibilitychange", visibility);
    };
}
