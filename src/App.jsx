import React, { useState, useEffect, useRef, useCallback } from 'react';
import SetupScreen from './components/SetupScreen';
import TitleBar from './components/TitleBar';
import BuddyPet from './components/BuddyPet';
import ChatHistorySidebar from './components/ChatHistorySidebar';
import ChatInterface from './components/ChatInterface';
import UpdateBanner from './components/UpdateBanner';
import { CanvasContext } from './components/CanvasContext';
import Canvas from './components/Canvas';
import { cleanResearchSteps } from './utils/chatUtils';
import { useCanvas } from './hooks/useCanvas';
import { useBuddyMode } from './hooks/useBuddyMode';
import { useUpdater } from './hooks/useUpdater';
import { useSessions } from './hooks/useSessions';
import { useProviderConfig } from './hooks/useProviderConfig';

function App() {
  const {
    activeArtifact,
    canvasOpen,
    canvasWidth,
    isResizing,
    canvasMode,
    setCanvasMode,
    openInCanvas,
    closeCanvas,
    resetCanvas,
    startResize,
  } = useCanvas();

  const {
    isBuddyMode,
    buddyPhase,
    hasUnreadDone,
    setHasUnreadDone,
    isBuddyModeRef,
    toggleBuddyMode,
  } = useBuddyMode();

  const {
    updateStatus,
    setUpdateStatus,
    downloadProgress,
    checkForUpdates,
    downloadUpdate,
  } = useUpdater();

  const [isStealth, setIsStealth] = useState(false);
  const [messages, setMessages] = useState([{ role: 'system', text: 'ZNinja is Ready.' }]);
  const [inputValue, setInputValue] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [isFocusLocked, setIsFocusLocked] = useState(false);
  const [isGhostTyping, setIsGhostTyping] = useState(false);
  const [isClipboardSync, setIsClipboardSync] = useState(false);
  const [isSmartMode, setIsSmartMode] = useState(true);
  const [isCapturing, setIsCapturing] = useState(false);
  const [reasoningEffort, setReasoningEffort] = useState('Medium');
  const [workingMode, setWorkingMode] = useState('general');

  const inputRef = useRef(null);
  const clipboardSyncRef = useRef(isClipboardSync);
  clipboardSyncRef.current = isClipboardSync;

  const {
    sessions,
    currentSessionId,
    setCurrentSessionId,
    loadSessions,
    createNewSession,
    openSession,
    deleteSession,
  } = useSessions({
    messages,
    setMessages,
    setShowHistory,
    onResetCanvas: resetCanvas,
  });

  const {
    availableModels,
    selectedModel,
    setSelectedModel,
    isSetup,
    checkingKey,
    setupKeys,
    setSetupKeys,
    setupError,
    apiErrorType,
    isEncrypted,
    setIsEncrypted,
    invalidSlots,
    isValidating,
    activeProvider,
    fallbackProvider,
    setFallbackProvider,
    fallbackKey,
    setFallbackKey,
    savedProviderKeys,
    searchProvider,
    setSearchProvider,
    searchApiKey,
    setSearchApiKey,
    configuredProviders,
    handleSaveKey,
    handleOpenSettings,
    handleClearAllKeys,
    handleProviderChange,
    handleSwitchProvider,
  } = useProviderConfig({ onAfterFetchModels: loadSessions });

  useEffect(() => {
    const unsubs = [];

    if (window.electron) {
      if (window.electron.onFocusChange) {
        unsubs.push(
          window.electron.onFocusChange((locked) => {
            setIsFocusLocked(locked);
            if (!locked) {
              setIsGhostTyping(false);
              if (window.electron.setGhostTyping) {
                window.electron.setGhostTyping(false);
              }
            }
          })
        );
      }

      if (window.electron.onClipboardUpdate) {
        unsubs.push(
          window.electron.onClipboardUpdate((text) => {
            if (clipboardSyncRef.current) {
              setInputValue(text);
            }
          })
        );
      }

      if (window.electron.onInstantAI) {
        unsubs.push(
          window.electron.onInstantAI(async () => {
            document.getElementById('instant-ai-trigger')?.click();
          })
        );
      }

      if (window.electron.onGeminiChunk) {
        unsubs.push(
          window.electron.onGeminiChunk((data) => {
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg && lastMsg.isStreaming) {
                let updatedMsg;
                if (data && typeof data === 'object') {
                  if ('thought' in data) {
                    updatedMsg = {
                      ...lastMsg,
                      thought: (lastMsg.thought || '') + data.thought,
                    };
                  } else if ('text' in data) {
                    updatedMsg = {
                      ...lastMsg,
                      text: data.replace ? data.text : (lastMsg.text || '') + data.text,
                    };
                  } else {
                    const { chunk, replace } = data;
                    updatedMsg = {
                      ...lastMsg,
                      text: replace ? chunk : (lastMsg.text || '') + chunk,
                    };
                  }
                } else {
                  updatedMsg = {
                    ...lastMsg,
                    text: (lastMsg.text || '') + data,
                  };
                }
                return [...prev.slice(0, -1), updatedMsg];
              }
              return prev;
            });
          })
        );
      }

      if (window.electron.onGeminiDone) {
        unsubs.push(
          window.electron.onGeminiDone(({ usedModel, finalText }) => {
            if (isBuddyModeRef.current) {
              setHasUnreadDone(true);
            }
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg && (lastMsg.isStreaming || lastMsg.role === 'ai')) {
                const rawText = finalText !== undefined && finalText !== null ? finalText : lastMsg.text;
                const updatedMsg = {
                  ...lastMsg,
                  isStreaming: false,
                  usedModel,
                  text: cleanResearchSteps(rawText),
                };
                return [...prev.slice(0, -1), updatedMsg];
              }
              return prev;
            });
          })
        );
      }

      if (window.electron.onGeminiError) {
        unsubs.push(
          window.electron.onGeminiError(({ error }) => {
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg && lastMsg.isStreaming) {
                const updatedMsg = { ...lastMsg, isStreaming: false, text: lastMsg.text + `\n\nError: ${error}` };
                return [...prev.slice(0, -1), updatedMsg];
              }
              return prev;
            });
          })
        );
      }

      if (window.electron.onGhostKey) {
        unsubs.push(
          window.electron.onGhostKey((data) => {
            const textarea = inputRef.current;

            if (!textarea) {
              if (data.text === 'ENTER') {
                document.getElementById('send-button')?.click();
              } else if (data.text === 'BACKSPACE') {
                setInputValue((prev) => prev.slice(0, -1));
              } else {
                setInputValue((prev) => prev + data.text);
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

            requestAnimationFrame(() => {
              textarea.selectionStart = nextCursorPos;
              textarea.selectionEnd = nextCursorPos;
              textarea.blur();
              textarea.focus();
              textarea.blur();
            });
          })
        );
      }
    }

    return () => {
      unsubs.forEach((unsub) => {
        if (typeof unsub === 'function') unsub();
      });
    };
  }, []);

  const toggleGhostTyping = async () => {
    if (window.electron?.setGhostTyping) {
      const nextActive = !isGhostTyping;
      await window.electron.setGhostTyping(nextActive);
      setIsGhostTyping(nextActive);
    }
  };

  const toggleFocusLock = async () => {
    if (window.electron?.setFocusable) {
      const nextLocked = !isFocusLocked;
      await window.electron.setFocusable(!nextLocked);
      setIsFocusLocked(nextLocked);

      if (!nextLocked) {
        setIsGhostTyping(false);
        await window.electron.setGhostTyping(false);
      }
    }
  };

  const toggleStealth = async () => {
    if (window.electron?.toggleStealth) {
      const result = await window.electron.toggleStealth(!isStealth);
      if (result !== undefined) setIsStealth(!isStealth);
    }
  };

  const handleCapture = useCallback(async () => {
    if (!window.electron?.captureScreen) return;
    setIsCapturing(true);
    try {
      const result = await window.electron.captureScreen();
      if (result.success) {
        const compressDataURL = (dataUrl, maxWidth = 900, quality = 0.9) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              let { width, height } = img;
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
        const compressed = await compressDataURL(result.image);
        setAttachments((prev) => [...prev, compressed]);
      } else {
        console.error(result.error);
        setMessages((prev) => [...prev, { role: 'ai', text: `Screen Capture Failed: ${result.error}` }]);
      }
    } finally {
      setIsCapturing(false);
    }
  }, []);

  const handleSend = useCallback(
    (e, customText) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const activeText = typeof customText === 'string' ? customText : inputValue;
      if (!activeText.trim() && attachments.length === 0) return;

      if (!currentSessionId) setCurrentSessionId(Date.now().toString());

      const userPrompt = activeText;
      const currentAttachments = attachments;

      setMessages((prev) => [...prev, { role: 'user', text: userPrompt, images: currentAttachments }]);
      setInputValue('');
      setAttachments([]);

      if (window.electron?.streamGemini) {
        setMessages((prev) => [...prev, { role: 'ai', text: '', isStreaming: true }]);

        const history = messages
          .filter((m) => !m.isTemp && !m.isStreaming && m.role !== 'system')
          .map((m) => ({
            role: m.role === 'ai' ? 'model' : 'user',
            parts: [{ text: m.text }],
          }));

        const actualModel = isSmartMode ? 'zninja-auto-smart' : selectedModel;

        setTimeout(() => {
          window.electron.streamGemini({
            prompt: userPrompt,
            modelName: actualModel,
            images: currentAttachments,
            history,
            workingMode,
            reasoningEffort,
          });
        }, 0);
      }
    },
    [inputValue, currentSessionId, setCurrentSessionId, attachments, messages, isSmartMode, selectedModel, workingMode, reasoningEffort]
  );

  const handleStopGeneration = useCallback(() => {
    if (window.electron?.stopGemini) {
      window.electron.stopGemini();
    }
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg && lastMsg.isStreaming) {
        return [...prev.slice(0, -1), { ...lastMsg, isStreaming: false }];
      }
      return prev;
    });
  }, []);

  const handleSendAudio = useCallback(
    (audioBase64) => {
      if (!window.electron?.askGemini) return;
      if (!currentSessionId) setCurrentSessionId(Date.now().toString());

      setMessages((prev) => [
        ...prev,
        { role: 'user', text: '[Audio Recording]', audio: true },
        { role: 'ai', text: 'Listening and Transcribing...', isTemp: true },
      ]);

      const history = messages
        .filter((m) => !m.isTemp && !m.isStreaming && m.role !== 'system')
        .map((m) => ({
          role: m.role === 'ai' ? 'model' : 'user',
          parts: [{ text: m.text }],
        }));

      const actualModel = isSmartMode ? 'zninja-auto-smart' : selectedModel;

      setTimeout(() => {
        window.electron
          .askGemini({
            prompt: '',
            modelName: actualModel,
            audioData: audioBase64,
            history,
            workingMode,
            reasoningEffort,
          })
          .then((result) => {
            setMessages((prev) => {
              const filtered = prev.filter((m) => !m.isTemp);
              return result.success
                ? [...filtered, { role: 'ai', text: result.text }]
                : [...filtered, { role: 'ai', text: `Error: ${result.error}` }];
            });
          });
      }, 0);
    },
    [currentSessionId, setCurrentSessionId, messages, isSmartMode, selectedModel, workingMode, reasoningEffort]
  );

  if (checkingKey) {
    return (
      <div className="flex h-screen items-center justify-center bg-neutral-900 text-white">
        Checking Configuration...
      </div>
    );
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

  const isAnyStreaming = messages.some((m) => m.isStreaming);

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
      <div
        className={`flex h-screen bg-neutral-900/50 text-white rounded-lg border border-neutral-700 shadow-2xl overflow-hidden backdrop-blur-sm relative ${buddyPhase === 'to-buddy' ? 'buddy-shell-exit' : buddyPhase === 'enter-ui' ? 'buddy-shell-enter' : ''}`}
      >
        <UpdateBanner
          updateStatus={updateStatus}
          downloadProgress={downloadProgress}
          onDownload={downloadUpdate}
          onDismiss={() => setUpdateStatus('idle')}
        />

        <ChatHistorySidebar
          sessions={sessions}
          currentSessionId={currentSessionId}
          showHistory={showHistory}
          setShowHistory={setShowHistory}
          openSession={openSession}
          deleteSession={deleteSession}
        />

        <div className="flex-1 flex flex-col w-full relative overflow-hidden min-h-0">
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
                {canvasMode !== 'cover' && (
                  <div
                    onMouseDown={startResize}
                    className="w-[3px] hover:w-[5px] hover:bg-emerald-500/80 bg-neutral-800 cursor-col-resize transition-all duration-150 relative z-50 group active:bg-emerald-500"
                  >
                    <div className="absolute inset-y-0 -left-1.5 -right-1.5 cursor-col-resize" />
                  </div>
                )}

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
