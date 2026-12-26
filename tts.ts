import { useCallback, useEffect, useRef, useState } from 'react';

export interface VoicePreset {
  id: string;
  name: string;
  note: string;
}

export const VOICE_PRESETS: VoicePreset[] = [
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', note: 'Warm & clear guide' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', note: 'Calm & friendly' },
  { id: 'N2lVS1w4EtoT3dr4eOWO', name: 'Callum', note: 'Crisp floor directions' },
  { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice', note: 'Articulate narrator' },
];

const VOICE_ID_KEY = 'mascon_tts_voice_id_v1';
const AUTO_SPEAK_KEY = 'mascon_tts_auto_speak_v1';

export function loadSavedVoiceId(fallback = 'JBFqnCBsd6RMkjVDRZzb'): string {
  try {
    const val = window.localStorage.getItem(VOICE_ID_KEY);
    if (val && /^[a-zA-Z0-9_-]{8,64}$/.test(val)) return val;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveVoiceId(voiceId: string): void {
  try {
    window.localStorage.setItem(VOICE_ID_KEY, voiceId.trim());
  } catch {
    // ignore
  }
}

export function loadSavedAutoSpeak(): boolean {
  try {
    return window.localStorage.getItem(AUTO_SPEAK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAutoSpeak(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_SPEAK_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export interface VoicePlayerController {
  speakingId: string | null;
  loadingId: string | null;
  error: string | null;
  configured: boolean;
  voiceId: string;
  autoSpeak: boolean;
  setVoiceId: (id: string) => void;
  setAutoSpeak: (enabled: boolean) => void;
  speak: (id: string, text: string, overrideVoiceId?: string) => Promise<void>;
  stop: () => void;
  clearError: () => void;
}

export interface UseVoicePlayerOptions {
  onPlaybackStarted?: () => void;
}

export function useVoicePlayer(options?: UseVoicePlayerOptions): VoicePlayerController {
  const [configured, setConfigured] = useState(false);
  const [voiceId, setVoiceIdState] = useState<string>(() => loadSavedVoiceId());
  const [autoSpeak, setAutoSpeakState] = useState<boolean>(() => loadSavedAutoSpeak());
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onPlaybackStartedRef = useRef(options?.onPlaybackStarted);
  useEffect(() => {
    onPlaybackStartedRef.current = options?.onPlaybackStarted;
  }, [options?.onPlaybackStarted]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/tts/status')
      .then((res) => res.json())
      .then((data: { configured?: boolean; defaultVoiceId?: string }) => {
        if (!active) return;
        setConfigured(Boolean(data.configured));
        if (data.defaultVoiceId) {
          setVoiceIdState((curr) => loadSavedVoiceId(data.defaultVoiceId || curr));
        }
      })
      .catch(() => {
        if (active) setConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cleanupAudio = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    cleanupAudio();
    setLoadingId(null);
    setSpeakingId(null);
  }, [cleanupAudio]);

  useEffect(() => {
    return () => cleanupAudio();
  }, [cleanupAudio]);

  const setVoiceId = useCallback((id: string) => {
    const trimmed = id.trim();
    setVoiceIdState(trimmed);
    saveVoiceId(trimmed);
  }, []);

  const setAutoSpeak = useCallback((enabled: boolean) => {
    setAutoSpeakState(enabled);
    saveAutoSpeak(enabled);
  }, []);

  const speak = useCallback(
    async (id: string, text: string, overrideVoiceId?: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;

      // Toggle off if the same item is already playing/loading
      if (speakingId === id || loadingId === id) {
        stop();
        return;
      }

      stop();
      setError(null);
      setLoadingId(id);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: cleaned,
            voiceId: (overrideVoiceId ?? voiceId).trim(),
          }),
        });

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `Speech request failed (${res.status}).`);
        }

        const blob = await res.blob();
        if (controller.signal.aborted) return;

        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;

        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onended = () => {
          cleanupAudio();
          setSpeakingId(null);
        };
        audio.onerror = () => {
          cleanupAudio();
          setSpeakingId(null);
          setError('Could not play audio on this device.');
        };

        setLoadingId(null);
        setSpeakingId(id);
        await audio.play();
        if (id !== 'voice-test') {
          onPlaybackStartedRef.current?.();
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        cleanupAudio();
        setLoadingId(null);
        setSpeakingId(null);
        setError(err instanceof Error ? err.message : 'Unable to generate speech.');
      }
    },
    [cleanupAudio, loadingId, speakingId, stop, voiceId]
  );

  return {
    speakingId,
    loadingId,
    error,
    configured,
    voiceId,
    autoSpeak,
    setVoiceId,
    setAutoSpeak,
    speak,
    stop,
    clearError: () => setError(null),
  };
}
