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
const btnLive = document.getElementById('btn-live');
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

function renderLookupHits(hits, emptyMessage = 'No matching answers found in knowledge.md.') {
  lookupResults.innerHTML = '';
  if (!hits || hits.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'lookup-empty';
    empty.textContent = emptyMessage;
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
  renderLookupHits(hits);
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

// --- Continuous Background Live Listen (Built-in Mic -> Local Whisper -> knowledge.md) ---
let liveActive = false;
let liveStream = null;
let liveAudioCtx = null;
let liveProcessor = null;
let liveProcessing = false;

function downsampleTo16k(float32Array, inputSampleRate) {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) return float32Array;
  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(float32Array.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    result[i] = float32Array[Math.min(Math.round(i * ratio), float32Array.length - 1)];
  }
  return result;
}

function encodeWav16kMono(samples) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 16000, true); // 16kHz
  view.setUint32(28, 32000, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

function concatFloat32(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function stopLiveListen() {
  liveActive = false;
  btnLive.classList.remove('active');
  btnLive.textContent = '🎙 Live';
  saveStatus.textContent = 'Saved';

  if (liveProcessor) {
    liveProcessor.disconnect();
    liveProcessor = null;
  }
  if (liveAudioCtx) {
    liveAudioCtx.close().catch(() => {});
    liveAudioCtx = null;
  }
  if (liveStream) {
    liveStream.getTracks().forEach((t) => t.stop());
    liveStream = null;
  }
}

async function processUtterance(chunks, sampleRate) {
  if (liveProcessing || chunks.length === 0) return;
  liveProcessing = true;
  saveStatus.textContent = 'Matching...';

  try {
    const merged = concatFloat32(chunks);
    const pcm16k = downsampleTo16k(merged, sampleRate);
    // Ignore clips shorter than 0.45s
    if (pcm16k.length < 7200) return;

    const wavBytes = encodeWav16kMono(pcm16k);
    const res = await window.stickyAPI.transcribeAndSearch(wavBytes);

    if (!res || !res.ok) {
      lookupPanel.classList.remove('hidden');
      btnDocs.classList.add('active');
      renderLookupHits([], res?.error || 'Local Whisper error');
      return;
    }

    if (res.transcript) {
      lookupPanel.classList.remove('hidden');
      btnDocs.classList.add('active');
      lookupInput.value = res.transcript;
      renderLookupHits(
        res.hits,
        `Heard: "${res.transcript}" — no matching section in knowledge.md`
      );
    }
  } finally {
    liveProcessing = false;
    if (liveActive) {
      saveStatus.textContent = 'Live listening...';
    }
  }
}

async function startLiveListen() {
  const status = await window.stickyAPI.getLiveStatus();
  if (!status || !status.ready) {
    lookupPanel.classList.remove('hidden');
    btnDocs.classList.add('active');
    const msg = !status?.hasBin
      ? 'Install local Whisper once: brew install whisper-cpp'
      : 'Download ggml-tiny.en.bin into models/ (see terminal instructions)';
    renderLookupHits([], msg);
    saveStatus.textContent = 'Setup needed';
    return;
  }

  const mic = await window.stickyAPI.ensureMicAccess();
  if (!mic || !mic.ok) {
    saveStatus.textContent = 'Allow Mic in Settings';
    return;
  }

  try {
    // echoCancellation: false ensures the built-in mic picks up built-in speaker audio clearly
    liveStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    liveAudioCtx = new AudioCtx({ sampleRate: 16000 });
    const source = liveAudioCtx.createMediaStreamSource(liveStream);
    liveProcessor = liveAudioCtx.createScriptProcessor(4096, 1, 1);

    const SPEECH_RMS = 0.015;
    const SILENCE_MS = 900;
    const MAX_UTTERANCE_MS = 12000;
    const PRE_ROLL_CHUNKS = 3;

    let preRoll = [];
    let speechChunks = [];
    let inSpeech = false;
    let speechStartAt = 0;
    let lastVoiceAt = 0;

    liveProcessor.onaudioprocess = (event) => {
      if (!liveActive) return;
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);

      let sumSq = 0;
      for (let i = 0; i < copy.length; i++) sumSq += copy[i] * copy[i];
      const rms = Math.sqrt(sumSq / copy.length);
      const now = Date.now();

      if (rms >= SPEECH_RMS) {
        if (!inSpeech) {
          inSpeech = true;
          speechStartAt = now;
          speechChunks = [...preRoll];
          saveStatus.textContent = 'Hearing speech...';
        }
        lastVoiceAt = now;
        speechChunks.push(copy);
      } else if (inSpeech) {
        speechChunks.push(copy);
        if (now - lastVoiceAt >= SILENCE_MS || now - speechStartAt >= MAX_UTTERANCE_MS) {
          const toProcess = speechChunks;
          inSpeech = false;
          speechChunks = [];
          preRoll = [];
          void processUtterance(toProcess, liveAudioCtx.sampleRate);
        }
      } else {
        preRoll.push(copy);
        if (preRoll.length > PRE_ROLL_CHUNKS) preRoll.shift();
      }
    };

    source.connect(liveProcessor);
    liveProcessor.connect(liveAudioCtx.destination);

    liveActive = true;
    btnLive.classList.add('active');
    btnLive.textContent = '⏹ Live';
    saveStatus.textContent = 'Live listening...';
  } catch (err) {
    stopLiveListen();
    saveStatus.textContent = 'Mic unavailable';
  }
}

btnLive.addEventListener('click', () => {
  if (liveActive) {
    stopLiveListen();
  } else {
    void startLiveListen();
  }
});

window.addEventListener('beforeunload', () => {
  if (liveActive) stopLiveListen();
});

// Keep synced if updated externally
window.stickyAPI.onNoteUpdated((updated) => {
  if (updated && updated.id === noteId) {
    applyNoteState(updated);
  }
});

init();
