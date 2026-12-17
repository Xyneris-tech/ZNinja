import React, { useRef, useEffect, useState } from 'react';
import { MinusIcon, XIcon, PlusIcon, TrashIcon } from './Icons';
import ResizeHandle from './ResizeHandle';
import { ModelLogo } from './ui/ModelLogos';

const PROVIDER_INFO = {
    gemini: {
        label: 'Gemini',
        hint: 'Enter your Google Gemini API Keys. Keys rotate automatically if quota is exceeded.',
        keyUrl: 'https://aistudio.google.com/app/apikey'
    },
    groq: {
        label: 'Groq',
        hint: 'Enter your Groq API Keys (free tier). Supports fast chat, vision, search, and Whisper audio.',
        keyUrl: 'https://console.groq.com/keys'
    },
    openrouter: {
        label: 'OpenRouter',
        hint: 'Enter your OpenRouter API Keys. Uses :free models for chat, coding, and vision.',
        keyUrl: 'https://openrouter.ai/keys'
    }
};

function SetupSelect({ value, onChange, options, ariaLabel }) {
    const [open, setOpen] = useState(false);
    const activeOption = options.find((o) => o.value === value) || options[0];

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                aria-haspopup="true"
                aria-expanded={open}
                aria-label={ariaLabel}
                className="h-[28px] rounded-md px-2.5 bg-[#26262c]/80 hover:bg-[#2d2d34] border border-white/[0.095] hover:border-white/[0.16] text-[11.5px] font-medium text-[#f4f4f6] inline-flex items-center gap-1.5 transition-all duration-150 whitespace-nowrap"
            >
                <span>{activeOption?.label}</span>
                <svg
                    width="10"
                    height="10"
                    viewBox="0 0 16 16"
                    fill="none"
                    className={`text-[#8e8d95] transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                >
                    <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </button>

            {open && (
                <>
                    <div className="fixed inset-0 z-[1000]" onClick={() => setOpen(false)} />
                    <div
                        role="menu"
                        style={{
                            background: 'linear-gradient(160deg, #1f1f22 0%, #141416 100%)',
                            border: '1px solid rgba(255, 255, 255, 0.1)',
                            boxShadow: '0 22px 48px -10px rgba(0, 0, 0, 0.78), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
                        }}
                        className="absolute right-0 bottom-full mb-1.5 p-1 rounded-[14px] backdrop-blur-[18px] z-[1001] min-w-[184px] flex flex-col gap-0.5"
                    >
                        {options.map((opt) => {
                            const isSelected = opt.value === value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                        onChange(opt.value);
                                        setOpen(false);
                                    }}
                                    className="w-full h-[30px] px-2.5 rounded-[9px] flex items-center justify-between gap-2 text-[11.5px] font-medium text-[#f4f4f6] hover:bg-white/[0.065] transition-colors text-left"
                                >
                                    <span className="truncate">{opt.label}</span>
                                    {isSelected && (
                                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="text-white flex-shrink-0" aria-hidden="true">
                                            <path d="M3.2 8.5L6.5 11.8L13 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}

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

    const fallbackOptions = [
        { value: 'auto', label: 'Auto (All Saved Providers)' },
        { value: 'none', label: 'None' },
        ...Object.entries(PROVIDER_INFO)
            .filter(([id]) => id !== provider)
            .map(([id, info]) => ({ value: id, label: `${info.label} Only` })),
    ];

    const searchOptions = [
        { value: 'keyless', label: 'Keyless (Wiki / DDG)' },
        { value: 'tavily', label: 'Tavily (1,000/mo free)' },
        { value: 'serper', label: 'Serper (2,500 free)' },
        { value: 'none', label: 'Disabled' },
    ];

    return (
        <div className="flex flex-col h-screen select-none bg-[#101012] text-[#f4f4f6] relative rounded-lg border border-white/[0.08] overflow-hidden">
            {/* Minimal Drag Header */}
            <div 
                className="h-10 bg-[#141417]/80 backdrop-blur-md flex items-center justify-between px-4 z-[100] border-b border-white/[0.06] shrink-0" 
                style={{ WebkitAppRegion: 'drag', cursor: 'move' }}
            >
                <span className="text-[10.5px] font-medium text-[#8e8d95] uppercase tracking-[0.18em]">
                    System Configuration
                </span>

                <div className="flex items-center gap-0.5 no-drag" style={{ WebkitAppRegion: 'no-drag' }}>
                    <button 
                        type="button"
                        onClick={() => window.electron?.minimize()} 
                        aria-label="Minimize window"
                        className="text-[#8e8d95] hover:text-white hover:bg-white/10 p-1.5 transition-colors rounded-md"
                    >
                        <MinusIcon />
                    </button>
                    <button 
                        type="button"
                        onClick={() => window.electron?.closeApp()} 
                        aria-label="Close application"
                        className="text-[#8e8d95] hover:text-red-400 hover:bg-white/10 p-1.5 transition-colors rounded-md"
                    >
                        <XIcon />
                    </button>
                </div>
            </div>
            
            {/* Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-5 flex justify-center items-start">
                <div
                    style={{
                        background: 'linear-gradient(160deg, #1f1f22 0%, #141416 100%)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        boxShadow: '0 24px 56px -12px rgba(0, 0, 0, 0.8), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
                    }}
                    className="p-6 rounded-2xl w-full max-w-[390px] my-auto relative z-10 shrink-0"
                >
                    <div className="text-center mb-4">
                        <h2 className="text-lg font-semibold text-[#f4f4f6] tracking-tight">ZNinja Setup</h2>
                        <p className="text-[#8e8d95] text-[11.5px] mt-1 leading-relaxed">
                            {(PROVIDER_INFO[provider] || PROVIDER_INFO.gemini).hint}
                        </p>
                    </div>

                    {/* Provider Segmented Tabs */}
                    <div
                        className="grid grid-cols-3 gap-1 mb-4 bg-black/40 p-1 rounded-xl border border-white/[0.06]"
                        style={{ WebkitAppRegion: 'no-drag' }}
                    >
                        {Object.entries(PROVIDER_INFO).map(([id, info]) => {
                            const active = provider === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => setProvider(id)}
                                    className={`py-1.5 px-2 text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1.5 transition-all ${
                                        active
                                            ? 'bg-[#26262c] border border-white/[0.11] text-[#f4f4f6] shadow-sm'
                                            : 'border border-transparent text-[#8e8d95] hover:text-[#f4f4f6]'
                                    }`}
                                >
                                    <span className="w-3.5 h-3.5 flex items-center justify-center flex-shrink-0">
                                        <ModelLogo provider={id} />
                                    </span>
                                    <span>{info.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <form onSubmit={onSave} style={{ WebkitAppRegion: 'no-drag' }} className="space-y-3.5">
                        {/* API Keys List */}
                        <div className="max-h-[176px] overflow-y-auto pr-1 space-y-2 custom-scrollbar">
                            {setupKeys.map((key, index) => (
                                <div key={index} className="flex items-center gap-1.5">
                                    <div className="flex-1 relative">
                                        <input 
                                            ref={index === 0 ? firstInputRef : null}
                                            type="password" 
                                            value={key} 
                                            onChange={(e) => handleKeyChange(index, e.target.value)} 
                                            placeholder={`API Key #${index + 1}`}
                                            className={`w-full bg-[#101013] border rounded-lg px-3 py-2 text-xs text-[#f4f4f6] placeholder:text-[#6e6d76] focus:outline-none transition-colors ${
                                                invalidSlots.includes(index)
                                                    ? 'border-red-500/80 focus:border-red-400'
                                                    : 'border-white/[0.09] focus:border-white/30'
                                            }`}
                                            autoFocus={index === 0}
                                        />
                                        {invalidSlots.includes(index) && (
                                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-red-400 font-medium">
                                                Invalid Key
                                            </span>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveKey(index)}
                                        aria-label="Remove API key"
                                        className="p-2 text-[#6e6d76] hover:text-red-400 hover:bg-white/[0.04] rounded-lg transition-colors"
                                    >
                                        <TrashIcon />
                                    </button>
                                </div>
                            ))}
                        </div>

                        <button 
                            type="button"
                            onClick={handleAddKey}
                            className="w-full py-2 border border-dashed border-white/[0.12] hover:border-white/25 rounded-lg text-xs text-[#8e8d95] hover:text-[#f4f4f6] transition-all flex items-center justify-center gap-1.5"
                        >
                            <PlusIcon size={12} /> Add Alternative Key
                        </button>

                        {/* Backup Fallback */}
                        <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11.5px] text-[#8e8d95]">Backup Fallback</span>
                                <SetupSelect
                                    value={fallbackProvider}
                                    onChange={setFallbackProvider}
                                    options={fallbackOptions}
                                    ariaLabel="Backup Fallback Provider"
                                />
                            </div>
                            {fallbackProvider !== 'auto' && fallbackProvider !== 'none' && fallbackProvider !== provider && (
                                <input
                                    type="password"
                                    value={fallbackKey}
                                    onChange={(e) => setFallbackKey(e.target.value)}
                                    placeholder={`${PROVIDER_INFO[fallbackProvider]?.label || ''} Backup API Key (optional)`}
                                    className="w-full bg-[#101013] border border-white/[0.09] focus:border-white/30 rounded-lg px-3 py-2 text-xs text-[#f4f4f6] placeholder:text-[#6e6d76] focus:outline-none transition-colors"
                                />
                            )}
                        </div>

                        {/* Web Search & Deep Research */}
                        <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11.5px] text-[#8e8d95]">Web Search &amp; Research</span>
                                <SetupSelect
                                    value={searchProvider}
                                    onChange={setSearchProvider}
                                    options={searchOptions}
                                    ariaLabel="Web Search Provider"
                                />
                            </div>
                            {(searchProvider === 'tavily' || searchProvider === 'serper') && (
                                <div className="space-y-1">
                                    <input
                                        type="password"
                                        value={searchApiKey}
                                        onChange={(e) => setSearchApiKey(e.target.value)}
                                        placeholder={`${searchProvider === 'tavily' ? 'Tavily' : 'Serper'} API Key`}
                                        className="w-full bg-[#101013] border border-white/[0.09] focus:border-white/30 rounded-lg px-3 py-2 text-xs text-[#f4f4f6] placeholder:text-[#6e6d76] focus:outline-none transition-colors"
                                    />
                                    <div className="text-right">
                                        <a
                                            href={searchProvider === 'tavily' ? 'https://app.tavily.com/home' : 'https://serper.dev/api-keys'}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[10.5px] text-[#8e8d95] hover:text-white transition-colors"
                                        >
                                            Get Free Search Key &rarr;
                                        </a>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Encryption Toggle */}
                        <div className="pt-2.5 border-t border-white/[0.07]">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-medium text-[#f4f4f6]">Secure Encryption</span>
                                <button 
                                    type="button"
                                    role="switch"
                                    aria-checked={isEncrypted}
                                    aria-label="Toggle secure encryption"
                                    onClick={() => setIsEncrypted(!isEncrypted)}
                                    className={`w-9 h-[20px] rounded-full p-[2px] inline-flex items-center transition-colors duration-200 ${
                                        isEncrypted ? 'bg-white' : 'bg-[#3f3f46]'
                                    }`}
                                >
                                    <span
                                        className={`w-4 h-4 rounded-full shadow-sm transition-transform duration-200 ${
                                            isEncrypted ? 'translate-x-4 bg-[#141416]' : 'translate-x-0 bg-white'
                                        }`}
                                    />
                                </button>
                            </div>
                            <p className="text-[10px] text-[#6e6d76] leading-snug">
                                Encrypts keys with OS security (DPAPI/Keychain). May slightly affect startup speed.
                            </p>
                        </div>
                        
                        {setupError && (
                            <div className="text-red-400 text-[11px] text-center bg-red-500/10 border border-red-500/20 rounded-lg py-1.5 px-2">
                                {setupError}
                            </div>
                        )}
                        
                        <button 
                            type="submit" 
                            disabled={isValidating}
                            className={`w-full bg-white text-neutral-950 hover:bg-neutral-200 font-semibold py-2.5 px-4 rounded-xl text-xs transition-all active:scale-[0.99] shadow-lg ${
                                isValidating ? 'opacity-60 cursor-not-allowed' : ''
                            }`}
                        >
                            {isValidating ? (
                                <span className="flex items-center justify-center gap-2">
                                    <span className="w-3.5 h-3.5 border-2 border-neutral-900 border-t-transparent rounded-full animate-spin" />
                                    Activating...
                                </span>
                            ) : 'Activate Runtime'}
                        </button>
                        
                        <div className="flex items-center justify-between pt-1">
                            <a
                                href={(PROVIDER_INFO[provider] || PROVIDER_INFO.gemini).keyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10.5px] text-[#8e8d95] hover:text-white transition-colors"
                            >
                                Get Free API Key &rarr;
                            </a>
                            {onClearAll && (
                                <button
                                    type="button"
                                    onClick={onClearAll}
                                    className="text-[10.5px] text-[#6e6d76] hover:text-red-400 transition-colors"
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
