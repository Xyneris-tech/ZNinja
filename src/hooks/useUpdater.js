import { useState, useEffect, useCallback } from 'react';

export function useUpdater() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('idle'); // idle, checking, available, downloading, ready, up-to-date, error
  const [downloadProgress, setDownloadProgress] = useState(0);

  useEffect(() => {
    const unsubs = [];

    if (window.electron) {
      if (window.electron.onUpdateAvailable) {
        unsubs.push(
          window.electron.onUpdateAvailable((info) => {
            setUpdateInfo(info);
            setUpdateStatus('available');
          })
        );
      }
      if (window.electron.onUpdateProgress) {
        unsubs.push(
          window.electron.onUpdateProgress((progress) => {
            setUpdateStatus('downloading');
            setDownloadProgress(Math.round(progress.percent));
          })
        );
      }
      if (window.electron.onUpdateReady) {
        unsubs.push(
          window.electron.onUpdateReady((info) => {
            setUpdateInfo(info);
            setUpdateStatus('ready');
          })
        );
      }
      if (window.electron.onUpdateMessage) {
        unsubs.push(
          window.electron.onUpdateMessage((msg) => {
            console.log('Update Message:', msg);
          })
        );
      }
      if (window.electron.onUpdateNotAvailable) {
        unsubs.push(
          window.electron.onUpdateNotAvailable(() => {
            setUpdateStatus('up-to-date');
            setTimeout(() => {
              setUpdateStatus('idle');
            }, 3000);
          })
        );
      }
      if (window.electron.onUpdateError) {
        unsubs.push(
          window.electron.onUpdateError((err) => {
            console.error('Update error:', err);
            setUpdateStatus('error');
            setTimeout(() => {
              setUpdateStatus('idle');
            }, 5000);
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

  const checkForUpdates = useCallback(async () => {
    if (window.electron?.checkForUpdate) {
      setUpdateStatus('checking');
      try {
        await window.electron.checkForUpdate();
      } catch (err) {
        console.error('Update check failed:', err);
        setUpdateStatus('error');
        setTimeout(() => setUpdateStatus('idle'), 4000);
      }
    }
  }, []);

  const downloadUpdate = useCallback(async () => {
    if (window.electron?.downloadUpdate) {
      setUpdateStatus('downloading');
      await window.electron.downloadUpdate();
    }
  }, []);

  return {
    updateInfo,
    updateStatus,
    setUpdateStatus,
    downloadProgress,
    checkForUpdates,
    downloadUpdate,
  };
}
