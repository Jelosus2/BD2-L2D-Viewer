import { Spine, type Slot, type ISlotMesh } from "@esotericsoftware/spine-pixi-v7";
import { Mesh } from "pixi.js";

export class LayeredSpine extends Spine {
    readonly hiddenSlots = new Set<string>();
    private readonly layerMeshes = new Map<string, ISlotMesh>();

    protected override getMeshForSlot(slot: Slot): ISlotMesh {
        const mesh = super.getMeshForSlot(slot);
        this.layerMeshes.set(slot.data.name, mesh);

        return mesh;
    }

    getLayerMeshes(): Map<string, Mesh> {
        const meshes = new Map<string, Mesh>();

        for (const [name, mesh] of this.layerMeshes)
        {
            if (mesh instanceof Mesh)
                meshes.set(name, mesh);
        }

        return meshes;
    }

    override updateTransform(): void {
        for (const mesh of this.layerMeshes.values())
            mesh.renderable = true;

        super.updateTransform();

        for (const [name, mesh] of this.layerMeshes)
            mesh.renderable = !this.hiddenSlots.has(name);
    }

    override destroy(...args: Parameters<Spine["destroy"]>): void {
        this.layerMeshes.clear();
        this.hiddenSlots.clear();
        super.destroy(...args);
    }
}
