import {
  DEFAULT_PROVIDER_CONFIG,
  DEFAULT_VOICE_SETTINGS,
  type Conversation,
  type ProviderConfig,
  type VoiceSettings,
} from '../types';

const KEYS = {
  conversations: 'opendive_conversations_v1',
  providerConfig: 'opendive_provider_config_v1',
  voiceSettings: 'opendive_voice_settings_v1',
  theme: 'opendive_theme_v1',
};

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(KEYS.conversations);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]) {
  try {
    // Strip heavy preview image data URLs only if storage quota is tight
    localStorage.setItem(KEYS.conversations, JSON.stringify(conversations));
  } catch {
    try {
      const slim = conversations.map((c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          ...m,
          attachments: m.attachments?.map((a) => ({
            ...a,
            data: '',
            previewUrl: '',
          })),
        })),
      }));
      localStorage.setItem(KEYS.conversations, JSON.stringify(slim));
    } catch {
      // Ignore quota failures gracefully
    }
  }
}

export function loadProviderConfig(): ProviderConfig {
  try {
    const raw = localStorage.getItem(KEYS.providerConfig);
    if (!raw) return DEFAULT_PROVIDER_CONFIG;
    return { ...DEFAULT_PROVIDER_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROVIDER_CONFIG;
  }
}

export function saveProviderConfig(config: ProviderConfig) {
  try {
    localStorage.setItem(KEYS.providerConfig, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(KEYS.voiceSettings);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    return { ...DEFAULT_VOICE_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

export function saveVoiceSettings(settings: VoiceSettings) {
  try {
    localStorage.setItem(KEYS.voiceSettings, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function loadTheme(): 'light' | 'dark' {
  try {
    const stored = localStorage.getItem(KEYS.theme);
    if (stored === 'dark' || stored === 'light') return stored;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: 'light' | 'dark') {
  try {
    localStorage.setItem(KEYS.theme, theme);
  } catch {
    // Ignore storage errors
  }
}
