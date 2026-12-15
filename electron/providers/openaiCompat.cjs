const PROVIDER_PRESETS = {
    groq: {
        label: 'Groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        defaultModels: [
            'llama-3.3-70b-versatile',
            'meta-llama/llama-4-scout-17b-16e-instruct',
            'compound-beta',
            'qwen/qwen3-32b'
        ],
        visionModels: [
            'meta-llama/llama-4-scout-17b-16e-instruct',
            'meta-llama/llama-4-maverick-17b-128e-instruct'
        ],
        searchModel: 'compound-beta',
        whisperModel: 'whisper-large-v3-turbo',
        extraHeaders: {}
    },
    openrouter: {
        label: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        defaultModels: [
            'meta-llama/llama-3.3-70b-instruct:free',
            'qwen/qwen3-coder:free',
            'google/gemma-3-27b-it:free'
        ],
        visionModels: [
            'google/gemma-3-27b-it:free',
            'meta-llama/llama-3.2-11b-vision-instruct:free'
        ],
        searchModel: null,
        whisperModel: null,
        extraHeaders: {
            'HTTP-Referer': 'https://github.com/gajju44/ZNinja',
            'X-Title': 'ZNinja'
        }
    }
};

function getPreset(provider) {
    const preset = PROVIDER_PRESETS[provider];
    if (!preset) throw new Error(`Unsupported OpenAI-compatible provider: ${provider}`);
    return preset;
}

function buildHeaders(apiKey, preset) {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        ...preset.extraHeaders
    };
}

function filterModels(provider, rawModels) {
    const active = (rawModels || []).filter(m => m && m.id && m.active !== false);
    const ids = active.map(m => m.id);
    if (provider === 'openrouter') {
        return ids.filter(id => id.endsWith(':free'));
    }
    const excluded = ['whisper', 'tts', 'guard', 'orpheus', 'playai'];
    const chat = ids.filter(id => !excluded.some(word => id.toLowerCase().includes(word)));
    chat.sort((a, b) => (a === 'llama-3.3-70b-versatile' ? -1 : b === 'llama-3.3-70b-versatile' ? 1 : 0));
    return chat;
}

async function listProviderModels(provider, keys) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        return { success: false, models: [], invalidIndices: [], apiErrorType: 'no_key' };
    }

    const invalidIndices = [];
    let discoveredModels = [];
    let sawEmptyModelList = false;

    for (let i = 0; i < keys.length; i++) {
        try {
            const res = await fetch(`${preset.baseUrl}/models`, {
                headers: buildHeaders(keys[i], preset)
            });
            if (res.ok) {
                const json = await res.json();
                const filtered = filterModels(provider, json.data);
                console.log(`${preset.label} /models key #${i + 1}: ${json.data?.length ?? 0} total, ${filtered.length} usable`);
                if (filtered.length > 0 && discoveredModels.length === 0) {
                    discoveredModels = filtered;
                } else if (filtered.length === 0) {
                    sawEmptyModelList = true;
                }
            } else if (res.status === 401 || res.status === 403) {
                invalidIndices.push(i);
            } else {
                console.warn(`${preset.label} /models key #${i + 1} HTTP ${res.status}`);
            }
        } catch (err) {
            console.warn(`${preset.label} key #${i + 1} model check failed:`, err.message);
        }
    }

    if (invalidIndices.length === keys.length) {
        return { success: false, models: [], invalidIndices, apiErrorType: 'invalid_key' };
    }

    if (discoveredModels.length === 0 && sawEmptyModelList) {
        return {
            success: false,
            models: [],
            invalidIndices,
            apiErrorType: 'no_models_enabled',
            error: `No active chat models are enabled for your ${preset.label} API key. Enable models in ${preset.label} Console -> Limits / Model Permissions.`
        };
    }

    const models = discoveredModels.length > 0 ? discoveredModels : preset.defaultModels;
    return { success: true, models, invalidIndices, apiErrorType: null };
}

function buildMessages({ prompt, images = [], history = [], systemInstruction }) {
    const messages = [];
    if (systemInstruction) {
        messages.push({ role: 'system', content: systemInstruction });
    }

    for (const msg of history) {
        const role = msg.role === 'model' ? 'assistant' : 'user';
        const text = msg.parts?.[0]?.text || msg.text || '';
        if (text) messages.push({ role, content: text });
    }

    if (images.length > 0) {
        const content = [{ type: 'text', text: prompt || 'Analyze this image and provide the solution.' }];
        for (const img of images) {
            const url = img.startsWith('data:') ? img : `data:image/png;base64,${img}`;
            content.push({ type: 'image_url', image_url: { url } });
        }
        messages.push({ role: 'user', content });
    } else {
        messages.push({ role: 'user', content: prompt || '' });
    }

    return messages;
}

function resolveModel(provider, requestedModel, hasImages, workingMode) {
    const preset = getPreset(provider);
    if (hasImages) {
        const isVision = preset.visionModels.some(v => requestedModel === v) ||
            (requestedModel && /vision|gemma-3|llama-4|vl/i.test(requestedModel));
        return isVision ? requestedModel : preset.visionModels[0];
    }
    if (workingMode === 'search' && preset.searchModel) {
        return preset.searchModel;
    }
    if (!requestedModel || requestedModel === 'zninja-auto-smart' || requestedModel.includes('gemini-')) {
        return preset.defaultModels[0];
    }
    return requestedModel;
}

async function transcribeAudioWithGroq({ audioData, apiKey, signal }) {
    const match = audioData.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new Error('Invalid audio data format');

    const mimeType = match[1];
    const ext = mimeType.split('/')[1]?.split(';')[0] || 'webm';
    const buffer = Buffer.from(match[2], 'base64');

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimeType }), `recording.${ext}`);
    form.append('model', PROVIDER_PRESETS.groq.whisperModel);

    const res = await fetch(`${PROVIDER_PRESETS.groq.baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}` },
        body: form,
        signal
    });

    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Groq Whisper failed (${res.status}): ${text}`);
    }
    const json = await res.json();
    return json.text || '';
}

async function askOpenAICompat({ provider, keys, prompt, modelName, images, image, audioData, history = [], systemInstruction, workingMode, availableModels = [] }, signal) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        return { success: false, error: `No API key configured for ${preset.label}.` };
    }

    if (audioData && !preset.whisperModel) {
        return { success: false, error: `Audio transcription is not available for ${preset.label}.` };
    }

    const allImages = Array.isArray(images) && images.length > 0 ? images.filter(Boolean) : (image ? [image] : []);
    const modelsToTry = buildModelsToTry(provider, modelName, allImages.length > 0, workingMode, availableModels);

    let lastError = 'All keys failed.';
    let cachedTranscript = null;

    for (const model of modelsToTry) {
        for (let i = 0; i < keys.length; i++) {
            try {
                let finalPrompt = prompt;
                if (audioData) {
                    if (cachedTranscript === null) {
                        cachedTranscript = await transcribeAudioWithGroq({ audioData, apiKey: keys[i], signal });
                    }
                    finalPrompt = `${prompt || 'Prepare professional Minutes of Meeting from this transcript:'}\n\nTranscript:\n${cachedTranscript}`;
                }

                const res = await fetch(`${preset.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: buildHeaders(keys[i], preset),
                    body: JSON.stringify({
                        model,
                        messages: buildMessages({ prompt: finalPrompt, images: allImages, history, systemInstruction })
                    }),
                    signal
                });

                if (!res.ok) {
                    lastError = `${preset.label} (${res.status}) on ${model}: ${await res.text()}`;
                    continue;
                }

                const json = await res.json();
                const text = json.choices?.[0]?.message?.content || '';
                return { success: true, text, usedModel: `${provider}:${model}` };
            } catch (err) {
                if (err.name === 'AbortError') return { success: false, error: 'Aborted' };
                lastError = err.message;
            }
        }
    }

    return { success: false, error: lastError };
}

function buildModelsToTry(provider, modelName, hasImages, workingMode, availableModels = []) {
    const preset = getPreset(provider);
    const isAuto = !modelName || modelName === 'zninja-auto-smart' || modelName.includes('gemini-');
    const primaryModel = resolveModel(provider, modelName, hasImages, workingMode);

    if (!isAuto) {
        return [primaryModel];
    }

    const pool = (availableModels || []).filter(m => m && !m.includes('gemini-'));
    const fallbackPool = hasImages ? preset.visionModels : (pool.length > 0 ? pool.slice(0, 3) : preset.defaultModels);
    return [...new Set([primaryModel, ...fallbackPool])];
}

async function streamOpenAICompat({ provider, keys, prompt, modelName, images, image, history = [], systemInstruction, workingMode, availableModels = [] }, callbacks, signal) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        callbacks.onError?.(`No API key configured for ${preset.label}.`);
        return false;
    }

    const allImages = Array.isArray(images) && images.length > 0 ? images.filter(Boolean) : (image ? [image] : []);
    const modelsToTry = buildModelsToTry(provider, modelName, allImages.length > 0, workingMode, availableModels);
    const messages = buildMessages({ prompt, images: allImages, history, systemInstruction });

    let lastError = `All ${preset.label} API keys failed. Please check your key or quota.`;

    for (const model of modelsToTry) {
        for (let i = 0; i < keys.length; i++) {
            try {
                const res = await fetch(`${preset.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: buildHeaders(keys[i], preset),
                    body: JSON.stringify({ model, messages, stream: true }),
                    signal
                });

                if (!res.ok) {
                    const errBody = await res.text();
                    lastError = `${preset.label} (${res.status}) on ${model}: ${errBody}`;
                    console.warn(`${preset.label} key #${i + 1} failed (${res.status}) on ${model}:`, errBody);
                    continue;
                }

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data:')) continue;
                        const dataStr = trimmed.slice(5).trim();
                        if (dataStr === '[DONE]') continue;

                        try {
                            const parsed = JSON.parse(dataStr);
                            const delta = parsed.choices?.[0]?.delta?.content;
                            if (delta) callbacks.onChunk?.(delta);
                        } catch {
                            // Ignore partial SSE JSON frames
                        }
                    }
                }

                callbacks.onDone?.(`${provider}:${model}`);
                return true;
            } catch (err) {
                if (err.name === 'AbortError') {
                    callbacks.onError?.('Generation stopped by user.');
                    return false;
                }
                lastError = err.message;
                console.warn(`${preset.label} stream error with key #${i + 1}:`, err.message);
            }
        }
    }

    callbacks.onError?.(lastError);
    return false;
}

module.exports = {
    PROVIDER_PRESETS,
    listProviderModels,
    askOpenAICompat,
    streamOpenAICompat
};
