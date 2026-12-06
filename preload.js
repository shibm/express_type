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
  minimizeNoteWindow: (id) => ipcRenderer.invoke('window:minimizeNote', id),
  toggleMaximizeNoteWindow: (id) => ipcRenderer.invoke('window:toggleMaximizeNote', id),
  togglePin: (id) => ipcRenderer.invoke('window:togglePin', id),
  togglePrivacy: (id) => ipcRenderer.invoke('window:togglePrivacy', id),
  openManager: () => ipcRenderer.invoke('window:openManager'),
  getStoragePath: () => ipcRenderer.invoke('app:storagePath'),
  startDictation: () => ipcRenderer.invoke('dictation:start'),
  searchKnowledge: (query, topK) => ipcRenderer.invoke('knowledge:search', query, topK),
  getLiveStatus: () => ipcRenderer.invoke('live:status'),
  ensureMicAccess: () => ipcRenderer.invoke('live:ensureMic'),
  transcribeAndSearch: (wavBytes) => ipcRenderer.invoke('live:transcribeAndSearch', wavBytes),
  findInPage: (text, options) => ipcRenderer.invoke('find:inPage', text, options),
  stopFindInPage: () => ipcRenderer.invoke('find:stop'),
  platform: process.platform,

  // Reactive sync events
  onFindResult: (callback) => {
    const listener = (_event, result) => callback(result);
    ipcRenderer.on('find:result', listener);
    return () => ipcRenderer.removeListener('find:result', listener);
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
