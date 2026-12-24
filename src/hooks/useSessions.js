import { useState, useEffect, useRef, useCallback } from 'react';
import { cleanResearchSteps } from '../utils/chatUtils';

export function useSessions({ messages, setMessages, setShowHistory, onResetCanvas }) {
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const saveTimeoutRef = useRef(null);

  const loadSessions = useCallback(async () => {
    if (window.electron?.getSessions) {
      const savedSessions = await window.electron.getSessions();
      setSessions(savedSessions);
    }
  }, []);

  const createNewSession = useCallback(() => {
    setCurrentSessionId(Date.now().toString());
    setMessages([{ role: 'system', text: 'ZNinja is Ready.' }]);
    setShowHistory(false);
    onResetCanvas?.();
  }, [setMessages, setShowHistory, onResetCanvas]);

  const openSession = useCallback(
    (session) => {
      setCurrentSessionId(session.id);
      const cleanedMessages = session.messages
        ? session.messages.map((m) => ({
            ...m,
            text: cleanResearchSteps(m.text),
          }))
        : [];
      setMessages(cleanedMessages);
      setShowHistory(false);
      onResetCanvas?.();
    },
    [setMessages, setShowHistory, onResetCanvas]
  );

  const deleteSession = useCallback(
    async (e, sessionId) => {
      e.stopPropagation();
      if (window.electron?.deleteSession) {
        await window.electron.deleteSession(sessionId);
        await loadSessions();
        if (currentSessionId === sessionId) {
          createNewSession();
        }
      }
    },
    [currentSessionId, loadSessions, createNewSession]
  );

  useEffect(() => {
    if (!currentSessionId && messages.length > 1) {
      setCurrentSessionId(Date.now().toString());
    }

    if (currentSessionId && window.electron?.saveSession && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg && (lastMsg.isTemp || lastMsg.isStreaming)) return;

      const firstUserMsg = messages.find((m) => m.role === 'user');
      const title = firstUserMsg ? firstUserMsg.text.slice(0, 30) : 'New Chat';

      const sessionData = {
        id: currentSessionId,
        title: title || 'New Chat',
        timestamp: Date.now(),
        messages,
      };

      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        window.electron.saveSession(sessionData).then(() => {
          loadSessions();
        });
      }, 600);
    }
  }, [messages, currentSessionId, loadSessions]);

  return {
    sessions,
    currentSessionId,
    setCurrentSessionId,
    loadSessions,
    createNewSession,
    openSession,
    deleteSession,
  };
}
