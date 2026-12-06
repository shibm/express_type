const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, screen, session, shell, systemPreferences } = require('electron');
const { NotesStore } = require('./storage');
const { KnowledgeIndex } = require('./knowledge');
const { LocalTranscriber } = require('./transcriber');

const KNOWLEDGE_PATH = path.join(__dirname, 'knowledge.md');
const knowledgeIndex = new KnowledgeIndex(KNOWLEDGE_PATH);
const transcriber = new LocalTranscriber(path.join(__dirname, 'models'));

let store;
const noteWindows = new Map();
const restoreBounds = new Map();
let managerWindow = null;
let isQuitting = false;

function broadcastNotesChanged() {
  const allNotes = store.getAll();
  if (managerWindow && !managerWindow.isDestroyed()) {
    managerWindow.webContents.send('notes:changed', allNotes);
  }
}

function calculateNextNotePosition() {
  const display = screen.getPrimaryDisplay().workArea;
  const openCount = noteWindows.size;
  const offset = (openCount % 8) * 28;
  return {
    x: Math.round(display.x + display.width - 380 - offset),
    y: Math.round(display.y + 60 + offset),
  };
}

function applyAlwaysOnTop(win, pinned) {
  if (!win || win.isDestroyed()) return;
  if (pinned) {
    win.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
  } else {
    win.setAlwaysOnTop(false);
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(false);
    }
  }
}

function createNoteWindow(note) {
  if (noteWindows.has(note.id)) {
    const existing = noteWindows.get(note.id);
    if (!existing.isDestroyed()) {
      existing.show();
      existing.focus();
      return existing;
    }
    noteWindows.delete(note.id);
  }

  const fallbackPos = calculateNextNotePosition();
  const bounds = note.bounds || {};
  const width = Math.max(240, bounds.width || 320);
  const height = Math.max(220, bounds.height || 340);
  const x = typeof bounds.x === 'number' ? bounds.x : fallbackPos.x;
  const y = typeof bounds.y === 'number' ? bounds.y : fallbackPos.y;

  const isPinned = note.pinned !== false;
  const isPrivate = note.privateMode !== false;

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 240,
    minHeight: 200,
    frame: false,
    resizable: true,
    alwaysOnTop: isPinned,
    show: false,
    backgroundColor: '#fff9c4',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  applyAlwaysOnTop(win, isPinned);
  win.setContentProtection(isPrivate);

  noteWindows.set(note.id, win);

  win.loadFile(path.join(__dirname, 'renderer', 'note.html'), {
    query: { id: note.id },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.on('found-in-page', (_event, result) => {
    if (!win.isDestroyed()) {
      win.webContents.send('find:result', {
        activeMatchOrdinal: result.activeMatchOrdinal || 0,
        matches: result.matches || 0,
      });
    }
  });

  // Persist window position & size on move/resize (debounced)
  let boundsTimer = null;
  const persistBounds = () => {
    if (win.isDestroyed()) return;
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const b = win.getBounds();
      store.update(note.id, { bounds: b, skipTimestamp: true });
    }, 250);
  };

  win.on('move', persistBounds);
  win.on('resize', persistBounds);

  win.on('closed', () => {
    clearTimeout(boundsTimer);
    noteWindows.delete(note.id);
    restoreBounds.delete(note.id);
    if (!isQuitting && store.getById(note.id)) {
      store.update(note.id, { isOpen: false, skipTimestamp: true });
      broadcastNotesChanged();
    }
  });

  if (!note.isOpen) {
    store.update(note.id, { isOpen: true, skipTimestamp: true });
    broadcastNotesChanged();
  }

  return win;
}

function openManagerWindow() {
  if (managerWindow && !managerWindow.isDestroyed()) {
    managerWindow.show();
    managerWindow.focus();
    return managerWindow;
  }

  managerWindow = new BrowserWindow({
    width: 420,
    height: 580,
    minWidth: 340,
    minHeight: 400,
    title: 'Sticky Notes — All Notes',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#f7f6f3',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  managerWindow.setContentProtection(true);
  managerWindow.loadFile(path.join(__dirname, 'renderer', 'manager.html'));

  managerWindow.on('closed', () => {
    managerWindow = null;
  });

  return managerWindow;
}

function setupMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Sticky Note',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            const note = store.create();
            createNoteWindow(note);
            broadcastNotesChanged();
          },
        },
        {
          label: 'All Notes',
          accelerator: 'CmdOrCtrl+L',
          click: () => openManagerWindow(),
        },
        {
          label: 'Open Reference Doc (knowledge.md)',
          click: () => {
            if (!fs.existsSync(KNOWLEDGE_PATH)) {
              fs.writeFileSync(KNOWLEDGE_PATH, '# Reference Notes\n\n', 'utf-8');
            }
            shell.openPath(KNOWLEDGE_PATH);
          },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers() {
  ipcMain.handle('notes:getAll', () => store.getAll());

  ipcMain.handle('notes:get', (_event, id) => store.getById(id));

  ipcMain.handle('notes:create', (_event, options = {}) => {
    const note = store.create(options);
    createNoteWindow(note);
    broadcastNotesChanged();
    return note;
  });

  ipcMain.handle('notes:update', (_event, id, patch) => {
    const updated = store.update(id, patch);
    if (updated) {
      const win = noteWindows.get(id);
      if (win && !win.isDestroyed()) {
        if (typeof patch.pinned === 'boolean') {
          applyAlwaysOnTop(win, patch.pinned);
        }
        if (typeof patch.privateMode === 'boolean') {
          win.setContentProtection(patch.privateMode);
        }
        win.webContents.send('note:updated', updated);
      }
      broadcastNotesChanged();
    }
    return updated;
  });

  ipcMain.handle('notes:delete', (_event, id) => {
    const win = noteWindows.get(id);
    const removed = store.remove(id);
    if (win && !win.isDestroyed()) {
      win.close();
    }
    broadcastNotesChanged();
    return removed;
  });

  ipcMain.handle('window:openNote', (_event, id) => {
    const note = store.getById(id);
    if (!note) return false;
    createNoteWindow(note);
    return true;
  });

  ipcMain.handle('window:closeNote', (_event, id) => {
    const win = noteWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.close();
    }
    return true;
  });

  ipcMain.handle('window:minimizeNote', (_event, id) => {
    const win = noteWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.minimize();
    }
    return true;
  });

  ipcMain.handle('window:toggleMaximizeNote', (_event, id) => {
    const win = noteWindows.get(id);
    if (!win || win.isDestroyed()) return { maximized: false };

    const current = win.getBounds();
    const workArea = screen.getDisplayMatching(current).workArea;
    const isEffectivelyMaximized =
      restoreBounds.has(id) ||
      win.isMaximized() ||
      (Math.abs(current.width - workArea.width) <= 10 &&
        Math.abs(current.height - workArea.height) <= 10);

    if (isEffectivelyMaximized) {
      const prev = restoreBounds.get(id) || {
        x: Math.round(workArea.x + workArea.width - 420),
        y: Math.round(workArea.y + 80),
        width: 380,
        height: 440,
      };
      restoreBounds.delete(id);
      if (win.isMaximized()) {
        win.unmaximize();
      }
      win.setBounds(prev, true);
      return { maximized: false };
    }

    restoreBounds.set(id, current);
    win.setBounds(workArea, true);
    return { maximized: true };
  });

  ipcMain.handle('window:togglePin', (_event, id) => {
    const note = store.getById(id);
    if (!note) return null;
    const pinned = !note.pinned;
    const updated = store.update(id, { pinned, skipTimestamp: true });
    const win = noteWindows.get(id);
    if (win && !win.isDestroyed()) {
      applyAlwaysOnTop(win, pinned);
    }
    broadcastNotesChanged();
    return updated;
  });

  ipcMain.handle('window:togglePrivacy', (_event, id) => {
    const note = store.getById(id);
    if (!note) return null;
    const currentlyPrivate = note.privateMode !== false;
    const privateMode = !currentlyPrivate;
    const updated = store.update(id, { privateMode, skipTimestamp: true });
    const win = noteWindows.get(id);
    if (win && !win.isDestroyed()) {
      win.setContentProtection(privateMode);
    }
    broadcastNotesChanged();
    return updated;
  });

  ipcMain.handle('window:openManager', () => {
    openManagerWindow();
    return true;
  });

  ipcMain.handle('app:storagePath', () => store.getStoragePath());

  ipcMain.handle('dictation:start', async (event) => {
    if (process.platform === 'darwin') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      if (!granted) {
        return { ok: false, mode: 'macos', reason: 'microphone-denied' };
      }

      const win = BrowserWindow.fromWebContents(event.sender);
      if (win && !win.isDestroyed()) {
        win.focus();
      }

      Menu.sendActionToFirstResponder('startDictation:');
      return { ok: true, mode: 'macos' };
    }

    return { ok: true, mode: 'webspeech' };
  });

  ipcMain.handle('knowledge:search', (_event, query, topK = 4) => {
    return knowledgeIndex.search(query, topK);
  });

  ipcMain.handle('find:inPage', (event, text, options = {}) => {
    if (!text) {
      event.sender.stopFindInPage('clearSelection');
      return;
    }
    event.sender.findInPage(text, {
      forward: options.forward !== false,
      findNext: Boolean(options.findNext),
      matchCase: false,
    });
  });

  ipcMain.handle('find:stop', (event) => {
    event.sender.stopFindInPage('clearSelection');
  });

  ipcMain.handle('live:status', () => transcriber.getStatus());

  ipcMain.handle('live:ensureMic', async () => {
    if (process.platform === 'darwin') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      return { ok: granted };
    }
    return { ok: true };
  });

  ipcMain.handle('live:transcribeAndSearch', async (_event, wavBytes) => {
    try {
      const wavBuffer = Buffer.from(wavBytes);
      const transcript = await transcriber.transcribeWavBuffer(wavBuffer);
      if (!transcript || transcript.length < 2) {
        return { ok: true, transcript: '', hits: [] };
      }
      const hits = knowledgeIndex.search(transcript, 3);
      return { ok: true, transcript, hits };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Local transcription failed',
      };
    }
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
      return;
    }
    callback(false);
  });

  store = new NotesStore(app.getPath('userData'));
  setupMenu();
  registerIpcHandlers();
  knowledgeIndex.refreshIfNeeded();

  const openNotes = store.getAll().filter((n) => n.isOpen);
  if (openNotes.length > 0) {
    openNotes.forEach((note) => createNoteWindow(note));
  } else {
    openManagerWindow();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openManagerWindow();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
