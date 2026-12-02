# Sticky Notes (Electron Desktop App)

Lightweight, offline-first desktop Sticky Notes built with **Electron**, **plain HTML/CSS/JS** (zero build step), and **local JSON storage**.

## Features
- **Floating frameless sticky notes** — drag anywhere by the top header and resize freely.
- **Local JSON persistence** — automatically saves note content, color theme, pin state, and window position/size to `notes.json` inside your OS user-data directory (`~/Library/Application Support/sticky-notes-desktop/notes.json` on macOS).
- **6 Themes** — Yellow, Pink, Blue, Green, Purple, and Charcoal Dark.
- **Pin Always on Top** — keep important notes above all other apps.
- **All Notes Manager** — search notes, reopen hidden notes, or permanently delete them.
- **Formatting Shortcuts** — Bold (`Cmd+B`), Italic (`Cmd+I`), Underline (`Cmd+U`), Bullet List.

## Run Locally
```bash
cd sticky-notes
npm install
npm start
```

## Keyboard Shortcuts
- `Cmd+N` (or `Ctrl+N`): Create a new sticky note
- `Cmd+L` (or `Ctrl+L`): Open the All Notes manager
- `Cmd+W` (or `Ctrl+W`): Hide the active sticky note window (keeps it saved in `notes.json`)
