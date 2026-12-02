import type { StandingScene } from "./loadStandingScene";
import type { CutsceneScene } from "./loadCutsceneScene";
import type { ImportedSpine, SpineMatch } from "./importSpineModel";
import type { SpineMedia } from "@/types/media";

export interface ImportedSpinePreset {
    model: ImportedSpine;
    match: SpineMatch;
}

function replaceMedia(media: SpineMedia, preset: ImportedSpinePreset): SpineMedia {
    const uploaded = preset.model.scene.media;

    return {
        ...media,
        format: uploaded.format,
        version: uploaded.version,
        skeleton: uploaded.skeleton,
        atlas: uploaded.atlas,
        pages: uploaded.pages
    };
}

export function applyImportedStanding(scene: StandingScene, preset?: ImportedSpinePreset): StandingScene {
    if (!preset || scene.media.skeleton.sha256 !== preset.match.skeletonSha256)
        return scene;

    return { ...scene, media: replaceMedia(scene.media, preset) };
}

export function applyImportedCutscene(scene: CutsceneScene, preset?: ImportedSpinePreset): CutsceneScene {
    if (!preset)
        return scene;

    let replaced = false;
    const media = Object.fromEntries(Object.entries(scene.media).map(([id, media]) => {
        if (media.kind !== "spine" || media.skeleton.sha256 !== preset.match.skeletonSha256)
            return [id, media];

        replaced = true;
        return [id, replaceMedia(media, preset)];
    }));

    return replaced ? { ...scene, media } : scene;
}
