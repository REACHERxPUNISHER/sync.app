import { useEffect, useState } from 'react';
import { Square, Volume2, X } from 'lucide-react';
import { VOICE_PRESETS, type VoicePlayerController } from '../lib/tts.ts';

interface VoiceSettingsModalProps {
  open: boolean;
  onClose: () => void;
  voicePlayer: VoicePlayerController;
}

export function VoiceSettingsModal({
  open,
  onClose,
  voicePlayer,
}: VoiceSettingsModalProps) {
  const [customVoiceId, setCustomVoiceId] = useState(voicePlayer.voiceId);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCustomVoiceId(voicePlayer.voiceId);
      setValidationError(null);
    }
  }, [open, voicePlayer.voiceId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isTesting =
    voicePlayer.loadingId === 'voice-test' || voicePlayer.speakingId === 'voice-test';

  const handleSaveVoice = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customVoiceId.trim();
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) {
      setValidationError('Enter a valid ElevenLabs Voice ID (8–64 letters, numbers, or dashes).');
      return;
    }
    setValidationError(null);
    voicePlayer.setVoiceId(trimmed);
    onClose();
  };

  const handleTestVoice = () => {
    const trimmed = customVoiceId.trim();
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) {
      setValidationError('Enter a valid Voice ID before testing.');
      return;
    }
    setValidationError(null);
    if (isTesting) {
      voicePlayer.stop();
      return;
    }
    void voicePlayer.speak(
      'voice-test',
      'Head down to North Building Hall B1, pass the main aisle, and look for Booth 432 on your left.',
      trimmed
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-ink/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Voice Settings"
        className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-line bg-surface p-6 space-y-5 shadow-2xl pb-safe"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line pb-3.5">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">Voice Settings</h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Hands-free ElevenLabs Flash v2.5 voice for directions and summaries.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice settings"
            className="min-h-[40px] min-w-[40px] rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Configuration status note (never collects API key in client UI) */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
            voicePlayer.configured
              ? 'border-accent/25 bg-accent-soft text-accent'
              : 'border-warn/25 bg-warn-soft text-warn'
          }`}
        >
          {voicePlayer.configured
            ? 'ElevenLabs voice is ready via your server ELEVENLABS_API_KEY.'
            : 'Add ELEVENLABS_API_KEY in Settings > Secrets to enable audio playback. Visual turn cards always work even without sound.'}
        </div>

        {/* Preset voices */}
        <form onSubmit={handleSaveVoice} className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink">Choose a voice</p>
            <div className="grid grid-cols-2 gap-2">
              {VOICE_PRESETS.map((preset) => {
                const active = customVoiceId.trim() === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setCustomVoiceId(preset.id);
                      setValidationError(null);
                    }}
                    className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent-soft border-accent text-ink'
                        : 'bg-canvas border-line text-ink hover:border-ink/30'
                    }`}
                  >
                    <span className={`block text-sm font-semibold ${active ? 'text-accent' : 'text-ink'}`}>
                      {preset.name}
                    </span>
                    <span className="block text-[11px] text-ink-muted">{preset.note}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="custom-voice-id" className="block text-xs font-semibold text-ink">
              Voice ID
            </label>
            <input
              id="custom-voice-id"
              type="text"
              value={customVoiceId}
              onChange={(e) => {
                setCustomVoiceId(e.target.value);
                setValidationError(null);
              }}
              placeholder="e.g. JBFqnCBsd6RMkjVDRZzb"
              className="w-full min-h-[44px] rounded-xl border border-line bg-canvas px-3.5 py-2 text-sm font-mono-tabular text-ink focus:border-accent focus:bg-surface focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-canvas px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink">Auto-Speak Directions</p>
              <p className="text-xs text-ink-muted">
                Read new Sync Guide replies aloud automatically.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={voicePlayer.autoSpeak}
              onClick={() => voicePlayer.setAutoSpeak(!voicePlayer.autoSpeak)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                voicePlayer.autoSpeak ? 'bg-accent' : 'bg-line'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  voicePlayer.autoSpeak ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {(validationError || voicePlayer.error) && (
            <p role="alert" className="text-xs text-danger">
              {validationError || voicePlayer.error}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleTestVoice}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-surface text-sm font-medium text-ink hover:border-ink/30 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {isTesting ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Stop
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  Test voice
                </>
              )}
            </button>

            <button
              type="submit"
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover cursor-pointer"
            >
              Save voice
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
