import React, { useRef, useEffect } from 'react';
import { MinusIcon, XIcon, PlusIcon, TrashIcon } from './Icons';
import ResizeHandle from './ResizeHandle';

const PROVIDER_INFO = {
    gemini: {
        label: 'Gemini',
        hint: 'Enter your Google Gemini API Keys. System will automatically rotate keys if quota is exceeded.',
        keyUrl: 'https://aistudio.google.com/app/apikey'
    },
    groq: {
        label: 'Groq',
        hint: 'Enter your Groq API Keys (free tier). Supports fast chat, vision, compound-beta search, and Whisper audio.',
        keyUrl: 'https://console.groq.com/keys'
    },
    openrouter: {
        label: 'OpenRouter',
        hint: 'Enter your OpenRouter API Keys. Uses :free models for chat, coding, and vision.',
        keyUrl: 'https://openrouter.ai/keys'
    }
};

const SetupScreen = ({ 
    setupKeys = [''], 
    setSetupKeys, 
    setupError, 
    onSave,
    isEncrypted,
    setIsEncrypted,
    invalidSlots = [],
    isValidating = false,
    provider = 'gemini',
    setProvider = () => {},
    fallbackProvider = 'auto',
    setFallbackProvider = () => {},
    fallbackKey = '',
    setFallbackKey = () => {},
    searchProvider = 'keyless',
    setSearchProvider = () => {},
    searchApiKey = '',
    setSearchApiKey = () => {},
    onClearAll
}) => {
    const handleAddKey = () => {
        setSetupKeys([...setupKeys, '']);
    };

    const handleRemoveKey = (index) => {
        const newKeys = setupKeys.filter((_, i) => i !== index);
        setSetupKeys(newKeys.length ? newKeys : ['']);
    };

    const handleKeyChange = (index, value) => {
        const newKeys = [...setupKeys];
        newKeys[index] = value;
        setSetupKeys(newKeys);
    };

    const firstInputRef = useRef(null);

    useEffect(() => {
        // Adding a slight delay helps ensure focus is captured after native confirm dialogs or window resizing
        const timeoutId = setTimeout(() => {
            if (window.electron?.focusWindow) {
                window.electron.focusWindow();
            } else {
                window.focus();
            }
            if (firstInputRef.current) {
                firstInputRef.current.focus();
            }
        }, 100);
        return () => clearTimeout(timeoutId);
    }, []);

    return (
        <div className="flex flex-col h-screen select-none bg-neutral-900 text-white relative">
            {/* Glassmorphic Header */}
            <div 
                className="absolute top-0 left-0 right-0 h-11 bg-neutral-900/40 backdrop-blur-md flex items-center justify-between px-4 z-[100] border-b border-white/5" 
                style={{ WebkitAppRegion: 'drag', cursor: 'move' }}
            >
                {/* Left: Status Dot & Label */}
                <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-yellow-500 glow-yellow" />
                    <span className="text-[10px] font-mono text-neutral-400 uppercase tracking-[0.2em] font-medium">System Configuration</span>
                </div>

                {/* Right: Window Controls */}
                <div className="flex items-center no-drag" style={{ WebkitAppRegion: 'no-drag' }}>
                    <div className="flex items-center border-l border-white/10 pl-2">
                        <button 
                            onClick={() => window.electron?.minimize()} 
                            className="text-neutral-500 hover:text-emerald-400 p-1.5 transition-all duration-200 rounded-md"
                        >
                            <MinusIcon />
                        </button>
                        <button 
                            onClick={() => window.electron?.closeApp()} 
                            className="text-neutral-500 hover:text-red-400 p-1.5 transition-all duration-200 rounded-md"
                        >
                            <XIcon />
                        </button>
                    </div>
                </div>
            </div>
            
            {/* Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pt-11 flex justify-center items-start">
                <div className="bg-neutral-800 p-8 py-4 my-auto mt-8 mb-8 rounded-xl shadow-2xl border border-neutral-700 w-[24rem] transform transition-all relative z-10 shrink-0">
                    <h2 className="text-2xl font-bold mb-1 text-center bg-gradient-to-r from-emerald-400 to-emerald-600 bg-clip-text text-transparent">Zninja Setup</h2>

                <div className="h-0.5 w-12 bg-emerald-500 mx-auto mb-3 rounded-full opacity-50" />
                <p className="text-neutral-400 text-xs mb-3 text-center leading-relaxed">
                    {(PROVIDER_INFO[provider] || PROVIDER_INFO.gemini).hint}
                </p>

                <div className="grid grid-cols-3 gap-1.5 mb-3 bg-neutral-900 p-1 rounded-lg border border-neutral-700" style={{ WebkitAppRegion: 'no-drag' }}>
                    {Object.entries(PROVIDER_INFO).map(([id, info]) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setProvider(id)}
                            className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                                provider === id
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                            }`}
                        >
                            {info.label}
                        </button>
                    ))}
                </div>

                
                <form onSubmit={onSave} style={{ WebkitAppRegion: 'no-drag' }} className="space-y-4">
                    <div className="max-h-[200px] overflow-y-auto pr-2 space-y-3 custom-scrollbar">
                        {setupKeys.map((key, index) => (
                            <div key={index} className="flex gap-2 group">
                                <div className="flex-1 relative">
                                    <input 
                                        ref={index === 0 ? firstInputRef : null}
                                        type="password" 
                                        value={key} 
                                        onChange={(e) => handleKeyChange(index, e.target.value)} 
                                        placeholder={`API Key #${index + 1}`}
                                        className={`w-full bg-neutral-900 border rounded px-4 py-2.5 text-xs focus:outline-none transition-colors duration-200 ${invalidSlots.includes(index) ? 'border-red-500 focus:border-red-400' : 'border-neutral-600 focus:border-emerald-500'}`}
                                        autoFocus={index === 0}
                                    />
                                    {invalidSlots.includes(index) && (
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-red-400 font-medium">Invalid Key</span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleRemoveKey(index)}
                                    className="p-2 text-neutral-500 hover:text-red-400 transition-colors"
                                >
                                    <TrashIcon />
                                </button>
                            </div>
                        ))}
                    </div>

                    <button 
                        type="button"
                        onClick={handleAddKey}
                        className="w-full py-2 border border-dashed border-neutral-600 rounded text-xs text-neutral-400 hover:text-emerald-400 hover:border-emerald-500/50 transition-all flex items-center justify-center gap-2 mt-2"
                    >
                        <PlusIcon size={12} /> Add Alternative Key
                    </button>

                    <div className="pt-2 border-t border-neutral-700/70 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-neutral-400">Backup Fallback</span>
                            <select
                                value={fallbackProvider}
                                onChange={(e) => setFallbackProvider(e.target.value)}
                                className="bg-neutral-900 border border-neutral-700 rounded px-2 py-1 text-[11px] text-neutral-200 focus:outline-none focus:border-emerald-500"
                            >
                                <option value="auto">Auto (All Saved Providers)</option>
                                <option value="none">None</option>
                                {Object.entries(PROVIDER_INFO)
                                    .filter(([id]) => id !== provider)
                                    .map(([id, info]) => (
                                        <option key={id} value={id}>{info.label} Only</option>
                                    ))}
                            </select>
                        </div>
                        {fallbackProvider !== 'auto' && fallbackProvider !== 'none' && fallbackProvider !== provider && (
                            <input
                                type="password"
                                value={fallbackKey}
                                onChange={(e) => setFallbackKey(e.target.value)}
                                placeholder={`${PROVIDER_INFO[fallbackProvider]?.label || ''} Backup API Key (optional if saved in tab)`}
                                className="w-full bg-neutral-900 border border-neutral-600 focus:border-emerald-500 rounded px-3 py-2 text-xs focus:outline-none transition-colors"
                            />
                        )}
                    </div>

                    <div className="pt-2 border-t border-neutral-700/70 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-neutral-400">Web Search & Deep Research</span>
                            <select
                                value={searchProvider}
                                onChange={(e) => setSearchProvider(e.target.value)}
                                className="bg-neutral-900 border border-neutral-700 rounded px-2 py-1 text-[11px] text-neutral-200 focus:outline-none focus:border-emerald-500"
                            >
                                <option value="keyless">Keyless (Wiki / DDG)</option>
                                <option value="tavily">Tavily (1,000/mo free)</option>
                                <option value="serper">Serper (2,500 free)</option>
                                <option value="none">Disabled</option>
                            </select>
                        </div>
                        {(searchProvider === 'tavily' || searchProvider === 'serper') && (
                            <div className="space-y-1">
                                <input
                                    type="password"
                                    value={searchApiKey}
                                    onChange={(e) => setSearchApiKey(e.target.value)}
                                    placeholder={`${searchProvider === 'tavily' ? 'Tavily' : 'Serper'} API Key`}
                                    className="w-full bg-neutral-900 border border-neutral-600 focus:border-emerald-500 rounded px-3 py-2 text-xs focus:outline-none transition-colors"
                                />
                                <div className="text-right">
                                    <a
                                        href={searchProvider === 'tavily' ? 'https://app.tavily.com/home' : 'https://serper.dev/api-keys'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[10px] text-blue-400 hover:underline opacity-80"
                                    >
                                        Get Free Search Key &rarr;
                                    </a>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Encryption Toggle */}
                    <div className="pt-4 pb-2 border-t border-neutral-700 mt-4">
                        <div className="flex items-center justify-between mb-2">
                             <span className="text-xs font-medium text-neutral-300">Secure Encryption</span>
                             <button 
                                type="button"
                                onClick={() => setIsEncrypted(!isEncrypted)}
                                className={`w-10 h-5 rounded-full relative transition-colors duration-200 ${isEncrypted ? 'bg-emerald-600' : 'bg-neutral-600'}`}
                             >
                                 <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all duration-200 ${isEncrypted ? 'left-6' : 'left-1'}`} />
                             </button>
                        </div>
                        <p className="text-[9px] text-neutral-500 leading-tight">
                            Encrypts keys using OS-level security (DPAPI/Keychain). 
                            <span className="text-amber-500/80"> Note: This may slightly affect startup performance.</span>
                        </p>
                    </div>
                    
                    {setupError && <div className="text-red-400 text-[10px] text-center">{setupError}</div>}
                    
                    <button 
                        type="submit" 
                        disabled={isValidating}
                        className={`w-full bg-gradient-to-r from-emerald-600 via-emerald-900 to-emerald-600 bg-[length:200%_100%] transition-all duration-500 text-white font-medium py-3 px-4 rounded text-sm  mt-4 shadow-lg shadow-emerald-900/20 ${isValidating ? 'opacity-70 cursor-not-allowed' : 'hover:bg-right'}`}
                    >
                        {isValidating ? (
                            <span className="flex items-center justify-center gap-2">
                                <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                                Activating...
                            </span>
                        ) : 'Activate Runtime'}
                    </button>
                    
                    <div className="flex items-center justify-between pt-2">
                        <a
                            href={(PROVIDER_INFO[provider] || PROVIDER_INFO.gemini).keyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-blue-400 hover:underline hover:text-blue-300 opacity-70"
                        >
                            Get Free API Key here &rarr;
                        </a>
                        {onClearAll && (
                            <button
                                type="button"
                                onClick={onClearAll}
                                className="text-[10px] text-neutral-500 hover:text-red-400 transition-colors"
                            >
                                Clear All Keys
                            </button>
                        )}
                    </div>
                </form>
            </div>
            </div>
            <ResizeHandle />
        </div>
    );
};

export default SetupScreen;
