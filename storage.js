const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_COLORS = ['yellow', 'pink', 'blue', 'green', 'purple', 'dark'];

class NotesStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'notes.json');
    this.notes = [];
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.notes = [this.createDefaultWelcomeNote()];
        this.save();
        return;
      }

      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.notes = parsed;
      } else if (parsed && Array.isArray(parsed.notes)) {
        this.notes = parsed.notes;
      } else {
        this.notes = [];
      }
    } catch (err) {
      console.error('Failed to load notes.json, starting fresh:', err);
      this.notes = [];
    }
  }

  save() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.filePath}.tmp`;
      const payload = JSON.stringify({ version: 1, notes: this.notes }, null, 2);
      fs.writeFileSync(tempPath, payload, 'utf-8');
      fs.renameSync(tempPath, this.filePath);
    } catch (err) {
      console.error('Failed to save notes.json:', err);
    }
  }

  createDefaultWelcomeNote() {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      content:
        '<div><b>Welcome to Sticky Notes!</b></div><div><br></div><div>• Type anywhere — auto-saved to local JSON</div><div>• Click the color dot to switch themes</div><div>• Click the pin icon to keep Always on Top</div><div>• Press <b>Cmd+N</b> for a new note, <b>Cmd+L</b> for All Notes</div>',
      plainText:
        'Welcome to Sticky Notes! Type anywhere — auto-saved to local JSON. Click the color dot to switch themes. Click the pin icon to keep Always on Top. Press Cmd+N for a new note, Cmd+L for All Notes',
      color: 'yellow',
      pinned: true,
      privateMode: true,
      isOpen: true,
      bounds: { width: 320, height: 340 },
      createdAt: now,
      updatedAt: now,
    };
  }

  getAll() {
    return [...this.notes].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  getById(id) {
    return this.notes.find((n) => n.id === id) || null;
  }

  create(overrides = {}) {
    const now = new Date().toISOString();
    const color =
      overrides.color && DEFAULT_COLORS.includes(overrides.color)
        ? overrides.color
        : DEFAULT_COLORS[this.notes.length % (DEFAULT_COLORS.length - 1)];

    const note = {
      id: crypto.randomUUID(),
      content: overrides.content || '',
      plainText: overrides.plainText || '',
      color,
      pinned: overrides.pinned !== undefined ? Boolean(overrides.pinned) : true,
      privateMode: overrides.privateMode !== undefined ? Boolean(overrides.privateMode) : true,
      isOpen: true,
      bounds: overrides.bounds || { width: 320, height: 340 },
      createdAt: now,
      updatedAt: now,
    };

    this.notes.unshift(note);
    this.save();
    return note;
  }

  update(id, patch) {
    const idx = this.notes.findIndex((n) => n.id === id);
    if (idx === -1) return null;

    const current = this.notes[idx];
    const updated = {
      ...current,
      ...patch,
      bounds: patch.bounds ? { ...current.bounds, ...patch.bounds } : current.bounds,
      updatedAt: patch.skipTimestamp ? current.updatedAt : new Date().toISOString(),
    };
    delete updated.skipTimestamp;

    this.notes[idx] = updated;
    this.save();
    return updated;
  }

  remove(id) {
    const prevLen = this.notes.length;
    this.notes = this.notes.filter((n) => n.id !== id);
    if (this.notes.length !== prevLen) {
      this.save();
      return true;
    }
    return false;
  }

  getStoragePath() {
    return this.filePath;
  }
}

module.exports = { NotesStore };
