const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('openDiveDesktop', {
  isDesktop: true,
  platform: process.platform,
  version: '1.0.0',

  async streamExternalChat(payload, onDelta, signal) {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const handleDelta = (_event, data) => {
      if (data?.requestId === requestId && typeof data.delta === 'string') {
        onDelta(data.delta);
      }
    };

    const handleAbort = () => {
      ipcRenderer.invoke('opendive:chat-abort', requestId).catch(() => {});
    };

    ipcRenderer.on('opendive:chat-delta', handleDelta);
    if (signal) {
      if (signal.aborted) {
        ipcRenderer.removeListener('opendive:chat-delta', handleDelta);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    try {
      await ipcRenderer.invoke('opendive:chat-stream', { ...payload, requestId });
    } finally {
      ipcRenderer.removeListener('opendive:chat-delta', handleDelta);
      if (signal) signal.removeEventListener('abort', handleAbort);
    }
  },

  requestOpenAiTts(payload) {
    return ipcRenderer.invoke('opendive:openai-tts', payload);
  },
});
