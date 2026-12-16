const config = require('./config.cjs');
const gemini = require('./gemini.cjs');
const openaiCompat = require('./providers/openaiCompat.cjs');

let activeAbortController = null;

function abortActiveStream() {
    gemini.abortActiveStream();
    if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
    }
}

async function listModels() {
    const { provider, providerKeys } = config.getProviderConfig();
    if (provider === 'gemini') {
        return gemini.listModels();
    }
    return openaiCompat.listProviderModels(provider, providerKeys[provider]);
}

async function runOpenAIStream(provider, keys, payload, callbacks) {
    abortActiveStream();
    activeAbortController = new AbortController();
    const stored = config.getAvailableModels();
    await openaiCompat.streamOpenAICompat(
        {
            ...payload,
            provider,
            keys,
            systemInstruction: config.getSystemInstruction(),
            availableModels: stored?.models || []
        },
        callbacks,
        activeAbortController.signal
    );
    activeAbortController = null;
}

const ALL_PROVIDERS = ['gemini', 'groq', 'openrouter'];

function getFallbackChain(primary, fallbackProvider, providerKeys) {
    if (fallbackProvider === 'none') return [];
    const hasKeys = (p) => (providerKeys[p] || []).length > 0;
    if (fallbackProvider === 'auto') {
        return ALL_PROVIDERS.filter(p => p !== primary && hasKeys(p));
    }
    return fallbackProvider !== primary && hasKeys(fallbackProvider) ? [fallbackProvider] : [];
}

async function askWithProvider(p, payload, providerKeys, systemInstruction, availableModels) {
    if (p === 'gemini') return gemini.askGemini(payload);
    return openaiCompat.askOpenAICompat({ ...payload, provider: p, keys: providerKeys[p], systemInstruction, availableModels }, null);
}

async function askAI(payload) {
    const { provider, fallbackProvider, providerKeys } = config.getProviderConfig();
    const systemInstruction = config.getSystemInstruction();
    const availableModels = config.getAvailableModels()?.models || [];
    const chain = [provider, ...getFallbackChain(provider, fallbackProvider, providerKeys)];

    let lastResult = { success: false, error: 'No AI provider configured.' };
    for (const p of chain) {
        lastResult = await askWithProvider(p, payload, providerKeys, systemInstruction, availableModels);
        if (lastResult.success) return lastResult;
        console.warn(`${p} failed (${lastResult.error}); checking next fallback...`);
    }
    return lastResult;
}

function streamWithProvider(p, payload, providerKeys, callbacks) {
    if (p === 'gemini') return gemini.streamGemini(payload, callbacks);
    return runOpenAIStream(p, providerKeys[p], payload, callbacks);
}

async function streamAI(payload, callbacks) {
    const { provider, fallbackProvider, providerKeys } = config.getProviderConfig();
    const chain = [provider, ...getFallbackChain(provider, fallbackProvider, providerKeys)];
    let primaryError = null;

    for (let idx = 0; idx < chain.length; idx++) {
        const p = chain[idx];
        const isLast = idx === chain.length - 1;
        let streamedAnyChunk = false;
        let shouldFallback = false;

        await streamWithProvider(p, payload, providerKeys, {
            onChunk: (data, replace) => {
                streamedAnyChunk = true;
                callbacks.onChunk?.(data, replace);
            },
            onDone: callbacks.onDone,
            onError: (err) => {
                const userStopped = String(err).toLowerCase().includes('stopped by user');
                if (!isLast && !streamedAnyChunk && !userStopped) {
                    if (idx === 0) primaryError = err;
                    console.warn(`${p} stream failed (${err}); falling back to ${chain[idx + 1]}`);
                    shouldFallback = true;
                } else {
                    const combinedErr = primaryError && idx > 0
                        ? `${primaryError} | Fallback (${p}): ${err}`
                        : err;
                    callbacks.onError?.(combinedErr);
                }
            }
        });

        if (!shouldFallback) return;
    }
}

module.exports = {
    listModels,
    askAI,
    streamAI,
    abortActiveStream
};
