let nextId = 0;

export function createLocalId(): string {
    if (globalThis.crypto?.randomUUID)
        return globalThis.crypto.randomUUID();

    return `${Date.now().toString(36)}-${(++nextId).toString(36)}`;
}
