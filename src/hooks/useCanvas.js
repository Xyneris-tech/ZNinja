import { useState, useEffect, useCallback } from 'react';

export function useCanvas() {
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

  const resetCanvas = useCallback(() => {
    setActiveArtifact(null);
    setCanvasOpen(false);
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

  return {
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
  };
}
