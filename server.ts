import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Shared Gemini client for general chat (Interactions API)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta Gemini client for TTS and audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_GEMINI_CHAT_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
]);

const ALLOWED_TTS_VOICES = new Set([
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Zephyr',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
]);

const EXTERNAL_PROVIDER_URLS = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
} as const;

type ExternalProviderId = keyof typeof EXTERNAL_PROVIDER_URLS;

interface IncomingAttachment {
  mimeType: string;
  data: string; // base64 without data: prefix
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

function sendSseEvent(res: Response, payload: unknown) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'An unexpected server error occurred.';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Lightweight capability check (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      ttsModels: ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'],
      chatModels: ['gemini-helium', 'gemini-3.5-flash-lite'],
    });
  });

  // Built-in Gemini streaming chat route via Interactions API
  app.post('/api/chat', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      messages?: IncomingMessage[];
      model?: string;
      systemInstruction?: string;
    };

    const messages = Array.isArray(body?.messages) ? body.messages.slice(-40) : [];
    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const requestedModel =
      typeof body.model === 'string' && ALLOWED_GEMINI_CHAT_MODELS.has(body.model)
        ? body.model
        : 'gemini-helium';

    const systemInstruction =
      typeof body.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 4000)
        : 'You are OpenDive, a crisp, warm, thoughtful AI assistant. Be direct, natural, and conversational. Format longer answers cleanly with Markdown.';

    // Build stateless multi-turn input steps
    const steps: Array<Record<string, unknown>> = [];
    for (const msg of messages) {
      if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue;
      const text = typeof msg.content === 'string' ? msg.content.slice(0, 24000) : '';
      const contentBlocks: Array<Record<string, unknown>> = [];

      if (msg.role === 'user' && Array.isArray(msg.attachments)) {
        for (const att of msg.attachments.slice(0, 4)) {
          if (
            att &&
            typeof att.mimeType === 'string' &&
            ALLOWED_IMAGE_MIMES.has(att.mimeType) &&
            typeof att.data === 'string' &&
            att.data.length > 0 &&
            att.data.length < 8_000_000
          ) {
            contentBlocks.push({
              type: 'image',
              mime_type: att.mimeType,
              data: att.data,
            });
          }
        }
      }

      if (text.length > 0 || contentBlocks.length === 0) {
        contentBlocks.push({ type: 'text', text: text || ' ' });
      }

      steps.push({
        type: msg.role === 'user' ? 'user_input' : 'model_output',
        content: contentBlocks,
      });
    }

    if (steps.length === 0) {
      res.status(400).json({ error: 'No valid messages provided.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    try {
      const stream = await ai.interactions.create({
        model: requestedModel,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        input: steps as any,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: requestedModel === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (closed) break;
        if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
          sendSseEvent(res, { delta: event.delta.text });
        }
      }
      if (!closed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      if (!closed) {
        sendSseEvent(res, { error: getErrorMessage(err) });
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }
  });

  // Gemini Text-to-Speech route (unary WAV returned directly — no extra header added)
  app.post('/api/tts', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      mode?: 'single' | 'dialogue';
      text?: string;
      voice?: string;
      style?: string;
      expressive?: boolean;
      turns?: Array<{
        speaker?: string;
        text?: string;
        style?: string;
        voice?: string;
      }>;
    };

    try {
      if (body?.mode === 'dialogue') {
        const rawTurns = Array.isArray(body.turns) ? body.turns.slice(0, 12) : [];
        const validTurns = rawTurns.filter(
          (t) => t && typeof t.text === 'string' && t.text.trim().length > 0
        );
        if (validTurns.length === 0) {
          res.status(400).json({ error: 'Add at least one dialogue line to generate speech.' });
          return;
        }

        const speakerMap = new Map<string, string>();
        const inputBlocks = validTurns.map((t, idx) => {
          const speakerName =
            typeof t.speaker === 'string' && t.speaker.trim().length > 0
              ? t.speaker.trim().slice(0, 32)
              : idx % 2 === 0
                ? 'Host'
                : 'Guest';
          const voice =
            typeof t.voice === 'string' && ALLOWED_TTS_VOICES.has(t.voice)
              ? t.voice
              : idx % 2 === 0
                ? 'Puck'
                : 'Kore';
          if (!speakerMap.has(speakerName)) {
            speakerMap.set(speakerName, voice);
          }
          const style =
            typeof t.style === 'string' && t.style.trim().length > 0
              ? t.style.trim().slice(0, 160)
              : 'Natural conversational podcast host';

          return {
            type: 'text' as const,
            text: `${speakerName}: ${t.text!.trim().slice(0, 1200)}`,
            annotations: [
              {
                type: 'speech_metadata' as const,
                speaker: speakerName,
                style,
              },
            ],
          };
        });

        const speakers = Array.from(speakerMap.entries()).map(([speaker, voice]) => ({
          speaker,
          voice,
        }));

        const interaction = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-tts',
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          input: inputBlocks as any,
          response_format: { type: 'audio' },
          generation_config: {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            speech_config: { speakers } as any,
          },
          store: false,
        });

        const audio = interaction.output_audio;
        if (!audio?.data) {
          res.status(502).json({ error: 'No audio was returned by the TTS model.' });
          return;
        }

        res.json({
          audioBase64: audio.data,
          mimeType: audio.mime_type || 'audio/wav',
          model: 'gemini-3.8-flash-tts',
        });
        return;
      }

      // Single-speaker narration
      const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 3500) : '';
      if (!text) {
        res.status(400).json({ error: 'Text is required to generate speech.' });
        return;
      }

      const voice =
        typeof body?.voice === 'string' && ALLOWED_TTS_VOICES.has(body.voice)
          ? body.voice
          : 'Kore';

      const style =
        typeof body?.style === 'string' && body.style.trim().length > 0
          ? body.style.trim().slice(0, 180)
          : '';

      const useExpressive = Boolean(body?.expressive);
      const model = useExpressive ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';

      const interaction = await audioAi.interactions.create({
        model,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        input: [
          {
            type: 'text',
            text,
            ...(style
              ? {
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style,
                    },
                  ],
                }
              : {}),
          },
        ] as any,
        response_format: { type: 'audio' },
        generation_config: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          speech_config: [
            {
              language: 'en-US',
              voice,
            },
          ] as any,
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio was returned by the TTS model.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        model,
      });
    } catch (err) {
      res.status(502).json({ error: getErrorMessage(err) });
    }
  });

  // Audio transcription via Gemini 3.5 Transcribe
  app.post('/api/transcribe', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const body = req.body as { audioBase64?: string; mimeType?: string };
    const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.split(';')[0].trim() : '';
    const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/webm';
    const data = typeof body?.audioBase64 === 'string' ? body.audioBase64 : '';

    if (!data || data.length > 10_000_000) {
      res.status(400).json({ error: 'Valid recorded audio is required.' });
      return;
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: 'Transcribe this speech accurately. Return only the spoken words without extra commentary.',
          },
        ],
        store: false,
      });

      res.json({ text: (interaction.output_text ?? '').trim() });
    } catch (err) {
      res.status(502).json({ error: getErrorMessage(err) });
    }
  });

  // Allowlisted external cloud provider streaming proxy (never accepts arbitrary URLs)
  app.post('/api/external/chat', async (req: Request, res: Response) => {
    const body = req.body as {
      provider?: string;
      apiKey?: string;
      model?: string;
      systemInstruction?: string;
      messages?: IncomingMessage[];
    };

    const provider = body?.provider as ExternalProviderId;
    if (!provider || !(provider in EXTERNAL_PROVIDER_URLS)) {
      res.status(400).json({ error: 'Unsupported external provider.' });
      return;
    }

    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 400) {
      res.status(400).json({ error: `Enter your ${provider} API key in Providers to connect.` });
      return;
    }

    const model = typeof body?.model === 'string' ? body.model.trim().slice(0, 120) : '';
    if (!model) {
      res.status(400).json({ error: 'Model ID is required.' });
      return;
    }

    const messages = Array.isArray(body?.messages) ? body.messages.slice(-40) : [];
    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const systemInstruction =
      typeof body?.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 4000)
        : 'You are OpenDive, a crisp, warm, thoughtful AI assistant.';

    const url = EXTERNAL_PROVIDER_URLS[provider];

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      let upstream: globalThis.Response;

      if (provider === 'anthropic') {
        const anthropicMessages = messages
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({
            role: m.role,
            content: typeof m.content === 'string' ? m.content.slice(0, 24000) : '',
          }));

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
            messages: anthropicMessages,
          }),
          signal: controller.signal,
        });
      } else {
        // OpenAI / OpenRouter compatible format
        const formattedMessages = [
          { role: 'system', content: systemInstruction },
          ...messages
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .map((m) => {
              const text = typeof m.content === 'string' ? m.content.slice(0, 24000) : '';
              if (
                m.role === 'user' &&
                Array.isArray(m.attachments) &&
                m.attachments.length > 0
              ) {
                const parts: Array<Record<string, unknown>> = [];
                if (text) parts.push({ type: 'text', text });
                for (const att of m.attachments.slice(0, 4)) {
                  if (ALLOWED_IMAGE_MIMES.has(att.mimeType) && att.data) {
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

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        };
        if (provider === 'openrouter') {
          headers['X-Title'] = 'OpenDive';
        }

        upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            stream: true,
            messages: formattedMessages,
          }),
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
        sendSseEvent(res, { error: message });
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      const reader = upstream.body?.getReader();
      if (!reader) {
        sendSseEvent(res, { error: 'Upstream stream unavailable.' });
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload);
            if (provider === 'anthropic') {
              if (
                parsed?.type === 'content_block_delta' &&
                parsed?.delta?.type === 'text_delta' &&
                typeof parsed.delta.text === 'string'
              ) {
                sendSseEvent(res, { delta: parsed.delta.text });
              }
            } else {
              const delta = parsed?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                sendSseEvent(res, { delta });
              }
            }
          } catch {
            // Skip malformed SSE fragments
          }
        }
      }

      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      if (!controller.signal.aborted) {
        sendSseEvent(res, { error: getErrorMessage(err) });
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }
  });

  // Allowlisted external OpenAI TTS route (never accepts arbitrary URLs or logs keys)
  app.post('/api/external/tts', async (req: Request, res: Response) => {
    const body = req.body as {
      apiKey?: string;
      text?: string;
      voice?: string;
    };

    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 3500) : '';
    const allowedVoices = new Set(['alloy', 'nova', 'echo', 'fable', 'onyx', 'shimmer']);
    const voice =
      typeof body?.voice === 'string' && allowedVoices.has(body.voice) ? body.voice : 'nova';

    if (!apiKey || apiKey.length > 400) {
      res.status(400).json({ error: 'Connect your OpenAI API key in Providers to use OpenAI Voice.' });
      return;
    }
    if (!text) {
      res.status(400).json({ error: 'Text is required to generate speech.' });
      return;
    }

    try {
      const upstream = await fetch('https://api.openai.com/v1/audio/speech', {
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

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '');
        let message = `OpenAI TTS returned HTTP ${upstream.status}.`;
        try {
          const parsed = JSON.parse(errBody);
          if (parsed?.error?.message) message = parsed.error.message;
        } catch {
          if (errBody) message = errBody.slice(0, 200);
        }
        res.status(502).json({ error: message });
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.json({
        audioBase64: buf.toString('base64'),
        mimeType: 'audio/mpeg',
        model: 'tts-1',
      });
    } catch (err) {
      res.status(502).json({ error: getErrorMessage(err) });
    }
  });

  // Mount Vite middlewares in development, or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OpenDive server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start OpenDive server:', err);
  process.exit(1);
});
