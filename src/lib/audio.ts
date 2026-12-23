import type { GeminiVoiceName, OpenAiVoiceName, VoiceSettings } from '../types';
import { isDesktopMode, isLoopbackUrl } from './runtime';

export interface ActiveAudioController {
  stop: () => void;
}

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function downloadBase64Audio(
  base64: string,
  filename: string,
  mimeType = 'audio/wav'
) {
  const blob = base64ToBlob(base64, mimeType);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Strip heavy markdown syntax before speaking aloud so TTS sounds natural.
 */
export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface GeneratedAudioResponse {
  audioBase64: string;
  mimeType: string;
  model?: string;
}

export async function requestGeminiTts(params: {
  text: string;
  voice: GeminiVoiceName;
  style?: string;
  expressive?: boolean;
  signal?: AbortSignal;
}): Promise<GeneratedAudioResponse> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'single',
      text: params.text,
      voice: params.voice,
      style: params.style,
      expressive: params.expressive,
    }),
    signal: params.signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.audioBase64) {
    throw new Error(data?.error || 'Could not generate speech audio.');
  }
  return data as GeneratedAudioResponse;
}

export async function requestGeminiDialogueTts(params: {
  turns: Array<{ speaker: string; voice: GeminiVoiceName; style: string; text: string }>;
  signal?: AbortSignal;
}): Promise<GeneratedAudioResponse> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'dialogue',
      turns: params.turns,
    }),
    signal: params.signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.audioBase64) {
    throw new Error(data?.error || 'Could not generate dialogue audio.');
  }
  return data as GeneratedAudioResponse;
}

export async function requestOpenAiTts(params: {
  apiKey: string;
  text: string;
  voice: OpenAiVoiceName;
  signal?: AbortSignal;
}): Promise<GeneratedAudioResponse> {
  if (!params.apiKey.trim()) {
    throw new Error('Connect your OpenAI API key in Providers & Models to use OpenAI Voice.');
  }

  if (isDesktopMode() && window.openDiveDesktop) {
    const out = await window.openDiveDesktop.requestOpenAiTts({
      apiKey: params.apiKey,
      text: params.text,
      voice: params.voice,
    });
    return { audioBase64: out.audioBase64, mimeType: out.mimeType, model: 'tts-1' };
  }

  const res = await fetch('/api/external/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: params.apiKey,
      text: params.text,
      voice: params.voice,
    }),
    signal: params.signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.audioBase64) {
    throw new Error(data?.error || 'Could not generate OpenAI speech audio.');
  }
  return data as GeneratedAudioResponse;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio data.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Call a user-hosted local Piper HTTP server (strictly loopback localhost / 127.0.0.1).
 * Works with standard Piper HTTP wrappers accepting POST JSON { text } or GET ?text=...
 */
export async function requestLocalPiperTts(params: {
  baseUrl: string;
  text: string;
  signal?: AbortSignal;
}): Promise<GeneratedAudioResponse> {
  const clean = (params.baseUrl || 'http://localhost:5000').trim().replace(/\/+$/, '');
  if (!isLoopbackUrl(clean)) {
    throw new Error('Local Piper URL must point to localhost or 127.0.0.1.');
  }

  let res: Response;
  try {
    res = await fetch(clean, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: params.text }),
      signal: params.signal,
    });
  } catch {
    throw new Error(`Could not reach local Piper server at ${clean}.`);
  }

  if (!res.ok) {
    throw new Error(`Local Piper server returned HTTP ${res.status}.`);
  }

  const blob = await res.blob();
  const base64 = await blobToBase64(blob);
  return {
    audioBase64: base64,
    mimeType: blob.type || 'audio/wav',
    model: 'piper-local',
  };
}

/**
 * Play unary audio (Gemini WAV, OpenAI MP3, or local Piper WAV) directly without adding headers.
 */
export function playWavBase64(
  audioBase64: string,
  mimeType = 'audio/wav',
  options?: {
    rate?: number;
    onAmplitude?: (level: number) => void;
    onEnded?: () => void;
    onError?: (err: Error) => void;
  }
): ActiveAudioController {
  const blob = base64ToBlob(audioBase64, mimeType || 'audio/wav');
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = options?.rate ?? 1;

  let rafId = 0;
  let audioCtx: AudioContext | null = null;
  let stopped = false;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    audio.pause();
    audio.src = '';
    URL.revokeObjectURL(url);
    options?.onAmplitude?.(0);
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  if (options?.onAmplitude) {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(audio);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (stopped) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const avg = sum / dataArray.length / 255;
        options.onAmplitude?.(Math.min(1, avg * 2.2));
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      // Fallback gracefully if AudioContext metering is unavailable
    }
  }

  audio.onended = () => {
    cleanup();
    options?.onEnded?.();
  };

  audio.onerror = () => {
    cleanup();
    options?.onError?.(new Error('Audio playback failed.'));
  };

  audio.play().catch((err) => {
    cleanup();
    options?.onError?.(err instanceof Error ? err : new Error('Playback blocked by browser.'));
  });

  return { stop: cleanup };
}

/**
 * 100% free local browser / OS speech synthesis (works offline on Mac & Windows).
 */
export function speakLocalSpeech(
  text: string,
  settings: VoiceSettings,
  callbacks?: {
    onAmplitude?: (level: number) => void;
    onEnded?: () => void;
  }
): ActiveAudioController {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks?.onEnded?.();
    return { stop: () => {} };
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = settings.speechRate || 1;
  if (settings.localVoiceURI) {
    const matched = window.speechSynthesis
      .getVoices()
      .find((v) => v.voiceURI === settings.localVoiceURI);
    if (matched) utterance.voice = matched;
  }

  let timer: number | undefined;
  let stopped = false;

  const finish = () => {
    if (stopped) return;
    stopped = true;
    if (timer) window.clearInterval(timer);
    callbacks?.onAmplitude?.(0);
    callbacks?.onEnded?.();
  };

  utterance.onstart = () => {
    if (callbacks?.onAmplitude) {
      let phase = 0;
      timer = window.setInterval(() => {
        phase += 0.35;
        const level = 0.25 + 0.38 * Math.abs(Math.sin(phase) * Math.cos(phase * 0.43));
        callbacks.onAmplitude?.(level);
      }, 60);
    }
  };
  utterance.onend = finish;
  utterance.onerror = finish;

  window.speechSynthesis.speak(utterance);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (timer) window.clearInterval(timer);
      window.speechSynthesis.cancel();
      callbacks?.onAmplitude?.(0);
    },
  };
}

/**
 * Transcribe recorded audio via:
 * 1) User-configured local Whisper server (OpenAI-compatible loopback /v1/audio/transcriptions)
 * 2) Hosted Gemini 3.5 Transcribe (web mode)
 */
export async function transcribeAudioBlob(
  blob: Blob,
  voiceSettings?: VoiceSettings
): Promise<string> {
  if (voiceSettings?.useLocalWhisper) {
    const clean = (voiceSettings.localWhisperUrl || 'http://localhost:8000')
      .trim()
      .replace(/\/+$/, '');
    if (!isLoopbackUrl(clean)) {
      throw new Error('Local Whisper URL must point to localhost or 127.0.0.1.');
    }

    const form = new FormData();
    const ext = blob.type.includes('wav') ? 'wav' : blob.type.includes('mp4') ? 'm4a' : 'webm';
    form.append('file', blob, `recording.${ext}`);
    form.append('model', 'whisper-1');

    let res: Response;
    try {
      res = await fetch(`${clean}/v1/audio/transcriptions`, {
        method: 'POST',
        body: form,
      });
    } catch {
      throw new Error(
        `Could not reach local Whisper server at ${clean}. Start it or switch off Local Whisper in Voice Studio.`
      );
    }

    if (!res.ok) {
      throw new Error(`Local Whisper returned HTTP ${res.status}.`);
    }
    const data = await res.json().catch(() => ({}));
    return String(data?.text ?? '').trim();
  }

  if (isDesktopMode()) {
    throw new Error(
      'In standalone desktop mode, use Voice Mode (built-in OS speech recognition) or enable Local Whisper in Voice Studio.'
    );
  }

  const base64 = await blobToBase64(blob);
  const res = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64: base64,
      mimeType: blob.type || 'audio/webm',
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Audio transcription failed.');
  }
  return (data?.text ?? '').trim();
}
