export type ProviderId =
  | 'gemini'
  | 'ollama'
  | 'lmstudio'
  | 'openai'
  | 'anthropic'
  | 'openrouter';

export type VoiceEngine =
  | 'gemini-lite'
  | 'gemini-expressive'
  | 'openai-tts'
  | 'local-piper'
  | 'local';

export type GeminiVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export type OpenAiVoiceName = 'nova' | 'alloy' | 'echo' | 'fable' | 'onyx' | 'shimmer';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // raw base64 without data: prefix
  previewUrl: string; // data URL for rendering
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  provider?: ProviderId;
  model?: string;
  attachments?: Attachment[];
  error?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
  provider: ProviderId;
  model: string;
}

export interface ProviderConfig {
  activeProvider: ProviderId;
  activeModel: string;
  ollamaUrl: string;
  ollamaModels: string[];
  lmstudioUrl: string;
  lmstudioModels: string[];
  openaiKey: string;
  openaiModel: string;
  anthropicKey: string;
  anthropicModel: string;
  openrouterKey: string;
  openrouterModel: string;
  systemPrompt: string;
}

export interface VoiceSettings {
  engine: VoiceEngine;
  geminiVoice: GeminiVoiceName;
  openaiVoice: OpenAiVoiceName;
  voiceStyle: string;
  localVoiceURI: string;
  localWhisperUrl: string;
  useLocalWhisper: boolean;
  localPiperUrl: string;
  speechRate: number;
  autoSpeakInVoiceMode: boolean;
}

export const GEMINI_VOICES: Array<{
  name: GeminiVoiceName;
  tone: string;
}> = [
  { name: 'Kore', tone: 'Warm, clear & natural' },
  { name: 'Zephyr', tone: 'Bright, airy & relaxed' },
  { name: 'Puck', tone: 'Energetic & expressive' },
  { name: 'Charon', tone: 'Deep, calm & composed' },
  { name: 'Fenrir', tone: 'Crisp, resonant & grounded' },
];

export const OPENAI_VOICES: Array<{
  name: OpenAiVoiceName;
  tone: string;
}> = [
  { name: 'nova', tone: 'Bright, warm & friendly' },
  { name: 'alloy', tone: 'Balanced & versatile' },
  { name: 'echo', tone: 'Clear & conversational' },
  { name: 'fable', tone: 'Expressive storyteller' },
  { name: 'onyx', tone: 'Deep & calm' },
  { name: 'shimmer', tone: 'Soft & airy' },
];

export const PROVIDER_META: Record<
  ProviderId,
  {
    name: string;
    shortName: string;
    category: 'Built-in' | 'Local (Free)' | 'Connected';
    description: string;
    defaultModels: string[];
  }
> = {
  gemini: {
    name: 'Gemini (Built-in)',
    shortName: 'Gemini',
    category: 'Built-in',
    description: 'Ready immediately with multimodal chat and Gemini TTS voice synthesis.',
    defaultModels: ['gemini-helium', 'gemini-3.5-flash-lite'],
  },
  ollama: {
    name: 'Ollama (Local)',
    shortName: 'Ollama',
    category: 'Local (Free)',
    description: 'Run Llama, Qwen, Mistral, or Gemma 100% free and offline on your computer.',
    defaultModels: ['llama3.2', 'qwen2.5:7b', 'gemma3', 'mistral'],
  },
  lmstudio: {
    name: 'LM Studio (Local)',
    shortName: 'LM Studio',
    category: 'Local (Free)',
    description: 'Connect to the local OpenAI-compatible server running in LM Studio.',
    defaultModels: ['local-model'],
  },
  openai: {
    name: 'OpenAI (ChatGPT)',
    shortName: 'OpenAI',
    category: 'Connected',
    description: 'Connect your OpenAI account key for GPT-4o, GPT-4o mini, and optional OpenAI TTS.',
    defaultModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    shortName: 'Claude',
    category: 'Connected',
    description: 'Connect your Anthropic key for Claude Sonnet and Haiku models.',
    defaultModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
  },
  openrouter: {
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    category: 'Connected',
    description: 'Access hundreds of open and commercial models through a single key.',
    defaultModels: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-sonnet',
      'meta-llama/llama-3.3-70b-instruct',
    ],
  },
};

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  activeProvider: 'gemini',
  activeModel: 'gemini-helium',
  ollamaUrl: 'http://localhost:11434',
  ollamaModels: [],
  lmstudioUrl: 'http://localhost:1234',
  lmstudioModels: [],
  openaiKey: '',
  openaiModel: 'gpt-4o-mini',
  anthropicKey: '',
  anthropicModel: 'claude-sonnet-4-20250514',
  openrouterKey: '',
  openrouterModel: 'openai/gpt-4o-mini',
  systemPrompt:
    'You are OpenDive, a crisp, warm, thoughtful AI assistant. Be clear, direct, and natural. In voice conversations, keep answers concise and conversational.',
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  engine: 'gemini-lite',
  geminiVoice: 'Kore',
  openaiVoice: 'nova',
  voiceStyle: 'Warm, natural, relaxed conversational assistant',
  localVoiceURI: '',
  localWhisperUrl: 'http://localhost:8000',
  useLocalWhisper: false,
  localPiperUrl: 'http://localhost:5000',
  speechRate: 1,
  autoSpeakInVoiceMode: true,
};
