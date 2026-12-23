<div align="center">
  <img src="build/icon.png" alt="OpenDive icon" width="96" height="96" />
  <h1>OpenDive</h1>
  <p><strong>Free, open-source AI chat and live voice studio for Windows, macOS, and the web.</strong></p>
  <p>Run completely free local models via Ollama or LM Studio, talk hands-free with Skydive Voice Mode, or connect OpenAI, Anthropic Claude, and OpenRouter.</p>
</div>

---

## Features

- **Skydive Live Voice Mode** — Full-screen hands-free voice chat with a reactive audio orb, live transcript drawer, mute/interrupt controls, and automatic fallback to free OS speech.
- **100% Free Local AI** — Connects directly on your device (`localhost`) to **Ollama** and **LM Studio** with automatic model detection and zero CORS setup inside the desktop app.
- **Flexible Voice Engines** — Works out of the box with free built-in OS speech synthesis, plus optional **Local Whisper** (offline STT), **Local Piper** (offline neural TTS), and **OpenAI Voice** (`tts-1`).
- **Bring Your Own Cloud Provider** — Optional support for **OpenAI (ChatGPT)**, **Anthropic (Claude)**, and **OpenRouter**, routed through Electron's isolated main-process bridge with no external server required.
- **Privacy-First Local Storage** — Conversations, preferences, and optional provider settings stay locally on your device.
- **Markdown, Code Blocks & Exports** — Syntax-ready fenced code blocks with one-click copy, image attachments, search across chat history, light/dark themes, and Markdown export.

---

## Download for Windows & macOS (Free)

Download the latest release from your repository's **Releases** tab:

| Platform | File | Notes |
| --- | --- | --- |
| **macOS (Apple Silicon — M1/M2/M3/M4)** | `OpenDive-*-arm64.dmg` | Drag OpenDive to Applications |
| **macOS (Intel)** | `OpenDive-*-x64.dmg` | Drag OpenDive to Applications |
| **Windows (Installer)** | `OpenDive-*-x64.exe` | Standard NSIS setup wizard |
| **Windows (Portable)** | `OpenDive-*-win-x64.exe` | Zero-install single executable |

### First-Launch Notice (Unsigned Community Builds)

Because open-source releases build without paid Apple Developer or Windows Authenticode certificates, your OS may show a one-time prompt the first time you open OpenDive:

- **macOS (Gatekeeper)**: Right-click **OpenDive.app** in Applications → click **Open** → click **Open** again. If macOS says the app is damaged, run this once in Terminal:
  ```bash
  xattr -cr /Applications/OpenDive.app
  ```
- **Windows (SmartScreen)**: Click **More info** → **Run anyway**.

---

## Quick Start: Free Local Models

### Option A — Ollama (Recommended)

1. Install Ollama:
   - **macOS**: `brew install ollama`
   - **Windows**: `winget install Ollama.Ollama`
   - Or download from [ollama.com](https://ollama.com)
2. Pull a fast starter model:
   ```bash
   ollama pull llama3.2
   ```
3. Launch **OpenDive** — it automatically detects running local Ollama models on startup.

### Option B — LM Studio

1. Download [LM Studio](https://lmstudio.ai) and download any GGUF chat model.
2. Open the **Local Server** tab in LM Studio and click **Start Server** (`http://localhost:1234`).
3. Inside OpenDive, open **Providers & Models → Local Models → Detect models**.

---

## Free Offline Voice Setup (Optional Upgrades)

OpenDive works immediately with your computer's built-in voice synthesis and speech recognition. To upgrade to offline neural voice models:

### Local Whisper (Speech-to-Text)

Start any OpenAI-compatible local Whisper server on `http://localhost:8000`, for example:

```bash
uvx --from faster-whisper-server faster-whisper-server --host 127.0.0.1 --port 8000
```

Then open **Voice Studio → Whisper & Piper Guides**, enter `http://localhost:8000`, and enable **Local Whisper**.

### Local Piper (Neural Text-to-Speech)

```bash
pip install piper-tts flask
python -m piper.http_server -m en_US-lessac-medium
```

Then open **Voice Studio → Whisper & Piper Guides**, enter `http://localhost:5000`, and click **Use Piper**.

---

## Connect Cloud Providers (Optional)

Open **Providers & Models → Connected Providers** to connect any of the following with your own key:

- **OpenAI (ChatGPT)** — `gpt-4o`, `gpt-4o-mini`, `o3-mini`, plus optional OpenAI Voice (`tts-1`)
- **Anthropic (Claude)** — `claude-sonnet-4-20250514`, `claude-3-5-haiku-latest`
- **OpenRouter** — hundreds of commercial and open-weight models

In the standalone Electron app, keys are sent directly from the isolated main process to each provider's HTTPS endpoint. No intermediary server is required.

---

## Publish Your Own Free Downloads via GitHub Releases

This repository includes a complete automated build pipeline in `.github/workflows/desktop-release.yml`.

1. Push this project to a GitHub repository.
2. In GitHub, open **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.
3. Create and push a version tag:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
4. GitHub Actions automatically builds native **macOS** (`.dmg` + `.zip` for Apple Silicon and Intel) and **Windows** (`.exe` installer + portable) binaries and attaches them to a public **GitHub Release** for free downloads.

You can also trigger a build manually from **Actions → Build & Release Desktop Apps → Run workflow**.

---

## Build Locally From Source

```bash
# Install dependencies
npm install

# Install desktop packager (one-time)
npm install --save-dev electron electron-builder

# Run web dev server
npm run dev

# Run Electron desktop preview (after building web assets)
npm run build && npm run desktop:dev

# Package installers for your OS (outputs to release/)
npm run desktop:build
# Or target a specific platform:
npm run desktop:build:mac
npm run desktop:build:win
```

### Optional Self-Hosted Web Server Mode

If you want to host OpenDive as a web app with server-side Gemini chat, Gemini TTS (`gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts`), and Gemini audio transcription (`gemini-3.5-transcribe`), copy `.env.example` to `.env`, set `GEMINI_API_KEY`, and run:

```bash
npm run build
NODE_ENV=production npm run dev
```

---

## License

MIT License — see [LICENSE](LICENSE).
