const fs = require('fs');
const crypto = require('crypto');

module.exports = function createDimensionProbe({ responsePath, publish }) {
    let active = null;
    let queue = Promise.resolve();
    return {
        current: () => active,
        request(sourceName, filterName) {
            const run = async () => {
                if (!responsePath) throw new Error('Source dimensions are unavailable without an OBS Layout data directory.');
                const id = crypto.randomBytes(16).toString('hex');
                active = { id, sourceName, filterName };
                try {
                    publish();
                    const deadline = Date.now() + 1800;
                    while (Date.now() < deadline) {
                        try {
                            const reply = JSON.parse(fs.readFileSync(responsePath, 'utf8'));
                            if (reply.id === id) {
                                if (reply.width > 0 && reply.height > 0) return { w: reply.width, h: reply.height };
                                throw new Error(reply.error || 'OBS could not determine the unfiltered source dimensions.');
                            }
                        } catch (error) {
                            if (error.code !== 'ENOENT' && error.code !== 'EPERM' && error.code !== 'EBUSY' && !(error instanceof SyntaxError)) throw error;
                        }
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                    throw new Error('Cannot recover the unfiltered source dimensions. Download and reload the current streampulse-aspect.lua in OBS, then retry.');
                } finally {
                    active = null;
                    publish();
                }
            };
            const result = queue.then(run);
            queue = result.catch(() => {});
            return result;
        }
    };
};
