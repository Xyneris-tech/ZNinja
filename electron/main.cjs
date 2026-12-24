const { app, BrowserWindow, ipcMain, desktopCapturer, globalShortcut, clipboard, dialog, session, screen } = require('electron');
const { autoUpdater } = require('electron-updater');

const fs = require('fs');
const path = require('path');
// const { exec } = require('child_process');

// --- Load Modules ---
const config = require('./config.cjs');
const native = require('./platform/index.cjs');
const aiRouter = require('./aiRouter.cjs');

// --- Environment Setup ---
require('dotenv').config({ path: path.join(__dirname, '../.env') });
if (!process.env.VITE_GEMINI) {
    require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}

// Determine initial window height based on API key status
const initialKeys = config.getApiKeys();
const initialHeight = (initialKeys && initialKeys.length > 0) ? 400 : 500;

function showStealthWindow(win) {
    if (!win || win.isDestroyed()) return;
    win.show();
    win.setSkipTaskbar(true);
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setAlwaysOnTop(true, 'screen-saver');
    if (win.isFocusable()) win.focus();
}

function createWindow() {
    const helperWin = new BrowserWindow({
        width: 0,
        height: 0,
        show: false,
        frame: false,
        skipTaskbar: true,
        focusable: false,
        title: 'Service Host: Runtime',
        icon: path.join(__dirname, '../resources/icon.png'),
        webPreferences: { nodeIntegration: false, contextIsolation: true }
    });

    const win = new BrowserWindow({
        width: 600,
        height: initialHeight,
        frame: false, // Frameless for custom UI
        transparent: true, // Transparent background
        title: 'Service Host: Runtime',
        alwaysOnTop: true, // Keep it visible to user
        resizable: false, // Prevent resize cursor 100% of the time
        type: 'utility', // Hides from Apps list in Task Manager
        show: true, // Start completely hidden
        parent: helperWin,
        hasShadow: false,
        icon: path.join(__dirname, '../resources/icon.png'),
        skipTaskbar: true, // Start hidden from taskbar (Background process)
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    // Elevate to screen-saver level to stay above full-screen proctoring browsers
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    win.on('closed', () => {
        native.stopGhostTyping();
        if (!helperWin.isDestroyed()) helperWin.close();
    });

    // Load Vite dev server or build
    const isDev = !app.isPackaged || process.argv.includes('--dev');
    if (isDev) {
        win.loadURL('http://localhost:5173');
    } else {
        const indexPath = path.join(__dirname, '../dist-app/index.html');
        console.log('Loading file from:', indexPath);
        win.loadFile(indexPath);
    }

    // --- Window Helpers ---
    let savedWindowBounds = null;
    let isBuddyMode = false;
    let buddyCursorTimer = null;
    let lastEyeX = 0;
    let lastEyeY = 0;
    const BUDDY_SIZE = 96;

    function stopBuddyCursorTracking() {
        if (buddyCursorTimer) {
            clearInterval(buddyCursorTimer);
            buddyCursorTimer = null;
        }
        lastEyeX = 0;
        lastEyeY = 0;
    }

    function startBuddyCursorTracking() {
        stopBuddyCursorTracking();
        buddyCursorTimer = setInterval(() => {
            if (win.isDestroyed() || !isBuddyMode || !win.isVisible()) return;
            const cursor = screen.getCursorScreenPoint();
            const bounds = win.getBounds();
            const cx = bounds.x + bounds.width / 2;
            const cy = bounds.y + bounds.height / 2;
            const dx = cursor.x - cx;
            const dy = cursor.y - cy;
            const maxRadius = 260;
            const nx = Math.max(-1, Math.min(1, dx / maxRadius));
            const ny = Math.max(-1, Math.min(1, dy / maxRadius));
            if (Math.abs(nx - lastEyeX) > 0.03 || Math.abs(ny - lastEyeY) > 0.03) {
                lastEyeX = nx;
                lastEyeY = ny;
                win.webContents.send('buddy-eye-offset', { x: nx, y: ny });
            }
        }, 65);
    }

    win.on('closed', () => {
        stopBuddyCursorTracking();
    });

    function clampBoundsToDisplay(bounds) {
        const display = screen.getDisplayMatching(bounds);
        const area = display.workArea;
        const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - bounds.width);
        const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - bounds.height);
        return { ...bounds, x: Math.round(x), y: Math.round(y) };
    }

    function applyWindowBounds(bounds) {
        if (win.isDestroyed()) return;
        const next = {
            x: Math.round(bounds.x),
            y: Math.round(bounds.y),
            width: Math.max(Math.floor(bounds.width), 48),
            height: Math.max(Math.floor(bounds.height), 48)
        };
        win.setResizable(true);
        win.setBounds(next);
        win.setResizable(false);
    }

    function resizeWindowFixed(width, height) {
        if (isBuddyMode) {
            stopBuddyCursorTracking();
            isBuddyMode = false;
            savedWindowBounds = null;
        }
        const w = Math.max(Math.floor(width), 200);
        const h = Math.max(Math.floor(height), 150);
        win.setResizable(true);
        win.setSize(w, h);
        win.setResizable(false);
    }

    function setBuddyMode(enabled) {
        if (win.isDestroyed()) return { success: false, isBuddyMode };
        if (enabled && !isBuddyMode) {
            savedWindowBounds = win.getBounds();
            const target = clampBoundsToDisplay({
                x: savedWindowBounds.x + savedWindowBounds.width - BUDDY_SIZE,
                y: savedWindowBounds.y,
                width: BUDDY_SIZE,
                height: BUDDY_SIZE
            });
            isBuddyMode = true;
            applyWindowBounds(target);
            win.setAlwaysOnTop(true, 'screen-saver');
            win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
            startBuddyCursorTracking();
        } else if (!enabled && isBuddyMode) {
            stopBuddyCursorTracking();
            const currentBounds = win.getBounds();
            const restoreWidth = savedWindowBounds?.width || 600;
            const restoreHeight = savedWindowBounds?.height || 400;
            const anchorX = savedWindowBounds ? savedWindowBounds.x : currentBounds.x - restoreWidth + BUDDY_SIZE;
            const anchorY = savedWindowBounds ? savedWindowBounds.y : currentBounds.y;
            const target = clampBoundsToDisplay({
                x: anchorX,
                y: anchorY,
                width: restoreWidth,
                height: restoreHeight
            });
            isBuddyMode = false;
            savedWindowBounds = null;
            applyWindowBounds(target);
            win.setAlwaysOnTop(true, 'screen-saver');
            win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
            if (win.isFocusable()) win.focus();
        }
        return { success: true, isBuddyMode };
    }

    // --- IPC Handlers ---

    async function handleSaveConfig(saveFn, data) {
        if (!saveFn(data)) return { success: false };
        const modelResult = await aiRouter.listModels();
        if (modelResult.success) {
            config.saveAvailableModels(modelResult.models, modelResult.apiErrorType);
        }
        resizeWindowFixed(600, 400);
        return { success: true, validation: modelResult };
    }

    // Config & Sessions
    ipcMain.handle('get-provider-config', () => config.getProviderConfig());
    ipcMain.handle('save-provider-config', (_, data) => handleSaveConfig(config.saveProviderConfig, data));
    ipcMain.handle('save-api-key', (_, data) => handleSaveConfig(config.saveApiKey, data));
    ipcMain.handle('switch-provider', async (_, nextProvider) => {
        const cfg = config.getProviderConfig();
        const keys = cfg.providerKeys[nextProvider] || [];
        if (keys.length === 0) {
            return { success: false, error: `No API key saved for ${nextProvider}.` };
        }
        config.saveProviderConfig({
            provider: nextProvider,
            fallbackProvider: cfg.fallbackProvider,
            keys,
            encrypted: cfg.isEncrypted
        });
        const modelResult = await aiRouter.listModels();
        if (modelResult.success) {
            config.saveAvailableModels(modelResult.models, modelResult.apiErrorType);
        }
        return {
            success: true,
            provider: nextProvider,
            models: modelResult.models || [],
            apiErrorType: modelResult.apiErrorType || null
        };
    });
    ipcMain.handle('get-api-key', () => config.getApiKey());
    ipcMain.handle('get-api-keys', () => config.getApiKeys());
    ipcMain.handle('clear-api-key', () => {
        const success = config.clearApiKey();
        if (success) {
            resizeWindowFixed(600, 500);
        }
        return success;
    });
    ipcMain.handle('get-role', () => config.getSystemInstruction());

    ipcMain.handle('get-sessions', async () => config.getSessions());
    ipcMain.handle('save-session', async (_, session) => config.upsertSession(session));
    ipcMain.handle('delete-session', async (_, sessionId) => config.deleteSession(sessionId));
    ipcMain.handle('clear-all-sessions', async () => config.saveSessions([]));

    // AI Router (Gemini + Groq + OpenRouter)
    ipcMain.handle('list-models', async () => {
        const { provider } = config.getProviderConfig();
        const stored = config.getAvailableModels();
        const hasGeminiCache = stored?.models?.some(m => m.includes('gemini-'));
        const cacheMatchesProvider =
            (provider === 'gemini' && hasGeminiCache) ||
            (provider !== 'gemini' && !hasGeminiCache);

        if (stored && stored.models && stored.models.length > 0 && cacheMatchesProvider) {
            return { success: true, models: stored.models, apiErrorType: stored.apiErrorType };
        }
        const fresh = await aiRouter.listModels();
        if (fresh.success) {
            config.saveAvailableModels(fresh.models, fresh.apiErrorType);
        }
        return fresh;
    });
    ipcMain.handle('ask-gemini', async (_, payload) => aiRouter.askAI(payload));
    ipcMain.on('stream-gemini', async (event, payload) => {
        aiRouter.streamAI(payload, {
            onChunk: (data, replace = false) => {
                if (typeof data === 'string') {
                    win.webContents.send('gemini-chunk', { text: data, replace });
                } else {
                    win.webContents.send('gemini-chunk', data);
                }
            },
            onDone: (usedModel, finalText = null) => win.webContents.send('gemini-done', { usedModel, finalText }),
            onError: (error) => win.webContents.send('gemini-error', { error })
        });
    });
    ipcMain.on('stop-gemini', () => {
        aiRouter.abortActiveStream();
    });

    ipcMain.handle('capture-screen', async () => {
        try {
            // Hide the window first to prevent it from being caught in the screen capture
            const wasVisible = win.isVisible();
            if (wasVisible) {
                win.hide();
                // Allow a brief moment for the window manager / OS to finish hiding the window
                await new Promise(resolve => setTimeout(resolve, 150));
            }

            const sources = await desktopCapturer.getSources({
                types: ['screen'],
                thumbnailSize: { width: 1280, height: 720 }
            });

            // Restore the window's exact visibility and focus state after capturing
            if (wasVisible) showStealthWindow(win);

            const primarySource = sources[0];
            if (primarySource) {
                return { success: true, image: primarySource.thumbnail.toDataURL() };
            }
            return { success: false, error: "No screen source found" };
        } catch (e) {
            console.error('Screen capture error:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('save-file', async (event, { buffer, defaultName }) => {
        try {
            const { filePath } = await dialog.showSaveDialog(win, {
                defaultPath: defaultName || 'recording.webm',
                filters: [{ name: 'Audio Files', extensions: ['webm', 'wav', 'mp3'] }]
            });

            if (filePath) {
                // Buffer is received as Uint8Array from renderer
                fs.writeFileSync(filePath, Buffer.from(buffer));
                return { success: true, filePath };
            }
            return { success: false, error: 'Cancelled' };
        } catch (e) {
            console.error('Save file error:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('get-audio-sources', async () => {
        try {
            const sources = await desktopCapturer.getSources({
                types: ['screen'],
                thumbnailSize: { width: 150, height: 150 } // Tiny thumbnails for selection UI
            });
            return {
                success: true,
                sources: sources.map(s => ({
                    id: s.id,
                    name: s.name,
                    thumbnail: s.thumbnail.toDataURL()
                }))
            };
        } catch (e) {
            console.error('Audio source error:', e);
            return { success: false, error: e.message };
        }
    });

    ipcMain.handle('toggle-stealth', (event, shouldEnable) => {
        return native.toggleStealthMode(win, shouldEnable);
    });

    ipcMain.handle('check-permissions', () => {
        return native.checkPermissions();
    });

    ipcMain.handle('request-mic-permission', () => {
        return native.requestMicPermission();
    });

    ipcMain.on('minimize-app', () => win.hide());
    ipcMain.on('close-app', () => app.quit());

    ipcMain.handle('set-buddy-mode', (_, enabled) => {
        return setBuddyMode(Boolean(enabled));
    });

    ipcMain.on('move-window-by', (_, { dx, dy }) => {
        if (win.isDestroyed()) return;
        const [x, y] = win.getPosition();
        const [width, height] = win.getSize();
        const nextBounds = clampBoundsToDisplay({
            x: x + Math.round(dx || 0),
            y: y + Math.round(dy || 0),
            width,
            height
        });
        win.setPosition(nextBounds.x, nextBounds.y);
    });

    ipcMain.on('resize-window', (_, { width, height }) => {
        resizeWindowFixed(width, height);
    });

    ipcMain.handle('get-window-size', () => {
        const [width, height] = win.getSize();
        return { width, height };
    });

    ipcMain.handle('set-focusable', (event, focusable) => {
        win.setFocusable(focusable);
        win.setAlwaysOnTop(true, 'screen-saver');
        return true;
    });

    ipcMain.handle('show-confirm', async (event, message) => {
        const result = await dialog.showMessageBox(win, {
            type: 'question',
            buttons: ['Cancel', 'OK'],
            defaultId: 1,
            title: 'Confirm',
            message: message
        });
        return result.response === 1;
    });

    ipcMain.handle('focus-window', () => {
        if (win.isFocusable()) win.focus();
        return true;
    });

    // Auto-Updater Handlers
    autoUpdater.autoDownload = false; // Disable auto download for manual control

    autoUpdater.on('checking-for-update', () => {
        win.webContents.send('update-message', 'Checking for update...');
    });
    autoUpdater.on('update-available', (info) => {
        win.webContents.send('update-available', info);
    });
    autoUpdater.on('update-not-available', (info) => {
        win.webContents.send('update-message', 'ZNinja is up to date.');
        win.webContents.send('update-not-available');
    });
    autoUpdater.on('error', (err) => {
        const errorMsg = err.message.toLowerCase();

        // Treat these specific "errors" as "Up to date" or "Offline" for a smoother UX
        const isNotAnError =
            !app.isPackaged ||
            errorMsg.includes('404') ||
            errorMsg.includes('not found') ||
            errorMsg.includes('no published versions') ||
            errorMsg.includes('dev-app-update.yml') ||
            errorMsg.includes('net::err_internet_disconnected') ||
            errorMsg.includes('net::err_name_not_resolved') ||
            errorMsg.includes('net::err_connection_timed_out');

        if (isNotAnError) {
            console.log('Suppressed update error (treating as up-to-date):', err.message);
            // If it's a network error specifically, we might want to say "Check connection" 
            // but the user asked to show "Up to date" instead of technical errors.
            win.webContents.send('update-not-available');
            return;
        }

        win.webContents.send('update-error', err.message);
    });
    autoUpdater.on('download-progress', (progressObj) => {
        win.webContents.send('update-download-progress', progressObj);
    });
    autoUpdater.on('update-downloaded', (info) => {
        win.webContents.send('update-ready', info);
    });

    ipcMain.handle('check-for-update', async () => {
        if (!app.isPackaged) {
            // electron-updater silently skips when unpackaged without emitting an event
            win.webContents.send('update-not-available');
            return { skipped: true };
        }
        try {
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('net::err_connection_timed_out')), 8000)
            );
            const result = await Promise.race([autoUpdater.checkForUpdates(), timeoutPromise]);
            if (!result) {
                win.webContents.send('update-not-available');
            }
            return result;
        } catch (err) {
            const msg = (err?.message || '').toLowerCase();
            if (msg.includes('timed_out') || msg.includes('404') || msg.includes('not found')) {
                win.webContents.send('update-not-available');
                return null;
            }
            win.webContents.send('update-error', err?.message || 'Update check failed');
            return null;
        }
    });

    ipcMain.handle('download-update', () => {
        return autoUpdater.downloadUpdate();
    });

    ipcMain.handle('install-update', () => {
        autoUpdater.quitAndInstall();
    });

    ipcMain.handle('run-code', async (_, { code, language, input }) => {
        console.log(`\n==================================================`);
        console.log(`[ZNinja Runner] IPC 'run-code' invocation received`);
        console.log(`[ZNinja Runner] Language: ${language}`);
        console.log(`[ZNinja Runner] Input size: ${input ? input.length : 0} chars`);
const { exec } = require('child_process');
        
        const runId = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const runDir = path.join(app.getPath('temp'), 'zninja_runs', `run_${runId}`);
        
        if (!fs.existsSync(runDir)) {
            console.log(`[ZNinja Runner] Creating run subdirectory: ${runDir}`);
            fs.mkdirSync(runDir, { recursive: true });
        } else {
            console.log(`[ZNinja Runner] Using run subdirectory: ${runDir}`);
        }

        const inputPath = path.join(runDir, 'input.txt');
        fs.writeFileSync(inputPath, input || '');
        console.log(`[ZNinja Runner] Input file created: ${inputPath}`);

        let fileExt = '';
        let compileCmd = '';
        let runCmd = '';
        let fileName = 'solution';

        const lang = language.toLowerCase();
        const platformCmd = native.getCodeRunCommand(lang, fileName);

        if (platformCmd) {
            fileExt = platformCmd.fileExt;
            compileCmd = platformCmd.compileCmd;
            runCmd = platformCmd.runCmd;
        } else if (lang === 'java') {
            let className = 'Main';
            const publicClassMatch = code.match(/\bpublic\s+class\s+(\w+)/);
            if (publicClassMatch) {
                className = publicClassMatch[1];
            } else {
                const classRegex = /\bclass\s+(\w+)/g;
                const classes = [];
                let match;
                while ((match = classRegex.exec(code)) !== null) {
                    classes.push(match[1]);
                }
                if (classes.length > 0) {
                    if (classes.includes('Main')) {
                        className = 'Main';
                    } else if (classes.includes('Solution')) {
                        className = 'Solution';
                    } else {
                        className = classes[0];
                    }
                }
            }
            fileExt = 'java';
            fileName = className;
            compileCmd = `javac ${fileName}.java`;
            runCmd = `java ${fileName} < input.txt`;
        } else if (lang === 'javascript' || lang === 'js' || lang === 'nodejs') {
            fileExt = 'js';
            runCmd = `node ${fileName}.js < input.txt`;
        } else {
            console.log(`[ZNinja Runner] Unsupported language requested: ${language}`);
            try {
                if (fs.existsSync(runDir)) {
                    fs.rmSync(runDir, { recursive: true, force: true });
                }
            } catch (err) {}
            return {
                success: false,
                stdout: '',
                stderr: `Unsupported language: ${language}`,
                timeMs: 0,
                errorType: 'unsupported'
            };
        }

        const sourcePath = path.join(runDir, `${fileName}.${fileExt}`);
        fs.writeFileSync(sourcePath, code);
        console.log(`[ZNinja Runner] Written source code to: ${sourcePath}`);

        const fullCommand = compileCmd ? `${compileCmd} && ${runCmd}` : runCmd;
        console.log(`[ZNinja Runner] Executing command line: ${fullCommand}`);
        
        return new Promise((resolve) => {
            const startTime = Date.now();
            exec(fullCommand, { 
                cwd: runDir, 
                timeout: 5000, 
                maxBuffer: 1024 * 1024 
            }, (error, stdout, stderr) => {
                const timeMs = Date.now() - startTime;
                console.log(`[ZNinja Runner] Process execution finished in ${timeMs}ms`);
                
                // Cleanup temp run subdirectory
                try {
                    if (fs.existsSync(runDir)) {
                        fs.rmSync(runDir, { recursive: true, force: true });
                        console.log(`[ZNinja Runner] Cleaned run directory recursively: ${runDir}`);
                    }
                } catch (cleanupErr) {
                    console.error("[ZNinja Runner] Cleanup error:", cleanupErr);
                }

                console.log(`[ZNinja Runner] stdout length: ${stdout ? stdout.length : 0} chars`);
                console.log(`[ZNinja Runner] stderr length: ${stderr ? stderr.length : 0} chars`);

                if (stdout) console.log(`[ZNinja Runner] --- Raw stdout ---\n${stdout}\n-----------------------`);
                if (stderr) console.error(`[ZNinja Runner] --- Raw stderr ---\n${stderr}\n-----------------------`);

                if (error) {
                    const isTimeout = error.killed || error.signal === 'SIGTERM';
                    console.error(`[ZNinja Runner] Execution failed. Error: ${error.message}`);
                    resolve({
                        success: false,
                        stdout: stdout || '',
                        stderr: isTimeout ? 'Execution Timed Out (Limit: 5 seconds)' : (stderr || error.message),
                        timeMs,
                        errorType: isTimeout ? 'timeout' : 'runtime'
                    });
                } else {
                    console.log(`[ZNinja Runner] Execution completed with success.`);
                    resolve({
                        success: true,
                        stdout: stdout || '',
                        stderr: stderr || '',
                        timeMs
                    });
                }
                console.log(`==================================================\n`);
            });
        });
    });

    // Ghost Typing
    ipcMain.handle('set-ghost-typing', (event, active) => {
        if (active) {
            return native.startGhostTyping((payload) => {
                if (!win.isDestroyed()) {
                    win.webContents.send('ghost-key', payload);
                }
            });
        }
        return native.stopGhostTyping();
    });

    return win;
}

app.setName('Service Host: Runtime');

app.whenReady().then(() => {
    if (process.platform === 'darwin') {
        app.dock.hide();

        session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
            try {
                const sources = await desktopCapturer.getSources({ types: ['screen'] });
                callback({ video: sources[0], audio: 'loopback' });
            } catch (err) {
                console.error('Display media request handler error:', err);
                callback({});
            }
        });
    }
    
    // Shortcuts
    app.on('will-quit', () => globalShortcut.unregisterAll());

    const win = createWindow();

    // Clipboard Loop
    let lastClipboardText = '';
    setInterval(() => {
        const currentText = clipboard.readText();
        if (currentText && currentText !== lastClipboardText) {
            lastClipboardText = currentText;
            win.webContents.send('clipboard-update', currentText);
        }
    }, 1000);

    // Global Shortcuts
    globalShortcut.register('CommandOrControl+]', () => {
        if (win.isVisible()) {
            win.hide();
        } else {
            showStealthWindow(win);
        }
    });

    globalShortcut.register('CommandOrControl+L', () => {
        const nextFocusable = !win.isFocusable();
        win.setFocusable(nextFocusable);
        win.setAlwaysOnTop(true, 'screen-saver');
        win.webContents.send('focus-changed', !nextFocusable);
    });

    globalShortcut.register('CommandOrControl+I', () => {
        win.webContents.send('instant-ai');
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});


