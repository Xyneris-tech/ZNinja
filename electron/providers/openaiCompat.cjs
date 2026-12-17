const PROVIDER_PRESETS = {
    groq: {
        label: 'Groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        searchModel: 'compound-beta',
        whisperModel: 'whisper-large-v3-turbo',
        extraHeaders: {}
    },
    openrouter: {
        label: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        searchModel: null,
        whisperModel: null,
        extraHeaders: {
            'HTTP-Referer': 'https://github.com/gajju44/ZNinja',
            'X-Title': 'ZNinja'
        }
    }
};

const providerModelCache = new Map();

function isVisionModelEntry(modelEntry) {
    if (!modelEntry) return false;
    const id = typeof modelEntry === 'string' ? modelEntry : modelEntry.id;
    const arch = typeof modelEntry === 'object' ? modelEntry.architecture : null;
    if (arch) {
        if (Array.isArray(arch.input_modalities) && arch.input_modalities.includes('image')) {
            return true;
        }
        if (typeof arch.modality === 'string' && arch.modality.toLowerCase().includes('image')) {
            return true;
        }
        // If OpenRouter explicitly reports input_modalities without 'image', it is text-only
        if (Array.isArray(arch.input_modalities) && !arch.input_modalities.includes('image')) {
            return false;
        }
    }
    return Boolean(id && /vision|llama-4|[-_/]vl\b|pixtral|llava|gemma-3|gemini/i.test(id));
}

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
    let filtered = active;
    if (provider === 'openrouter') {
        filtered = active.filter(m => m.id.endsWith(':free'));
    } else {
        const excluded = ['whisper', 'tts', 'guard', 'orpheus', 'playai'];
        filtered = active.filter(m => !excluded.some(word => m.id.toLowerCase().includes(word)));
        filtered.sort((a, b) => (a.id === 'llama-3.3-70b-versatile' ? -1 : b.id === 'llama-3.3-70b-versatile' ? 1 : 0));
    }
    const ids = filtered.map(m => m.id);
    const visionIds = filtered.filter(isVisionModelEntry).map(m => m.id);
    return { ids, visionIds };
}

async function listProviderModels(provider, keys) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        return { success: false, models: [], visionModels: [], invalidIndices: [], apiErrorType: 'no_key' };
    }

    const invalidIndices = [];
    let discoveredModels = [];
    let discoveredVisionModels = [];
    let sawEmptyModelList = false;

    for (let i = 0; i < keys.length; i++) {
        try {
            const res = await fetch(`${preset.baseUrl}/models`, {
                headers: buildHeaders(keys[i], preset)
            });
            if (res.ok) {
                const json = await res.json();
                const { ids, visionIds } = filterModels(provider, json.data);
                console.log(`${preset.label} /models key #${i + 1}: ${json.data?.length ?? 0} total, ${ids.length} usable, ${visionIds.length} vision`);
                if (ids.length > 0 && discoveredModels.length === 0) {
                    discoveredModels = ids;
                    discoveredVisionModels = visionIds;
                } else if (ids.length === 0) {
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
        return { success: false, models: [], visionModels: [], invalidIndices, apiErrorType: 'invalid_key' };
    }

    if (discoveredModels.length === 0) {
        return {
            success: false,
            models: [],
            visionModels: [],
            invalidIndices,
            apiErrorType: sawEmptyModelList ? 'no_models_enabled' : 'fetch_failed',
            error: sawEmptyModelList
                ? `No active chat models are enabled for your ${preset.label} API key. Enable models in ${preset.label} Console -> Limits / Model Permissions.`
                : `Failed to fetch available models from ${preset.label}.`
        };
    }

    providerModelCache.set(provider, {
        models: discoveredModels,
        visionModels: discoveredVisionModels,
        fetchedAt: Date.now()
    });
    return { success: true, models: discoveredModels, visionModels: discoveredVisionModels, invalidIndices, apiErrorType: null };
}

async function ensureProviderModels(provider, keys, availableModels = []) {
    const cached = providerModelCache.get(provider);
    if (cached) {
        return cached;
    }
    if (keys && keys.length > 0) {
        const res = await listProviderModels(provider, keys);
        if (res.success) {
            return { models: res.models, visionModels: res.visionModels };
        }
    }
    const cleanAvailable = (availableModels || []).filter(m => m && !m.includes('gemini-'));
    return {
        models: cleanAvailable,
        visionModels: cleanAvailable.filter(m => isVisionModelEntry(m))
    };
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

function resolveModel(provider, requestedModel, hasImages, workingMode, liveModels = [], visionPool = []) {
    const preset = getPreset(provider);
    if (hasImages) {
        const isVision = visionPool.includes(requestedModel) || isVisionModelEntry(requestedModel);
        if (isVision) return requestedModel;
        return visionPool[0] || null;
    }
    if (workingMode === 'search' && preset.searchModel) {
        return preset.searchModel;
    }
    if (!requestedModel || requestedModel === 'zninja-auto-smart' || requestedModel.includes('gemini-')) {
        return liveModels[0] || null;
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

function withRequestTimeout(signal, ms = 35000) {
    const timeout = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function resolveReasoningEffort(modelId, reasoningEffort) {
    if (!reasoningEffort || !modelId) return undefined;
    const lower = modelId.toLowerCase();
    const isReasoning =
        lower.includes('o1') ||
        lower.includes('o3') ||
        lower.includes('o4') ||
        lower.includes('gpt-oss') ||
        lower.includes('deepseek-r1') ||
        lower.includes('qwq') ||
        lower.includes('reasoning') ||
        lower.includes('thinking');
    if (!isReasoning) return undefined;
    const map = { Low: 'low', Medium: 'medium', High: 'high', Max: 'high' };
    return map[reasoningEffort];
}

async function askOpenAICompat({ provider, keys, prompt, modelName, images, image, audioData, groqAudioKey, history = [], systemInstruction, workingMode, availableModels = [], reasoningEffort }, signal) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        return { success: false, error: `No API key configured for ${preset.label}.` };
    }

    const whisperKey = preset.whisperModel ? keys[0] : groqAudioKey;
    if (audioData && !whisperKey) {
        return { success: false, error: `Audio transcription is not available for ${preset.label}.` };
    }

    const allImages = Array.isArray(images) && images.length > 0 ? images.filter(Boolean) : (image ? [image] : []);
    const hasImages = allImages.length > 0;
    const isAuto = !modelName || modelName === 'zninja-auto-smart' || modelName.includes('gemini-');
    const live = (hasImages || isAuto) ? await ensureProviderModels(provider, keys, availableModels) : { models: [], visionModels: [] };
    const modelsToTry = buildModelsToTry(provider, modelName, hasImages, workingMode, live.models, live.visionModels);
    if (modelsToTry.length === 0) {
        return {
            success: false,
            error: hasImages
                ? `No vision-capable models found for ${preset.label}.`
                : `No available models found for ${preset.label}.`
        };
    }

    let lastError = 'All keys failed.';
    let cachedTranscript = null;

    for (const model of modelsToTry) {
        for (let i = 0; i < keys.length; i++) {
            try {
                let finalPrompt = prompt;
                if (audioData) {
                    if (cachedTranscript === null) {
                        cachedTranscript = await transcribeAudioWithGroq({ audioData, apiKey: preset.whisperModel ? keys[i] : whisperKey, signal });
                    }
                    finalPrompt = `${prompt || 'Summarize this audio transcript accurately. State whether it is a single speaker or multiple speakers based only on the transcript, and summarize the key points clearly. Only include Action Items or a Meeting Minutes format if it is genuinely a multi-person meeting with tasks discussed. Never invent fake participants, job titles, dates, placeholders, or action items.'}\n\nTranscript:\n${cachedTranscript}`;
                }

                const effortParam = resolveReasoningEffort(model, reasoningEffort);
                const res = await fetch(`${preset.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: buildHeaders(keys[i], preset),
                    body: JSON.stringify({
                        model,
                        messages: buildMessages({ prompt: finalPrompt, images: allImages, history, systemInstruction }),
                        ...(effortParam ? { reasoning_effort: effortParam } : {})
                    }),
                    signal: withRequestTimeout(signal, 35000)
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

function buildModelsToTry(provider, modelName, hasImages, workingMode, liveModels = [], visionPool = []) {
    const isAuto = !modelName || modelName === 'zninja-auto-smart' || modelName.includes('gemini-');
    const primaryModel = resolveModel(provider, modelName, hasImages, workingMode, liveModels, visionPool);

    if (hasImages) {
        return [...new Set([primaryModel, ...visionPool].filter(Boolean))];
    }

    if (!isAuto) {
        return [primaryModel].filter(Boolean);
    }

    const fallbackPool = (liveModels || []).slice(0, 3);
    return [...new Set([primaryModel, ...fallbackPool].filter(Boolean))];
}

async function streamOpenAICompat({ provider, keys, prompt, modelName, images, image, history = [], systemInstruction, workingMode, availableModels = [], reasoningEffort }, callbacks, signal) {
    const preset = getPreset(provider);
    if (!keys || keys.length === 0) {
        callbacks.onError?.(`No API key configured for ${preset.label}.`);
        return false;
    }

    const allImages = Array.isArray(images) && images.length > 0 ? images.filter(Boolean) : (image ? [image] : []);
    const hasImages = allImages.length > 0;
    const isAuto = !modelName || modelName === 'zninja-auto-smart' || modelName.includes('gemini-');
    const live = (hasImages || isAuto) ? await ensureProviderModels(provider, keys, availableModels) : { models: [], visionModels: [] };
    const modelsToTry = buildModelsToTry(provider, modelName, hasImages, workingMode, live.models, live.visionModels);
    if (modelsToTry.length === 0) {
        callbacks.onError?.(
            hasImages
                ? `No vision-capable models found for ${preset.label}.`
                : `No available models found for ${preset.label}.`
        );
        return false;
    }
    const messages = buildMessages({ prompt, images: allImages, history, systemInstruction });

    let lastError = `All ${preset.label} API keys failed. Please check your key or quota.`;

    for (const model of modelsToTry) {
        for (let i = 0; i < keys.length; i++) {
            try {
                const effortParam = resolveReasoningEffort(model, reasoningEffort);
                const res = await fetch(`${preset.baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: buildHeaders(keys[i], preset),
                    body: JSON.stringify({
                        model,
                        messages,
                        stream: true,
                        ...(effortParam ? { reasoning_effort: effortParam } : {})
                    }),
                    signal: withRequestTimeout(signal, 35000)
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
                            const deltaObj = parsed.choices?.[0]?.delta;
                            const thought = deltaObj?.reasoning || deltaObj?.reasoning_content;
                            if (thought) callbacks.onChunk?.({ thought });
                            if (deltaObj?.content) callbacks.onChunk?.(deltaObj.content);
                        } catch {
                            // Ignore partial SSE JSON frames
                        }
                    }
                }

                callbacks.onDone?.(`${provider}:${model}`);
                return true;
            } catch (err) {
                if (err.name === 'AbortError' && signal?.aborted) {
                    callbacks.onError?.('Generation stopped by user.');
                    return false;
                }
                lastError = err.name === 'TimeoutError' || err.name === 'AbortError'
                    ? `${preset.label} timed out on ${model}`
                    : err.message;
                console.warn(`${preset.label} stream error with key #${i + 1} on ${model}:`, lastError);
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
