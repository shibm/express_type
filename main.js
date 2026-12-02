const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { app, BrowserWindow, ipcMain, Menu, screen, session, systemPreferences } = require('electron');
const { NotesStore } = require('./storage');

let geminiClient = null;
async function getGeminiClient() {
  if (geminiClient) return geminiClient;
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in .env');
  }
  const { GoogleGenAI } = await import('@google/genai');
  geminiClient = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
  return geminiClient;
}

let store;
const noteWindows = new Map();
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

  ipcMain.handle('gemini:ensureMic', async () => {
    if (process.platform === 'darwin') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      return { ok: granted };
    }
    return { ok: true };
  });

  ipcMain.handle('gemini:askVoice', async (event, payload) => {
    const { requestId, base64Audio, mimeType, noteContext } = payload || {};
    try {
      const ai = await getGeminiClient();
      const normalizedMime = (mimeType || 'audio/webm').split(';')[0].trim();

      const promptText = noteContext && noteContext.trim()
        ? `Current sticky note text:\n${noteContext.trim()}\n\nListen to the user's spoken question/request and write a concise, direct answer to append to the sticky note:`
        : 'Listen to the user voice question or request and write a concise, direct answer for a sticky note:';

      const stream = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are a fast, concise assistant inside a desktop Sticky Note. Listen to the audio and write a clear, helpful, direct written answer in plain text (use short bullet points when helpful, no markdown code fences or filler).',
        input: [
          { type: 'text', text: promptText },
          { type: 'audio', data: base64Audio, mime_type: normalizedMime },
        ],
        stream: true,
      });

      for await (const chunk of stream) {
        let text = '';
        if (chunk.event_type === 'step.delta' && chunk.delta?.type === 'text') {
          text = chunk.delta.text || '';
        } else if (chunk.event_type === 'content.delta' && chunk.delta?.type === 'text') {
          text = chunk.delta.text || '';
        }

        if (text && !event.sender.isDestroyed()) {
          event.sender.send('gemini:chunk', { requestId, text });
        }
      }

      return { ok: true };
    } catch (err) {
      console.error('Gemini voice error:', err);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to get response from Gemini',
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
