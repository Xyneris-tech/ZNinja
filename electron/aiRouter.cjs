const config = require('./config.cjs');
const gemini = require('./gemini.cjs');
const openaiCompat = require('./providers/openaiCompat.cjs');
const webSearch = require('./providers/webSearch.cjs');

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
    return openaiCompat.askOpenAICompat({
        ...payload,
        provider: p,
        keys: providerKeys[p],
        groqAudioKey: providerKeys.groq?.[0] || '',
        systemInstruction,
        availableModels
    }, null);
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

async function runOpenAIDeepResearch(p, keys, payload, searchCfg, callbacks) {
    abortActiveStream();
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;
    const availableModels = config.getAvailableModels()?.models || [];

    try {
        callbacks.onChunk?.('*Planning research queries...*', true);
        const queryPrompt = `Generate 3 concise web search queries to thoroughly research this topic. Return ONLY a JSON array of 3 strings.\n\nTopic: ${payload.prompt}`;
        const planRes = await openaiCompat.askOpenAICompat({
            provider: p,
            keys,
            prompt: queryPrompt,
            modelName: payload.modelName,
            availableModels
        }, signal);

        let queries = [payload.prompt];
        if (planRes.success && planRes.text) {
            const match = planRes.text.match(/\[[\s\S]*?\]/);
            if (match) {
                try {
                    const parsed = JSON.parse(match[0]);
                    if (Array.isArray(parsed) && parsed.length > 0) queries = parsed.slice(0, 3).map(String);
                } catch {}
            }
        }

        if (signal.aborted) return;
        callbacks.onChunk?.(`*Searching ${queries.length} web queries...*`, true);
        const batches = await Promise.all(queries.map(q => webSearch.runWebSearch(q, { ...searchCfg, maxResults: 4, signal })));
        const seen = new Set();
        const combined = [];
        for (const list of batches) {
            for (const item of list) {
                const key = item.url || item.content.slice(0, 60);
                if (!seen.has(key)) {
                    seen.add(key);
                    combined.push(item);
                }
            }
        }

        if (signal.aborted) return;
        callbacks.onChunk?.('', true);
        const context = webSearch.formatSearchContext(combined);
        const synthesisPrompt = context
            ? `${context}\n\nProvide a comprehensive, well-structured research report with source citations for:\n${payload.prompt}`
            : payload.prompt;

        await openaiCompat.streamOpenAICompat(
            {
                ...payload,
                prompt: synthesisPrompt,
                provider: p,
                keys,
                systemInstruction: config.getSystemInstruction(),
                availableModels
            },
            callbacks,
            signal
        );
    } finally {
        activeAbortController = null;
    }
}

async function streamWithProvider(p, payload, cfg, callbacks) {
    if (p === 'gemini') return gemini.streamGemini(payload, callbacks);

    const keys = cfg.providerKeys[p];
    const searchCfg = { searchProvider: cfg.searchProvider, searchApiKey: cfg.searchApiKey };
    const isSearchPrompt = payload.workingMode === 'search' || /^\[Search:/i.test(payload.prompt || '');
    const isResearchPrompt = payload.workingMode === 'research' || /^\[(Think|Deep Research):/i.test(payload.prompt || '');

    if (isResearchPrompt && searchCfg.searchProvider !== 'none') {
        return runOpenAIDeepResearch(p, keys, payload, searchCfg, callbacks);
    }

    let nextPayload = payload;
    if (isSearchPrompt && searchCfg.searchProvider !== 'none') {
        const results = await webSearch.runWebSearch(payload.prompt, { ...searchCfg, maxResults: 5 });
        const context = webSearch.formatSearchContext(results);
        if (context) {
            nextPayload = { ...payload, workingMode: 'search', prompt: `${context}\n\nUser Query: ${payload.prompt}` };
        }
    }

    return runOpenAIStream(p, keys, nextPayload, callbacks);
}

async function streamAI(payload, callbacks) {
    const cfg = config.getProviderConfig();
    const { provider, fallbackProvider, providerKeys } = cfg;
    const chain = [provider, ...getFallbackChain(provider, fallbackProvider, providerKeys)];
    let primaryError = null;

    for (let idx = 0; idx < chain.length; idx++) {
        const p = chain[idx];
        const isLast = idx === chain.length - 1;
        let streamedAnyChunk = false;
        let shouldFallback = false;

        await streamWithProvider(p, payload, cfg, {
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
