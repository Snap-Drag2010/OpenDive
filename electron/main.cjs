const { app, BrowserWindow, ipcMain, Menu, protocol, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_SCHEME = 'app';
const APP_HOST = 'opendive';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

// Must be called before app 'ready' so localStorage persists on a stable secure origin
// and microphone / Web Speech API permissions work identically to https://localhost.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const EXTERNAL_CHAT_URLS = Object.freeze({
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
});

const OPENAI_TTS_URL = 'https://api.openai.com/v1/audio/speech';
const ALLOWED_OPENAI_VOICES = new Set(['alloy', 'nova', 'echo', 'fable', 'onyx', 'shimmer']);
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
});

const activeStreams = new Map();

function isLoopbackHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
  } catch {
    return false;
  }
}

function registerAppProtocol() {
  const distDir = path.resolve(__dirname, '..', 'dist');

  protocol.handle(APP_SCHEME, async (request) => {
    const reqUrl = new URL(request.url);
    if (reqUrl.hostname !== APP_HOST) {
      return new Response('Not found', { status: 404 });
    }

    let decodedPath = '/';
    try {
      decodedPath = decodeURIComponent(reqUrl.pathname || '/');
    } catch {
      return new Response('Bad request', { status: 400 });
    }

    const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const candidate = path.resolve(distDir, relativePath);

    // Prevent directory traversal outside dist/
    if (!candidate.startsWith(distDir + path.sep) && candidate !== path.join(distDir, 'index.html')) {
      return new Response('Forbidden', { status: 403 });
    }

    let targetFile = candidate;
    if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
      // SPA fallback only for extension-less routes
      if (path.extname(relativePath) === '') {
        targetFile = path.join(distDir, 'index.html');
      } else {
        return new Response('Not found', { status: 404 });
      }
    }

    try {
      const data = await fs.promises.readFile(targetFile);
      const ext = path.extname(targetFile).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
        },
      });
    } catch {
      return new Response('Internal server error', { status: 500 });
    }
  });
}

function installLoopbackCorsFix() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!isLoopbackHttpUrl(details.url)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const headers = { ...details.responseHeaders };
    // Allow app://opendive to talk directly to local Ollama, LM Studio, Whisper, and Piper
    // without asking users to configure OLLAMA_ORIGINS.
    delete headers['access-control-allow-origin'];
    delete headers['Access-Control-Allow-Origin'];
    delete headers['access-control-allow-headers'];
    delete headers['Access-Control-Allow-Headers'];
    delete headers['access-control-allow-methods'];
    delete headers['Access-Control-Allow-Methods'];

    headers['Access-Control-Allow-Origin'] = [APP_ORIGIN];
    headers['Access-Control-Allow-Headers'] = ['Content-Type, Authorization'];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
    callback({ responseHeaders: headers });
  });
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }, { role: 'close' }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers() {
  ipcMain.handle('opendive:chat-abort', (_event, requestId) => {
    if (typeof requestId === 'string') {
      const ctrl = activeStreams.get(requestId);
      if (ctrl) {
        ctrl.abort();
        activeStreams.delete(requestId);
      }
    }
    return true;
  });

  ipcMain.handle('opendive:chat-stream', async (event, payload) => {
    const requestId = typeof payload?.requestId === 'string' ? payload.requestId : '';
    const provider = payload?.provider;
    if (!provider || !Object.prototype.hasOwnProperty.call(EXTERNAL_CHAT_URLS, provider)) {
      throw new Error('Unsupported provider.');
    }

    const apiKey = typeof payload?.apiKey === 'string' ? payload.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 400) {
      throw new Error(`Add your ${provider} API key inside Providers & Models.`);
    }

    const model = typeof payload?.model === 'string' ? payload.model.trim().slice(0, 120) : '';
    if (!model) throw new Error('Model ID is required.');

    const messages = Array.isArray(payload?.messages) ? payload.messages.slice(-40) : [];
    if (messages.length === 0) throw new Error('At least one message is required.');

    const systemInstruction =
      typeof payload?.systemInstruction === 'string' && payload.systemInstruction.trim().length > 0
        ? payload.systemInstruction.trim().slice(0, 4000)
        : 'You are OpenDive, a crisp, warm, thoughtful AI assistant.';

    const url = EXTERNAL_CHAT_URLS[provider];
    const controller = new AbortController();
    if (requestId) activeStreams.set(requestId, controller);

    const sendDelta = (delta) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('opendive:chat-delta', { requestId, delta });
      }
    };

    try {
      let upstream;
      if (provider === 'anthropic') {
        upstream = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            system: systemInstruction,
            stream: true,
            messages: messages
              .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
              .map((m) => ({
                role: m.role,
                content: typeof m.content === 'string' ? m.content.slice(0, 24000) : '',
              })),
          }),
          signal: controller.signal,
        });
      } else {
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };
        if (provider === 'openrouter') {
          headers['X-Title'] = 'OpenDive';
        }
        const formatted = [
          { role: 'system', content: systemInstruction },
          ...messages
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
            .map((m) => {
              const text = typeof m.content === 'string' ? m.content.slice(0, 24000) : '';
              if (m.role === 'user' && Array.isArray(m.attachments) && m.attachments.length > 0) {
                const parts = [];
                if (text) parts.push({ type: 'text', text });
                for (const att of m.attachments.slice(0, 4)) {
                  if (att && ALLOWED_IMAGE_MIMES.has(att.mimeType) && typeof att.data === 'string' && att.data) {
                    parts.push({
                      type: 'image_url',
                      image_url: { url: `data:${att.mimeType};base64,${att.data}` },
                    });
                  }
                }
                return { role: 'user', content: parts };
              }
              return { role: m.role, content: text };
            }),
        ];
        upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model, stream: true, messages: formatted }),
          signal: controller.signal,
        });
      }

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '');
        let message = `${provider} returned HTTP ${upstream.status}.`;
        try {
          const parsed = JSON.parse(errBody);
          if (parsed?.error?.message) message = parsed.error.message;
        } catch {
          if (errBody) message = errBody.slice(0, 240);
        }
        throw new Error(message);
      }

      const reader = upstream.body?.getReader();
      if (!reader) throw new Error('Stream unavailable.');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const parsed = JSON.parse(data);
            if (provider === 'anthropic') {
              if (
                parsed?.type === 'content_block_delta' &&
                parsed?.delta?.type === 'text_delta' &&
                typeof parsed.delta.text === 'string'
              ) {
                sendDelta(parsed.delta.text);
              }
            } else {
              const delta = parsed?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                sendDelta(delta);
              }
            }
          } catch {
            // Skip malformed fragments
          }
        }
      }
      return { ok: true };
    } finally {
      if (requestId) activeStreams.delete(requestId);
    }
  });

  ipcMain.handle('opendive:openai-tts', async (_event, payload) => {
    const apiKey = typeof payload?.apiKey === 'string' ? payload.apiKey.trim() : '';
    const text = typeof payload?.text === 'string' ? payload.text.trim().slice(0, 3500) : '';
    const voice =
      typeof payload?.voice === 'string' && ALLOWED_OPENAI_VOICES.has(payload.voice)
        ? payload.voice
        : 'nova';

    if (!apiKey) throw new Error('Connect your OpenAI API key to use OpenAI Voice.');
    if (!text) throw new Error('Text is required to generate speech.');

    const res = await fetch(OPENAI_TTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: text,
        voice,
        response_format: 'mp3',
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let message = `OpenAI TTS returned HTTP ${res.status}.`;
      try {
        const parsed = JSON.parse(errBody);
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        if (errBody) message = errBody.slice(0, 200);
      }
      throw new Error(message);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    return {
      audioBase64: buf.toString('base64'),
      mimeType: 'audio/mpeg',
    };
  });
}

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: 'OpenDive',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#0B0F17',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow microphone permission for Skydive live voice mode and dictation
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(
      permission === 'media' ||
        permission === 'audioCapture' ||
        permission === 'clipboard-read'
    );
  });

  // Open external links in the user's system browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.OPENDIVE_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadURL(`${APP_ORIGIN}/`);
  }
}

app.whenReady().then(() => {
  registerAppProtocol();
  installLoopbackCorsFix();
  registerIpcHandlers();
  buildAppMenu();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
