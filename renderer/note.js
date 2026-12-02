const params = new URLSearchParams(window.location.search);
const noteId = params.get('id');

const editor = document.getElementById('editor');
const saveStatus = document.getElementById('save-status');
const btnNew = document.getElementById('btn-new');
const btnColor = document.getElementById('btn-color');
const colorPopover = document.getElementById('color-popover');
const btnPin = document.getElementById('btn-pin');
const btnManager = document.getElementById('btn-manager');
const btnDelete = document.getElementById('btn-delete');
const btnClose = document.getElementById('btn-close');

let currentNote = null;
let saveTimer = null;

function applyNoteState(note) {
  currentNote = note;
  document.body.dataset.theme = note.color || 'yellow';
  btnPin.classList.toggle('active', Boolean(note.pinned));
  btnPin.title = note.pinned ? 'Unpin from Top' : 'Pin Always on Top';
}

async function init() {
  if (!noteId) return;
  const note = await window.stickyAPI.getNote(noteId);
  if (!note) return;

  applyNoteState(note);
  editor.innerHTML = note.content || '';
  editor.focus();
}

function scheduleSave() {
  saveStatus.textContent = 'Saving...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const content = editor.innerHTML;
    const plainText = (editor.innerText || '').trim();
    await window.stickyAPI.updateNote(noteId, { content, plainText });
    saveStatus.textContent = 'Saved';
  }, 300);
}

editor.addEventListener('input', scheduleSave);

// Formatting buttons
document.querySelectorAll('.fmt-btn').forEach((btn) => {
  btn.addEventListener('mousedown', (e) => {
    e.preventDefault(); // preserve text selection
    const cmd = btn.dataset.cmd;
    document.execCommand(cmd, false);
    scheduleSave();
  });
});

// New note
btnNew.addEventListener('click', () => {
  window.stickyAPI.createNote({});
});

// Color picker toggle
btnColor.addEventListener('click', (e) => {
  e.stopPropagation();
  colorPopover.classList.toggle('hidden');
});

document.querySelectorAll('.swatch').forEach((swatch) => {
  swatch.addEventListener('click', async (e) => {
    e.stopPropagation();
    const color = swatch.dataset.color;
    colorPopover.classList.add('hidden');
    document.body.dataset.theme = color;
    await window.stickyAPI.updateNote(noteId, { color, skipTimestamp: true });
  });
});

document.addEventListener('click', () => {
  colorPopover.classList.add('hidden');
});

// Pin always on top
btnPin.addEventListener('click', async () => {
  const updated = await window.stickyAPI.togglePin(noteId);
  if (updated) applyNoteState(updated);
});

// Open All Notes manager
btnManager.addEventListener('click', () => {
  window.stickyAPI.openManager();
});

// Delete note
btnDelete.addEventListener('click', async () => {
  const hasContent = (editor.innerText || '').trim().length > 0;
  if (!hasContent || window.confirm('Delete this sticky note permanently?')) {
    await window.stickyAPI.deleteNote(noteId);
  }
});

// Hide/Close window (keeps note in JSON)
btnClose.addEventListener('click', () => {
  window.stickyAPI.closeNoteWindow(noteId);
});

// Keep synced if updated externally
window.stickyAPI.onNoteUpdated((updated) => {
  if (updated && updated.id === noteId) {
    applyNoteState(updated);
  }
});

init();
