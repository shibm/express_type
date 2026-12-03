const params = new URLSearchParams(window.location.search);
const noteId = params.get('id');

const editor = document.getElementById('editor');
const saveStatus = document.getElementById('save-status');
const btnNew = document.getElementById('btn-new');
const btnColor = document.getElementById('btn-color');
const colorPopover = document.getElementById('color-popover');
const btnPrivacy = document.getElementById('btn-privacy');
const btnPin = document.getElementById('btn-pin');
const btnManager = document.getElementById('btn-manager');
const btnDelete = document.getElementById('btn-delete');
const btnClose = document.getElementById('btn-close');
const btnMic = document.getElementById('btn-mic');
const btnDocs = document.getElementById('btn-docs');
const lookupPanel = document.getElementById('lookup-panel');
const lookupInput = document.getElementById('lookup-input');
const lookupResults = document.getElementById('lookup-results');
const btnLookupMic = document.getElementById('btn-lookup-mic');
const btnLookupClose = document.getElementById('btn-lookup-close');

let currentNote = null;
let saveTimer = null;
let recognition = null;
let isListening = false;
let lookupTimer = null;

function applyNoteState(note) {
  currentNote = note;
  document.body.dataset.theme = note.color || 'yellow';
  const isPinned = note.pinned !== false;
  btnPin.classList.toggle('active', isPinned);
  btnPin.title = isPinned ? 'Unpin from Top' : 'Pin Always on Top';

  const isPrivate = note.privateMode !== false;
  btnPrivacy.classList.toggle('active', isPrivate);
  btnPrivacy.title = isPrivate
    ? 'Hidden from screen share (click to allow capture)'
    : 'Visible in screen share (click to hide)';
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

// Toggle screen-share privacy (content protection)
btnPrivacy.addEventListener('click', async () => {
  const updated = await window.stickyAPI.togglePrivacy(noteId);
  if (updated) applyNoteState(updated);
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

// Focus editor and place caret at end if not already inside editor
function focusEditorAtEnd() {
  editor.focus();
  const selection = window.getSelection();
  if (!selection || !editor.contains(selection.anchorNode)) {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

function setListeningUI(active, statusText) {
  isListening = active;
  btnMic.classList.toggle('listening', active);
  btnMic.title = active ? 'Stop Voice Dictation' : 'Voice Dictation (Speak instead of typing)';
  if (statusText) {
    saveStatus.textContent = statusText;
  }
}

function startWebSpeechDictation() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    saveStatus.textContent = 'Speech not supported';
    return;
  }

  if (isListening && recognition) {
    recognition.stop();
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.lang = navigator.language || 'en-US';

  recognition.onstart = () => {
    setListeningUI(true, 'Listening...');
  };

  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        transcript += event.results[i][0].transcript;
      }
    }
    if (transcript.trim()) {
      focusEditorAtEnd();
      const prefix = editor.innerText && !editor.innerText.endsWith(' ') ? ' ' : '';
      document.execCommand('insertText', false, `${prefix}${transcript.trim()}`);
      scheduleSave();
    }
  };

  recognition.onerror = (event) => {
    setListeningUI(false, `Mic error: ${event.error}`);
  };

  recognition.onend = () => {
    setListeningUI(false, 'Saved');
  };

  recognition.start();
}

btnMic.addEventListener('mousedown', (e) => {
  e.preventDefault(); // keep editor focus/caret intact
});

btnMic.addEventListener('click', async () => {
  focusEditorAtEnd();

  if (isListening && recognition) {
    recognition.stop();
    return;
  }

  const res = await window.stickyAPI.startDictation();
  if (!res || !res.ok) {
    saveStatus.textContent =
      res?.reason === 'microphone-denied'
        ? 'Allow Mic in Settings'
        : 'Dictation unavailable';
    return;
  }

  if (res.mode === 'macos') {
    btnMic.classList.add('listening');
    saveStatus.textContent = 'Listening...';
    setTimeout(() => {
      btnMic.classList.remove('listening');
      if (saveStatus.textContent === 'Listening...') {
        saveStatus.textContent = 'Saved';
      }
    }, 3500);
    return;
  }

  startWebSpeechDictation();
});

// --- Instant Local Lookup in knowledge.md (< 5 ms, 100% offline) ---
function insertSnippetIntoNote(text) {
  const block = document.createElement('div');
  block.style.marginTop = (editor.innerText || '').trim() ? '8px' : '0';
  block.style.whiteSpace = 'pre-wrap';
  block.textContent = text;
  editor.appendChild(block);

  const wrap = editor.parentElement;
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
  scheduleSave();
}

async function runLocalLookup(query) {
  const trimmed = (query || '').trim();
  lookupResults.innerHTML = '';

  if (!trimmed) {
    const hint = document.createElement('div');
    hint.className = 'lookup-empty';
    hint.textContent = 'Type or click 🎤 to search all of knowledge.md instantly.';
    lookupResults.appendChild(hint);
    return;
  }

  const hits = await window.stickyAPI.searchKnowledge(trimmed, 4);
  if (!hits || hits.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'lookup-empty';
    empty.textContent = 'No matching answers found in knowledge.md.';
    lookupResults.appendChild(empty);
    return;
  }

  hits.forEach((hit) => {
    const card = document.createElement('div');
    card.className = 'lookup-card';
    card.title = 'Click to insert into sticky note';

    const header = document.createElement('div');
    header.className = 'lookup-card-header';

    const title = document.createElement('span');
    title.className = 'lookup-card-title';
    title.textContent = hit.heading;

    const hint = document.createElement('span');
    hint.className = 'lookup-card-hint';
    hint.textContent = 'Click to insert';

    header.appendChild(title);
    header.appendChild(hint);

    const body = document.createElement('div');
    body.className = 'lookup-card-body';
    body.textContent = hit.text;

    card.appendChild(header);
    card.appendChild(body);

    card.addEventListener('click', () => {
      insertSnippetIntoNote(hit.text);
      saveStatus.textContent = 'Inserted';
      setTimeout(() => {
        if (saveStatus.textContent === 'Inserted') saveStatus.textContent = 'Saved';
      }, 1500);
    });

    lookupResults.appendChild(card);
  });
}

function toggleLookupPanel(forceOpen) {
  const shouldOpen =
    typeof forceOpen === 'boolean' ? forceOpen : lookupPanel.classList.contains('hidden');
  lookupPanel.classList.toggle('hidden', !shouldOpen);
  btnDocs.classList.toggle('active', shouldOpen);

  if (shouldOpen) {
    // Pre-fill with selected text if user highlighted something in the note
    const selected = window.getSelection()?.toString().trim();
    if (selected && !lookupInput.value) {
      lookupInput.value = selected;
    }
    lookupInput.focus();
    lookupInput.select();
    runLocalLookup(lookupInput.value);
  } else {
    editor.focus();
  }
}

btnDocs.addEventListener('click', () => toggleLookupPanel());
btnLookupClose.addEventListener('click', () => toggleLookupPanel(false));

function scheduleLookup() {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(() => {
    runLocalLookup(lookupInput.value);
  }, 80);
}

lookupInput.addEventListener('input', scheduleLookup);
lookupInput.addEventListener('compositionend', scheduleLookup);

lookupInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    toggleLookupPanel(false);
  }
});

btnLookupMic.addEventListener('mousedown', (e) => e.preventDefault());
btnLookupMic.addEventListener('click', async () => {
  // Clear previous query so each spoken question searches cleanly
  lookupInput.value = '';
  lookupInput.focus();
  const res = await window.stickyAPI.startDictation();
  if (res && res.ok && res.mode === 'macos') {
    saveStatus.textContent = 'Listening...';
  }
});

// Cmd+K / Ctrl+K opens instant Docs lookup
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    toggleLookupPanel();
  }
});

// Keep synced if updated externally
window.stickyAPI.onNoteUpdated((updated) => {
  if (updated && updated.id === noteId) {
    applyNoteState(updated);
  }
});

init();
