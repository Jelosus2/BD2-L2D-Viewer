import type { StandingScene } from "./loadStandingScene";
import type { StandingPreviewEntry } from "./loadStandingPreviewIndex";
import type { MediaFile } from "@/types/media";

import { registerLocalAsset, releaseLocalAsset } from "./localAssets";
import { readAsset } from "./readAsset";
import { parseSpineSkeleton } from "@/spine/parseSpineSkeleton";
import { createLocalId } from "@/utils/createLocalId";
import { hashSha256 } from "@/utils/hashSha256";
import { AnimationState, AnimationStateData, Physics, Skeleton, Texture, TextureAtlas } from "@esotericsoftware/spine-pixi-v7";

export interface SpineMatch {
    key: string;
    ownerId: string;
    mode: "character" | "ultimate" | "dating";
    optionId: string;
    label: string;
    skeletonSha256: string;
    characterVersion?: "original" | "onestore" | "r18";
}

export interface ImportedSpine {
    entry: StandingPreviewEntry;
    scene: StandingScene;
    key: string;
    filename: string;
    animations: string[];
    skins: string[];
    bones: string[];
    preset?: SpineMatch;
    dispose(): void;
}

type Candidate = SpineMatch & {
    keys: string[];
    names: string[];
    animations: string[];
    requiredSkins: string[];
    requiredBones: string[];
};

class MetadataTexture extends Texture {
    setFilters() {}
    setWraps() {}
    dispose() {}
}

export async function inspectSpineFiles(files: File[], name: string, signal: AbortSignal): Promise<ImportedSpine> {
    const skeletons = files.filter(file => /\.(skel|json)$/i.test(file.name));
    const atlases = files.filter(file => /\.atlas(?:\.txt)?$/i.test(file.name));

    if (skeletons.length !== 1 || atlases.length !== 1)
        throw new Error("Choose one skeleton (.skel or .json), one atlas, and its PNG images.");

    const atlas = new TextureAtlas(await atlases[0].text());
    const registered: MediaFile[] = [];
    const dispose = () => registered.forEach(file => releaseLocalAsset(file.url));

    try
    {
        signal.throwIfAborted();
        if (atlas.pages.length === 0 || new Set(atlas.pages.map(page => page.name)).size !== atlas.pages.length)
            throw new Error("The atlas has no pages or contains duplicate page names.");

        const pages: Record<string, MediaFile> = {};
        const add = async (file: File) => {
            const bytes = await file.arrayBuffer();
            const sha256 = await hashSha256(bytes);

            signal.throwIfAborted();

            const media = registerLocalAsset(file, sha256);
            registered.push(media);

            return { media, bytes };
        };

        for (const page of atlas.pages)
        {
            const basename = page.name.replace(/\\/g, "/").split("/").pop()!.toLowerCase();
            const candidates = files.filter(file => file.name.toLowerCase() === basename && /\.png$/i.test(file.name));

            if (candidates.length !== 1)
                throw new Error(`${candidates.length === 0 ? "Missing" : "Ambiguous"} atlas image: ${page.name}`);

            const image = await createImageBitmap(candidates[0]);

            image.close();
            signal.throwIfAborted();

            if (!Number.isSafeInteger(page.width) || !Number.isSafeInteger(page.height) || page.width <= 0 || page.height <= 0)
                throw new Error(`The atlas needs a valid size for ${page.name}.`);

            page.setTexture(new MetadataTexture({ width: page.width, height: page.height }));
            pages[page.name] = (await add(candidates[0])).media;
        }

        const skeleton = await add(skeletons[0]);
        const atlasFile = (await add(atlases[0])).media;
        const format = /\.json$/i.test(skeletons[0].name) ? "json" : "binary";
        const data = parseSpineSkeleton(skeleton.bytes, atlas, format);

        if (!data.version)
            throw new Error("The skeleton has no Spine version.");

        const skin = data.defaultSkin ?? data.skins[0];
        if (!skin)
            throw new Error("The model has no Spine skins to display.");

        const initial = data.findAnimation("idle") ?? data.animations[0];
        const pose = new Skeleton(data);

        pose.setSkin(skin);
        pose.setToSetupPose();

        if (initial)
        {
            const state = new AnimationState(new AnimationStateData(data));
            state.setAnimation(0, initial.name, true);
            state.apply(pose);
        }

        pose.updateWorldTransform(Physics.update);

        const validBounds = (bounds: { x: number; y: number; width: number; height: number }) =>
            [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) && bounds.width > 0 && bounds.height > 0;
        let bounds = pose.getBoundsRect();

        if (!validBounds(bounds))
        {
            pose.setToSetupPose();
            pose.updateWorldTransform(Physics.update);

            bounds = pose.getBoundsRect();
        }

        if (!validBounds(bounds))
            bounds = { x: data.x, y: Skeleton.yDown ? -data.y - data.height : data.y, width: data.width, height: data.height };

        if (!validBounds(bounds))
            throw new Error("The model has no visible geometry in its initial pose.");

        const scale = 900 / Math.max(bounds.width, bounds.height);
        const id = `local-${createLocalId()}`;
        const label = name.trim() || skeletons[0].name.replace(/\.(skel|json)$/i, "");
        const key = await hashSha256(new TextEncoder().encode(JSON.stringify([
            skeleton.media.sha256,
            atlasFile.sha256,
            Object.entries(pages).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, file]) => [name, file.sha256])
        ])).buffer);

        signal.throwIfAborted();

        return {
            key,
            filename: skeletons[0].name.replace(/\.(skel|json)$/i, "").toLowerCase(),
            animations: data.animations.map(value => value.name),
            skins: data.skins.map(value => value.name),
            bones: data.bones.map(value => value.name),
            dispose,
            entry: {
                id,
                label: `${label} (Imported)`,
                kind: "custom",
                catalogUrl: "",
                voices: null
            },
            scene: {
                name: label,
                media: {
                    kind: "spine",
                    format,
                    version: data.version,
                    skeleton: skeleton.media,
                    atlas: atlasFile,
                    pages,
                    parseScale: 1,
                    defaultMixSeconds: 0,
                    mixes: []
                },
                referenceSize: { x: 1000, y: 1000 },
                referencePixelsPerUnit: 1,
                screenMatch: "expand",
                layoutProfiles: [],
                nodes: [{
                    id: "local-root",
                    active: true,
                    opacity: 1,
                    layout: {
                        kind: "rect",
                        anchorMin: { x: 0.5, y: 0.5 },
                        anchorMax: { x: 0.5, y: 0.5 },
                        pivot: { x: 0.5, y: 0.5 },
                        anchoredPosition: {
                            x: -(bounds.x + bounds.width / 2) * scale,
                            y: (bounds.y + bounds.height / 2) * scale
                        },
                        sizeDelta: { x: 1000, y: 1000 },
                        scale: { x: scale, y: scale },
                        rotationDegrees: 0
                    }
                }],
                component: {
                    kind: "spine",
                    id: "local-spine",
                    mediaId: "local-model",
                    enabled: true,
                    color: { r: 1, g: 1, b: 1, a: 1 },
                    skin: skin.name,
                    flipX: false,
                    flipY: false,
                    renderScale: 1,
                    initialAnimation: initial?.name ?? "",
                    initialLoop: true,
                    startupSequence: initial ? [{ animation: initial.name, loop: true }] : []
                }
            }
        };
    }
    catch (error)
    {
        dispose();
        throw error;
    }
    finally
    {
        atlas.dispose();
    }
}

export async function findSpineMatches(model: ImportedSpine, signal: AbortSignal): Promise<{ matches: SpineMatch[]; issues: string[] }> {
    const read = async (path: string) => JSON.parse(new TextDecoder().decode(await readAsset({ url: path }, signal, "no-store")));
    const index = await read("data/spine-import-index.json");

    if (index.schemaVersion !== 2 || !index.sources || !Array.isArray(index.entries))
        throw new Error("Regenerate the BD2 model index for filename-based matching.");

    await Promise.all(["standing-previews", "cutscene-previews", "ultimate-options", "fated-guest-options"].map(async name => {
        if ((await read(`data/${name}.json`)).revision !== index.sources[name])
            throw new Error("The BD2 model index needs to be regenerated.");
    }));

    const entries = index.entries as Candidate[];

    for (const entry of entries)
    {
        if (
            typeof entry.ownerId !== "string" || typeof entry.optionId !== "string" || typeof entry.label !== "string" ||
            !/^[a-f0-9]{64}$/.test(entry.skeletonSha256) || !["character", "ultimate", "dating"].includes(entry.mode) ||
            entry.characterVersion !== undefined && !["original", "onestore", "r18"].includes(entry.characterVersion) ||
            ![entry.keys, entry.names, entry.animations, entry.requiredSkins, entry.requiredBones].every(value => Array.isArray(value) && value.every(item => typeof item === "string"))
        )
        {
            throw new Error("Invalid BD2 model match.");
        }
    }

    const named = entries.filter(entry => entry.names.includes(model.filename));
    const candidates = named.length ? named : entries.filter(entry => entry.keys.includes(model.key));
    const matches: SpineMatch[] = [];
    const issues: string[] = [];

    for (const entry of candidates)
    {
        const checks: Array<{ label: string; required: string[]; available: string[] }> = [
            { label: "animations", required: entry.animations, available: model.animations },
            { label: "skins used by the game setup", required: entry.requiredSkins, available: model.skins },
            { label: "bones used by scene followers", required: entry.requiredBones, available: model.bones }
        ];

        const missing = checks.flatMap(check => {
            const names = check.required.filter(name => !check.available.includes(name));

            return names.length ? [`${check.label}: ${names.slice(0, 5).join(", ")}${names.length > 5
                ? ` (+${names.length - 5} more)` : ""}`]
                : [];
        });

        if (missing.length)
            issues.push(`${entry.label} needs ${missing.join("; ")}.`);
        else
            matches.push(entry);
    }

    return { matches, issues };
}
