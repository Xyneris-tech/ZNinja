import { useState, useRef, useCallback } from 'react';

export function useBuddyMode() {
  const [isBuddyMode, setIsBuddyMode] = useState(false);
  const [buddyPhase, setBuddyPhase] = useState('idle'); // 'idle' | 'to-buddy' | 'to-ui' | 'enter-ui'
  const [hasUnreadDone, setHasUnreadDone] = useState(false);
  const isBuddyModeRef = useRef(false);
  const buddyTransitionRef = useRef(false);
  isBuddyModeRef.current = isBuddyMode;

  const toggleBuddyMode = useCallback(async (nextState) => {
    const target = typeof nextState === 'boolean' ? nextState : !isBuddyModeRef.current;
    if (buddyTransitionRef.current || target === isBuddyModeRef.current) return;

    buddyTransitionRef.current = true;
    const exitDelay = target ? 220 : 140;
    setBuddyPhase(target ? 'to-buddy' : 'to-ui');

    if (!target) {
      setHasUnreadDone(false);
    }

    await new Promise((resolve) => setTimeout(resolve, exitDelay));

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

  return {
    isBuddyMode,
    buddyPhase,
    hasUnreadDone,
    setHasUnreadDone,
    isBuddyModeRef,
    toggleBuddyMode,
  };
}
