> **Notice (Gemini API Error):** New users are currently seeing a "quota has been exhausted" error when accessing Google AI Studio / Gemini. This issue is on Google's side. A fix is under work, and an update with **Groq** and **OpenRouter** support is coming soon.

# ZNinja (v2.7.2)

A minimalist AI assistant designed to stay out of the way. ZNinja runs quietly in the background on Windows and macOS (**macOS version is currently in testing**), with stealth features, multi-provider AI support, and a floating Buddy Mode.

---

## Launch Video

<video src="./assets/ZNinja-Final-1080p60.mp4" controls width="100%">
  Your browser does not support embedded video.
</video>

[Watch ZNinja Launch Video (1080p60)](./assets/ZNinja-Final-1080p60.mp4)

---

## Core Features

### 1. Stealth & Privacy
- **Process Masking:** Runs as `Service Host: Runtime`.
- **Screen Privacy:** Stays hidden from screen captures, Zoom, OBS, and recording tools (when Stealth Mode is on).
- **Taskbar-Free:** Runs without cluttering your taskbar.
- **Frameless UI:** Clean, transparent window with no standard OS borders.

### 2. Buddy Mode
- **Compact Floating Pet:** Click the Buddy Mode button in the title bar to shrink ZNinja into a small `96x96` masked ninja mascot while keeping it on screen.
- **Stays Active:** Keeps Stealth Mode, Ghost Mode, and ongoing AI responses running in the background.
- **Cursor Tracking:** Its eyes follow your mouse across the screen, and it hops lightly when a reply finishes.
- **Drag & Restore:** Drag it anywhere on screen, or single-click it to smoothly bring back the full window at its previous size and position.

### 3. Multi-Provider AI & Key Rotation
- **Multiple Providers:** Works with **Google Gemini**, **Groq**, and **OpenRouter** (`:free` models). You can switch providers directly from the chat bar without re-entering keys.
- **Auto-Fallback & Key Rotation:** Automatically rotates between saved API keys and falls back to other configured providers if one hits a rate limit or error.
- **Reasoning Effort:** Choose effort levels (`Low`, `Medium`, `High`, `Max`) for supported reasoning models.
- **Encrypted Storage:** API keys are encrypted locally using OS security (**Windows DPAPI** / **macOS Keychain** via Electron `safeStorage`).

### 4. Web Search & Deep Research
- **Flexible Search:** Uses built-in keyless search by default (DuckDuckGo + Wikipedia), with optional support for **Tavily** and **Serper**.
- **Deep Research:** Runs multi-query research and streams back a cited answer.

### 5. Working Modes & Personas
- **General:** Short, direct answers for everyday tasks.
- **Programming:** Clean, complete code with explanations (adds Time/Space complexity when relevant).
- **Competitive Programming:** Optimal solutions for DSA and contest problems.
- **Expert Tutor:** Clear explanations for learning and quiz questions.

### 6. Ghost Mode (Focus Lock)
- **Shortcut:** `Ctrl + L` (`Cmd + L` on macOS)
- **Click-Through:** Lets you view AI responses while clicking and working in apps underneath.
- **Ghost Typing:** Sends keyboard input straight to ZNinja while keeping focus lock active.

### 7. Vision & Audio
- **Instant AI (`Ctrl + I` / `Cmd + I`):** Silently captures your screen and sends it to the AI for analysis.
- **Meeting Recorder:** Records mic and system audio to generate transcripts and Minutes of Meeting (action items and decisions). Supports Groq Whisper (`whisper-large-v3-turbo`) when a Groq key is saved.

---

## Essential Shortcuts

| Shortcut (Windows) | Shortcut (macOS) | Action |
| :--- | :--- | :--- |
| **`Ctrl + ]`** | **`Cmd + ]`** | **Show / Hide** the app instantly |
| **`Ctrl + L`** | **`Cmd + L`** | Toggle **Ghost Mode** (Click-through / Focus Lock) |
| **`Ctrl + I`** | **`Cmd + I`** | Capture **Instant Screenshot** for analysis |

---

## Getting Started

### Installation (Windows)
- **Winget (Recommended):**
  ```powershell
  winget install gajju44.ZNinja
  ```
- **Direct Download:** Download the latest installer from the [Releases](https://github.com/gajju44/ZNinja/releases) page and run it.

### Installation (macOS - In Testing)
> The macOS build is currently **in testing**. You may run into minor platform quirks while it is being finalized.

- **Direct Download:** Download the `.dmg` from the [Releases](https://github.com/gajju44/ZNinja/releases) page and drag **Service Host: Runtime** into **Applications**.
- **First Launch (Unsigned Build):** Because the macOS app is not signed with a paid Apple Developer certificate, macOS may block it on first open. Run this once in Terminal:
  ```bash
  xattr -cr "/Applications/Service Host: Runtime.app"
  ```
- **Permissions:** Allow **Screen Recording**, **Microphone**, and **Accessibility** in **System Settings > Privacy & Security** when prompted (needed for Instant AI, Meeting Recorder, and Ghost Typing).

### Setup
1. On first launch (or by clicking Reset in the title bar), open **Setup**.
2. Pick a provider (**Gemini**, **Groq**, or **OpenRouter**) and enter your API key(s).
3. Optionally configure a fallback provider and web search provider.
4. Click **Stealth Mode** (ninja icon) in the title bar to hide the window from screen recordings.

---

## Development

### Run from Source
```bash
git clone https://github.com/gajju44/ZNinja.git
cd Zninja
npm install
npm run dev
```

### Scripts & CLI
- `npm run dev`: Start the app in development mode.
- `npm run dev:devMode`: Start with **devMode** and stealth audit logs.
- `npm run build`: Build the app and package installers.
- `zninja --setup`: Re-run the setup assistant.
- `zninja --version`: Show version details.
- `zninja --help`: Show CLI help.

---

## Tech Stack
- **App:** Electron + Vite + React
- **UI:** Tailwind CSS + Vanilla CSS (dark monochrome theme)
- **Native Hooks & Security:** `koffi` (Win32 / macOS CoreGraphics bindings) + Electron `safeStorage` (DPAPI / Keychain)
- **AI Backends:** Google Gemini, Groq, OpenRouter

---

*Built by the Unseen | Developed by <a href='https://gajendra-naphade.vercel.app/'>gajendra naphade</a>*
