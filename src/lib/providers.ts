import type { ChatMessage, ProviderConfig, ProviderId } from '../types';
import { isDesktopMode, isLoopbackUrl } from './runtime';

export interface StreamChatOptions {
  config: ProviderConfig;
  provider: ProviderId;
  model: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

function normalizeLocalUrl(raw: string, fallback: string): string {
  const trimmed = (raw || fallback).trim().replace(/\/+$/, '');
  if (!isLoopbackUrl(trimmed)) {
    return fallback;
  }
  return trimmed;
}

/**
 * Discover models running locally inside Ollama directly from the user's device.
 */
export async function detectOllamaModels(baseUrl: string): Promise<string[]> {
  const url = `${normalizeLocalUrl(baseUrl, 'http://localhost:11434')}/api/tags`;
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Ollama returned HTTP ${res.status}. Make sure Ollama is running.`);
  }
  const data = await res.json();
  const models: Array<{ name?: string }> = Array.isArray(data?.models) ? data.models : [];
  return models
    .map((m) => (typeof m?.name === 'string' ? m.name : ''))
    .filter(Boolean);
}

/**
 * Discover models loaded inside LM Studio directly from the user's device.
 */
export async function detectLmStudioModels(baseUrl: string): Promise<string[]> {
  const clean = normalizeLocalUrl(baseUrl, 'http://localhost:1234').replace(/\/v1$/, '');
  const res = await fetch(`${clean}/v1/models`, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`LM Studio returned HTTP ${res.status}. Enable the local server in LM Studio.`);
  }
  const data = await res.json();
  const models: Array<{ id?: string }> = Array.isArray(data?.data) ? data.data : [];
  return models
    .map((m) => (typeof m?.id === 'string' ? m.id : ''))
    .filter(Boolean);
}

/**
 * Unified streaming chat router supporting:
 * - Local Ollama / LM Studio (direct loopback in both web and desktop)
 * - Built-in Gemini (hosted web backend only)
 * - Connected OpenAI / Anthropic / OpenRouter (Electron IPC bridge on desktop, allowlisted server proxy on web)
 */
export async function streamChatCompletion(opts: StreamChatOptions): Promise<void> {
  const { config, provider, model, messages, signal, onDelta } = opts;

  const formattedMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
    attachments: m.attachments?.map((a) => ({
      mimeType: a.mimeType,
      data: a.data,
    })),
  }));

  // 1) Local Ollama (direct loopback, free & private)
  if (provider === 'ollama') {
    const base = normalizeLocalUrl(config.ollamaUrl, 'http://localhost:11434');
    const ollamaMessages = [
      { role: 'system', content: config.systemPrompt },
      ...formattedMessages.map((m) => ({ role: m.role, content: m.content })),
    ];

    let res: Response;
    try {
      res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: ollamaMessages,
          stream: true,
        }),
        signal,
      });
    } catch {
      throw new Error(
        `Could not reach Ollama at ${base}. Start Ollama and run "ollama pull ${model}".`
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `Ollama returned HTTP ${res.status}.`);
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Ollama response stream unavailable.');
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed);
          const content = parsed?.message?.content;
          if (typeof content === 'string' && content.length > 0) {
            onDelta(content);
          }
          if (parsed?.error) throw new Error(String(parsed.error));
        } catch (err) {
          if (err instanceof Error && trimmed.includes('"error"')) throw err;
        }
      }
    }
    return;
  }

  // 2) Local LM Studio (direct loopback OpenAI-compatible server)
  if (provider === 'lmstudio') {
    const clean = normalizeLocalUrl(config.lmstudioUrl, 'http://localhost:1234').replace(/\/v1$/, '');
    let res: Response;
    try {
      res = await fetch(`${clean}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [
            { role: 'system', content: config.systemPrompt },
            ...formattedMessages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
        signal,
      });
    } catch {
      throw new Error(
        `Could not reach LM Studio at ${clean}. Start the local server inside LM Studio and load a model.`
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `LM Studio returned HTTP ${res.status}.`);
    }

    await consumeOpenAiSseStream(res, onDelta);
    return;
  }

  // 3) Built-in Gemini (hosted web backend only)
  if (provider === 'gemini') {
    if (isDesktopMode()) {
      throw new Error(
        'In the standalone desktop app, choose a free local model (Ollama or LM Studio) or connect OpenAI, Claude, or OpenRouter in Providers & Models.'
      );
    }

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        systemInstruction: config.systemPrompt,
        messages: formattedMessages,
      }),
      signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `Server returned HTTP ${res.status}.`);
    }

    await consumeAppSseStream(res, onDelta);
    return;
  }

  // 4) Connected external cloud providers (OpenAI / Anthropic / OpenRouter)
  const apiKey =
    provider === 'openai'
      ? config.openaiKey
      : provider === 'anthropic'
        ? config.anthropicKey
        : config.openrouterKey;

  if (!apiKey.trim()) {
    throw new Error(`Add your ${provider} API key inside Providers & Models to use this model.`);
  }

  // Standalone Electron desktop: stream through secure allowlisted main-process IPC bridge
  if (isDesktopMode() && window.openDiveDesktop) {
    await window.openDiveDesktop.streamExternalChat(
      {
        provider,
        apiKey,
        model,
        systemInstruction: config.systemPrompt,
        messages: formattedMessages,
      },
      onDelta,
      signal
    );
    return;
  }

  // Web mode: route through allowlisted Express server proxy
  const res = await fetch('/api/external/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider,
      apiKey,
      model,
      systemInstruction: config.systemPrompt,
      messages: formattedMessages,
    }),
    signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `${provider} request failed (HTTP ${res.status}).`);
  }

  await consumeAppSseStream(res, onDelta);
}

async function consumeAppSseStream(res: Response, onDelta: (chunk: string) => void) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Response stream unavailable.');
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed?.error) throw new Error(String(parsed.error));
        if (typeof parsed?.delta === 'string' && parsed.delta.length > 0) {
          onDelta(parsed.delta);
        }
      } catch (err) {
        if (err instanceof Error && payload.includes('"error"')) throw err;
      }
    }
  }
}

async function consumeOpenAiSseStream(res: Response, onDelta: (chunk: string) => void) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Response stream unavailable.');
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          onDelta(delta);
        }
      } catch {
        // Ignore partial frames
      }
    }
  }
}
