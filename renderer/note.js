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
const btnAiVoice = document.getElementById('btn-ai-voice');

let currentNote = null;
let saveTimer = null;
let recognition = null;
let isListening = false;
let aiRecorder = null;
let aiAudioChunks = [];
let aiStream = null;
let aiAudioCtx = null;
let aiVadInterval = null;
let isAiRecording = false;
let isAiThinking = false;
let activeAiRequestId = null;
let activeAiTargetNode = null;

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

// --- Gemini Voice AI (Record audio -> Stream written answer live) ---
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function stopAiMediaTracks() {
  if (aiVadInterval) {
    clearInterval(aiVadInterval);
    aiVadInterval = null;
  }
  if (aiAudioCtx) {
    aiAudioCtx.close().catch(() => {});
    aiAudioCtx = null;
  }
  if (aiStream) {
    aiStream.getTracks().forEach((t) => t.stop());
    aiStream = null;
  }
}

function finishAiRecording() {
  if (!isAiRecording || !aiRecorder) return;
  isAiRecording = false;
  btnAiVoice.classList.remove('recording');
  btnAiVoice.classList.add('thinking');
  btnAiVoice.textContent = '✨ ...';
  saveStatus.textContent = 'Thinking...';
  if (aiRecorder.state !== 'inactive') {
    aiRecorder.stop();
  }
}

function startSilenceDetection(stream) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  aiAudioCtx = new AudioCtx();
  const source = aiAudioCtx.createMediaStreamSource(stream);
  const analyser = aiAudioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const data = new Uint8Array(analyser.fftSize);
  const SPEECH_THRESHOLD = 0.025;
  const SILENCE_DURATION_MS = 750;
  const NO_SPEECH_TIMEOUT_MS = 10000;

  let hasSpoken = false;
  let lastSpeechAt = Date.now();
  const startedAt = Date.now();

  aiVadInterval = setInterval(() => {
    if (!isAiRecording) return;

    analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const normalized = (data[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / data.length);
    const now = Date.now();

    if (rms >= SPEECH_THRESHOLD) {
      if (!hasSpoken) {
        hasSpoken = true;
        saveStatus.textContent = 'Hearing you...';
      }
      lastSpeechAt = now;
    } else if (hasSpoken && now - lastSpeechAt >= SILENCE_DURATION_MS) {
      finishAiRecording();
    } else if (!hasSpoken && now - startedAt >= NO_SPEECH_TIMEOUT_MS) {
      // No speech detected at all — stop cleanly without sending
      isAiRecording = false;
      btnAiVoice.classList.remove('recording');
      btnAiVoice.textContent = '✨ AI';
      saveStatus.textContent = 'No speech';
      if (aiRecorder && aiRecorder.state !== 'inactive') {
        aiRecorder.onstop = () => stopAiMediaTracks();
        aiRecorder.stop();
      } else {
        stopAiMediaTracks();
      }
    }
  }, 100);
}

window.stickyAPI.onGeminiChunk(({ requestId, text }) => {
  if (!requestId || requestId !== activeAiRequestId || !activeAiTargetNode) return;
  activeAiTargetNode.textContent += text;
  const wrap = editor.parentElement;
  if (wrap) {
    wrap.scrollTop = wrap.scrollHeight;
  }
  scheduleSave();
});

btnAiVoice.addEventListener('mousedown', (e) => {
  e.preventDefault();
});

btnAiVoice.addEventListener('click', async () => {
  if (isAiThinking) return;

  // Stop recording manually and send to Gemini immediately
  if (isAiRecording && aiRecorder) {
    finishAiRecording();
    return;
  }

  // Start recording
  const micPerm = await window.stickyAPI.ensureMicAccess();
  if (!micPerm || !micPerm.ok) {
    saveStatus.textContent = 'Allow Mic in Settings';
    return;
  }

  try {
    aiStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    aiAudioChunks = [];
    aiRecorder = new MediaRecorder(aiStream, {
      mimeType,
      audioBitsPerSecond: 16000,
    });

    aiRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        aiAudioChunks.push(e.data);
      }
    };

    aiRecorder.onstop = async () => {
      stopAiMediaTracks();
      const blob = new Blob(aiAudioChunks, { type: mimeType });
      aiAudioChunks = [];

      if (blob.size < 500) {
        isAiThinking = false;
        btnAiVoice.classList.remove('thinking');
        btnAiVoice.textContent = '✨ AI';
        saveStatus.textContent = 'Too short';
        return;
      }

      isAiThinking = true;
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      activeAiRequestId = requestId;

      // Append a live streaming container inside the sticky note
      const noteContext = (editor.innerText || '').trim();
      const answerBlock = document.createElement('div');
      answerBlock.style.marginTop = noteContext ? '8px' : '0';
      const label = document.createElement('b');
      label.textContent = '✨ ';
      const textSpan = document.createElement('span');
      textSpan.style.whiteSpace = 'pre-wrap';
      answerBlock.appendChild(label);
      answerBlock.appendChild(textSpan);
      editor.appendChild(answerBlock);
      activeAiTargetNode = textSpan;

      saveStatus.textContent = 'Streaming...';

      try {
        const base64Audio = await blobToBase64(blob);
        const result = await window.stickyAPI.askGeminiVoice({
          requestId,
          base64Audio,
          mimeType,
          noteContext,
        });

        if (!result || !result.ok) {
          textSpan.textContent = `[Error: ${result?.error || 'Gemini request failed'}]`;
          saveStatus.textContent = 'AI Error';
        } else {
          saveStatus.textContent = 'Saved';
        }
      } catch (err) {
        textSpan.textContent = `[Error: ${err instanceof Error ? err.message : 'Failed'}]`;
        saveStatus.textContent = 'AI Error';
      } finally {
        isAiThinking = false;
        activeAiRequestId = null;
        activeAiTargetNode = null;
        btnAiVoice.classList.remove('thinking');
        btnAiVoice.textContent = '✨ AI';
        scheduleSave();
      }
    };

    aiRecorder.start();
    isAiRecording = true;
    btnAiVoice.classList.add('recording');
    btnAiVoice.textContent = '⏹ Stop';
    saveStatus.textContent = 'Listening...';
    startSilenceDetection(aiStream);
  } catch (err) {
    stopAiMediaTracks();
    saveStatus.textContent = 'Mic unavailable';
  }
});

// Keep synced if updated externally
window.stickyAPI.onNoteUpdated((updated) => {
  if (updated && updated.id === noteId) {
    applyNoteState(updated);
  }
});

init();
