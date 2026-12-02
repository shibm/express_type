const notesListEl = document.getElementById('notes-list');
const searchInput = document.getElementById('search-input');
const btnCreate = document.getElementById('btn-create');
const noteCountEl = document.getElementById('note-count');
const storagePathEl = document.getElementById('storage-path');

let allNotes = [];

function formatTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function render() {
  const query = searchInput.value.trim().toLowerCase();
  const filtered = query
    ? allNotes.filter((n) => (n.plainText || '').toLowerCase().includes(query))
    : allNotes;

  noteCountEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'note' : 'notes'}`;
  notesListEl.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = query
      ? 'No sticky notes match your search.'
      : 'No notes yet. Click "+ New Note" to create one.';
    notesListEl.appendChild(empty);
    return;
  }

  filtered.forEach((note) => {
    const card = document.createElement('div');
    card.className = 'note-card';
    card.dataset.color = note.color || 'yellow';

    const top = document.createElement('div');
    top.className = 'note-card-top';

    const meta = document.createElement('div');
    meta.className = 'note-meta';

    const statusBadge = document.createElement('span');
    statusBadge.className = `badge ${note.isOpen ? 'open' : 'closed'}`;
    statusBadge.textContent = note.isOpen ? 'Open' : 'Hidden';

    const timeSpan = document.createElement('span');
    timeSpan.textContent = `${note.pinned ? '📌 ' : ''}${formatTime(note.updatedAt)}`;

    meta.appendChild(statusBadge);
    meta.appendChild(timeSpan);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'card-delete-btn';
    deleteBtn.title = 'Delete permanently';
    deleteBtn.textContent = '🗑';
    deleteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (window.confirm('Delete this sticky note permanently?')) {
        await window.stickyAPI.deleteNote(note.id);
      }
    });

    top.appendChild(meta);
    top.appendChild(deleteBtn);

    const preview = document.createElement('div');
    const text = (note.plainText || '').trim();
    preview.className = `note-preview ${text ? '' : 'placeholder'}`;
    preview.textContent = text || 'Empty note';

    card.appendChild(top);
    card.appendChild(preview);

    card.addEventListener('click', () => {
      window.stickyAPI.openNoteWindow(note.id);
    });

    notesListEl.appendChild(card);
  });
}

btnCreate.addEventListener('click', () => {
  window.stickyAPI.createNote({});
});

searchInput.addEventListener('input', render);

window.stickyAPI.onNotesChanged((notes) => {
  allNotes = notes;
  render();
});

async function init() {
  allNotes = await window.stickyAPI.getAllNotes();
  const storagePath = await window.stickyAPI.getStoragePath();
  storagePathEl.textContent = storagePath;
  storagePathEl.title = `Saved locally at: ${storagePath}`;
  render();
}

init();
