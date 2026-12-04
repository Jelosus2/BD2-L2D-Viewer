export function sceneMediaKey(value: unknown): string {
    function canonical(value: unknown): unknown {
        if (Array.isArray(value))
            return value.map(canonical);

        if (value !== null && typeof value === "object")
        {
            const entry = value as Record<string, unknown>;

            if (typeof entry.url === "string" && typeof entry.sha256 === "string" && typeof entry.bytes === "number")
                return { sha256: entry.sha256, bytes: entry.bytes };

            return Object.fromEntries(Object.keys(entry).sort().map((key) => [key, canonical(entry[key])]));
        }

        return value;
    }

    return JSON.stringify(canonical(value));
}
