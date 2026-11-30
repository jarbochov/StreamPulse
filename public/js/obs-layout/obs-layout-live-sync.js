export function createLiveTransformSync({ send, acknowledge, fail }) {
    const queues = new WeakMap();
    return function sync(item, snapshot) {
        const existing = queues.get(item);
        if (existing) {
            snapshot.refreshBackdrop ||= existing.pending?.refreshBackdrop || false;
            existing.pending = snapshot;
            return existing.done;
        }
        const queue = { pending: snapshot };
        queues.set(item, queue);
        queue.done = (async () => {
            while (queue.pending) {
                const next = queue.pending;
                queue.pending = null;
                try {
                    const result = await send(item, next);
                    if (!result?.skipped) acknowledge(item, next, !queue.pending);
                } catch (error) {
                    fail(item, next, error);
                }
            }
        })().finally(() => queues.delete(item));
        return queue.done;
    };
}
