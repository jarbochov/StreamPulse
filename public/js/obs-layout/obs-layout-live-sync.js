export function createLiveTransformSync({ send, acknowledge, fail }) {
    const queues = new WeakMap();
    return function sync(item, snapshot) {
        let settle;
        const done = new Promise(resolve => { settle = resolve; });
        const existing = queues.get(item);
        if (existing) {
            snapshot.refreshBackdrop ||= existing.pending?.snapshot.refreshBackdrop || false;
            existing.pending?.settle({ cancelled: true });
            existing.pending = { snapshot, settle };
            return done;
        }
        const queue = { pending: { snapshot, settle } };
        queues.set(item, queue);
        void (async () => {
            try {
                while (queue.pending) {
                    const next = queue.pending;
                    queue.pending = null;
                    try {
                        const result = await send(item, next.snapshot);
                        if (result?.skipped || result?.cancelled) next.settle({ cancelled: true });
                        else {
                            acknowledge(item, next.snapshot, !queue.pending);
                            next.settle({ applied: true });
                        }
                    } catch (error) {
                        fail(item, next.snapshot, error);
                        next.settle({ error });
                    }
                }
            } finally {
                queues.delete(item);
            }
        })();
        return done;
    };
}
