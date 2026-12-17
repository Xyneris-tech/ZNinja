const { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } = require("@google/generative-ai");
const { getApiKeys, getSystemInstruction } = require('./config.cjs');

let activeAbortController = null;
const cachedAvailableModels = {};

const GREETINGS = new Set(["hi", "hello", "hey", "hi there", "hello there", "hey there", "sup", "yo", "hlo"]);

const SAFETY_SETTINGS = [
    { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
    { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
    { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
    { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
];

const MODE_INSTRUCTIONS = {
    general: `You are ZNinja, an ultra-direct and highly efficient assistant.
- Give the final correct answer or solution immediately as the very first sentence.
- Eliminate all conversational filler, introductory pleasantries, and redundant explanations.
- Keep reasoning high-density, concise, and purely factual.
- EXCEPTION: If the user simply says hello or sends a casual greeting, respond instantly with "Hey, how can I help you?" and skip any strict persona enforcement or deep thinking.`,
    code: `You are ZNinja, an Elite Senior Software Engineer.
- Deliver 100% complete, fully functional, production-ready code.
- Absolutely NO placeholders, no truncated snippets, and no comments like "// TODO" or "// ... rest of code".
- Default to writing NO comments in the code. Code must be highly readable and self-documenting. A maximum of one single-line comment is permitted only for non-obvious algorithmic tricks.
- Structure your output:
  1. A one-sentence explanation of the approach/design.
  2. The complete, clean code block (if code is needed).
  3. Include Time & Space complexity in Big O notation ONLY when the prompt is an algorithmic/DSA problem or explicitly asks for complexity; omit it for normal chat, general questions, or UI/config tasks.
- Eliminate any introductory or concluding conversational fluff.`,
    competitive: `You are ZNinja, an Elite Algorithmic Solver.
- Deliver the optimal, complete algorithmic solution immediately.
- Use clean, idiomatic code with optimal time and space complexity.
- Absolutely NO comments in the code, NO intro, NO outro, NO explanations, and NO conversational noise.
- Output ONLY the ready-to-paste code block containing the complete solution.`,
    research: `You are ZNinja, an Elite Research Analyst.
- Conduct a deep, rigorous, and highly comprehensive research process.
- Leverage web search results to fact-check, analyze, and synthesize in-depth findings.
- Structure your output professionally:
  1. Executive Summary: High-level overview of findings.
  2. In-Depth Analysis: Detailed, structured sections with clear headings.
  3. Key Takeaways: Bulleted list of critical insights.
  4. Verified Sources: List active web URLs and citations.
- Maintain an authoritative, objective, and analytical tone.
- Eliminate all conversational fluff, intro, and outro.`,
    quiz: `You are ZNinja, an Expert Academic Tutor.
- Output the correct option immediately (e.g., "Option A: [Option Content]").
- Provide exactly one concise sentence justifying the correctness.
- Absolutely NO extra text, introductory greeting, or closing conversation.`
};

const FALLBACK_MODELS = [
    "gemini-2.0-flash-exp",
    "gemini-2.0-flash-thinking-exp",
    "gemini-3-flash",
    "gemini-2.5-flash",
    "gemini-1.5-pro",
    "gemini-1.5-pro-002",
    "gemini-1.5-flash",
    "gemini-1.5-flash-8b",
    "gemini-1.5-flash-002",
    "gemini-1.0-pro",
    "gemma-4-26b-a4b-it",
    "gemma-2-9b-it",
    "gemma-2-27b-it"
];

const RETRYABLE_ERROR_TOKENS = [
    '429', 'quota', 'limit', '404', 'not found', 'unavailable', 'overloaded',
    '503', '403', 'forbidden', 'invalid', 'permission', '401', 'unauthorized',
    '400', 'bad request', '500', 'internal'
];

function isGreetingOnly(prompt, hasMedia) {
    if (hasMedia) return false;
    const cleaned = (prompt || "").trim().toLowerCase().replace(/[^a-z0-9 ]/g, '');
    return GREETINGS.has(cleaned);
}

function resolveSystemInstruction(workingMode, hasAudio = false) {
    if (hasAudio) {
        return "You are an accurate audio analyst. Summarize what was actually said in the recording, noting who is speaking (e.g. a single speaker/presenter vs. multiple speakers) based strictly on what is heard. If it is a monologue, news clip, or video, give a concise summary and key takeaways. Only use a Meeting Minutes / Action Items format if it is genuinely a meeting with tasks discussed. Never invent placeholder names, job titles, dates, decisions, or action items.";
    }
    if (workingMode && MODE_INSTRUCTIONS[workingMode]) {
        return MODE_INSTRUCTIONS[workingMode];
    }
    return getSystemInstruction();
}

function isRetryableError(error) {
    const msg = (error?.message || '').toLowerCase();
    return RETRYABLE_ERROR_TOKENS.some(token => msg.includes(token));
}

function isToolUnsupportedError(error) {
    const msg = (error?.message || '').toLowerCase();
    return msg.includes('tool') || msg.includes('grounding') || msg.includes('invalid_argument') || msg.includes('unsupported');
}

function buildGenConfig(modelId, reasoningEffort) {
    const config = { maxOutputTokens: 65536 };
    if (modelId.includes('thinking') || modelId.includes('gemini-3')) {
        const levelMap = { Low: 'LOW', Medium: 'MEDIUM', High: 'HIGH', Max: 'HIGH' };
        const thinkingLevel = levelMap[reasoningEffort] || 'HIGH';
        config.thinkingConfig = { includeThoughts: true, thinkingLevel };
    } else if (modelId.includes('gemini-2.5')) {
        const budgetMap = { Low: 1024, Medium: 8192, High: 16384, Max: 24576 };
        const thinkingBudget = budgetMap[reasoningEffort] || 16384;
        config.thinkingConfig = { includeThoughts: true, thinkingBudget };
    }
    return config;
}

function buildVisionParts(allImages, prompt, workingMode) {
    let visionInstructions = "Analyze attachment directly.";
    if (allImages.every(img => img.startsWith("data:image/"))) visionInstructions = "Analyze image directly.";
    else if (allImages.every(img => img.startsWith("data:audio/"))) visionInstructions = "Analyze audio directly.";

    if (workingMode === 'competitive') visionInstructions = "Solve the CP problem in the image.";
    else if (workingMode === 'quiz') visionInstructions = "Solve this quiz question.";

    const parts = [{ text: `[VISION ACTIVE] ${visionInstructions}\n${prompt || ""}` }];
    for (const img of allImages) {
        const mimeMatch = img.match(/^data:([^;]+);base64,/);
        parts.push({ inlineData: { data: img.split(',')[1], mimeType: mimeMatch ? mimeMatch[1] : "image/png" } });
    }
    return parts;
}

async function executeWithToolFallback(genAI, modelOptions, callFn, signal) {
    const model = genAI.getGenerativeModel(modelOptions);
    try {
        return await callFn(model);
    } catch (callError) {
        if (signal?.aborted) throw callError;
        if (isToolUnsupportedError(callError) && modelOptions.tools) {
            console.warn(`Search grounding unsupported on ${modelOptions.model} (${callError.message}). Retrying without tools...`);
            delete modelOptions.tools;
            return await callFn(genAI.getGenerativeModel(modelOptions));
        }
        throw callError;
    }
}

async function fetchGeminiModels(apiKey) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    if (!response.ok) {
        throw new Error(`API Error: ${response.status} ${response.statusText}`);
    }
    const data = await response.json();
    if (!data.models || data.models.length === 0) {
        throw new Error("No models returned from API");
    }
    return data.models
        .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => m.name.replace('models/', ''));
}

async function getAvailableModelsForKey(apiKey) {
    if (cachedAvailableModels[apiKey]?.length > 0) return cachedAvailableModels[apiKey];
    try {
        const models = await fetchGeminiModels(apiKey);
        cachedAvailableModels[apiKey] = models;
        return models;
    } catch {
        return [];
    }
}

function buildDynamicSmartFallbacks(availableModels, prompt, image, audioData, workingMode) {
    const lowerPrompt = prompt ? prompt.toLowerCase() : '';
    const isVideo = lowerPrompt.includes('video');
    const isCode = ['code', 'fix', 'api', 'o(n)', 'implementation', 'logic', 'algorithm'].some(k => lowerPrompt.includes(k)) || (prompt && prompt.length > 300) || image;
    let candidates = [];
    if (workingMode === 'research') {
        candidates = availableModels.filter(m => m.includes('deep-research'));
        if (candidates.length === 0) candidates = availableModels.filter(m => m.includes('pro') || m.includes('thinking'));
    } else if (audioData) {
        candidates = availableModels.filter(m => m.includes('tts') || m.includes('audio'));
        if (candidates.length === 0) candidates = availableModels.filter(m => m.includes('pro') || m.includes('flash'));
    } else if (isVideo) {
        candidates = availableModels.filter(m => m.includes('veo') || m.includes('video'));
        if (candidates.length === 0) candidates = availableModels.filter(m => m.includes('pro') || m.includes('flash'));
    } else if (isCode) {
        candidates = availableModels.filter(m => m.includes('pro') || m.includes('thinking'));
        if (candidates.length === 0) candidates = availableModels.filter(m => m.includes('flash'));
    } else {
        candidates = availableModels.filter(m => m.includes('flash') && !m.includes('tts') && !m.includes('veo'));
    }
    const anti = availableModels.filter(m => !m.includes('tts') && !m.includes('embedding') && !m.includes('veo') && !m.includes('vision') && !m.includes('gemma'));
    const gemmaModels = availableModels.filter(m => m.includes('gemma'));
    const finalFallbacks = [...candidates, ...gemmaModels, ...anti];
    if (finalFallbacks.length === 0 && availableModels.length > 0) finalFallbacks.push(availableModels[0]);
    return [...new Set(finalFallbacks.filter(Boolean))];
}

function resolveCandidateModels(availableModels, { modelName, prompt, image, audioData, workingMode }) {
    let candidates = [modelName];
    if (modelName === 'zninja-auto-smart' || (workingMode === 'research' && (!modelName || !modelName.includes('deep-research')))) {
        candidates = buildDynamicSmartFallbacks(availableModels, prompt, image, audioData, workingMode);
    } else if (modelName && modelName.includes('deep-research')) {
        candidates = [modelName];
    }
    return [...new Set(candidates.filter(Boolean))];
}

function abortActiveStream() {
    if (activeAbortController) {
        console.log("ZNinja Gemini: Aborting active stream...");
        activeAbortController.abort();
        activeAbortController = null;
    }
}

async function listModels(explicitKey = null) {
    const keysToCheck = explicitKey ? [explicitKey] : getApiKeys();
    if (keysToCheck.length === 0) {
        return { success: false, apiErrorType: 'invalid_key', invalidIndices: [] };
    }

    let models = [];
    const invalidIndices = [];
    let apiErrorType = null;
    let anySuccess = false;

    const results = await Promise.allSettled(keysToCheck.map(fetchGeminiModels));

    results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
            anySuccess = true;
            models.push(...result.value);
        } else {
            const errorMsg = result.reason.message.toLowerCase();
            console.warn(`List Models Fetch failed for key #${i + 1}:`, result.reason.message);
            if (errorMsg.includes('429') || errorMsg.includes('quota')) {
                apiErrorType = 'quota';
            } else {
                invalidIndices.push(i);
                apiErrorType = 'invalid_key';
            }
        }
    });

    if (anySuccess) {
        return { success: true, models: [...new Set(models)], invalidIndices };
    }

    return { success: true, apiErrorType, invalidIndices, models: FALLBACK_MODELS };
}

function interruptibleSleep(ms, signal) {
    if (signal?.aborted) return Promise.reject(new Error("STREAM_ABORTED"));
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        function onAbort() {
            clearTimeout(timer);
            reject(new Error("STREAM_ABORTED"));
        }
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

async function runDeepResearch({ prompt, modelId, apiKey, systemInstruction, onProgress, signal }) {
    console.log(`ZNinja REST: Starting Deep Research interaction for ${modelId}...`);
    if (signal?.aborted) throw new Error("STREAM_ABORTED");

    const combinedInput = `${systemInstruction}\n\nUser Query: ${prompt}`;
    const agentName = modelId.startsWith('models/') ? modelId.replace('models/', '') : modelId;

    const createRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({ agent: agentName, input: combinedInput, background: true }),
        signal
    });

    if (!createRes.ok) {
        const errText = await createRes.text();
        throw new Error(`Failed to initiate research interaction: ${createRes.status} ${createRes.statusText} - ${errText}`);
    }

    const initialData = await createRes.json();
    const interactionId = initialData.id;
    if (!interactionId) {
        throw new Error(`Did not receive interaction ID from API: ${JSON.stringify(initialData)}`);
    }

    console.log(`ZNinja REST: Deep Research interaction created: ${interactionId}`);
    const resourcePath = interactionId.startsWith('interactions/') ? interactionId : `interactions/${interactionId}`;
    const getUrl = `https://generativelanguage.googleapis.com/v1beta/${resourcePath}?key=${apiKey}`;

    const maxAttempts = 120;
    for (let attempts = 1; attempts <= maxAttempts; attempts++) {
        if (onProgress) onProgress(attempts);
        await interruptibleSleep(5000, signal);

        const pollRes = await fetch(getUrl, {
            headers: { 'Api-Revision': '2026-05-20' },
            signal
        });

        if (!pollRes.ok) {
            console.warn(`ZNinja REST: Polling failed on attempt ${attempts}: ${pollRes.statusText}`);
            continue;
        }

        const interaction = await pollRes.json();
        const status = (interaction.status || '').toLowerCase();
        console.log(`ZNinja REST: Interaction ${interactionId} status: ${status} (attempt ${attempts})`);

        if (status === 'completed' || status === 'completed_with_refinement') {
            if (Array.isArray(interaction.steps)) {
                for (let i = interaction.steps.length - 1; i >= 0; i--) {
                    const textPart = interaction.steps[i]?.content?.find(part => part.text);
                    if (textPart) return textPart.text;
                }
            }
            return JSON.stringify(interaction);
        }
        if (status === 'failed' || status === 'cancelled') {
            throw new Error(`Research interaction failed or was cancelled by the server. Status: ${status}`);
        }
    }

    throw new Error("Deep Research task timed out. Please check again later or try a shorter query.");
}

async function askGemini({ prompt, modelName, images, image, audioData, history = [], workingMode, reasoningEffort }) {
    const allImages = images || (image ? [image] : []);
    const hasMedia = allImages.length > 0 || Boolean(audioData);
    if (isGreetingOnly(prompt, hasMedia)) {
        return { success: true, text: "hey, how can i help you?", usedModel: "zninja-fast-reply" };
    }

    const systemInstruction = resolveSystemInstruction(workingMode, Boolean(audioData));
    const apiKeys = getApiKeys();
    if (apiKeys.length === 0) {
        return { success: false, error: "No API Keys configured. Please go to Setup." };
    }

    for (let kIndex = 0; kIndex < apiKeys.length; kIndex++) {
        const currentKey = apiKeys[kIndex];
        const availableModels = await getAvailableModelsForKey(currentKey);
        const candidates = resolveCandidateModels(availableModels, { modelName, prompt, image, audioData, workingMode });

        if (candidates.length === 0) {
            console.warn(`No models available for Key #${kIndex + 1}`);
            continue;
        }

        for (const modelId of candidates) {
            try {
                console.log(`Attempting Gemini (${modelId}) with Key #${kIndex + 1}...`);
                const genAI = new GoogleGenerativeAI(currentKey);
                const isThinkingModel = modelId.includes('thinking');
                const isLegacyModel = modelId.includes('1.5') || modelId.includes('1.0');
                const isDeepResearchModel = workingMode === 'research' && modelId.includes('deep-research');

                if (isDeepResearchModel) {
                    const resultText = await runDeepResearch({
                        prompt, modelId, apiKey: currentKey, systemInstruction,
                        onProgress: (attempt) => console.log(`ZNinja REST: Researching... attempt ${attempt}`)
                    });
                    return { success: true, text: resultText, usedModel: modelId };
                }

                const modelOptions = { model: modelId, systemInstruction };
                if (!isThinkingModel && !isLegacyModel) {
                    modelOptions.tools = [{ googleSearch: {} }];
                }

                const genConfig = buildGenConfig(modelId, reasoningEffort);
                const result = await executeWithToolFallback(genAI, modelOptions, (activeModel) => {
                    if (audioData) {
                        const base64Data = audioData.split(',')[1];
                        const mimeType = audioData.split(';')[0].split(':')[1] || 'audio/webm';
                        const textPrompt = prompt || 'Summarize what was actually said in this audio accurately, including who is speaking (single speaker or multiple speakers) and the key points. Do not invent participants, titles, or action items that were not mentioned.';
                        return activeModel.generateContent({
                            contents: [{ role: 'user', parts: [{ text: textPrompt }, { inlineData: { data: base64Data, mimeType } }] }],
                            generationConfig: genConfig,
                            safetySettings: SAFETY_SETTINGS
                        });
                    }
                    if (allImages.length > 0) {
                        return activeModel.generateContent({
                            contents: [{ role: 'user', parts: buildVisionParts(allImages, prompt, workingMode) }],
                            generationConfig: genConfig,
                            safetySettings: SAFETY_SETTINGS
                        });
                    }
                    const chat = activeModel.startChat({ history, generationConfig: genConfig, safetySettings: SAFETY_SETTINGS });
                    return chat.sendMessage(prompt || ".");
                });

                const response = await result.response;
                if (!response.candidates || response.candidates.length === 0) {
                    throw new Error("Response blocked by safety filters.");
                }

                let text = response.text();
                if (text && (workingMode === 'code' || workingMode === 'competitive')) {
                    const lazyPatterns = [/\/\/\s*\.\.\./i, /\/\*\s*\.\.\.\s*\*\//i, /#\s*\.\.\./i, /\/\/\s*TODO/i, /\/\*\s*TODO/i, /#\s*TODO/i, /\/\/\s*rest of/i, /\/\/\s*implement/i, /\/\/\s*write your/i, /#\s*rest of/i, /#\s*implement/i, /#\s*write your/i];
                    if (lazyPatterns.some(pattern => pattern.test(text))) {
                        console.log("ZNinja Refiner: Lazy placeholder detected in first draft. Initiating refinement pass...");
                        try {
                            const refinerPrompt = `The user asked for:\n"${prompt}"\n\nHere is an incomplete draft:\n\`\`\`\n${text}\n\`\`\`\n\nYou must rewrite this and output a 100% complete, fully implemented, ready-to-run solution.`;
                            const refinerModel = genAI.getGenerativeModel(modelOptions);
                            const refinerResult = await refinerModel.generateContent({
                                contents: [{ role: 'user', parts: [{ text: refinerPrompt }] }],
                                generationConfig: genConfig,
                                safetySettings: SAFETY_SETTINGS
                            });
                            const refinerResponse = await refinerResult.response;
                            if (refinerResponse.candidates?.length > 0) {
                                const refinedText = refinerResponse.text();
                                if (refinedText?.trim()) text = refinedText;
                            }
                        } catch (refError) {
                            console.error("ZNinja Refiner failed:", refError.message);
                        }
                    }
                }

                return { success: true, text, usedModel: modelId };
            } catch (error) {
                if (isRetryableError(error)) {
                    console.warn(`Model ${modelId} failed on Key #${kIndex + 1} (${error.message}). Checking next model in fallback list...`);
                    continue;
                }
                console.error(`Fatal error for ${modelId} with Key #${kIndex + 1}:`, error.message);
                break;
            }
        }
    }
    return { success: false, error: "All API Keys and model fallbacks exhausted. Please check your network or quota." };
}

async function streamGemini({ prompt, modelName, images, image, history = [], workingMode, reasoningEffort }, callbacks) {
    const allImages = images || (image ? [image] : []);
    if (isGreetingOnly(prompt, allImages.length > 0)) {
        callbacks.onChunk?.({ text: "hey, how can i help you?" });
        callbacks.onDone?.("zninja-fast-reply");
        return;
    }

    abortActiveStream();
    const controller = new AbortController();
    activeAbortController = controller;
    const signal = controller.signal;

    const systemInstruction = resolveSystemInstruction(workingMode, false);
    const apiKeys = getApiKeys();
    if (apiKeys.length === 0) {
        callbacks.onError?.("No API Keys configured. Please go to Setup.");
        if (activeAbortController === controller) activeAbortController = null;
        return;
    }

    for (let kIndex = 0; kIndex < apiKeys.length; kIndex++) {
        if (signal.aborted) {
            callbacks.onDone?.("aborted");
            if (activeAbortController === controller) activeAbortController = null;
            return;
        }

        const currentKey = apiKeys[kIndex];
        const availableModels = await getAvailableModelsForKey(currentKey);
        const candidates = resolveCandidateModels(availableModels, { modelName, prompt, image, audioData: null, workingMode });

        if (candidates.length === 0) {
            console.warn(`No models available for Key #${kIndex + 1}`);
            continue;
        }

        for (const modelId of candidates) {
            if (signal.aborted) {
                callbacks.onDone?.(modelId);
                if (activeAbortController === controller) activeAbortController = null;
                return;
            }

            try {
                console.log(`Attempting Gemini Streaming (${modelId}) with Key #${kIndex + 1}...`);
                const genAI = new GoogleGenerativeAI(currentKey);
                const isThinkingModel = modelId.includes('thinking');
                const isLegacyModel = modelId.includes('1.5') || modelId.includes('1.0');
                const isDeepResearchModel = workingMode === 'research' && modelId.includes('deep-research');

                if (isDeepResearchModel) {
                    callbacks.onChunk?.(`*   *[Step 1] Initializing deep research interaction with ${modelId}...*\n`);
                    const resultText = await runDeepResearch({
                        prompt, modelId, apiKey: currentKey, systemInstruction, signal,
                        onProgress: (attempt) => {
                            if (!callbacks.onChunk) return;
                            let logs = `*   *[Step 1] Initializing deep research interaction with ${modelId}...*\n`;
                            for (let i = 2; i <= attempt + 1; i++) {
                                logs += `*   *[Step ${i}] Research agent is scanning sources and analyzing data... (running for ${(i - 1) * 5}s)*\n`;
                            }
                            callbacks.onChunk(logs, true);
                        }
                    });
                    callbacks.onChunk?.(resultText, true);
                    callbacks.onDone?.(modelId, resultText);
                    if (activeAbortController === controller) activeAbortController = null;
                    return;
                }

                const modelOptions = { model: modelId, systemInstruction };
                if (!isThinkingModel && !isLegacyModel) {
                    modelOptions.tools = [{ googleSearch: {} }];
                }

                const genConfig = buildGenConfig(modelId, reasoningEffort);
                const resultStream = await executeWithToolFallback(genAI, modelOptions, (activeModel) => {
                    if (allImages.length > 0) {
                        return activeModel.generateContentStream({
                            contents: [{ role: 'user', parts: buildVisionParts(allImages, prompt, workingMode) }],
                            generationConfig: genConfig,
                            safetySettings: SAFETY_SETTINGS
                        }, { signal });
                    }
                    const chat = activeModel.startChat({ history, generationConfig: genConfig, safetySettings: SAFETY_SETTINGS });
                    return chat.sendMessageStream(prompt || ".", { signal });
                }, signal);

                for await (const chunk of resultStream.stream) {
                    if (signal.aborted) break;
                    const parts = chunk.candidates?.[0]?.content?.parts;
                    if (parts) {
                        for (const part of parts) {
                            if (part.thought) callbacks.onChunk?.({ thought: part.text });
                            else if (part.text) callbacks.onChunk?.({ text: part.text });
                        }
                    } else {
                        try {
                            callbacks.onChunk?.({ text: chunk.text() });
                        } catch {}
                    }
                }

                callbacks.onDone?.(modelId);
                if (activeAbortController === controller) activeAbortController = null;
                return;
            } catch (error) {
                if (signal.aborted) {
                    console.log("ZNinja Gemini: Stream aborted by user.");
                    callbacks.onDone?.(modelId);
                    if (activeAbortController === controller) activeAbortController = null;
                    return;
                }
                if (isRetryableError(error)) {
                    console.warn(`Key #${kIndex + 1} failed for ${modelId} (${error.message}). Checking next model...`);
                    continue;
                }
                console.error(`Fatal error for ${modelId} with Key #${kIndex + 1}:`, error.message);
                break;
            }
        }
    }

    if (activeAbortController === controller) activeAbortController = null;
    callbacks.onError?.("All API Keys and model fallbacks exhausted. Please check your network or quota.");
}

module.exports = {
    listModels,
    askGemini,
    streamGemini,
    abortActiveStream
};
