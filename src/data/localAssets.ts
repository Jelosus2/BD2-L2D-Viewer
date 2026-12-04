import type { MediaFile } from "@/types/media";

import { createLocalId } from "@/utils/createLocalId";

const assets = new Map<string, { file: File; sha256: string }>();

export function registerLocalAsset(file: File, sha256: string): MediaFile {
    const url = `local:${createLocalId()}`;
    assets.set(url, { file, sha256 });

    return { url, sha256, bytes: file.size };
}

export function findLocalAsset(url: string, sha256?: string): File | undefined {
    const direct = assets.get(url);
    if (direct)
        return direct.file;

    if (url.startsWith("local:"))
        return;

    if (sha256)
    {
        for (const asset of assets.values())
        {
            if (asset.sha256 === sha256)
                return asset.file;
        }
    }
}

export function releaseLocalAsset(url: string) {
    assets.delete(url);
}
