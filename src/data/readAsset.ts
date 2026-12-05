import type { MediaFile } from "@/types/media";

import { findLocalAsset } from "./localAssets";
import { hashSha256 } from "@/utils/hashSha256";

type AssetRequest = Pick<MediaFile, "url"> & Partial<Pick<MediaFile, "sha256" | "bytes">>;

export async function readAsset(file: AssetRequest, signal: AbortSignal, cache: RequestCache = "default"): Promise<ArrayBuffer> {
    signal.throwIfAborted();

    const base = new URL(import.meta.env.BASE_URL, document.baseURI);
    const url = new URL(file.url, base);
    const local = findLocalAsset(file.url, file.sha256);
    const registered = file.url.startsWith("local:") && local !== undefined;

    if (!registered && (
        !file.url || file.url.trim() !== file.url ||
        /^[a-z][a-z\d+.-]*:/i.test(file.url) ||
        file.url.startsWith("/") || file.url.includes("\\") ||
        url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
        url.search || url.hash
    ))
    {
        throw new Error(`Expected an app-relative asset path: ${file.url}`);
    }

    if (file.bytes !== undefined && (!Number.isSafeInteger(file.bytes) || file.bytes < 0))
        throw new Error(`Invalid byte count: ${file.url}`);

    if (file.sha256 !== undefined && !/^[a-f\d]{64}$/i.test(file.sha256))
        throw new Error(`Invalid SHA-256: ${file.url}`);

    for (let attempt = 0; attempt < 2; attempt++)
    {
        signal.throwIfAborted();
        let bytes: ArrayBuffer;

        if (local)
        {
            bytes = await local.arrayBuffer();
        }
        else
        {
            const response = await fetch(url, {
                signal,
                cache: attempt === 0 ? cache : "reload",
                ...(attempt === 1 ? { headers: { "Cache-Control": "no-cache, no-transform" } } : {})
            });

            if (!response.ok)
                throw new Error(`Could not load ${file.url}: HTTP ${response.status}`);

            bytes = await response.arrayBuffer();
        }

        signal.throwIfAborted();

        let mismatch = file.bytes !== undefined && bytes.byteLength !== file.bytes
            ? `Byte count mismatch: expected ${file.bytes}, received ${bytes.byteLength}.`
            : "";

        if (!mismatch && file.sha256 !== undefined)
        {
            const actual = await hashSha256(bytes);
            signal.throwIfAborted();

            if (actual !== file.sha256.toLowerCase())
                mismatch = "SHA-256 mismatch.";
        }

        if (!mismatch)
            return bytes;

        if (local || attempt === 1)
        {
            throw new Error(local
                ? `${mismatch}\n${file.url}`
                : `${mismatch}\nThe downloaded file differs from the original. Try clearing this site's cache and/or disabling data saving/image compression in your browser.\n${file.url}`);
        }
    }

    throw new Error(`Could not verify ${file.url}`);
}
