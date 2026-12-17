import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { ModelLogo } from './ModelLogos';

const FAV_STORAGE_KEY = 'zninja_fav_models';
const EFFORT_STORAGE_KEY = 'zninja_model_efforts';
const DEFAULT_EFFORT = 'Medium';

function CheckmarkIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      className="flex-shrink-0 text-white"
      aria-hidden="true"
    >
      <path
        d="M3.2 8.5L6.5 11.8L13 4.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function formatModelDisplayName(modelId) {
  if (!modelId) return 'Select Model';
  return modelId.split('/').pop().replace(/^models\//, '').replace(/:free$/, '');
}

export function getSupportedEfforts(modelId) {
  if (!modelId) return [];
  const lower = modelId.toLowerCase();
  if (lower.includes('gemini-2.5')) {
    return ['Low', 'Medium', 'High', 'Max'];
  }
  if (
    lower.includes('thinking') ||
    lower.includes('gemini-3') ||
    lower.includes('o1') ||
    lower.includes('o3') ||
    lower.includes('o4') ||
    lower.includes('gpt-oss') ||
    lower.includes('deepseek-r1') ||
    lower.includes('qwq') ||
    lower.includes('reasoning')
  ) {
    return ['Low', 'Medium', 'High'];
  }
  return [];
}

export function supportsReasoningEffort(modelId) {
  return getSupportedEfforts(modelId).length > 0;
}

export const ModelSelector = ({
  availableModels = [],
  selectedModel = '',
  setSelectedModel = () => {},
  activeProvider = 'gemini',
  isSmartMode = false,
  setIsSmartMode = () => {},
  reasoningEffort = DEFAULT_EFFORT,
  setReasoningEffort = () => {},
  disabled = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchRevealed, setSearchRevealed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [favIds, setFavIds] = useState(() => {
    try {
      const saved = localStorage.getItem(FAV_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [modelEfforts, setModelEfforts] = useState(() => {
    try {
      const saved = localStorage.getItem(EFFORT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return {};
  });
  const [filterTab, setFilterTab] = useState(() => (favIds.length > 0 ? 'fav' : 'all'));
  const [hoveredModelId, setHoveredModelId] = useState(null);
  const [pointerReady, setPointerReady] = useState(false);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const isHoveringModelRowRef = useRef(false);
  const isHoveringEffortMenuRef = useRef(false);
  const hideEffortTimerRef = useRef(null);

  // Sync active model's effort to parent whenever selectedModel or modelEfforts changes
  useEffect(() => {
    if (!selectedModel) return;
    const supported = getSupportedEfforts(selectedModel);
    const saved = modelEfforts[selectedModel];
    const resolvedEffort =
      supported.length > 0 && supported.includes(saved) ? saved : DEFAULT_EFFORT;
    if (resolvedEffort !== reasoningEffort) {
      setReasoningEffort(resolvedEffort);
    }
  }, [selectedModel, modelEfforts, reasoningEffort, setReasoningEffort]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setMenuOpen(false);
        setHoveredModelId(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setHoveredModelId(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (hideEffortTimerRef.current !== null) {
        window.clearTimeout(hideEffortTimerRef.current);
      }
    };
  }, []);

  const clearHideEffortTimeout = useCallback(() => {
    if (hideEffortTimerRef.current !== null) {
      window.clearTimeout(hideEffortTimerRef.current);
      hideEffortTimerRef.current = null;
    }
  }, []);

  const scheduleHideEffortSubmenu = useCallback(() => {
    clearHideEffortTimeout();
    hideEffortTimerRef.current = window.setTimeout(() => {
      if (!isHoveringEffortMenuRef.current && !isHoveringModelRowRef.current) {
        setHoveredModelId(null);
      }
    }, 70);
  }, [clearHideEffortTimeout]);

  const modelItems = useMemo(() => {
    return availableModels.map((id) => {
      const supportedEfforts = getSupportedEfforts(id);
      const saved = modelEfforts[id];
      const effort =
        supportedEfforts.length > 0 && supportedEfforts.includes(saved)
          ? saved
          : DEFAULT_EFFORT;
      return {
        id,
        name: formatModelDisplayName(id),
        effort,
        supportedEfforts,
        hasEffort: supportedEfforts.length > 0,
        isFav: favIds.includes(id),
      };
    });
  }, [availableModels, modelEfforts, favIds]);

  const favCount = useMemo(
    () => modelItems.filter((m) => m.isFav).length,
    [modelItems]
  );

  const visibleModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return modelItems.filter((m) => {
      const matchesTab = filterTab === 'fav' ? m.isFav : true;
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.effort.toLowerCase().includes(q);
      return matchesTab && matchesSearch;
    });
  }, [modelItems, filterTab, searchQuery]);

  const hoveredModel = useMemo(
    () => (hoveredModelId ? modelItems.find((m) => m.id === hoveredModelId) || null : null),
    [modelItems, hoveredModelId]
  );

  const effortBottomOffsetPx = useMemo(() => {
    if (!hoveredModelId) return 0;
    const idx = visibleModels.findIndex((m) => m.id === hoveredModelId);
    if (idx < 0) return 0;
    const rowsFromBottom = visibleModels.length - 1 - idx;
    return rowsFromBottom <= 1 ? 0 : Math.min(112, (rowsFromBottom - 1) * 28);
  }, [visibleModels, hoveredModelId]);

  const isEffortMenuVisible =
    menuOpen &&
    searchQuery.trim().length === 0 &&
    hoveredModel !== null &&
    hoveredModel.hasEffort;

  const selectedSupportedEfforts = getSupportedEfforts(selectedModel);
  const selectedHasEffort = selectedSupportedEfforts.length > 0;
  const savedSelectedEffort = modelEfforts[selectedModel];
  const activeEffort =
    selectedHasEffort && selectedSupportedEfforts.includes(savedSelectedEffort)
      ? savedSelectedEffort
      : DEFAULT_EFFORT;

  const handleOpenMenu = (e) => {
    e.stopPropagation();
    if (disabled) return;
    const nextOpen = !menuOpen;
    setMenuOpen(nextOpen);
    if (nextOpen) {
      setFilterTab(favCount > 0 ? 'fav' : 'all');
      setHoveredModelId(null);
      setPointerReady(false);
      setSearchRevealed(false);
      setSearchQuery('');
      window.setTimeout(() => {
        setSearchRevealed(true);
      }, 120);
    }
  };

  const handleToggleFav = (e, targetId) => {
    e.stopPropagation();
    setFavIds((prev) => {
      const exists = prev.includes(targetId);
      const next = exists ? prev.filter((id) => id !== targetId) : [...prev, targetId];
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      if (!exists) {
        setSelectedModel(targetId);
        setIsSmartMode(false);
      }
      return next;
    });
  };

  const handleSelectModel = (e, modelId) => {
    e.stopPropagation();
    setSelectedModel(modelId);
    setIsSmartMode(false);
    setMenuOpen(false);
    setHoveredModelId(null);
  };

  const handleSelectEffort = (e, level) => {
    e.stopPropagation();
    if (!hoveredModelId) return;
    setModelEfforts((prev) => {
      const next = { ...prev, [hoveredModelId]: level };
      try {
        localStorage.setItem(EFFORT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setReasoningEffort(level);
    setSelectedModel(hoveredModelId);
    setIsSmartMode(false);
  };

  const handleToggleAutoInMenu = (e) => {
    e.stopPropagation();
    const nextAuto = !isSmartMode;
    setIsSmartMode(nextAuto);
    if (nextAuto) {
      window.setTimeout(() => {
        setMenuOpen(false);
        setHoveredModelId(null);
      }, 160);
    }
  };

  if (availableModels.length === 0 && !isSmartMode) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative flex items-center min-w-0 shrink">
      {!isSmartMode ? (
        <button
          type="button"
          onClick={handleOpenMenu}
          disabled={disabled}
          aria-haspopup="true"
          aria-expanded={menuOpen}
          aria-label={
            selectedHasEffort
              ? `Select model: ${formatModelDisplayName(selectedModel)} (${activeEffort})`
              : `Select model: ${formatModelDisplayName(selectedModel)}`
          }
          className="h-[26px] rounded-md px-2 inline-flex items-center gap-1.5 bg-transparent hover:bg-white/[0.045] border border-transparent hover:border-white/[0.075] text-[11.5px] font-medium text-[#f4f4f6] transition-all duration-200 max-w-full min-w-0 overflow-hidden disabled:opacity-50 disabled:pointer-events-none"
        >
          <span className="w-3.5 h-3.5 flex items-center justify-center flex-shrink-0">
            <ModelLogo modelId={selectedModel} provider={activeProvider} />
          </span>
          <span className="flex items-baseline gap-1 min-w-0 truncate">
            <span className="truncate text-[#f4f4f6]">
              {formatModelDisplayName(selectedModel)}
            </span>
            {selectedHasEffort && (
              <span className="text-[#8e8d95] font-normal flex-shrink-0">
                {activeEffort}
              </span>
            )}
          </span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 16 16"
            fill="none"
            className={`flex-shrink-0 text-[#8e8d95] transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={handleOpenMenu}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenMenu(e);
            }
          }}
          aria-haspopup="true"
          aria-expanded={menuOpen}
          aria-label="Auto model routing"
          className="group h-[26px] rounded-md px-2.5 inline-flex items-center gap-1.5 bg-transparent hover:bg-[#1c1c21] border border-transparent hover:border-white/[0.08] hover:px-2.5 hover:gap-2 text-[11.5px] font-medium text-[#f4f4f6] cursor-pointer transition-all duration-200"
        >
          <span className="select-none">Auto</span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 16 16"
            fill="none"
            className="text-[#8e8d95] group-hover:hidden"
            aria-hidden="true"
          >
            <path
              d="M4 6L8 10L12 6"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <button
            type="button"
            role="switch"
            aria-checked="true"
            aria-label="Turn off Auto routing"
            onClick={(e) => {
              e.stopPropagation();
              setIsSmartMode(false);
            }}
            className="hidden group-hover:inline-flex w-7 h-4 rounded-full bg-white p-[2px] items-center justify-end transition-colors flex-shrink-0"
          >
            <span className="w-3 h-3 rounded-full bg-[#18181c]" />
          </button>
        </div>
      )}

      {/* Main Model Selector Popover */}
      {menuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: 'linear-gradient(160deg, #1f1f25 0%, #141418 100%)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            boxShadow: '0 22px 48px -10px rgba(0, 0, 0, 0.75), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
          }}
          className="absolute right-0 bottom-full mb-2 w-[256px] max-h-[calc(100vh-145px)] flex flex-col rounded-[20px] p-2 z-[1001] backdrop-blur-[18px]"
        >
          {/* Search Models Input */}
          <div
            onMouseEnter={() => {
              isHoveringModelRowRef.current = false;
              setHoveredModelId(null);
            }}
            className={`flex-shrink-0 overflow-hidden transition-all duration-200 ${
              searchRevealed || searchQuery.length > 0
                ? 'max-h-10 opacity-100 mb-1'
                : 'max-h-0 opacity-0 mb-0'
            }`}
          >
            <div className="flex items-center gap-2 px-2.5 h-8 rounded-lg">
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                className="flex-shrink-0 text-[#8e8d95]"
                aria-hidden="true"
              >
                <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.5" />
                <path d="M10.8 10.8L13.8 13.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search models"
                autoComplete="off"
                className="w-full bg-transparent border-none outline-none text-[13.5px] text-[#f4f4f6] placeholder:text-[#8e8d95]"
              />
            </div>
          </div>

          {/* Auto Toggle Row */}
          <div
            onMouseEnter={() => {
              isHoveringModelRowRef.current = false;
              setHoveredModelId(null);
            }}
            className="flex-shrink-0 flex items-center justify-between px-2.5 h-8"
          >
            <span className="text-[14px] font-medium text-[#f4f4f6]">Auto</span>
            <button
              type="button"
              role="switch"
              aria-checked={isSmartMode}
              aria-label="Toggle Auto smart routing"
              onClick={handleToggleAutoInMenu}
              className={`w-[40px] h-[23px] rounded-full p-[2.5px] inline-flex items-center transition-colors duration-200 ${
                isSmartMode ? 'bg-white justify-end' : 'bg-[#484852] justify-start'
              }`}
            >
              <span
                className={`w-[18px] h-[18px] rounded-full transition-colors ${
                  isSmartMode ? 'bg-[#18181c]' : 'bg-white'
                }`}
              />
            </button>
          </div>

          {/* Segmented Filter Bar (fav / all) */}
          <div
            role="tablist"
            aria-label="Filter models"
            onMouseEnter={() => {
              isHoveringModelRowRef.current = false;
              setHoveredModelId(null);
            }}
            className="flex-shrink-0 flex items-center p-[2px] mx-1.5 mt-0.5 mb-1.5 rounded-full bg-[rgba(8,8,11,0.62)] border border-white/[0.05]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'fav'}
              onClick={(e) => {
                e.stopPropagation();
                setFilterTab('fav');
                setHoveredModelId(null);
              }}
              className={`flex-1 h-[26px] px-2.5 rounded-full text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-all ${
                filterTab === 'fav'
                  ? 'bg-[#23232a] text-[#f4f4f6] border border-white/[0.09] shadow-[0_2px_6px_rgba(0,0,0,0.35)]'
                  : 'text-[#8e8d95] hover:text-[#f4f4f6] border border-transparent'
              }`}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill={filterTab === 'fav' ? '#FACC15' : 'none'}
                stroke={filterTab === 'fav' ? '#FACC15' : 'currentColor'}
                strokeWidth="1.4"
                strokeLinejoin="round"
                className="flex-shrink-0"
                aria-hidden="true"
              >
                <path d="M8 1.6L9.95 5.55L14.3 6.18L11.15 9.25L11.89 13.58L8 11.53L4.11 13.58L4.85 9.25L1.7 6.18L6.05 5.55L8 1.6Z" />
              </svg>
              <span>fav</span>
              {favCount > 0 && (
                <span className="text-[11.5px] font-normal text-[#8e8d95] opacity-75">{favCount}</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={filterTab === 'all'}
              onClick={(e) => {
                e.stopPropagation();
                setFilterTab('all');
                setHoveredModelId(null);
              }}
              className={`flex-1 h-[26px] px-2.5 rounded-full text-[13px] font-medium inline-flex items-center justify-center gap-1.5 transition-all ${
                filterTab === 'all'
                  ? 'bg-[#23232a] text-[#f4f4f6] border border-white/[0.09] shadow-[0_2px_6px_rgba(0,0,0,0.35)]'
                  : 'text-[#8e8d95] hover:text-[#f4f4f6] border border-transparent'
              }`}
            >
              <span>all</span>
              <span className="text-[11.5px] font-normal text-[#8e8d95] opacity-70">{modelItems.length}</span>
            </button>
          </div>

          {/* Models List */}
          <div className="flex flex-col gap-0.5 flex-1 min-h-0 overflow-y-auto pr-0.5">
            {visibleModels.length === 0 ? (
              <div className="px-3 py-3 text-center text-[12.5px] text-[#8e8d95]">
                {filterTab === 'fav' ? (
                  <>
                    No favourite models yet. Switch to{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFilterTab('all');
                      }}
                      className="underline font-medium text-[#f4f4f6] hover:text-white"
                    >
                      all
                    </button>{' '}
                    and star one.
                  </>
                ) : (
                  'No matching models'
                )}
              </div>
            ) : (
              visibleModels.map((m) => {
                const isSelected = !isSmartMode && m.id === selectedModel;
                const isHovered =
                  m.id === hoveredModelId && searchQuery.trim().length === 0;
                return (
                  <div
                    key={m.id}
                    onClick={(e) => handleSelectModel(e, m.id)}
                    onMouseEnter={() => {
                      clearHideEffortTimeout();
                      isHoveringModelRowRef.current = true;
                      if (pointerReady) {
                        setHoveredModelId(m.id);
                      }
                    }}
                    onMouseMove={() => {
                      clearHideEffortTimeout();
                      isHoveringModelRowRef.current = true;
                      if (!pointerReady) setPointerReady(true);
                      if (hoveredModelId !== m.id) setHoveredModelId(m.id);
                    }}
                    onMouseLeave={() => {
                      isHoveringModelRowRef.current = false;
                      scheduleHideEffortSubmenu();
                    }}
                    className={`h-[36px] px-2.5 rounded-full flex items-center justify-between cursor-pointer transition-colors ${
                      isHovered ? 'bg-[rgba(10,10,14,0.78)]' : 'hover:bg-[rgba(10,10,14,0.78)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-1">
                      <span className="w-4 h-4 flex items-center justify-center flex-shrink-0">
                        <ModelLogo modelId={m.id} provider={activeProvider} />
                      </span>
                      <span className="text-[13.5px] truncate">
                        <span className="font-medium text-[#f4f4f6]">{m.name}</span>
                        {m.hasEffort && (
                          <span className="font-normal ml-1 text-[#8e8d95]">{m.effort}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFav(e, m.id)}
                        aria-label={
                          m.isFav
                            ? `Remove ${m.name} from favourites`
                            : `Add ${m.name} to favourites`
                        }
                        className={`w-5 h-5 rounded-full inline-flex items-center justify-center flex-shrink-0 transition-transform hover:scale-110 ${
                          m.isFav ? 'text-[#facc15]' : 'text-[#6e6d76] hover:text-[#facc15]'
                        }`}
                      >
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 16 16"
                          fill={m.isFav ? '#FACC15' : 'none'}
                          stroke={m.isFav ? '#FACC15' : 'currentColor'}
                          strokeWidth="1.35"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M8 1.6L9.95 5.55L14.3 6.18L11.15 9.25L11.89 13.58L8 11.53L4.11 13.58L4.85 9.25L1.7 6.18L6.05 5.55L8 1.6Z" />
                        </svg>
                      </button>
                    </div>
                    {isSelected && <CheckmarkIcon />}
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Effort Submenu (positioned to the left so it fits inside ZNinja's 600px window) */}
          {isEffortMenuVisible && (
            <div
              onClick={(e) => e.stopPropagation()}
              onMouseEnter={() => {
                clearHideEffortTimeout();
                isHoveringEffortMenuRef.current = true;
              }}
              onMouseLeave={() => {
                isHoveringEffortMenuRef.current = false;
                scheduleHideEffortSubmenu();
              }}
              style={{
                bottom: `${effortBottomOffsetPx}px`,
                background: 'linear-gradient(160deg, #1f1f25 0%, #141418 100%)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                boxShadow: '0 22px 48px -10px rgba(0, 0, 0, 0.75), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
              }}
              className="absolute right-full mr-2 w-[144px] rounded-[18px] p-2 z-[1002] backdrop-blur-[18px] before:content-[''] before:absolute before:-top-2 before:-bottom-2 before:-right-4 before:w-4"
            >
              <div className="px-2.5 py-1 text-[13.5px] font-medium text-[#d4d4d8]">
                Effort
              </div>
              <div className="flex flex-col gap-0.5">
                {hoveredModel.supportedEfforts.map((level) => {
                  const isCurrentEffort = hoveredModel.effort === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={(e) => handleSelectEffort(e, level)}
                      className="w-full h-[34px] px-2.5 rounded-[11px] flex items-center justify-between text-[13.5px] font-medium text-[#f4f4f6] hover:bg-white/[0.065] transition-colors"
                    >
                      <span>{level}</span>
                      {isCurrentEffort && <CheckmarkIcon />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
