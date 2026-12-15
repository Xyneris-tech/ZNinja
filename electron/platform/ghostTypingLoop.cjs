function createGhostTypingController({ keys, isShiftPressed, isKeyPressed, toChar, onStart }) {
    let intervalId = null;

    function start(onKey) {
        if (intervalId) return true;
        if (onStart && onStart() === false) return false;

        const keyStates = new Map();
        const keyCounters = new Map();

        intervalId = setInterval(() => {
            const shift = isShiftPressed();
            for (const key of keys) {
                if (isKeyPressed(key)) {
                    if (!keyStates.get(key)) {
                        keyStates.set(key, true);
                        keyCounters.set(key, 0);
                        onKey({ vKey: key, text: toChar(key, shift) });
                    } else {
                        const count = (keyCounters.get(key) || 0) + 1;
                        keyCounters.set(key, count);
                        if (count > 15 && (count - 15) % 2 === 0) {
                            onKey({ vKey: key, text: toChar(key, shift) });
                        }
                    }
                } else {
                    keyStates.set(key, false);
                    keyCounters.set(key, 0);
                }
            }
        }, 30);

        return true;
    }

    function stop() {
        if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
        return true;
    }

    return { start, stop };
}

module.exports = { createGhostTypingController };
