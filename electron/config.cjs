const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

// --- Config Management ---
const configPath = path.join(app.getPath('userData'), 'config.json');
const sessionsPath = path.join(app.getPath('userData'), 'chat-sessions.json');

const VALID_PROVIDERS = ['gemini', 'groq', 'openrouter'];
const VALID_FALLBACKS = ['auto', 'none', ...VALID_PROVIDERS];
const VALID_SEARCH_PROVIDERS = ['keyless', 'tavily', 'serper', 'none'];

function readConfigFile() {
    if (!fs.existsSync(configPath)) return {};
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function writeConfigFile(data) {
    fs.writeFileSync(configPath, JSON.stringify(data, null, 2));
}

function decryptKeys(keys, isEncrypted) {
    if (!Array.isArray(keys) || keys.length === 0) return { keys: [], hadPlaintext: false };
    if (!isEncrypted || !safeStorage.isEncryptionAvailable()) {
        return { keys: keys.filter(Boolean), hadPlaintext: false };
    }
    let hadPlaintext = false;
    const decrypted = keys.map(k => {
        try {
            return safeStorage.decryptString(Buffer.from(k, 'base64'));
        } catch {
            hadPlaintext = true;
            return k;
        }
    });
    return { keys: decrypted.filter(Boolean), hadPlaintext };
}

function encryptKeys(keys, shouldEncrypt) {
    const clean = (keys || []).map(k => k.trim()).filter(Boolean);
    if (!shouldEncrypt || !safeStorage.isEncryptionAvailable()) return clean;
    return clean.map(k => safeStorage.encryptString(k).toString('base64'));
}

// --- API Key & Provider Config ---
function parseProviderKeys(data) {
    const isEncrypted = Boolean(data.isEncrypted);
    const rawProviderKeys = data.providerKeys || {};
    const legacyKeys = Array.isArray(data.apiKeys) ? data.apiKeys : (data.apiKey ? [data.apiKey] : []);
    const geminiRaw = Array.isArray(rawProviderKeys.gemini) && rawProviderKeys.gemini.length > 0 ? rawProviderKeys.gemini : legacyKeys;

    let needsRepair = false;
    const providerKeys = {};
    for (const p of VALID_PROVIDERS) {
        const raw = p === 'gemini' ? geminiRaw : (rawProviderKeys[p] || []);
        const res = decryptKeys(raw, isEncrypted);
        if (res.hadPlaintext) needsRepair = true;
        providerKeys[p] = res.keys;
    }

    if (providerKeys.gemini.length === 0 && process.env.VITE_GEMINI) {
        providerKeys.gemini = [process.env.VITE_GEMINI];
    }

    return { providerKeys, isEncrypted, needsRepair };
}

function getProviderConfig() {
    try {
        const data = readConfigFile();
        const provider = VALID_PROVIDERS.includes(data.provider) ? data.provider : 'gemini';
        const fallbackProvider = VALID_FALLBACKS.includes(data.fallbackProvider) ? data.fallbackProvider : 'auto';
        let { providerKeys, isEncrypted, needsRepair } = parseProviderKeys(data);
        const searchProvider = VALID_SEARCH_PROVIDERS.includes(data.searchProvider) ? data.searchProvider : 'keyless';
        const rawSearchKeys = data.searchKeys || {};
        const searchKeys = {};
        for (const sp of ['tavily', 'serper']) {
            const raw = rawSearchKeys[sp] || (sp === searchProvider ? data.searchApiKey : '');
            const res = decryptKeys(raw ? [raw] : [], isEncrypted);
            if (res.hadPlaintext) needsRepair = true;
            searchKeys[sp] = res.keys[0] || '';
        }
        const searchApiKey = searchKeys[searchProvider] || '';

        if (needsRepair && data.isEncrypted) {
            data.isEncrypted = false;
            try { writeConfigFile(data); } catch {}
        }

        return { provider, fallbackProvider, providerKeys, searchProvider, searchKeys, searchApiKey, isEncrypted };
    } catch (e) {
        console.error("Error reading provider config:", e);
        return {
            provider: 'gemini',
            fallbackProvider: 'auto',
            providerKeys: { gemini: process.env.VITE_GEMINI ? [process.env.VITE_GEMINI] : [], groq: [], openrouter: [] },
            searchProvider: 'keyless',
            searchKeys: { tavily: '', serper: '' },
            searchApiKey: '',
            isEncrypted: false
        };
    }
}

function getApiKeys() {
    const cfg = getProviderConfig();
    const active = cfg.providerKeys[cfg.provider] || [];
    if (active.length > 0) return active;
    return cfg.providerKeys.gemini || [];
}

function getApiKey() {
    const keys = getApiKeys();
    return keys.length > 0 ? keys[0] : null;
}

function saveProviderConfig({ provider = 'gemini', fallbackProvider = 'auto', keys = [], allProviderKeys = null, fallbackKeys = [], searchProvider, searchApiKey, searchKeys = null, encrypted = true, role }) {
    try {
        const current = readConfigFile();
        const activeProvider = VALID_PROVIDERS.includes(provider) ? provider : 'gemini';
        const activeFallback = VALID_FALLBACKS.includes(fallbackProvider) && fallbackProvider !== activeProvider
            ? fallbackProvider
            : 'auto';
        const shouldEncrypt = Boolean(encrypted);

        const prevCfg = getProviderConfig();
        const existingDecrypted = prevCfg.providerKeys;
        const nextDecrypted = { ...existingDecrypted };
        if (allProviderKeys && typeof allProviderKeys === 'object') {
            for (const p of VALID_PROVIDERS) {
                if (Array.isArray(allProviderKeys[p])) {
                    nextDecrypted[p] = allProviderKeys[p].map(k => k.trim()).filter(Boolean);
                }
            }
        }
        nextDecrypted[activeProvider] = (keys || []).map(k => k.trim()).filter(Boolean);
        if (VALID_PROVIDERS.includes(activeFallback) && Array.isArray(fallbackKeys)) {
            const cleanFallback = fallbackKeys.map(k => k.trim()).filter(Boolean);
            if (cleanFallback.length > 0) nextDecrypted[activeFallback] = cleanFallback;
        }

        const encryptedProviderKeys = {};
        for (const p of VALID_PROVIDERS) {
            encryptedProviderKeys[p] = encryptKeys(nextDecrypted[p], shouldEncrypt);
        }

        const nextSearchProvider = VALID_SEARCH_PROVIDERS.includes(searchProvider) ? searchProvider : prevCfg.searchProvider;
        const nextSearchKeys = { ...prevCfg.searchKeys };
        if (searchKeys && typeof searchKeys === 'object') {
            for (const sp of ['tavily', 'serper']) {
                if (searchKeys[sp] !== undefined) nextSearchKeys[sp] = String(searchKeys[sp]).trim();
            }
        }
        if (searchApiKey !== undefined && ['tavily', 'serper'].includes(nextSearchProvider)) {
            nextSearchKeys[nextSearchProvider] = String(searchApiKey).trim();
        }

        const encryptedSearchKeys = {};
        for (const sp of ['tavily', 'serper']) {
            encryptedSearchKeys[sp] = nextSearchKeys[sp] ? (encryptKeys([nextSearchKeys[sp]], shouldEncrypt)[0] || '') : '';
        }

        current.provider = activeProvider;
        current.fallbackProvider = activeFallback;
        current.providerKeys = encryptedProviderKeys;
        current.searchProvider = nextSearchProvider;
        current.searchKeys = encryptedSearchKeys;
        current.searchApiKey = encryptedSearchKeys[nextSearchProvider] || '';
        current.isEncrypted = shouldEncrypt;
        current.apiKeys = encryptedProviderKeys.gemini;
        if (encryptedProviderKeys.gemini.length > 0) current.apiKey = encryptedProviderKeys.gemini[0];
        if (role) current.systemInstruction = role;

        writeConfigFile(current);
        return true;
    } catch (e) {
        console.error("Error saving provider config:", e);
        return false;
    }
}

function saveApiKey(payload) {
    if (typeof payload === 'object' && !Array.isArray(payload)) {
        const keys = Array.isArray(payload.keys) ? payload.keys : (payload.key ? [payload.key] : []);
        return saveProviderConfig({
            provider: payload.provider || 'gemini',
            fallbackProvider: payload.fallbackProvider || 'auto',
            keys,
            fallbackKeys: payload.fallbackKeys || [],
            encrypted: payload.encrypted !== undefined ? payload.encrypted : false,
            role: payload.role
        });
    }
    const keys = Array.isArray(payload) ? payload : [payload];
    return saveProviderConfig({ provider: 'gemini', keys, encrypted: false });
}

function clearApiKey() {
    try {
        if (fs.existsSync(configPath)) {
            const current = readConfigFile();
            delete current.apiKey;
            delete current.apiKeys;
            delete current.providerKeys;
            delete current.provider;
            delete current.fallbackProvider;
            delete current.searchProvider;
            delete current.searchApiKey;
            delete current.searchKeys;
            delete current.availableModels;
            delete current.apiErrorType;
            writeConfigFile(current);
        }
        return true;
    } catch (e) {
        console.error("Error clearing config:", e);
        return false;
    }
}

function getAvailableModels() {
    try {
        const data = readConfigFile();
        if (Object.keys(data).length > 0) {
            return {
                models: data.availableModels || null,
                apiErrorType: data.apiErrorType || null
            };
        }
    } catch (e) {
        console.error("Error reading available models:", e);
    }
    return null;
}

function saveAvailableModels(models, apiErrorType = null) {
    try {
        const current = readConfigFile();
        current.availableModels = models;
        current.apiErrorType = apiErrorType;
        writeConfigFile(current);
        return true;
    } catch (e) {
        console.error("Error saving available models:", e);
        return false;
    }
}

function getSystemInstruction() {
    try {
        const data = readConfigFile();
        if (data.systemInstruction) return data.systemInstruction;
    } catch (e) {
        console.error("Error reading config for role:", e);
    }
    // Default Fallback
    return `You are ZNinja, an elite, ultra-efficient AI assistant and senior software engineer.

**General Guidelines:**
1. **Directness & Precision:** Answer the query immediately and directly. Match the depth and format to what the user actually asked. Never use conversational filler, introductory greetings, or concluding pleasantries (e.g., "Sure, I can help with that", "Here is the code:", "Hope this helps!").
2. **Zero Deliberation Narration:** Do not narrate your thoughts, internal process, or step-by-step reasoning unless explicitly requested. Provide only the final, complete output.
3. **No Placeholders:** When writing code, output complete, ready-to-run solutions without placeholders or "// TODO" comments.

**Coding & Algorithm Guidelines:**
1. **Self-Documenting Code:** Write clean, idiomatic code with minimal or zero obvious comments.
2. **First-Ask Completeness:** Deliver complete code including imports and edge-case handling when code is requested.
3. **Efficiency & Smart Complexity:** Always write optimal, efficient code, but only mention Time and Space complexity (Big O) in your response when the user asks an algorithmic/DSA question, asks for optimization, or explicitly requests complexity analysis. Never add complexity analysis to normal chat or non-algorithmic questions.`;
}

// --- Chat Sessions ---
function getSessions() {
    try {
        if (!fs.existsSync(sessionsPath)) return [];
        const data = fs.readFileSync(sessionsPath, 'utf-8');
        return JSON.parse(data);
    } catch (e) {
        console.error('Failed to load sessions:', e);
        return [];
    }
}

function saveSessions(sessions) {
    try {
        fs.writeFileSync(sessionsPath, JSON.stringify(sessions, null, 2));
        return true;
    } catch (e) {
        console.error('Failed to save sessions:', e);
        return false;
    }
}

function upsertSession(session) {
    const sessions = getSessions();
    const index = sessions.findIndex(s => s.id === session.id);

    if (index >= 0) {
        sessions[index] = session;
    } else {
        sessions.unshift(session); // Add new to top
    }

    return saveSessions(sessions);
}

function deleteSession(sessionId) {
    let sessions = getSessions();
    sessions = sessions.filter(s => s.id !== sessionId);
    return saveSessions(sessions);
}

module.exports = {
    getApiKey,
    getApiKeys,
    saveApiKey,
    clearApiKey,
    getProviderConfig,
    saveProviderConfig,
    getAvailableModels,
    saveAvailableModels,
    getSystemInstruction,
    getSessions,
    saveSessions,
    upsertSession,
    deleteSession
};

