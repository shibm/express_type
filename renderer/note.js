const params = new URLSearchParams(window.location.search);
const noteId = params.get('id');

let editor = null; // Set to Quill's .ql-editor root element on init
let quill = null;
const saveStatus = document.getElementById('save-status');
const btnNew = document.getElementById('btn-new');
const btnColor = document.getElementById('btn-color');
const colorPopover = document.getElementById('color-popover');
const btnPrivacy = document.getElementById('btn-privacy');
const btnPin = document.getElementById('btn-pin');
const btnManager = document.getElementById('btn-manager');
const btnDelete = document.getElementById('btn-delete');
const btnMinimize = document.getElementById('btn-minimize');
const btnMaximize = document.getElementById('btn-maximize');
const btnClose = document.getElementById('btn-close');
const btnMic = document.getElementById('btn-mic');
const btnDocs = document.getElementById('btn-docs');
const btnLive = document.getElementById('btn-live');
const btnOutline = document.getElementById('btn-outline');
const btnEditorBar = document.getElementById('btn-editor-bar');
const btnOutlineClose = document.getElementById('btn-outline-close');
const outlineSidebar = document.getElementById('outline-sidebar');
const outlineResizer = document.getElementById('outline-resizer');
const outlineFilter = document.getElementById('outline-filter');
const outlineList = document.getElementById('outline-list');
const editorWrap = document.querySelector('.editor-wrap');
const lookupPanel = document.getElementById('lookup-panel');
const lookupInput = document.getElementById('lookup-input');
const lookupResults = document.getElementById('lookup-results');
const btnLookupMic = document.getElementById('btn-lookup-mic');
const btnLookupClose = document.getElementById('btn-lookup-close');
const findBar = document.getElementById('find-bar');
const findInput = document.getElementById('find-input');
const findCount = document.getElementById('find-count');
const btnFindPrev = document.getElementById('btn-find-prev');
const btnFindNext = document.getElementById('btn-find-next');
const btnFindClose = document.getElementById('btn-find-close');

let currentNote = null;
let saveTimer = null;
let recognition = null;
let isListening = false;
let lookupTimer = null;
let isHydrating = false;

function applyNoteState(note) {
  currentNote = note;
  document.body.dataset.theme = note.color || 'yellow';
  const isPinned = note.pinned !== false;
  btnPin.classList.toggle('active', isPinned);
  btnPin.dataset.tip = isPinned ? 'Unpin from Top' : 'Pin Always on Top';

  const isPrivate = note.privateMode !== false;
  btnPrivacy.classList.toggle('active', isPrivate);
  btnPrivacy.dataset.tip = isPrivate
    ? 'Hidden from Screen Share'
    : 'Visible in Screen Share';
}

function initQuill(initialHtml) {
  quill = new window.Quill('#quill-editor', {
    theme: 'snow',
    placeholder: 'Take a note...',
    modules: {
      toolbar: [
        [{ header: [1, 2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }, { list: 'check' }],
        ['blockquote', 'code-block', 'code'],
        ['link', 'clean'],
      ],
    },
  });

  // Normalize pasted Google Docs large-font headings into real semantic H1/H2/H3 headers
  quill.clipboard.addMatcher('P', (node, delta) => {
    const text = (node.innerText || '').trim();
    if (!text || text.length > 130 || text.endsWith(':') || text.endsWith(';') || /^(Q|A):/i.test(text)) {
      return delta;
    }

    let maxPt = 0;
    const spans = [node, ...node.querySelectorAll('span, b, strong')];
    for (const el of spans) {
      const fs = el.style?.fontSize || '';
      const ptMatch = fs.match(/([\d.]+)\s*pt/i);
      const pxMatch = fs.match(/([\d.]+)\s*px/i);
      if (ptMatch) maxPt = Math.max(maxPt, Number.parseFloat(ptMatch[1]));
      if (pxMatch) maxPt = Math.max(maxPt, Number.parseFloat(pxMatch[1]) * 0.75);
    }

    let headerLevel = null;
    if (maxPt >= 17) headerLevel = 1;
    else if (maxPt >= 14.5) headerLevel = 2;
    else if (maxPt >= 12.5 && !text.endsWith('.')) headerLevel = 3;

    if (headerLevel) {
      delta.ops.forEach((op) => {
        if (typeof op.insert === 'string' && op.insert.includes('\n')) {
          op.attributes = { ...(op.attributes || {}), header: headerLevel };
        }
      });
    }
    return delta;
  });

  editor = quill.root;
  editor.addEventListener('scroll', updateActiveOutlineOnScroll);

  isHydrating = true;
  if (initialHtml && initialHtml.trim()) {
    quill.clipboard.dangerouslyPasteHTML(initialHtml);
  }
  isHydrating = false;

  quill.on('text-change', () => {
    if (!isHydrating) {
      scheduleSave();
    }
  });
}

async function init() {
  if (!noteId) return;
  const note = await window.stickyAPI.getNote(noteId);
  if (!note) return;

  applyNoteState(note);
  initQuill(note.content || '');
  refreshOutline();
  quill.focus();
}

function scheduleSave() {
  if (!quill || !editor) return;
  saveStatus.textContent = 'Saving...';
  scheduleOutlineRefresh();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const content =
      typeof quill.getSemanticHTML === 'function' ? quill.getSemanticHTML() : editor.innerHTML;
    const plainText = quill.getText().trim();
    await window.stickyAPI.updateNote(noteId, { content, plainText });
    saveStatus.textContent = 'Saved';
  }, 300);
}

// Toggle Quill toolbar (Aa / Cmd+E)
function toggleRichToolbar(forceOpen) {
  const isHidden = document.body.classList.contains('toolbar-hidden');
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
  document.body.classList.toggle('toolbar-hidden', !shouldOpen);
  btnEditorBar.classList.toggle('active', shouldOpen);
}

btnEditorBar.addEventListener('click', () => toggleRichToolbar());

// --- Google Docs-style Document Outline Sidebar ---
let outlineItems = [];
let outlineRefreshTimer = null;

function getBlockVisualHeadingInfo(el) {
  const text = (el.innerText || '').trim();
  if (!text) return { isBold: false, maxFontSize: 0 };

  let maxFontSize = Number.parseFloat(window.getComputedStyle(el).fontSize) || 0;
  let boldChars = 0;

  // Inspect leaf text/inline elements (Google Docs puts font-weight:700 & font-size on inner <span>)
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let textNode;
  while ((textNode = walker.nextNode())) {
    const len = textNode.nodeValue ? textNode.nodeValue.trim().length : 0;
    if (len === 0) continue;
    const parentEl = textNode.parentElement;
    if (!parentEl) continue;
    const style = window.getComputedStyle(parentEl);
    const weight = Number.parseInt(style.fontWeight, 10);
    const size = Number.parseFloat(style.fontSize) || 0;
    if (size > maxFontSize) maxFontSize = size;
    if (weight >= 600 || style.fontWeight === 'bold') {
      boldChars += len;
    }
  }

  const totalChars = text.replace(/\s+/g, '').length || 1;
  return {
    isBold: boldChars / totalChars >= 0.8,
    maxFontSize,
  };
}

function extractHeadingsFromEditor() {
  if (!editor) return [];
  const baseSize = Number.parseFloat(window.getComputedStyle(editor).fontSize) || 14;
  const found = [];
  const candidates = editor.querySelectorAll('h1, h2, h3, h4, p, div');

  for (const el of candidates) {
    const tag = el.tagName;
    if (el.closest('table, pre, code')) continue;

    const text = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (!text) continue;

    // 1. Real semantic headings (<h1>–<h4>)
    if (/^H[1-4]$/.test(tag)) {
      found.push({
        el,
        text,
        level: tag === 'H1' || tag === 'H2' ? 1 : 2,
      });
      continue;
    }

    // 2. Skip wrapper containers and list items for <p> / <div>
    if (el.closest('li')) continue;
    if (el.querySelector('h1, h2, h3, h4, p, div, ul, ol, table')) continue;

    // Explicit Markdown heading typed directly ("# Title" / "## Sub")
    const mdMatch = text.match(/^(#{1,4})\s+(.+)/);
    if (mdMatch) {
      found.push({
        el,
        text: mdMatch[2].trim(),
        level: mdMatch[1].length <= 2 ? 1 : 2,
      });
      continue;
    }

    // 3. Google Docs pasted headings: ONLY match text with a genuinely LARGER font size
    //    than normal body text (never normal-sized bold sentences or code lines).
    if (text.length > 130 || text.endsWith(':') || text.endsWith(';')) continue;
    if (/^(Q|A):/i.test(text)) continue;

    const { isBold, maxFontSize } = getBlockVisualHeadingInfo(el);
    if (maxFontSize >= baseSize + 4) {
      // H1 / H2 equivalent (e.g. >= 18px on 14px base)
      found.push({ el, text, level: 1 });
    } else if (maxFontSize >= baseSize + 2 && isBold && !text.endsWith('.')) {
      // H3 equivalent (e.g. >= 16px bold, like "Nginx & Load Balancing", "A. Observability...")
      found.push({ el, text, level: 2 });
    }
  }

  return found;
}

function updateActiveOutlineOnScroll() {
  if (!editor || outlineSidebar.classList.contains('hidden') || outlineItems.length === 0) return;
  const wrapRect = editor.getBoundingClientRect();
  let activeIdx = 0;

  for (let i = 0; i < outlineItems.length; i++) {
    const rect = outlineItems[i].el.getBoundingClientRect();
    if (rect.top - wrapRect.top <= 48) {
      activeIdx = i;
    } else {
      break;
    }
  }

  outlineList.querySelectorAll('.outline-item').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.idx) === activeIdx);
  });
}

function renderOutlineList() {
  const filter = (outlineFilter.value || '').trim().toLowerCase();
  outlineList.innerHTML = '';

  const visible = outlineItems
    .map((item, idx) => ({ ...item, idx }))
    .filter((item) => !filter || item.text.toLowerCase().includes(filter));

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'outline-empty';
    empty.textContent =
      outlineItems.length === 0
        ? 'No headings yet. Use H in toolbar, paste from Google Docs, or start lines with "1. Title".'
        : 'No headings match filter.';
    outlineList.appendChild(empty);
    return;
  }

  visible.forEach((item) => {
    const btn = document.createElement('button');
    btn.className = `outline-item level-${item.level}`;
    btn.dataset.idx = String(item.idx);
    btn.textContent = item.text;
    btn.title = item.text;

    btn.addEventListener('click', () => {
      item.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      item.el.classList.remove('outline-flash');
      void item.el.offsetWidth;
      item.el.classList.add('outline-flash');

      outlineList.querySelectorAll('.outline-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });

    outlineList.appendChild(btn);
  });

  updateActiveOutlineOnScroll();
}

function refreshOutline() {
  outlineItems = extractHeadingsFromEditor();
  if (!outlineSidebar.classList.contains('hidden')) {
    renderOutlineList();
  }
}

function scheduleOutlineRefresh() {
  clearTimeout(outlineRefreshTimer);
  outlineRefreshTimer = setTimeout(refreshOutline, 180);
}

function toggleOutlineSidebar(forceOpen) {
  const shouldOpen =
    typeof forceOpen === 'boolean' ? forceOpen : outlineSidebar.classList.contains('hidden');
  outlineSidebar.classList.toggle('hidden', !shouldOpen);
  outlineResizer.classList.toggle('hidden', !shouldOpen);
  btnOutline.classList.toggle('active', shouldOpen);
  if (shouldOpen) {
    const savedWidth = Number.parseInt(localStorage.getItem('outlineSidebarWidth') || '', 10);
    if (savedWidth >= 130) {
      outlineSidebar.style.width = `${Math.min(savedWidth, Math.floor(window.innerWidth * 0.65))}px`;
    }
    outlineItems = extractHeadingsFromEditor();
    renderOutlineList();
  }
}

// Drag handle to resize outline sidebar smoothly at user's will
let isResizingOutline = false;

outlineResizer.addEventListener('mousedown', (e) => {
  e.preventDefault();
  isResizingOutline = true;
  outlineResizer.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
});

document.addEventListener('mousemove', (e) => {
  if (!isResizingOutline) return;
  const minW = 130;
  const maxW = Math.max(220, Math.floor(window.innerWidth * 0.65));
  const nextW = Math.max(minW, Math.min(maxW, e.clientX));
  outlineSidebar.style.width = `${nextW}px`;
});

document.addEventListener('mouseup', () => {
  if (!isResizingOutline) return;
  isResizingOutline = false;
  outlineResizer.classList.remove('dragging');
  document.body.style.cursor = '';
  const width = Math.round(outlineSidebar.getBoundingClientRect().width);
  if (width >= 130) {
    localStorage.setItem('outlineSidebarWidth', String(width));
  }
});

btnOutline.addEventListener('click', () => toggleOutlineSidebar());
btnOutlineClose.addEventListener('click', () => toggleOutlineSidebar(false));
outlineFilter.addEventListener('input', renderOutlineList);
editorWrap.addEventListener('scroll', updateActiveOutlineOnScroll);

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    toggleOutlineSidebar();
  }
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

// Minimize, Maximize/Restore, and Hide/Close window
btnMinimize.addEventListener('click', () => {
  window.stickyAPI.minimizeNoteWindow(noteId);
});

btnMaximize.addEventListener('click', async () => {
  const res = await window.stickyAPI.toggleMaximizeNoteWindow(noteId);
  const isMax = Boolean(res?.maximized);
  btnMaximize.textContent = isMax ? '❐' : '□';
  btnMaximize.dataset.tip = isMax ? 'Restore Size' : 'Maximize';
});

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

// --- Instant Local Lookup in BOTH Opened Note + knowledge.md (< 5 ms, 100% offline) ---
const NOTE_STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'can', 'to', 'of', 'in', 'for', 'on', 'with',
  'at', 'by', 'from', 'as', 'into', 'about', 'like', 'through', 'after',
  'over', 'between', 'out', 'and', 'or', 'but', 'if', 'then', 'than',
  'so', 'what', 'which', 'who', 'this', 'that', 'these', 'those',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'they', 'them',
  'how', 'why', 'when', 'where', 'tell', 'explain', 'give', 'please', 'meant', 'say',
]);

function stemToken(word) {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3);
    return w.length > 3 && w[w.length - 1] === w[w.length - 2] ? w.slice(0, -1) : w;
  }
  if (w.endsWith('ed') && w.length > 4) {
    w = w.slice(0, -2);
    return w.length > 3 && w[w.length - 1] === w[w.length - 2] ? w.slice(0, -1) : w;
  }
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

function tokenizeLocal(text) {
  const raw = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOTE_STOP_WORDS.has(w));
  const out = [];
  for (const w of raw) {
    out.push(w);
    const s = stemToken(w);
    if (s !== w && s.length > 1) out.push(s);
  }
  return out;
}

function searchOpenNote(query, topK = 3) {
  if (!editor) return [];
  const queryLower = (query || '').toLowerCase().trim();
  if (!queryLower) return [];
  const queryTokens = Array.from(new Set(tokenizeLocal(queryLower)));
  if (queryTokens.length === 0) return [];

  // Group editor blocks into logical sections (by heading or Q: question)
  const blocks = editor.querySelectorAll('h1, h2, h3, h4, p, div, li');
  const sections = [];
  let current = null;

  for (const el of blocks) {
    if (el.querySelector('h1, h2, h3, h4, p, div, ul, ol, table')) continue;
    const text = (el.innerText || '').trim();
    if (!text) continue;

    const isStart =
      /^H[1-4]$/.test(el.tagName) ||
      /^Q:\s*/i.test(text) ||
      (/^\d+\.\s+\S/.test(text) && text.length <= 120) ||
      (/^[A-Z]\.\s+\S/.test(text) && text.length <= 120);

    if (isStart || !current || current.text.length > 900) {
      current = {
        el,
        heading: isStart ? text.slice(0, 110) : current?.heading || 'This Note',
        lines: isStart ? [] : [text],
        text: isStart ? '' : text,
      };
      if (isStart) {
        current.lines.push(text);
        current.text = text;
      }
      sections.push(current);
    } else {
      current.lines.push(text);
      current.text = current.lines.join('\n');
    }
  }

  const scored = [];
  for (const sec of sections) {
    const lower = sec.text.toLowerCase();
    const headingLower = sec.heading.toLowerCase();
    const tokens = tokenizeLocal(sec.text);
    const tokenSet = new Set(tokens);
    let score = 0;
    let matched = 0;

    for (const term of queryTokens) {
      let hit = tokenSet.has(term);
      if (!hit && term.length >= 3) {
        for (const t of tokenSet) {
          if (t.length >= 3 && (t.startsWith(term) || term.startsWith(t))) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        matched++;
        score += 4;
        if (headingLower.includes(term)) score += 3;
      }
    }

    if (queryLower.length >= 3 && lower.includes(queryLower)) {
      score += 8;
      matched = Math.max(matched, 1);
    }

    if (matched === 0) continue;
    score *= 1 + (matched / queryTokens.length) * 0.6;

    // Strip duplicate heading line from body preview when identical
    const bodyLines =
      sec.lines.length > 1 && sec.lines[0] === sec.heading ? sec.lines.slice(1) : sec.lines;

    scored.push({
      heading: sec.heading,
      text: bodyLines.join('\n') || sec.text,
      score: Number(score.toFixed(2)),
      source: 'note',
      el: sec.el,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

function mergeLookupHits(noteHits, docHits, limit = 5) {
  const normalizedDocs = (docHits || []).map((h) => ({ ...h, source: 'docs' }));
  // Show top matches from the opened note first, followed by knowledge.md matches
  const combined = [...noteHits.slice(0, 3), ...normalizedDocs.slice(0, 3)];
  return combined.slice(0, limit);
}

function insertSnippetIntoNote(text) {
  if (!quill || !editor) return;
  const endIndex = Math.max(0, quill.getLength() - 1);
  const prefix = endIndex > 0 ? '\n' : '';
  quill.insertText(endIndex, `${prefix}${text}\n`, 'user');
  editor.scrollTop = editor.scrollHeight;
  scheduleSave();
}

function renderLookupHits(hits, emptyMessage = 'No matching answers found in this note or knowledge.md.') {
  lookupResults.innerHTML = '';
  if (!hits || hits.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'lookup-empty';
    empty.textContent = emptyMessage;
    lookupResults.appendChild(empty);
    return;
  }

  hits.forEach((hit) => {
    const isFromNote = hit.source === 'note';
    const card = document.createElement('div');
    card.className = 'lookup-card';
    card.title = isFromNote ? 'Click to jump to this section in note' : 'Click to insert into sticky note';

    const header = document.createElement('div');
    header.className = 'lookup-card-header';

    const title = document.createElement('span');
    title.className = 'lookup-card-title';
    title.textContent = hit.heading;

    const right = document.createElement('div');
    right.className = 'lookup-card-right';

    const badge = document.createElement('span');
    badge.className = `source-badge ${isFromNote ? 'note' : 'docs'}`;
    badge.textContent = isFromNote ? 'This Note' : 'knowledge.md';

    const hint = document.createElement('span');
    hint.className = 'lookup-card-hint';
    hint.textContent = isFromNote ? 'Jump ↓' : 'Insert +';

    right.appendChild(badge);
    right.appendChild(hint);

    header.appendChild(title);
    header.appendChild(right);

    const body = document.createElement('div');
    body.className = 'lookup-card-body';
    body.textContent = hit.text;

    card.appendChild(header);
    card.appendChild(body);

    card.addEventListener('click', () => {
      if (isFromNote && hit.el) {
        lookupInput.value = '';
        lookupResults.innerHTML = '';
        toggleLookupPanel(false);
        requestAnimationFrame(() => {
          hit.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          hit.el.classList.remove('outline-flash');
          void hit.el.offsetWidth;
          hit.el.classList.add('outline-flash');
        });
      } else {
        insertSnippetIntoNote(hit.text);
        saveStatus.textContent = 'Inserted';
        setTimeout(() => {
          if (saveStatus.textContent === 'Inserted') saveStatus.textContent = 'Saved';
        }, 1500);
      }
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
    hint.textContent = 'Type or click 🎤 to search this note and knowledge.md instantly.';
    lookupResults.appendChild(hint);
    return;
  }

  const [noteHits, docHits] = await Promise.all([
    Promise.resolve(searchOpenNote(trimmed, 3)),
    window.stickyAPI.searchKnowledge(trimmed, 3),
  ]);
  renderLookupHits(mergeLookupHits(noteHits, docHits, 5));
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
  const q = (lookupInput.value || '').trim();
  if (!q) {
    runLocalLookup('');
    return;
  }
  if (q.length < 2) return;
  lookupTimer = setTimeout(() => {
    runLocalLookup(lookupInput.value);
  }, 300);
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
      const noteHits = searchOpenNote(res.transcript, 3);
      const merged = mergeLookupHits(noteHits, res.hits, 5);
      renderLookupHits(
        merged,
        `Heard: "${res.transcript}" — no matching section in this note or knowledge.md`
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

// --- Instant Hover Tooltips with Shortcut Keys ---
const tooltipEl = document.getElementById('app-tooltip');
const isMac = window.stickyAPI.platform === 'darwin';
let tooltipTimer = null;

function formatShortcutForPlatform(key) {
  if (!key) return '';
  if (isMac) return key;
  return key
    .replace(/⌘/g, 'Ctrl+')
    .replace(/⇧/g, 'Shift+')
    .replace(/⌫/g, 'Del');
}

function showTooltip(target) {
  const label = target.dataset.tip;
  if (!label) return;
  const key = formatShortcutForPlatform(target.dataset.key || '');

  tooltipEl.innerHTML = '';
  const textSpan = document.createElement('span');
  textSpan.textContent = label;
  tooltipEl.appendChild(textSpan);

  if (key) {
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    tooltipEl.appendChild(kbd);
  }

  tooltipEl.classList.remove('hidden');

  const rect = target.getBoundingClientRect();
  const tipRect = tooltipEl.getBoundingClientRect();
  const pad = 6;

  // Place below top-bar buttons and above bottom-bar buttons
  const placeBelow = rect.top < window.innerHeight / 2;
  let top = placeBelow ? rect.bottom + pad : rect.top - tipRect.height - pad;
  let left = rect.left + rect.width / 2 - tipRect.width / 2;

  left = Math.max(6, Math.min(window.innerWidth - tipRect.width - 6, left));
  top = Math.max(6, Math.min(window.innerHeight - tipRect.height - 6, top));

  tooltipEl.style.left = `${Math.round(left)}px`;
  tooltipEl.style.top = `${Math.round(top)}px`;
}

function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltipEl.classList.add('hidden');
}

document.addEventListener('mouseover', (e) => {
  const target = e.target.closest('[data-tip]');
  if (!target) return;
  clearTimeout(tooltipTimer);
  tooltipTimer = setTimeout(() => showTooltip(target), 140);
});

document.addEventListener('mouseout', (e) => {
  const target = e.target.closest('[data-tip]');
  if (target) hideTooltip();
});

document.addEventListener('mousedown', hideTooltip);

// --- Global Note Keyboard Shortcuts matching all button tooltips ---
document.addEventListener('keydown', (e) => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!mod) return;
  const k = e.key.toLowerCase();

  if (e.shiftKey) {
    if (k === 'p') {
      e.preventDefault();
      btnPrivacy.click();
    } else if (k === 't') {
      e.preventDefault();
      btnPin.click();
    } else if (k === 'm') {
      e.preventDefault();
      btnMaximize.click();
    } else if (k === 'd') {
      e.preventDefault();
      btnMic.click();
    } else if (k === 'l') {
      e.preventDefault();
      btnLive.click();
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      btnDelete.click();
    }
  } else if (k === 'm') {
    e.preventDefault();
    btnMinimize.click();
  } else if (k === 'e') {
    e.preventDefault();
    toggleRichToolbar();
  } else if (k === 'f') {
    e.preventDefault();
    openFindBar();
  }
});

// --- Cmd+F / Ctrl+F Find inside the note (CSS Custom Highlight API: zero DOM mutation) ---
let findTimer = null;
let findRanges = [];
let findActiveIndex = -1;

function clearFindHighlights() {
  findRanges = [];
  findActiveIndex = -1;
  if (window.CSS && CSS.highlights) {
    CSS.highlights.delete('find-all');
    CSS.highlights.delete('find-active');
  }
}

function applyFindHighlights(scrollToActive = true) {
  if (!window.CSS || !CSS.highlights) return;

  if (findRanges.length === 0) {
    CSS.highlights.delete('find-all');
    CSS.highlights.delete('find-active');
    findCount.textContent = findInput.value.trim() ? '0 / 0' : '';
    return;
  }

  CSS.highlights.set('find-all', new Highlight(...findRanges));

  const activeRange = findRanges[findActiveIndex];
  if (activeRange) {
    CSS.highlights.set('find-active', new Highlight(activeRange));
    findCount.textContent = `${findActiveIndex + 1} / ${findRanges.length}`;

    if (scrollToActive) {
      const rect = activeRange.getBoundingClientRect();
      const editorRect = editor.getBoundingClientRect();
      const targetTop = editor.scrollTop + (rect.top - editorRect.top) - editorRect.height / 3;
      editor.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }
}

function collectFindRanges(query) {
  clearFindHighlights();
  if (!editor) return;

  const q = (query || '').trim().toLowerCase();
  if (!q) {
    findCount.textContent = '';
    return;
  }

  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const ranges = [];
  let node;

  while ((node = walker.nextNode())) {
    const val = node.nodeValue;
    if (!val) continue;
    const lower = val.toLowerCase();
    let startIdx = 0;
    while (startIdx < lower.length) {
      const foundIdx = lower.indexOf(q, startIdx);
      if (foundIdx === -1) break;
      const range = document.createRange();
      range.setStart(node, foundIdx);
      range.setEnd(node, foundIdx + q.length);
      ranges.push(range);
      startIdx = foundIdx + q.length;
    }
  }

  findRanges = ranges;
  findActiveIndex = ranges.length > 0 ? 0 : -1;
  applyFindHighlights(true);
}

function stepFindMatch(delta) {
  const q = findInput.value.trim();
  if (!q) return;

  if (findRanges.length === 0) {
    collectFindRanges(q);
    return;
  }

  findActiveIndex = (findActiveIndex + delta + findRanges.length) % findRanges.length;
  applyFindHighlights(true);
}

function openFindBar() {
  findBar.classList.remove('hidden');
  const selected = window.getSelection()?.toString().trim();
  if (selected && !selected.includes('\n') && selected.length <= 60) {
    findInput.value = selected;
  }
  findInput.focus();
  findInput.select();
  if (findInput.value.trim().length >= 2) {
    collectFindRanges(findInput.value);
  }
}

function closeFindBar() {
  clearTimeout(findTimer);
  clearFindHighlights();
  findBar.classList.add('hidden');
  findCount.textContent = '';
  if (editor) editor.focus();
}

findInput.addEventListener('input', () => {
  clearTimeout(findTimer);
  const q = findInput.value.trim();
  if (!q) {
    clearFindHighlights();
    findCount.textContent = '';
    return;
  }
  if (q.length < 2) {
    clearFindHighlights();
    findCount.textContent = '';
    return;
  }
  findTimer = setTimeout(() => {
    collectFindRanges(findInput.value);
  }, 280);
});

findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    closeFindBar();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(findTimer);
    stepFindMatch(e.shiftKey ? -1 : 1);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    clearTimeout(findTimer);
    stepFindMatch(1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    clearTimeout(findTimer);
    stepFindMatch(-1);
  }
});

btnFindNext.addEventListener('mousedown', (e) => e.preventDefault());
btnFindNext.addEventListener('click', () => {
  clearTimeout(findTimer);
  stepFindMatch(1);
});

btnFindPrev.addEventListener('mousedown', (e) => e.preventDefault());
btnFindPrev.addEventListener('click', () => {
  clearTimeout(findTimer);
  stepFindMatch(-1);
});

btnFindClose.addEventListener('click', closeFindBar);

// Keep synced if updated externally
window.stickyAPI.onNoteUpdated((updated) => {
  if (updated && updated.id === noteId) {
    applyNoteState(updated);
  }
});

init();
