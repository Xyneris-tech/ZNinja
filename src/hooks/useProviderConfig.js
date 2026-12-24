import { useState, useEffect, useCallback } from 'react';

export function useProviderConfig({ onAfterFetchModels } = {}) {
  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('gemini-1.5-flash-latest');
  const [isSetup, setIsSetup] = useState(false);
  const [checkingKey, setCheckingKey] = useState(true);
  const [setupKeys, setSetupKeys] = useState(['']);
  const [setupError, setSetupError] = useState('');
  const [apiErrorType, setApiErrorType] = useState(null);
  const [isEncrypted, setIsEncrypted] = useState(true);
  const [invalidSlots, setInvalidSlots] = useState([]);
  const [isValidating, setIsValidating] = useState(false);
  const [activeProvider, setActiveProvider] = useState('gemini');
  const [fallbackProvider, setFallbackProvider] = useState('auto');
  const [fallbackKey, setFallbackKey] = useState('');
  const [savedProviderKeys, setSavedProviderKeys] = useState({ gemini: [], groq: [], openrouter: [] });
  const [searchProvider, setSearchProvider] = useState('keyless');
  const [searchKeys, setSearchKeys] = useState({ tavily: '', serper: '' });

  const searchApiKey = searchKeys[searchProvider] || '';
  const setSearchApiKey = (val) => setSearchKeys((prev) => ({ ...prev, [searchProvider]: val }));

  const fetchModels = useCallback(() => {
    if (window.electron?.listModels) {
      window.electron
        .listModels()
        .then((result) => {
          if (result && result.success && Array.isArray(result.models) && result.models.length > 0) {
            setAvailableModels(result.models);
            setApiErrorType(result.apiErrorType || null);

            if (!result.models.includes(selectedModel)) {
              const flashModel = result.models.find((m) => m.includes('1.5-flash'));
              setSelectedModel(flashModel || result.models[0]);
            }
          } else {
            console.warn('API returned no allowed models.');
            setAvailableModels([]);
            setApiErrorType(result?.apiErrorType || 'invalid_key');
          }
        })
        .catch((err) => {
          console.error('Failed to fetch models:', err);
          setAvailableModels([]);
        });
    }
    onAfterFetchModels?.();
  }, [selectedModel, onAfterFetchModels]);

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

  const handleSaveKey = async (e) => {
    if (e) e.preventDefault();
    setSetupError('');

    const filteredKeys = setupKeys.filter((k) => k && k.trim());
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
          [activeProvider]: filteredKeys,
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
          encrypted: isEncrypted,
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
            return;
          }
          if (validation && !validation.success && validation.error) {
            setInvalidSlots([]);
            setSetupError(validation.error);
            return;
          }

          setInvalidSlots([]);
          setSavedProviderKeys((prev) => ({ ...prev, [activeProvider]: filteredKeys }));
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

  const handleOpenSettings = async () => {
    if (window.electron?.getProviderConfig) {
      const cfg = await window.electron.getProviderConfig();
      const prov = cfg?.provider || activeProvider || 'gemini';
      const allKeys = cfg?.providerKeys || { gemini: [], groq: [], openrouter: [] };
      setSavedProviderKeys(allKeys);
      setActiveProvider(prov);
      setFallbackProvider(cfg?.fallbackProvider || 'auto');
      setFallbackKey(
        cfg?.fallbackProvider && cfg.fallbackProvider !== 'none'
          ? allKeys[cfg.fallbackProvider]?.[0] || ''
          : ''
      );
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
    setSavedProviderKeys((prev) => ({
      ...prev,
      [activeProvider]: setupKeys.filter((k) => k && k.trim()),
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
        const preferred =
          nextProvider === 'gemini'
            ? result.models.find((m) => m.includes('1.5-flash')) || result.models[0]
            : result.models[0];
        setSelectedModel(preferred);
      } else {
        setAvailableModels([]);
      }
    }
  };

  const configuredProviders = ['gemini', 'groq', 'openrouter'].filter(
    (p) => p === activeProvider || (savedProviderKeys[p] && savedProviderKeys[p].length > 0)
  );

  return {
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
  };
}
