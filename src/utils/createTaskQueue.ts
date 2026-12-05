export function createTaskQueue(limit: number) {
    let active = 0;
    const waiting: Array<() => void> = [];

    return async function run<T>(task: () => Promise<T>): Promise<T> {
        if (active < limit)
            active++;
        else
            await new Promise<void>((resolve) => waiting.push(resolve));

        try
        {
            return await task();
        }
        finally
        {
            const next = waiting.shift();

            if (next)
                next();
            else
                active--;
        }
    };
}
