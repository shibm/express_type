# Sticky Notes Desktop (100% Offline)

A lightweight, **100% offline** desktop Sticky Notes app built with **Electron**, **plain HTML/CSS/JS** (zero build step), **local JSON storage**, **instant local `knowledge.md` search**, and **offline local Whisper (`whisper-cpp`) live listening** — zero cloud APIs, zero API keys, and zero rate limits.

---

## Features

- **Floating Always-on-Top Sticky Notes**: Frameless, draggable, resizable notes that stay visible above all applications and across macOS Spaces (toggle per note via **📌**).
- **Screen-Share Privacy (`🛡`)**: Uses Electron's OS-level content protection (`win.setContentProtection(true)`) on macOS & Windows to hide sticky notes from screenshots and screen-sharing captures (toggleable per note).
- **Local JSON Persistence**: Automatically saves note content, color theme, pin state, privacy state, and window position/size to `notes.json` inside your OS user-data directory (`~/Library/Application Support/sticky-notes-desktop/notes.json` on macOS).
- **6 Themes**: Yellow, Pink, Blue, Green, Purple, and Charcoal Dark.
- **All Notes Manager (`Cmd+L`)**: Search across all notes, reopen hidden notes, create new notes, or delete them permanently.
- **Voice Dictation (`🎤`)**: Speak directly into any sticky note or search box using native macOS Dictation (offline, zero API keys).
- **Instant Local Reference Lookup (`🔍 Docs` / `Cmd+K`)**: Searches unlimited lines of `knowledge.md` locally in **~5 ms** using BM25 + prefix + heading/phrase ranking; click any matched card to insert it into your note.
- **Continuous Background Live Listen (`🎙 Live`)**: Listens continuously via your built-in microphone (tuned for built-in speaker audio), transcribes each spoken utterance locally with **`whisper-cpp`**, and automatically surfaces matching sections from `knowledge.md` without stealing focus.

---

## Prerequisites

- **Node.js** v18+ & **npm**
- **macOS** *(recommended for native Dictation, Spaces always-on-top, and screen-share privacy; basic notes + lookup also run on Windows/Linux)*
- **Homebrew** *(for optional `🎙 Live` continuous offline Whisper transcription)*

---

## Quick Start

### 1. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd <project-folder>
npm install
```

### 2. Add Your Reference Notes
Edit [`knowledge.md`](knowledge.md) (or open it from the app menu: **File → Open Reference Doc (knowledge.md)**) and paste any notes, Q&A, or reference documentation you want searchable.
- Supports unlimited lines (`1,000+` / `10,000+` lines).
- Auto-reloads automatically whenever you save changes.

### 3. One-Time Setup for `🎙 Live` Offline Transcription (Optional)
If you want continuous background listening (`🎙 Live`), install `whisper-cpp` and download the compact English Whisper model (~75 MB) once:

```bash
brew install whisper-cpp
mkdir -p models
curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin -o models/ggml-tiny.en.bin
```

> **Note:** `models/` is git-ignored so the 75 MB binary model is not committed to Git.

### 4. Run the App
```bash
npm start
```

---

## How to Use

| Control / Shortcut | Action |
| :--- | :--- |
| **`+`** or **`Cmd+N`** | Create a new floating sticky note |
| **Color Dot** | Switch between 6 themes (Yellow, Pink, Blue, Green, Purple, Dark) |
| **`🛡`** | Toggle screen-share privacy (on by default on macOS/Windows) |
| **`📌`** | Toggle Always-on-Top floating over all apps |
| **`☰`** or **`Cmd+L`** | Open the **All Notes** manager |
| **`B` / `I` / `U` / `•`** | Rich text formatting (`Cmd+B`, `Cmd+I`, `Cmd+U`, bullet list) |
| **`🎤`** | Dictate into the note using native macOS Dictation |
| **`🔍 Docs`** or **`Cmd+K`** | Open instant local search over `knowledge.md` (type or click `🎤` to dictate) |
| **`🎙 Live`** | Start/stop continuous background listening → local Whisper → auto-match `knowledge.md` |
| **`×`** or **`Cmd+W`** | Hide the sticky note window (keeps it saved in `notes.json`) |

---

## Project Structure

```text
├── main.js               # Electron Main Process (windows, IPC, privacy, always-on-top)
├── preload.js            # Secure contextBridge API (window.stickyAPI)
├── storage.js            # Atomic local JSON store (notes.json)
├── knowledge.js          # Zero-dependency local BM25 + prefix search over knowledge.md
├── transcriber.js        # Local whisper-cli wrapper for offline speech-to-text
├── knowledge.md          # Your local reference notes (searchable offline)
├── models/               # Local Whisper model (ggml-tiny.en.bin, git-ignored)
└── renderer/
    ├── note.html/css/js  # Floating sticky note UI, Docs lookup drawer, & Live VAD
    └── manager.html/css/js # All Notes search & management window
```

---

## Troubleshooting

- **macOS Dictation (`🎤`) doesn't start**: Enable **Dictation** in **macOS System Settings → Keyboard → Dictation**, and allow Microphone access for Electron/Terminal in **System Settings → Privacy & Security → Microphone**.
- **`🎙 Live` says `whisper-cli not installed`**: Run `brew install whisper-cpp`.
- **`🎙 Live` says `Whisper model missing`**: Run the `curl` command in Step 3 to download `models/ggml-tiny.en.bin`.
- **Syntax check**: Run `npm run check` to verify all JavaScript files.
