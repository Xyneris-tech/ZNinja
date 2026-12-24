import React from 'react';

function UpdateBanner({ updateStatus, downloadProgress, onDownload, onDismiss }) {
  if (updateStatus === 'idle') return null;

  return (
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
            <div
              className={`h-full bg-white/75 ${updateStatus === 'checking' ? 'animate-loading w-1/4' : 'transition-all duration-300'}`}
              style={updateStatus === 'downloading' ? { width: `${downloadProgress}%` } : {}}
            />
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
          {updateStatus === 'checking' && 'Checking updates...'}
          {updateStatus === 'available' && 'Update available'}
          {updateStatus === 'downloading' && `Downloading ${downloadProgress}%`}
          {updateStatus === 'ready' && 'Restart to update'}
          {updateStatus === 'up-to-date' && 'Up to date'}
          {updateStatus === 'error' && 'Update failed'}
        </span>

        {/* Contextual Action & Dismiss */}
        <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
          {updateStatus === 'available' && (
            <button
              type="button"
              onClick={onDownload}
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
            onClick={onDismiss}
            className="text-white/40 hover:text-white transition-colors p-0.5"
            aria-label="Dismiss update notification"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

export default UpdateBanner;
