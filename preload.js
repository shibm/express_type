const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stickyAPI', {
  // Note CRUD
  getAllNotes: () => ipcRenderer.invoke('notes:getAll'),
  getNote: (id) => ipcRenderer.invoke('notes:get', id),
  createNote: (options) => ipcRenderer.invoke('notes:create', options),
  updateNote: (id, patch) => ipcRenderer.invoke('notes:update', id, patch),
  deleteNote: (id) => ipcRenderer.invoke('notes:delete', id),

  // Window controls
  openNoteWindow: (id) => ipcRenderer.invoke('window:openNote', id),
  closeNoteWindow: (id) => ipcRenderer.invoke('window:closeNote', id),
  togglePin: (id) => ipcRenderer.invoke('window:togglePin', id),
  togglePrivacy: (id) => ipcRenderer.invoke('window:togglePrivacy', id),
  openManager: () => ipcRenderer.invoke('window:openManager'),
  getStoragePath: () => ipcRenderer.invoke('app:storagePath'),
  startDictation: () => ipcRenderer.invoke('dictation:start'),
  ensureMicAccess: () => ipcRenderer.invoke('gemini:ensureMic'),
  askGeminiVoice: (payload) => ipcRenderer.invoke('gemini:askVoice', payload),
  platform: process.platform,

  // Reactive sync events
  onGeminiChunk: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('gemini:chunk', listener);
    return () => ipcRenderer.removeListener('gemini:chunk', listener);
  },
  onNotesChanged: (callback) => {
    const listener = (_event, notes) => callback(notes);
    ipcRenderer.on('notes:changed', listener);
    return () => ipcRenderer.removeListener('notes:changed', listener);
  },
  onNoteUpdated: (callback) => {
    const listener = (_event, note) => callback(note);
    ipcRenderer.on('note:updated', listener);
    return () => ipcRenderer.removeListener('note:updated', listener);
  },
});
