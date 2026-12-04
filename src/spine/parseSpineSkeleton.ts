import type { SpineMedia } from "@/types/media";

import { AtlasAttachmentLoader, BinaryInput, SkeletonBinary, SkeletonJson, type TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

export function parseSpineSkeleton(bytes: ArrayBuffer, atlas: TextureAtlas, format: SpineMedia["format"] = "binary", scale = 1) {
    const json = format === "json" ? JSON.parse(new TextDecoder().decode(bytes)) : undefined;
    const header = format === "binary" ? new BinaryInput(new Uint8Array(bytes)) : undefined;

    header?.readInt32();
    header?.readInt32();

    const version = header ? header.readString() : json?.skeleton?.spine;
    if (typeof version !== "string" || !/^4\.2\.\d+$/.test(version))
        throw new Error(`This viewer supports Spine 4.2 models. Received ${version ?? "an unknown version"}.`);

    const loader = new AtlasAttachmentLoader(atlas);

    if (format === "json")
    {
        const parser = new SkeletonJson(loader);
        parser.scale = scale;

        return parser.readSkeletonData(json);
    }

    const parser = new SkeletonBinary(loader);
    parser.scale = scale;

    return parser.readSkeletonData(new Uint8Array(bytes));
}
