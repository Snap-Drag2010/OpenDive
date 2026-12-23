export interface OpenDiveDesktopBridge {
  isDesktop: boolean;
  platform: string;
  version: string;
  streamExternalChat: (
    payload: {
      provider: 'openai' | 'anthropic' | 'openrouter';
      apiKey: string;
      model: string;
      systemInstruction: string;
      messages: Array<{
        role: 'user' | 'assistant';
        content: string;
        attachments?: Array<{ mimeType: string; data: string }>;
      }>;
    },
    onDelta: (chunk: string) => void,
    signal?: AbortSignal
  ) => Promise<void>;
  requestOpenAiTts: (payload: {
    apiKey: string;
    text: string;
    voice: string;
  }) => Promise<{ audioBase64: string; mimeType: string }>;
}

declare global {
  interface Window {
    openDiveDesktop?: OpenDiveDesktopBridge;
  }
}

export function isDesktopMode(): boolean {
  return typeof window !== 'undefined' && Boolean(window.openDiveDesktop?.isDesktop);
}

export function getDesktopPlatform(): string {
  return typeof window !== 'undefined' ? window.openDiveDesktop?.platform || 'web' : 'web';
}

export function isLoopbackUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}
