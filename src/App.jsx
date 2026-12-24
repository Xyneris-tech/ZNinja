import React, { useState, useEffect, useRef, useCallback } from 'react';
import SetupScreen from './components/SetupScreen';
import TitleBar from './components/TitleBar';
import BuddyPet from './components/BuddyPet';
import ChatHistorySidebar from './components/ChatHistorySidebar';
import ChatInterface from './components/ChatInterface';
import { CanvasContext } from './components/CanvasContext';
import Canvas from './components/Canvas';
import { cleanResearchSteps } from './utils/chatUtils';

function App() {
  // Canvas State & Handlers
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [canvasWidth, setCanvasWidth] = useState(45); // width percentage
  const [isResizing, setIsResizing] = useState(false);
  const [canvasMode, setCanvasMode] = useState('split'); // 'split' | 'cover'

  const openInCanvas = useCallback((artifact) => {
      setActiveArtifact(artifact);
      setCanvasOpen(true);
  }, []);

  const closeCanvas = useCallback(() => {
      setCanvasOpen(false);
      setCanvasMode('split');
  }, []);

  const startResize = useCallback((e) => {
      e.preventDefault();
      setIsResizing(true);
  }, []);

  useEffect(() => {
      if (!isResizing) return;

      const handleMouseMove = (e) => {
          const containerWidth = window.innerWidth;
          const newWidthPx = containerWidth - e.clientX;
          const newPercentage = Math.max(25, Math.min(75, (newWidthPx / containerWidth) * 100));
          setCanvasWidth(newPercentage);
      };

      const handleMouseUp = () => {
          setIsResizing(false);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);

      return () => {
          window.removeEventListener('mousemove', handleMouseMove);
          window.removeEventListener('mouseup', handleMouseUp);
      };
  }, [isResizing]);

  const [isStealth, setIsStealth] = useState(false);
  const [isBuddyMode, setIsBuddyMode] = useState(false);
  const [buddyPhase, setBuddyPhase] = useState('idle'); // 'idle' | 'to-buddy' | 'to-ui'
  const [hasUnreadDone, setHasUnreadDone] = useState(false);
  const isBuddyModeRef = useRef(false);
  const buddyTransitionRef = useRef(false);
  isBuddyModeRef.current = isBuddyMode;
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [messages, setMessages] = useState([{ role: 'system', text: 'ZNinja is Ready.' }]);
  const [inputValue, setInputValue] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [isFocusLocked, setIsFocusLocked] = useState(false);
  const [isGhostTyping, setIsGhostTyping] = useState(false);
  const [isClipboardSync, setIsClipboardSync] = useState(false);
  const [isSmartMode, setIsSmartMode] = useState(true); // Default to Smart Mode ON
  const [isCapturing, setIsCapturing] = useState(false);
  
  // Update state
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('idle'); // idle, checking, available, downloading, ready, error
  const [downloadProgress, setDownloadProgress] = useState(0);
  
  const inputRef = useRef(null); // Ref for textarea control
  const saveTimeoutRef = useRef(null);
  const clipboardSyncRef = useRef(isClipboardSync);
  clipboardSyncRef.current = isClipboardSync;

  // Dynamic model state
  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('gemini-1.5-flash-latest');
  const [reasoningEffort, setReasoningEffort] = useState('Medium');
  
  const [isSetup, setIsSetup] = useState(false);
  const [checkingKey, setCheckingKey] = useState(true);
  const [setupKeys, setSetupKeys] = useState(['']);
  const [setupError, setSetupError] = useState('');
  const [apiErrorType, setApiErrorType] = useState(null);
  const [workingMode, setWorkingMode] = useState('general');
  const [isEncrypted, setIsEncrypted] = useState(true); // Default to encrypted
  const [invalidSlots, setInvalidSlots] = useState([]);
  const [isValidating, setIsValidating] = useState(false);
  const [activeProvider, setActiveProvider] = useState('gemini');
  const [fallbackProvider, setFallbackProvider] = useState('auto');
  const [fallbackKey, setFallbackKey] = useState('');
  const [savedProviderKeys, setSavedProviderKeys] = useState({ gemini: [], groq: [], openrouter: [] });
  const [searchProvider, setSearchProvider] = useState('keyless');
  const [searchKeys, setSearchKeys] = useState({ tavily: '', serper: '' });
  const searchApiKey = searchKeys[searchProvider] || '';
  const setSearchApiKey = (val) => setSearchKeys(prev => ({ ...prev, [searchProvider]: val }));


  const loadSessions = async () => {
    if (window.electron?.getSessions) {
      const savedSessions = await window.electron.getSessions();
      setSessions(savedSessions);
    }
  };

  const fetchModels = () => {
    if (window.electron && window.electron.listModels) {
      window.electron.listModels()
        .then(result => {
          if (result && result.success && Array.isArray(result.models) && result.models.length > 0) {
            setAvailableModels(result.models);
            setApiErrorType(result.apiErrorType || null);
            
            // If currently selected model is NOT in the available list, reset it
            if (!result.models.includes(selectedModel)) {
                const flashModel = result.models.find(m => m.includes('1.5-flash'));
                setSelectedModel(flashModel || result.models[0]);
            }
          } else {
             console.warn("API returned no allowed models.");
             setAvailableModels([]);
             setApiErrorType(result?.apiErrorType || 'invalid_key');
          }
        })
        .catch(err => {
            console.error("Failed to fetch models:", err);
            setAvailableModels([]);
        });
    }
    loadSessions();
  };

  const handleSaveKey = async (e) => {
    if (e) e.preventDefault();
    setSetupError('');
    
    const filteredKeys = setupKeys.filter(k => k && k.trim());
    if (filteredKeys.length === 0) {
        setSetupError('Please enter at least one API Key');
        return;
    }
    
    setIsValidating(true);
    try {
        const saveFn = window.electron?.saveProviderConfig || window.electron?.saveApiKey;
        if (saveFn) {
            const mergedKeys = {
                ...savedProviderKeys,
                [activeProvider]: filteredKeys
            };
            const result = await saveFn({ 
                provider: activeProvider,
                fallbackProvider,
                keys: filteredKeys,
                allProviderKeys: mergedKeys,
                fallbackKeys: fallbackKey.trim() ? [fallbackKey.trim()] : [],
                searchProvider,
                searchKeys,
                searchApiKey: searchApiKey.trim(),
                encrypted: isEncrypted
            });
            if (result && result.success) {
                const validation = result.validation;
                if (validation && validation.invalidIndices && validation.invalidIndices.length > 0) {
                    setInvalidSlots(validation.invalidIndices);
                    if (validation.invalidIndices.length === filteredKeys.length) {
                        setSetupError('All provided API keys are invalid.');
                    } else {
                        setSetupError('Some API keys are invalid. Please fix or remove them.');
                    }
                    return; // Stay on SetupScreen so they can see which ones are invalid
                }
                if (validation && !validation.success && validation.error) {
                    setInvalidSlots([]);
                    setSetupError(validation.error);
                    return;
                }
                
                setInvalidSlots([]);
                setSavedProviderKeys(prev => ({ ...prev, [activeProvider]: filteredKeys }));
                setIsSetup(true);
                fetchModels();
            } else {
                setSetupError('Failed to save API Keys');
            }
        }
    } finally {
        setIsValidating(false);
    }
  };

  useEffect(() => {
    const initConfig = async () => {
        try {
            if (window.electron?.getProviderConfig) {
                const cfg = await window.electron.getProviderConfig();
                const prov = cfg?.provider || 'gemini';
                const fb = cfg?.fallbackProvider || 'auto';
                const keys = cfg?.providerKeys?.[prov] || [];

                setActiveProvider(prov);
                setFallbackProvider(fb);
                setSavedProviderKeys(cfg?.providerKeys || { gemini: [], groq: [], openrouter: [] });
                setSearchProvider(cfg?.searchProvider || 'keyless');
                setSearchKeys(cfg?.searchKeys || { tavily: '', serper: '' });
                if (fb !== 'none' && cfg?.providerKeys?.[fb]?.[0]) {
                    setFallbackKey(cfg.providerKeys[fb][0]);
                }

                if (keys.length > 0) {
                    setSetupKeys(keys);
                    setIsSetup(true);
                    fetchModels();
                } else {
                    setIsSetup(false);
                }
                return;
            }

            if (window.electron?.getApiKeys) {
                const keys = await window.electron.getApiKeys();
                if (keys && keys.length > 0) {
                    setSetupKeys(keys);
                    setIsSetup(true);
                    fetchModels();
                } else {
                    setIsSetup(false);
                }
                return;
            }

            setIsSetup(true);
            fetchModels();
        } catch (err) {
            console.error('Failed to load configuration:', err);
            setIsSetup(false);
        } finally {
            setCheckingKey(false);
        }
    };

    initConfig();
  }, []);

  useEffect(() => {
    let unsubs = [];
    
    if (window.electron) {
        if (window.electron.onFocusChange) {
            unsubs.push(window.electron.onFocusChange((locked) => {
                setIsFocusLocked(locked);
                if (!locked) {
                    // Auto-disable ghost typing when exiting ghost mode
                    setIsGhostTyping(false);
                    if (window.electron.setGhostTyping) {
                        window.electron.setGhostTyping(false);
                    }
                }
            }));
        }

        if (window.electron.onClipboardUpdate) {
            unsubs.push(window.electron.onClipboardUpdate((text) => {
                if (clipboardSyncRef.current) {
                    setInputValue(text);
                }
            }));
        }

        if (window.electron.onInstantAI) {
            unsubs.push(window.electron.onInstantAI(async () => {
                document.getElementById('instant-ai-trigger')?.click();
            }));
        }

        if (window.electron.onGeminiChunk) {
            unsubs.push(window.electron.onGeminiChunk((data) => {
                setMessages(prev => {
                    const lastMsg = prev[prev.length - 1];
                    if (lastMsg && lastMsg.isStreaming) {
                        let updatedMsg;
                        if (data && typeof data === 'object') {
                            if ('thought' in data) {
                                updatedMsg = {
                                    ...lastMsg,
                                    thought: (lastMsg.thought || '') + data.thought
                                };
                            } else if ('text' in data) {
                                updatedMsg = {
                                    ...lastMsg,
                                    text: data.replace ? data.text : (lastMsg.text || '') + data.text
                                };
                            } else {
                                const { chunk, replace } = data;
                                updatedMsg = {
                                    ...lastMsg,
                                    text: replace ? chunk : (lastMsg.text || '') + chunk
                                };
                            }
                        } else {
                            updatedMsg = {
                                ...lastMsg,
                                text: (lastMsg.text || '') + data
                            };
                        }
                        return [...prev.slice(0, -1), updatedMsg];
                    }
                    return prev;
                });
            }));
        }

        if (window.electron.onGeminiDone) {
            unsubs.push(window.electron.onGeminiDone(({ usedModel, finalText }) => {
                if (isBuddyModeRef.current) {
                    setHasUnreadDone(true);
                }
                setMessages(prev => {
                    const lastMsg = prev[prev.length - 1];
                    if (lastMsg && (lastMsg.isStreaming || lastMsg.role === 'ai')) {
                        const rawText = (finalText !== undefined && finalText !== null) ? finalText : lastMsg.text;
                        const updatedMsg = { 
                            ...lastMsg, 
                            isStreaming: false, 
                            usedModel,
                            text: cleanResearchSteps(rawText)
                        };
                        return [...prev.slice(0, -1), updatedMsg];
                    }
                    return prev;
                });
            }));
        }

        if (window.electron.onGeminiError) {
            unsubs.push(window.electron.onGeminiError(({ error }) => {
                setMessages(prev => {
                    const lastMsg = prev[prev.length - 1];
                    if (lastMsg && lastMsg.isStreaming) {
                        const updatedMsg = { ...lastMsg, isStreaming: false, text: lastMsg.text + `\n\nError: ${error}` };
                        return [...prev.slice(0, -1), updatedMsg];
                    }
                    return prev;
                });
            }));
        }

        if (window.electron.onGhostKey) {
            unsubs.push(window.electron.onGhostKey((data) => {
                const textarea = inputRef.current;
                
                // Get current selection/cursor position
                // Note: In Ghost Mode, window might not be focused, but if user clicked, 
                // selectionStart/End property on the DOM element usually persists.
                if (!textarea) {
                    if (data.text === 'ENTER') {
                        document.getElementById('send-button')?.click();
                    } else if (data.text === 'BACKSPACE') {
                        setInputValue(prev => prev.slice(0, -1));
                    } else {
                        setInputValue(prev => prev + data.text);
                    }
                    return;
                }

                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;
                const currentVal = textarea.value;
                let nextVal = currentVal;
                let nextCursorPos = start;

                if (data.text === 'BACKSPACE') {
                    if (start !== end) {
                        nextVal = currentVal.slice(0, start) + currentVal.slice(end);
                        nextCursorPos = start;
                    } else if (start > 0) {
                        nextVal = currentVal.slice(0, start - 1) + currentVal.slice(end);
                        nextCursorPos = start - 1;
                    }
                } else if (data.text === 'ENTER') {
                    document.getElementById('send-button')?.click();
                    return;
                } else {
                    nextVal = currentVal.slice(0, start) + data.text + currentVal.slice(end);
                    nextCursorPos = start + data.text.length;
                }

                setInputValue(nextVal);

                // Restore Cursor Position (Requires timeout for React render cycle)
                // Since this runs in an event handler, we might need to manually set it 
                if (textarea) {
                    // We need a slight delay to allow React to update the value first
                    requestAnimationFrame(() => {
                        textarea.selectionStart = nextCursorPos;
                        textarea.selectionEnd = nextCursorPos;
                        // Also auto-scroll to cursor
                        textarea.blur();
                        textarea.focus(); 
                        textarea.blur(); // Quick blur/focus hack? Or just setting selection works?
                        // On non-focused windows, setting selectionStart works but visual cursor might not show.
                    });
                }
            }));
        }

        // Auto-update listeners
        if (window.electron.onUpdateAvailable) {
            unsubs.push(window.electron.onUpdateAvailable((info) => {
                setUpdateInfo(info);
                setUpdateStatus('available');
            }));
        }
        if (window.electron.onUpdateProgress) {
            unsubs.push(window.electron.onUpdateProgress((progress) => {
                setUpdateStatus('downloading');
                setDownloadProgress(Math.round(progress.percent));
            }));
        }
        if (window.electron.onUpdateReady) {
            unsubs.push(window.electron.onUpdateReady((info) => {
                setUpdateInfo(info);
                setUpdateStatus('ready');
            }));
        }
        if (window.electron.onUpdateMessage) {
            unsubs.push(window.electron.onUpdateMessage((msg) => {
                console.log('Update Message:', msg);
                // We can use this to show status in the banner if needed
            }));
        }
        if (window.electron.onUpdateNotAvailable) {
            unsubs.push(window.electron.onUpdateNotAvailable(() => {
                setUpdateStatus('up-to-date');
                setTimeout(() => {
                    setUpdateStatus('idle');
                }, 3000);
            }));
        }
        if (window.electron.onUpdateError) {
            unsubs.push(window.electron.onUpdateError((err) => {
                console.error('Update error:', err);
                setUpdateStatus('error');
                setTimeout(() => {
                    setUpdateStatus('idle');
                }, 5000);
            }));
        }
    }

    return () => {
        unsubs.forEach(unsub => {
            if (typeof unsub === 'function') unsub();
        });
    };
  }, []);

  const checkForUpdates = async () => {
    if (window.electron && window.electron.checkForUpdate) {
        setUpdateStatus('checking');
        try {
            await window.electron.checkForUpdate();
        } catch (err) {
            console.error('Update check failed:', err);
            setUpdateStatus('error');
            setTimeout(() => setUpdateStatus('idle'), 4000);
        }
    }
  };

  const downloadUpdate = async () => {
    if (window.electron && window.electron.downloadUpdate) {
        setUpdateStatus('downloading');
        await window.electron.downloadUpdate();
    }
  };

  const toggleGhostTyping = async () => {
    if (window.electron && window.electron.setGhostTyping) {
        const nextActive = !isGhostTyping;
        await window.electron.setGhostTyping(nextActive);
        setIsGhostTyping(nextActive);
    }
  };

  const createNewSession = () => {
    setCurrentSessionId(Date.now().toString());
    setMessages([{ role: 'system', text: 'ZNinja is Ready.' }]);
    setShowHistory(false); 
    setActiveArtifact(null);
    setCanvasOpen(false);
  };

  const openSession = (session) => {
    setCurrentSessionId(session.id);
    const cleanedMessages = session.messages ? session.messages.map(m => ({
        ...m,
        text: cleanResearchSteps(m.text)
    })) : [];
    setMessages(cleanedMessages);
    setShowHistory(false);
    setActiveArtifact(null);
    setCanvasOpen(false);
  };

  const deleteSession = async (e, sessionId) => {
    e.stopPropagation();
    if (window.electron?.deleteSession) {
      await window.electron.deleteSession(sessionId);
      await loadSessions();
      if (currentSessionId === sessionId) {
        createNewSession();
      }
    }
  };

  useEffect(() => {
    if (!currentSessionId && messages.length > 1) {
       setCurrentSessionId(Date.now().toString());
    }

    if (currentSessionId && window.electron?.saveSession && messages.length > 0) {
        // Skip saving if the last message is temporary or streaming
        const lastMsg = messages[messages.length - 1];
        if (lastMsg && (lastMsg.isTemp || lastMsg.isStreaming)) return;

        const firstUserMsg = messages.find(m => m.role === 'user');
        const title = firstUserMsg ? firstUserMsg.text.slice(0, 30) : 'New Chat';

        const sessionData = {
            id: currentSessionId,
            title: title || 'New Chat',
            timestamp: Date.now(),
            messages: messages
        };
        
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(() => {
            window.electron.saveSession(sessionData).then(() => {
                 loadSessions(); 
            });
        }, 600);
    }
  }, [messages, currentSessionId]);


  const toggleFocusLock = async () => {
      if (window.electron && window.electron.setFocusable) {
          const nextLocked = !isFocusLocked;
          const focusable = !nextLocked;
          await window.electron.setFocusable(focusable);
          setIsFocusLocked(nextLocked);
          
          if (!nextLocked) {
              // Auto-disable ghost typing when manually unlocking
              setIsGhostTyping(false);
              await window.electron.setGhostTyping(false);
          }
      }
  };

  const toggleBuddyMode = useCallback(async (nextState) => {
    const target = typeof nextState === 'boolean' ? nextState : !isBuddyModeRef.current;
    if (buddyTransitionRef.current || target === isBuddyModeRef.current) return;

    buddyTransitionRef.current = true;
    const exitDelay = target ? 220 : 140;
    setBuddyPhase(target ? 'to-buddy' : 'to-ui');

    if (!target) {
      setHasUnreadDone(false);
    }

    await new Promise(resolve => setTimeout(resolve, exitDelay));

    if (window.electron?.setBuddyMode) {
      const result = await window.electron.setBuddyMode(target);
      if (result?.success !== false) {
        setIsBuddyMode(typeof result?.isBuddyMode === 'boolean' ? result.isBuddyMode : target);
      }
    } else {
      setIsBuddyMode(target);
    }

    setBuddyPhase(target ? 'idle' : 'enter-ui');
    setTimeout(() => {
      buddyTransitionRef.current = false;
      if (!target) setBuddyPhase('idle');
    }, 280);
  }, []);

  const toggleStealth = async () => {
    if (window.electron && window.electron.toggleStealth) {
      const result = await window.electron.toggleStealth(!isStealth);
      if (result !== undefined) setIsStealth(!isStealth); 
    }
  };

  const handleOpenSettings = async () => {
    if (window.electron?.getProviderConfig) {
        const cfg = await window.electron.getProviderConfig();
        const prov = cfg?.provider || activeProvider || 'gemini';
        const allKeys = cfg?.providerKeys || { gemini: [], groq: [], openrouter: [] };
        setSavedProviderKeys(allKeys);
        setActiveProvider(prov);
        setFallbackProvider(cfg?.fallbackProvider || 'auto');
        setFallbackKey(cfg?.fallbackProvider && cfg.fallbackProvider !== 'none' ? (allKeys[cfg.fallbackProvider]?.[0] || '') : '');
        setSearchProvider(cfg?.searchProvider || 'keyless');
        setSearchKeys(cfg?.searchKeys || { tavily: '', serper: '' });
        setSetupKeys(allKeys[prov]?.length ? allKeys[prov] : ['']);
    }
    setSetupError('');
    setInvalidSlots([]);
    setIsSetup(false);
    window.electron?.resizeWindow?.(600, 500);
    window.electron?.focusWindow?.();
  };

  const handleClearAllKeys = async () => {
    const msg = 'Clear all saved API keys across all providers?';
    const shouldClear = window.electron?.showConfirm
        ? await window.electron.showConfirm(msg)
        : confirm(msg);
    if (!shouldClear) return;

    await window.electron?.clearApiKey?.();
    setSavedProviderKeys({ gemini: [], groq: [], openrouter: [] });
    setSetupKeys(['']);
    setFallbackProvider('auto');
    setFallbackKey('');
    setSearchProvider('keyless');
    setSearchKeys({ tavily: '', serper: '' });
    setAvailableModels([]);
    setSetupError('');
    setInvalidSlots([]);
    setIsSetup(false);
    window.electron?.focusWindow?.();
  };

  const handleProviderChange = (nextProvider) => {
    setSavedProviderKeys(prev => ({
        ...prev,
        [activeProvider]: setupKeys.filter(k => k && k.trim())
    }));
    setActiveProvider(nextProvider);
    const nextKeys = savedProviderKeys[nextProvider];
    setSetupKeys(nextKeys && nextKeys.length > 0 ? nextKeys : ['']);
    setInvalidSlots([]);
    setSetupError('');
  };

  const handleSwitchProvider = async (nextProvider) => {
    if (!nextProvider || nextProvider === activeProvider) return;
    if (!window.electron?.switchProvider) return;

    const result = await window.electron.switchProvider(nextProvider);
    if (result?.success) {
        setActiveProvider(nextProvider);
        setApiErrorType(result.apiErrorType || null);
        if (Array.isArray(result.models) && result.models.length > 0) {
            setAvailableModels(result.models);
            const preferred = nextProvider === 'gemini'
                ? (result.models.find(m => m.includes('1.5-flash')) || result.models[0])
                : result.models[0];
            setSelectedModel(preferred);
        } else {
            setAvailableModels([]);
        }
    }
  };

  const configuredProviders = ['gemini', 'groq', 'openrouter'].filter(
    p => p === activeProvider || (savedProviderKeys[p] && savedProviderKeys[p].length > 0)
  );

  const handleCapture = useCallback(async () => {
      if (window.electron && window.electron.captureScreen) {
          setIsCapturing(true);
          try {
              const result = await window.electron.captureScreen();
              if (result.success) {
                  const compressDataURL = (dataUrl, maxWidth = 900, quality = 0.90) => {
                    return new Promise((resolve) => {
                      const img = new Image();
                      img.onload = () => {
                        let width = img.width;
                        let height = img.height;
                        if (width > maxWidth) {
                          height = Math.round((height * maxWidth) / width);
                          width = maxWidth;
                        }
                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, width, height);
                        resolve(canvas.toDataURL('image/jpeg', quality));
                      };
                      img.src = dataUrl;
                    });
                  };
                  const compressed = await compressDataURL(result.image);
                  setAttachments(prev => [...prev, compressed]);
              } else {
                  console.error(result.error);
                  setMessages(prev => [...prev, { role: 'ai', text: `Screen Capture Failed: ${result.error}` }]);
              }
          } finally {
              setIsCapturing(false);
          }
      }
  }, []);




  const handleSend = useCallback((e, customText) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const activeText = (typeof customText === 'string') ? customText : inputValue;
    if (!activeText.trim() && attachments.length === 0) return;
    
    if (!currentSessionId) setCurrentSessionId(Date.now().toString());

    const userPrompt = activeText;
    const currentAttachments = attachments; // Capture current attachments
    
    setMessages(prev => [...prev, { role: 'user', text: userPrompt, images: currentAttachments }]);
    setInputValue('');
    setAttachments([]);
    
    if (window.electron && window.electron.streamGemini) {
      setMessages(prev => [...prev, { role: 'ai', text: '', isStreaming: true }]);
      
      const history = messages
        .filter(m => !m.isTemp && !m.isStreaming && m.role !== 'system')
        .map(m => ({
            role: m.role === 'ai' ? 'model' : 'user',
            parts: [{ text: m.text }]
        }));

      const actualModel = isSmartMode ? 'zninja-auto-smart' : selectedModel;

      setTimeout(() => {
        window.electron.streamGemini({ 
            prompt: userPrompt, 
            modelName: actualModel, 
            images: currentAttachments,
            history: history, 
            workingMode: workingMode,
            reasoningEffort: reasoningEffort
        });
      }, 0);
    }
  }, [inputValue, currentSessionId, attachments, messages, isSmartMode, selectedModel, workingMode, reasoningEffort]);

  const handleStopGeneration = useCallback(() => {
    if (window.electron && window.electron.stopGemini) {
      window.electron.stopGemini();
    }
    setMessages(prev => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg && lastMsg.isStreaming) {
        return [...prev.slice(0, -1), { ...lastMsg, isStreaming: false }];
      }
      return prev;
    });
  }, []);


  const handleSendAudio = useCallback((audioBase64) => {
      if (window.electron && window.electron.askGemini) {
          if (!currentSessionId) setCurrentSessionId(Date.now().toString());
          
          setMessages(prev => [...prev, { 
              role: 'user', 
              text: '[Audio Recording]', 
              audio: true // Marker for UI if needed
          }]);

          setMessages(prev => [...prev, { role: 'ai', text: 'Listening and Transcribing...', isTemp: true }]);

          const history = messages
            .filter(m => !m.isTemp && !m.isStreaming && m.role !== 'system')
            .map(m => ({
                role: m.role === 'ai' ? 'model' : 'user',
                parts: [{ text: m.text }]
            }));
            
          const actualModel = isSmartMode ? 'zninja-auto-smart' : selectedModel;

          setTimeout(() => {
            window.electron.askGemini({
                prompt: '', // Backend provides default prompt for audio
                modelName: actualModel,
                audioData: audioBase64,
                history: history,
                workingMode: workingMode,
                reasoningEffort: reasoningEffort
            }).then(result => {
                setMessages(prev => {
                    const filtered = prev.filter(m => !m.isTemp);
                    return result.success 
                      ? [...filtered, { role: 'ai', text: result.text }]
                      : [...filtered, { role: 'ai', text: `Error: ${result.error}` }];
                });
            });
          }, 0);
      }
  }, [currentSessionId, messages, isSmartMode, selectedModel, workingMode, reasoningEffort]);





  if (checkingKey) {
      return <div className="flex h-screen items-center justify-center bg-neutral-900 text-white">Checking Configuration...</div>;
  }

  if (!isSetup) {
      return (
        <SetupScreen 
            setupKeys={setupKeys} 
            setSetupKeys={setSetupKeys} 
            setupError={setupError} 
            onSave={handleSaveKey} 
            isEncrypted={isEncrypted}
            setIsEncrypted={setIsEncrypted}
            invalidSlots={invalidSlots}
            isValidating={isValidating}
            provider={activeProvider}
            setProvider={handleProviderChange}
            fallbackProvider={fallbackProvider}
            setFallbackProvider={setFallbackProvider}
            fallbackKey={fallbackKey}
            setFallbackKey={setFallbackKey}
            searchProvider={searchProvider}
            setSearchProvider={setSearchProvider}
            searchApiKey={searchApiKey}
            setSearchApiKey={setSearchApiKey}
            onClearAll={handleClearAllKeys}
        />
      );
  }

  const isAnyStreaming = messages.some(m => m.isStreaming);

  if (isBuddyMode) {
      return (
        <BuddyPet
            onRestore={() => toggleBuddyMode(false)}
            isStealth={isStealth}
            isStreaming={isAnyStreaming}
            hasUnreadDone={hasUnreadDone}
            isExiting={buddyPhase === 'to-ui'}
        />
      );
  }

  return (
    <CanvasContext.Provider value={{ activeArtifact, canvasOpen, openInCanvas, closeCanvas, canvasMode, setCanvasMode }}>
      {isResizing && (
        <div className="fixed inset-0 z-[9999] cursor-col-resize pointer-events-auto bg-transparent" />
      )}
      <div className={`flex h-screen bg-neutral-900/50 text-white rounded-lg border border-neutral-700 shadow-2xl overflow-hidden backdrop-blur-sm relative ${buddyPhase === 'to-buddy' ? 'buddy-shell-exit' : buddyPhase === 'enter-ui' ? 'buddy-shell-enter' : ''}`}>
        
        {/* Update Notification Pill */}
        {updateStatus !== 'idle' && (
          <div className="absolute top-[52px] left-1/2 z-[110] animate-slide-down-pill pointer-events-auto">
              <div
                style={{
                  background: 'linear-gradient(160deg, #1f1f22 0%, #141416 100%)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  boxShadow: '0 16px 36px -8px rgba(0, 0, 0, 0.75), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
                }}
                className="relative rounded-full px-3 py-1.5 backdrop-blur-[18px] flex items-center gap-2 overflow-hidden"
              >
                  {/* Monochrome Progress Bar */}
                  {(updateStatus === 'checking' || updateStatus === 'downloading') && (
                      <div className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-white/5 overflow-hidden">
                          <div className={`h-full bg-white/75 ${updateStatus === 'checking' ? 'animate-loading w-1/4' : 'transition-all duration-300'}`} 
                               style={updateStatus === 'downloading' ? { width: `${downloadProgress}%` } : {}} />
                      </div>
                  )}

                  {/* State Icon (no status dot) */}
                  {(updateStatus === 'checking' || updateStatus === 'downloading') ? (
                      <span className="w-3 h-3 border-[1.5px] border-white/80 border-t-transparent rounded-full animate-spin flex-shrink-0" aria-hidden="true" />
                  ) : updateStatus === 'up-to-date' ? (
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="text-white/90 flex-shrink-0" aria-hidden="true">
                          <path d="M3.2 8.5L6.5 11.8L13 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                  ) : updateStatus === 'error' ? (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-400 flex-shrink-0" aria-hidden="true">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                  ) : (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white flex-shrink-0" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                  )}

                  {/* Status Text */}
                  <span className="text-[11px] font-medium text-[#f4f4f6] whitespace-nowrap">
                      {updateStatus === 'checking' && "Checking updates..."}
                      {updateStatus === 'available' && "Update available"}
                      {updateStatus === 'downloading' && `Downloading ${downloadProgress}%`}
                      {updateStatus === 'ready' && "Restart to update"}
                      {updateStatus === 'up-to-date' && "Up to date"}
                      {updateStatus === 'error' && "Update failed"}
                  </span>

                  {/* Contextual Action & Dismiss */}
                  <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
                      {updateStatus === 'available' && (
                          <button 
                              type="button"
                              onClick={downloadUpdate}
                              className="bg-white text-neutral-950 hover:bg-neutral-200 px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors active:scale-95"
                          >
                              Get
                          </button>
                      )}
                      {updateStatus === 'ready' && (
                          <button 
                              type="button"
                              onClick={() => window.electron.installUpdate()}
                              className="bg-white text-neutral-950 hover:bg-neutral-200 px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors active:scale-95"
                          >
                              Restart
                          </button>
                      )}
                      <button 
                          type="button"
                          onClick={() => setUpdateStatus('idle')}
                          className="text-white/40 hover:text-white transition-colors p-0.5"
                          aria-label="Dismiss update notification"
                      >
                          <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                      </button>
                  </div>
              </div>
          </div>
        )}

        {/* Sidebar (History) */}
        <ChatHistorySidebar 
          sessions={sessions}
          currentSessionId={currentSessionId}
          showHistory={showHistory}
          setShowHistory={setShowHistory}
          openSession={openSession}
          deleteSession={deleteSession}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col w-full relative overflow-hidden min-h-0">
            {/* Header */}
            <TitleBar 
              isStealth={isStealth}
              toggleStealth={toggleStealth}
              showHistory={showHistory}
              setShowHistory={setShowHistory}
              createNewSession={createNewSession}
              handleClearKey={handleOpenSettings}
              isFocusLocked={isFocusLocked}
              toggleGhostTyping={toggleGhostTyping}
              isGhostTyping={isGhostTyping}
              isSmartMode={isSmartMode}
              setIsSmartMode={setIsSmartMode}
              toggleFocusLock={toggleFocusLock}
              isClipboardSync={isClipboardSync}
              setIsClipboardSync={setIsClipboardSync}
              checkForUpdates={checkForUpdates}
              updateStatus={updateStatus}
              onEnterBuddyMode={() => toggleBuddyMode(true)}
            />

            {/* Split Screen Container */}
            <div className="flex-1 flex flex-row w-full relative overflow-hidden min-h-0 pt-11">
                <div 
                    className={`flex flex-col h-full overflow-hidden ${isResizing ? '' : 'transition-all duration-300'} ${canvasOpen && canvasMode === 'cover' ? 'hidden' : ''}`}
                    style={{ width: canvasOpen ? (canvasMode === 'cover' ? '0%' : `${100 - canvasWidth}%`) : '100%' }}
                >
                    <ChatInterface
                        messages={messages}
                        setMessages={setMessages}
                        inputValue={inputValue}
                        setInputValue={setInputValue}
                        attachments={attachments}
                        setAttachments={setAttachments}
                        handleSend={handleSend}
                        handleCapture={handleCapture}
                        handleSendAudio={handleSendAudio}
                        inputRef={inputRef}
                        selectedModel={selectedModel}
                        availableModels={availableModels}
                        setSelectedModel={setSelectedModel}
                        isSmartMode={isSmartMode}
                        setIsSmartMode={setIsSmartMode}
                        reasoningEffort={reasoningEffort}
                        setReasoningEffort={setReasoningEffort}
                        workingMode={workingMode}
                        setWorkingMode={setWorkingMode}
                        isCapturing={isCapturing}
                        onStop={handleStopGeneration}
                        apiErrorType={apiErrorType}
                        activeProvider={activeProvider}
                        configuredProviders={configuredProviders}
                        onProviderChange={handleSwitchProvider}
                        searchProvider={searchProvider}
                        hasGroqAudio={Boolean(savedProviderKeys.groq?.length)}
                    />
                </div>

                {canvasOpen && (
                    <>
                        {/* Resizer Handle */}
                        {canvasMode !== 'cover' && (
                            <div 
                                onMouseDown={startResize}
                                className="w-[3px] hover:w-[5px] hover:bg-emerald-500/80 bg-neutral-800 cursor-col-resize transition-all duration-150 relative z-50 group active:bg-emerald-500"
                            >
                                <div className="absolute inset-y-0 -left-1.5 -right-1.5 cursor-col-resize" />
                            </div>
                        )}

                        {/* Right side canvas panel */}
                        <div 
                            className={`h-full overflow-hidden border-l border-neutral-800/80 ${isResizing ? '' : 'transition-all duration-300'}`}
                            style={{ width: canvasMode === 'cover' ? '100%' : `${canvasWidth}%` }}
                        >
                            <Canvas 
                                artifact={activeArtifact} 
                                onClose={closeCanvas}
                                setInputValue={setInputValue}
                                handleSend={handleSend}
                            />
                        </div>
                    </>
                )}
            </div>
        </div>
      </div>
    </CanvasContext.Provider>
  );
}

export default App;

