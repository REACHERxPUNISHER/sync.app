import { useEffect, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import type { AgeGroupId, SummaryResponse } from '../../shared/types.ts';
import { AGE_GROUP_LABELS } from '../../shared/mascon.ts';
import { fetchSessionSummary } from '../lib/api.ts';
import type { VoicePlayerController } from '../lib/tts.ts';

interface SessionCardTabsProps {
  sessionId: string;
  availableAgeGroups: AgeGroupId[];
  defaultAgeGroup: AgeGroupId;
  summaryCache: Record<string, SummaryResponse>;
  voicePlayer: VoicePlayerController;
  onCacheSummary: (key: string, summary: SummaryResponse) => void;
  detailsContent: React.ReactNode;
}

const AGE_ORDER: AgeGroupId[] = ['kids', 'youth', 'adults'];

const TONE_CAPTION: Record<AgeGroupId, string> = {
  kids: 'Simple, story-based takeaways for Kids (5–12)',
  youth: 'Actionable, campus-focused takeaways for Youth (13–22)',
  adults: 'Practical, family-focused takeaways for Adults (23+)',
};

export function SessionCardTabs({
  sessionId,
  availableAgeGroups,
  defaultAgeGroup,
  summaryCache,
  voicePlayer,
  onCacheSummary,
  detailsContent,
}: SessionCardTabsProps) {
  const ageOptions = availableAgeGroups.length > 0 ? availableAgeGroups : AGE_ORDER;

  const [tab, setTab] = useState<'details' | 'summary'>('details');
  const [selectedAge, setSelectedAge] = useState<AgeGroupId>(
    ageOptions.includes(defaultAgeGroup) ? defaultAgeGroup : ageOptions[0]
  );
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!ageOptions.includes(selectedAge)) {
      setSelectedAge(ageOptions[0]);
    }
  }, [ageOptions, selectedAge]);

  const cacheKey = `${sessionId}:${selectedAge}`;
  const cached = summaryCache[cacheKey];
  const isLoading = loadingKey === cacheKey;
  const error = errorByKey[cacheKey];

  const speakId = `summary:${cacheKey}`;
  const isSpeaking = voicePlayer.speakingId === speakId;
  const isLoadingSpeech = voicePlayer.loadingId === speakId;

  const loadSummary = async (age: AgeGroupId) => {
    const key = `${sessionId}:${age}`;
    if (summaryCache[key] || loadingKey === key) return;

    setLoadingKey(key);
    setErrorByKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    try {
      const result = await fetchSessionSummary({ sessionId, ageGroup: age });
      onCacheSummary(key, result);
    } catch (err) {
      setErrorByKey((prev) => ({
        ...prev,
        [key]: err instanceof Error ? err.message : 'Could not load 3-bullet summary.',
      }));
    } finally {
      setLoadingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handleOpenSummary = () => {
    setTab('summary');
    void loadSummary(selectedAge);
  };

  const handleSelectAge = (age: AgeGroupId) => {
    setSelectedAge(age);
    void loadSummary(age);
  };

  const handleSpeakSummary = () => {
    if (!cached) return;
    const speechText = `${cached.ageLabel} takeaways. ${cached.bullets.join(' ')}`;
    void voicePlayer.speak(speakId, speechText);
  };

  return (
    <div className="space-y-3">
      {/* Inline segmented tabs */}
      <div
        role="tablist"
        aria-label="Session view"
        className="inline-flex items-center gap-1 p-1 rounded-lg bg-surface-muted border border-line"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'details'}
          onClick={() => setTab('details')}
          className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
            tab === 'details'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          Details
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'summary'}
          onClick={handleOpenSummary}
          className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
            tab === 'summary'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          3-Bullet Summary
        </button>
      </div>

      {tab === 'details' ? (
        <div>{detailsContent}</div>
      ) : (
        <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-3">
          {/* Age group switcher + Speak button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {AGE_ORDER.map((age) => {
                const active = selectedAge === age;
                return (
                  <button
                    key={age}
                    type="button"
                    onClick={() => handleSelectAge(age)}
                    aria-pressed={active}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-accent border-accent text-white'
                        : 'bg-surface border-line text-ink-secondary hover:border-ink/30'
                    }`}
                  >
                    {AGE_GROUP_LABELS[age]}
                  </button>
                );
              })}
            </div>

            {cached && (
              <button
                type="button"
                onClick={handleSpeakSummary}
                className={`min-h-[34px] px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  isSpeaking || isLoadingSpeech
                    ? 'bg-ink border-ink text-white'
                    : 'bg-surface border-line text-ink hover:border-accent hover:text-accent'
                }`}
              >
                {isSpeaking || isLoadingSpeech ? (
                  <>
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>{isLoadingSpeech ? 'Loading…' : 'Stop'}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Speak</span>
                  </>
                )}
              </button>
            )}
          </div>

          <p className="text-[11px] text-ink-muted">{TONE_CAPTION[selectedAge]}</p>

          {isLoading ? (
            <div className="space-y-2 py-1" aria-live="polite">
              <div className="h-3.5 w-11/12 rounded bg-line/70 animate-pulse" />
              <div className="h-3.5 w-10/12 rounded bg-line/70 animate-pulse" />
              <div className="h-3.5 w-4/5 rounded bg-line/70 animate-pulse" />
            </div>
          ) : error ? (
            <div className="space-y-2">
              <p className="text-xs text-danger">{error}</p>
              <button
                type="button"
                onClick={() => void loadSummary(selectedAge)}
                className="text-xs font-semibold text-accent underline underline-offset-4 cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : cached ? (
            <ul className="space-y-2 text-xs sm:text-[13px] leading-relaxed text-ink">
              {cached.bullets.map((bullet, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="mt-0.5 font-mono-tabular text-[11px] font-medium text-accent shrink-0">
                    {idx + 1}.
                  </span>
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-muted">Tap an age group above to load takeaways.</p>
          )}

          {voicePlayer.error && isSpeaking === false && (
            <p className="text-[11px] text-danger">{voicePlayer.error}</p>
          )}
        </div>
      )}
    </div>
  );
}
