import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  MessageSquare,
  Mic,
  MicOff,
  Navigation,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AgeGroupId,
  ChatAction,
  ChatMessage,
  DurationId,
  VibeId,
} from '../../shared/types.ts';
import { AGE_GROUP_LABELS } from '../../shared/mascon.ts';
import { sendMasconGuideChat } from '../lib/api.ts';
import type { VoicePlayerController } from '../lib/tts.ts';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface MasconGuideDrawerProps {
  profile: {
    ageGroups: AgeGroupId[];
    vibe: VibeId | null;
    duration: DurationId;
    interests: string[];
  };
  itinerarySessionIds: string[];
  savedSessionIds: string[];
  voicePlayer: VoicePlayerController;
  onOpenVoiceSettings: () => void;
  onUpdateVibe: (vibe: VibeId) => void;
  onSwapSession: (removeId: string, addId: string, reason: string) => Promise<void>;
}

const QUICK_CHIPS = [
  'Where do I go next?',
  'Find my closest Bazaar match',
  'Summarize my next lecture',
  'Any open rooms starting soon?',
];

const VIBE_BUTTONS: Array<{ id: VibeId; label: string }> = [
  { id: 'learn', label: 'Learn' },
  { id: 'fun', label: 'Have Fun' },
  { id: 'exploring', label: 'Exploring' },
];

const VIBE_LONG: Record<VibeId, string> = {
  learn: 'Here to Learn',
  fun: 'Here to Have Fun',
  exploring: 'Just Exploring',
};

function makeId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function MasconGuideDrawer({
  profile,
  itinerarySessionIds,
  savedSessionIds,
  voicePlayer,
  onOpenVoiceSettings,
  onUpdateVibe,
  onSwapSession,
}: MasconGuideDrawerProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [showTurnCard, setShowTurnCard] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask for directions, your next lecture summary, a Bazaar booth match, or say if you want to switch your vibe or swap a stop.',
    },
  ]);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const latestAssistantMsg = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.id !== 'welcome');

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, sending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    };
  }, []);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setError(null);
    voicePlayer.clearError();
    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      text: trimmed,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const response = await sendMasconGuideChat({
        message: trimmed,
        history: nextHistory
          .filter((m) => m.id !== 'welcome')
          .slice(-8)
          .map((m) => ({ role: m.role, text: m.text })),
        profile,
        itinerarySessionIds,
        savedSessionIds,
      });

      const assistantId = makeId();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: response.reply,
        action: response.action,
        actionApplied: false,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setShowTurnCard(true);

      if (voicePlayer.autoSpeak) {
        void voicePlayer.speak(`chat:${assistantId}`, response.reply);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync Guide is unavailable right now.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleMic = () => {
    setError(null);

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Hands-free voice input is not supported in this browser. Type or tap a quick chip below.');
      return;
    }

    voicePlayer.stop();
    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognitionRef.current = recognition;

    let finalTranscript = '';

    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        combined += res[0].transcript;
        if (res.isFinal) {
          finalTranscript = combined.trim();
        }
      }
      setInput(combined);
    };

    recognition.onerror = () => {
      setListening(false);
      setError('Could not hear that clearly. Try again or type your question.');
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      if (finalTranscript) {
        void sendMessage(finalTranscript);
      }
    };

    try {
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setError('Microphone could not start. Check browser microphone permissions.');
    }
  };

  const handleApplyAction = async (msgId: string, action: ChatAction) => {
    if (action.type === 'update_vibe') {
      onUpdateVibe(action.vibe);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionApplied: true } : m))
      );
      return;
    }

    if (action.type === 'swap_session') {
      await onSwapSession(action.removeSessionId, action.addSessionId, action.reason);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionApplied: true } : m))
      );
    }
  };

  const handleQuickVibeSwitch = (vibe: VibeId) => {
    if (profile.vibe === vibe) return;
    onUpdateVibe(vibe);
    const id = makeId();
    const reply = `Updated your vibe to ${VIBE_LONG[vibe]}. Tap "Find my closest Bazaar match" or rebuild your plan anytime.`;
    setMessages((prev) => [...prev, { id, role: 'assistant', text: reply }]);
  };

  const profileLine = [
    profile.ageGroups.length > 0
      ? profile.ageGroups.map((g) => AGE_GROUP_LABELS[g]).join(', ')
      : 'All ages',
    profile.vibe ? VIBE_LONG[profile.vibe] : 'Pick a vibe',
  ].join(' · ');

  const isAnyChatSpeaking =
    voicePlayer.speakingId?.startsWith('chat:') || voicePlayer.loadingId?.startsWith('chat:');

  return (
    <>
      {/* Persistent floating button */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Sync Guide chat"
          className="fixed bottom-[72px] right-4 md:bottom-6 md:right-6 z-40 min-h-[48px] px-4 py-2.5 rounded-full bg-accent text-white shadow-lg shadow-ink/15 hover:bg-accent-hover transition-colors inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap cursor-pointer"
        >
          <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Sync Guide</span>
        </button>
      )}

      {/* Backdrop + slide-up drawer (mobile) / floating panel (desktop) */}
      {open && (
        <>
          <div
            className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-none md:pointer-events-none"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Sync Guide"
            className="fixed bottom-0 left-0 right-0 z-50 flex flex-col max-h-[86dvh] rounded-t-3xl border border-line bg-surface shadow-2xl md:bottom-6 md:right-6 md:left-auto md:w-[420px] md:max-h-[680px] md:rounded-2xl overflow-hidden"
          >
            {/* Mobile drag handle */}
            <div className="md:hidden pt-2.5 pb-1 flex justify-center">
              <span className="h-1.5 w-10 rounded-full bg-line" aria-hidden="true" />
            </div>

            {/* Header with Auto-Speak Directions toggle + Voice Settings button */}
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2 bg-surface">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-ink leading-tight">
                  Sync Guide
                </h2>
                <p className="text-[11px] text-ink-muted truncate">{profileLine}</p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={voicePlayer.autoSpeak}
                  onClick={() => voicePlayer.setAutoSpeak(!voicePlayer.autoSpeak)}
                  title="Auto-Speak Directions"
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                    voicePlayer.autoSpeak
                      ? 'bg-accent-soft border-accent text-accent'
                      : 'bg-canvas border-line text-ink-secondary hover:text-ink'
                  }`}
                >
                  {voicePlayer.autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">Auto-Speak</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenVoiceSettings}
                  aria-label="Open voice settings"
                  title="Voice Settings"
                  className="min-h-[36px] min-w-[36px] rounded-lg border border-line bg-canvas text-ink-secondary hover:text-ink flex items-center justify-center cursor-pointer"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    voicePlayer.stop();
                    setOpen(false);
                  }}
                  aria-label="Close Sync Guide"
                  className="min-h-[36px] min-w-[36px] rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted flex items-center justify-center cursor-pointer"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Quick vibe switcher */}
            <div className="px-4 py-2 border-b border-line bg-canvas flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-muted shrink-0">Vibe:</span>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-muted border border-line flex-1 max-w-[270px]">
                {VIBE_BUTTONS.map((btn) => {
                  const active = profile.vibe === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleQuickVibeSwitch(btn.id)}
                      aria-pressed={active}
                      className={`flex-1 min-h-[32px] px-2 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-surface text-accent shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High-Contrast Visual Turn Card (works in loud Bazaar or with sound off) */}
            {latestAssistantMsg && showTurnCard && (
              <div className="mx-3 mt-3 rounded-2xl bg-ink text-white p-4 space-y-2.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/80">
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isAnyChatSpeaking ? 'Speaking direction' : 'Quick direction card'}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void voicePlayer.speak(
                          `chat:${latestAssistantMsg.id}`,
                          latestAssistantMsg.text
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {voicePlayer.speakingId === `chat:${latestAssistantMsg.id}` ||
                      voicePlayer.loadingId === `chat:${latestAssistantMsg.id}` ? (
                        <>
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3 w-3" aria-hidden="true" />
                          Speak
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTurnCard(false)}
                      aria-label="Hide direction card"
                      className="min-h-[30px] min-w-[30px] rounded-md text-white/70 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="text-[15px] leading-snug font-semibold text-white">
                  {latestAssistantMsg.text}
                </p>
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-canvas/50">
              {messages.map((msg) => {
                const speakKey = `chat:${msg.id}`;
                const isMsgSpeaking = voicePlayer.speakingId === speakKey;
                const isMsgLoading = voicePlayer.loadingId === speakKey;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-accent text-white'
                          : 'bg-surface border border-line text-ink'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {msg.role === 'assistant' && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 max-w-[90%]">
                        <button
                          type="button"
                          onClick={() => void voicePlayer.speak(speakKey, msg.text)}
                          className={`min-h-[30px] px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                            isMsgSpeaking || isMsgLoading
                              ? 'bg-ink border-ink text-white'
                              : 'bg-surface border-line text-ink-secondary hover:border-accent hover:text-accent'
                          }`}
                        >
                          {isMsgSpeaking || isMsgLoading ? (
                            <>
                              <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                              <span>{isMsgLoading ? 'Loading…' : 'Stop'}</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3" aria-hidden="true" />
                              <span>Speak</span>
                            </>
                          )}
                        </button>

                        {msg.action && (
                          msg.actionApplied ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              Applied
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleApplyAction(msg.id, msg.action!)}
                              className="min-h-[32px] px-2.5 py-1 rounded-md border border-accent bg-accent-soft text-accent hover:bg-accent hover:text-white transition-colors text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer text-left"
                            >
                              <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{msg.action.label}</span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-start">
                  <div className="rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-xs text-ink-muted">
                    Checking your route…
                  </div>
                </div>
              )}

              {(error || voicePlayer.error) && (
                <div
                  role="alert"
                  className="rounded-xl border border-danger/25 bg-danger-soft px-3 py-2 text-xs text-danger flex items-center justify-between gap-2"
                >
                  <span>{error || voicePlayer.error}</span>
                  {voicePlayer.error && (
                    <button
                      type="button"
                      onClick={onOpenVoiceSettings}
                      className="font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer"
                    >
                      Settings
                    </button>
                  )}
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Quick-tap chips */}
            <div className="px-4 py-2 border-t border-line bg-surface flex gap-2 overflow-x-auto">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(chip)}
                  className="min-h-[36px] px-3 py-1 rounded-lg border border-line bg-canvas text-xs font-medium text-ink hover:border-accent hover:text-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Input bar with Microphone (Web Speech API) + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="px-3.5 py-3 pb-safe border-t border-line bg-surface flex items-center gap-2"
            >
              <button
                type="button"
                onClick={handleToggleMic}
                aria-label={listening ? 'Stop listening' : 'Speak your question'}
                title={listening ? 'Stop listening' : 'Hands-free voice input'}
                className={`min-h-[44px] min-w-[44px] shrink-0 rounded-xl border transition-colors flex items-center justify-center cursor-pointer ${
                  listening
                    ? 'bg-danger border-danger text-white'
                    : 'bg-canvas border-line text-ink-secondary hover:border-accent hover:text-accent'
                }`}
              >
                {listening ? (
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <label htmlFor="sync-guide-input" className="sr-only">
                Ask Sync Guide
              </label>
              <input
                id="sync-guide-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={listening ? 'Listening…' : 'Ask for a booth, room, or swap…'}
                className="flex-1 min-h-[44px] rounded-xl border border-line bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
              />

              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-accent text-white hover:bg-accent-hover disabled:opacity-50 transition-colors flex items-center justify-center cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          </aside>
        </>
      )}
    </>
  );
}
