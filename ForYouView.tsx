import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Footprints,
  MapPin,
  RefreshCw,
  RotateCcw,
  Store,
  Tag,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import type {
  AgeGroupId,
  AttendeePreferences,
  DurationId,
  ProgramSession,
  RecommendResponse,
  SummaryResponse,
  VibeId,
} from '../../shared/types.ts';
import { AGE_GROUP_LABELS, formatSyncedAgo } from '../../shared/mascon.ts';
import {
  formatTimeRange,
  getOccupancyStatus,
  getUniqueDays,
} from '../../shared/time.ts';
import { SessionCardTabs } from './SessionCardTabs.tsx';
import type { VoicePlayerController } from '../lib/tts.ts';

export interface OnboardingState {
  ageGroups: AgeGroupId[];
  vibe: VibeId | null;
  duration: DurationId;
  interests: string[];
  selectedDays: string[];
}

interface ForYouViewProps {
  sessions: ProgramSession[];
  countsBySession: Record<string, number>;
  isLoadingProgram: boolean;
  isRecommending: boolean;
  recommendError: string | null;
  recommendation: RecommendResponse | null;
  savedSessionIds: string[];
  isSavingSchedule: boolean;
  onboarding: OnboardingState;
  summaryCache: Record<string, SummaryResponse>;
  voicePlayer: VoicePlayerController;
  claimedCodes: Record<string, boolean>;
  bazaarClaims: Record<string, number>;
  programUpdatedAt: string | null;
  programSourceLabel?: string;
  onClaimBazaarCode: (boothId: string) => Promise<void>;
  onCacheSummary: (key: string, summary: SummaryResponse) => void;
  onChangeOnboarding: (next: OnboardingState) => void;
  onResetOnboarding: () => void;
  onRecommend: (prefs: AttendeePreferences) => void;
  onSaveRecommended: (sessionIds: string[], reasonsBySession: Record<string, string>) => Promise<void>;
  onOpenSyncModal: () => void;
  onGoToOrganizerImport: () => void;
  onGoToProgram: () => void;
  onGoToSchedule: () => void;
  onGoToBazaar: () => void;
}

const AGE_GROUPS: Array<{ id: AgeGroupId; label: string; range: string }> = [
  { id: 'kids', label: 'Kids', range: '5–12' },
  { id: 'youth', label: 'Youth', range: '13–22' },
  { id: 'adults', label: 'Adults', range: '23+' },
];

const VIBE_OPTIONS: Array<{ id: VibeId; label: string; description: string }> = [
  {
    id: 'learn',
    label: 'Here to Learn',
    description: 'Prioritizes lectures, workshops, and deeper takeaways.',
  },
  {
    id: 'fun',
    label: 'Here to Have Fun',
    description: 'Prioritizes interactive activities, youth/kids fun, food, and lively Bazaar stops.',
  },
  {
    id: 'exploring',
    label: 'Just Exploring',
    description: 'Balanced mix of top talks, quick walk-throughs, and must-see Bazaar booths.',
  },
];

const DURATION_OPTIONS: Array<{ id: DurationId; label: string }> = [
  { id: '1-hour', label: '1 Hour' },
  { id: 'half-day', label: 'Half Day' },
  { id: 'full-day', label: 'Full Day' },
];

const INTEREST_TAGS = [
  'Spirituality',
  'Youth & Leadership',
  'Family',
  'Food & Sweets',
  'Clothing & Hijabs',
  'Books & Art',
  'Hajj & Travel',
  'Charity',
];

const HERO_IMAGE = '/src/assets/images/mascon_hero_atrium_1798303414407.jpg';

export function ForYouView({
  sessions,
  countsBySession,
  isLoadingProgram,
  isRecommending,
  recommendError,
  recommendation,
  savedSessionIds,
  isSavingSchedule,
  onboarding,
  summaryCache,
  voicePlayer,
  claimedCodes,
  bazaarClaims,
  programUpdatedAt,
  programSourceLabel,
  onClaimBazaarCode,
  onCacheSummary,
  onChangeOnboarding,
  onResetOnboarding,
  onRecommend,
  onSaveRecommended,
  onOpenSyncModal,
  onGoToOrganizerImport,
  onGoToProgram,
  onGoToSchedule,
  onGoToBazaar,
}: ForYouViewProps) {
  const days = useMemo(() => getUniqueDays(sessions), [sessions]);

  const [formError, setFormError] = useState<string | null>(null);
  const [heroError, setHeroError] = useState(false);
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [justSavedCount, setJustSavedCount] = useState<number | null>(null);

  // Silent Seat-Filler nudge interaction state
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [nudgeCheckedIn, setNudgeCheckedIn] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [copiedStandId, setCopiedStandId] = useState<string | null>(null);

  const toggleAgeGroup = (id: AgeGroupId) => {
    const exists = onboarding.ageGroups.includes(id);
    const next = exists
      ? onboarding.ageGroups.filter((g) => g !== id)
      : [...onboarding.ageGroups, id];
    onChangeOnboarding({ ...onboarding, ageGroups: next });
    setFormError(null);
  };

  const selectVibe = (id: VibeId) => {
    onChangeOnboarding({ ...onboarding, vibe: id });
    setFormError(null);
  };

  const selectDuration = (id: DurationId) => {
    onChangeOnboarding({ ...onboarding, duration: id });
  };

  const toggleInterest = (tag: string) => {
    const exists = onboarding.interests.includes(tag);
    const next = exists
      ? onboarding.interests.filter((t) => t !== tag)
      : [...onboarding.interests, tag];
    onChangeOnboarding({ ...onboarding, interests: next });
  };

  const toggleDay = (day: string) => {
    const exists = onboarding.selectedDays.includes(day);
    const next = exists
      ? onboarding.selectedDays.filter((d) => d !== day)
      : [...onboarding.selectedDays, day];
    onChangeOnboarding({ ...onboarding, selectedDays: next });
  };

  const hasSelections =
    onboarding.ageGroups.length > 0 ||
    onboarding.vibe !== null ||
    onboarding.interests.length > 0 ||
    onboarding.selectedDays.length > 0 ||
    onboarding.duration !== 'half-day';

  const handleReset = () => {
    onResetOnboarding();
    setFormError(null);
    setExcludedIds({});
    setJustSavedCount(null);
    setNudgeDismissed(false);
    setNudgeCheckedIn(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setJustSavedCount(null);
    setExcludedIds({});
    setNudgeDismissed(false);
    setNudgeCheckedIn(false);
    setCodeCopied(false);

    if (!onboarding.vibe) {
      setFormError('Choose your main vibe today in Step 2 to build your plan.');
      return;
    }

    if (sessions.length === 0) {
      setFormError(
        'No MASCON 2026 program sessions are loaded yet. Open Sync Official Schedule in the top menu first.'
      );
      return;
    }

    onRecommend({
      ageGroups: onboarding.ageGroups,
      vibe: onboarding.vibe,
      duration: onboarding.duration,
      interests: onboarding.interests,
      selectedDays: onboarding.selectedDays,
      selectedPeriods: [],
    });
  };

  const keptRecommendations = recommendation
    ? recommendation.recommendations.filter((item) => !excludedIds[item.sessionId])
    : [];

  const handleSave = async () => {
    if (!recommendation || keptRecommendations.length === 0) return;
    const ids = keptRecommendations.map((r) => r.sessionId);
    const reasons: Record<string, string> = {};
    for (const item of keptRecommendations) {
      reasons[item.sessionId] = item.reason;
    }
    await onSaveRecommended(ids, reasons);
    setJustSavedCount(ids.length);
  };

  const handleCopyPerkCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 2000);
    } catch {
      setCodeCopied(false);
    }
  };

  const savedSet = useMemo(() => new Set(savedSessionIds), [savedSessionIds]);

  const selectedAgeSummary = useMemo(() => {
    if (onboarding.ageGroups.length === 0) return 'Any age group';
    return onboarding.ageGroups
      .map((id) => AGE_GROUPS.find((g) => g.id === id)?.label ?? id)
      .join(', ');
  }, [onboarding.ageGroups]);

  const selectedVibeLabel = onboarding.vibe
    ? VIBE_OPTIONS.find((v) => v.id === onboarding.vibe)?.label ?? ''
    : null;

  const selectedDurationLabel =
    DURATION_OPTIONS.find((d) => d.id === onboarding.duration)?.label ?? 'Half Day';

  const defaultSummaryAge: AgeGroupId =
    onboarding.ageGroups[0] ?? 'adults';

  const availableSummaryAges: AgeGroupId[] =
    onboarding.ageGroups.length > 0 ? onboarding.ageGroups : ['kids', 'youth', 'adults'];

  const nudge = recommendation?.seatFillerNudge;

  return (
    <div className="space-y-6 md:space-y-8">
      {/* Compact editorial hero */}
      <section className="relative overflow-hidden rounded-2xl border border-line bg-ink text-white">
        {!heroError ? (
          <img
            src={HERO_IMAGE}
            alt="Sunlit convention center atrium at morning arrival"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        ) : null}
        <div
          className={
            heroError
              ? 'relative px-5 py-7 sm:px-7 md:px-10 md:py-9 bg-gradient-to-br from-[#14302a] to-[#0f6b5c]'
              : 'relative px-5 py-7 sm:px-7 md:px-10 md:py-9 bg-gradient-to-r from-[#0e1e1a]/90 via-[#0e1e1a]/76 to-[#0e1e1a]/48'
          }
        >
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-mono-tabular text-white/80">
              Voice-first navigation • Debuting at MASCON 2026
            </p>
            <h1 className="font-display text-[clamp(1.7rem,3.4vw,2.6rem)] leading-[1.12] font-semibold tracking-tight text-white">
              Plan your weekend in three quick taps.
            </h1>
            <p className="text-sm sm:text-[15px] leading-relaxed text-white/88 max-w-xl">
              McCormick Place, Chicago · Dec 26–28, 2026. Open directly to the live synced agenda
              with Family Split-and-Sync, walking times, and voice-ready summaries.
            </p>
            {savedSessionIds.length > 0 && (
              <div className="pt-1 text-xs text-white/85">
                <button
                  type="button"
                  onClick={onGoToSchedule}
                  className="underline underline-offset-4 hover:text-white cursor-pointer"
                >
                  {savedSessionIds.length} {savedSessionIds.length === 1 ? 'session' : 'sessions'} saved in your schedule
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main split: 3-step onboarding + timeline itinerary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: 3 Quick Steps on One Screen */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-line bg-surface p-5 sm:p-6 space-y-6"
        >
          <div className="flex items-baseline justify-between gap-4 border-b border-line pb-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">Personalize your plan</h2>
              <p className="mt-1 text-xs text-ink-muted">
                No name, email, or sign-in required.
              </p>
            </div>
            {(hasSelections || recommendation) && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 text-xs font-semibold text-ink-secondary hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Start Over
              </button>
            )}
          </div>

          {/* Step 1: Who is this plan for? */}
          <fieldset className="space-y-2.5">
            <div className="space-y-1">
              <legend className="text-sm font-semibold text-ink">
                1. Who is this plan for?
              </legend>
              <p className="text-xs text-ink-muted">
                Select multiple age groups for Family Split-and-Sync scheduling.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {AGE_GROUPS.map((group) => {
                const active = onboarding.ageGroups.includes(group.id);
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => toggleAgeGroup(group.id)}
                    aria-pressed={active}
                    className={`min-h-[64px] px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      active
                        ? 'bg-accent border-accent text-white'
                        : 'bg-canvas border-line text-ink hover:border-ink/30 hover:bg-surface'
                    }`}
                  >
                    <span className="text-sm font-semibold whitespace-nowrap">{group.label}</span>
                    <span
                      className={`text-xs font-mono-tabular whitespace-nowrap ${
                        active ? 'text-white/85' : 'text-ink-muted'
                      }`}
                    >
                      {group.range}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Step 2: Main vibe today (Required single-select) */}
          <fieldset className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <legend className="text-sm font-semibold text-ink">
                2. What is your main vibe today?
              </legend>
              <span className="text-xs text-ink-muted shrink-0">Required</span>
            </div>

            <div className="space-y-2" role="radiogroup" aria-label="Main vibe today">
              {VIBE_OPTIONS.map((option) => {
                const active = onboarding.vibe === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => selectVibe(option.id)}
                    className={`w-full min-h-[60px] px-3.5 py-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      active
                        ? 'bg-accent-soft border-accent'
                        : 'bg-canvas border-line hover:border-ink/30 hover:bg-surface'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <span
                        className={`block text-sm font-semibold ${
                          active ? 'text-accent' : 'text-ink'
                        }`}
                      >
                        {option.label}
                      </span>
                      <span className="block text-xs leading-relaxed text-ink-secondary">
                        {option.description}
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        active
                          ? 'bg-accent border-accent text-white'
                          : 'bg-surface border-line'
                      }`}
                    >
                      {active ? <Check className="h-3 w-3" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Step 3: Time available & Interests */}
          <fieldset className="space-y-3.5">
            <legend className="text-sm font-semibold text-ink">
              3. Time available &amp; interests
            </legend>

            <div className="grid grid-cols-3 gap-2">
              {DURATION_OPTIONS.map((option) => {
                const active = onboarding.duration === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => selectDuration(option.id)}
                    aria-pressed={active}
                    className={`min-h-[46px] px-2.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-ink border-ink text-white'
                        : 'bg-canvas border-line text-ink hover:border-ink/30 hover:bg-surface'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              {INTEREST_TAGS.map((tag) => {
                const active = onboarding.interests.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleInterest(tag)}
                    aria-pressed={active}
                    className={`min-h-[42px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-accent border-accent text-white'
                        : 'bg-surface border-line text-ink-secondary hover:border-ink/30 hover:text-ink'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {days.length > 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs text-ink-muted">Days attending (optional)</p>
                <div className="flex flex-wrap gap-2">
                  {days.map((day) => {
                    const active = onboarding.selectedDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        aria-pressed={active}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-accent-soft border-accent text-accent'
                            : 'bg-canvas border-line text-ink-secondary hover:border-ink/30'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </fieldset>

          {(formError || recommendError) && (
            <div
              role="alert"
              className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              {formError || recommendError}
            </div>
          )}

          <button
            type="submit"
            disabled={isRecommending || isLoadingProgram}
            className="w-full min-h-[52px] rounded-xl bg-accent px-5 py-3 text-sm sm:text-[15px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {isRecommending ? (
              <span>Building your Sync plan…</span>
            ) : (
              <>
                <span>Build My Sync Plan</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </form>

        {/* Right: Structured Timeline Itinerary */}
        <section className="lg:col-span-7 space-y-5">
          {/* Compact selection recap */}
          <div className="rounded-2xl border border-line bg-surface px-5 py-3.5 text-xs leading-relaxed text-ink-secondary">
            <span className="font-semibold text-ink">Current plan:</span>{' '}
            <span>{selectedAgeSummary}</span>
            {onboarding.ageGroups.length > 1 && (
              <span className="text-accent font-medium"> (Split-and-Sync)</span>
            )}
            <span aria-hidden="true"> · </span>
            <span>{selectedVibeLabel ?? 'Select a vibe'}</span>
            <span aria-hidden="true"> · </span>
            <span>{selectedDurationLabel}</span>
            {onboarding.interests.length > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{onboarding.interests.join(', ')}</span>
              </>
            )}
          </div>

          {isLoadingProgram ? (
            <div className="rounded-2xl border border-line bg-surface p-6 space-y-4">
              <div className="h-5 w-48 rounded bg-surface-muted animate-pulse" />
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-24 rounded-xl bg-surface-muted animate-pulse" />
                ))}
              </div>
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-6 md:p-7 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-ink">
                Ready for the MASCON 2026 agenda
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-ink-secondary">
                Sync a Whova CSV, Excel, or JSON export to populate the live timeline with Family
                Split-and-Sync, walking times, and Gemini 3-Bullet Summaries on every card.
              </p>
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                Sync Official Schedule
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : isRecommending ? (
            <div className="rounded-2xl border border-line bg-surface p-6 space-y-4">
              <h2 className="font-display text-xl font-semibold text-ink">
                Mapping your McCormick Place timeline…
              </h2>
              <p className="text-sm text-ink-secondary">
                Aligning rooms, walking times, and age-group sync points from the {sessions.length}-session program.
              </p>
              <div className="space-y-3 pt-1">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-28 rounded-xl bg-surface-muted animate-pulse" />
                ))}
              </div>
            </div>
          ) : !recommendation ? (
            <div className="rounded-2xl border border-line bg-surface p-6 md:p-7 space-y-5">
              <h2 className="font-display text-2xl font-semibold text-ink">
                Your MASCON 2026 timeline appears here
              </h2>
              <p className="text-sm sm:text-[15px] leading-relaxed text-ink-secondary">
                Pick your age group, vibe, and time available on the left to build a conflict-free
                plan across McCormick Place with walking estimates and 3-Bullet Summaries tailored to
                each age group.
              </p>
              <div className="border-t border-line pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="font-semibold text-ink">3-Bullet Summaries</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    Rewritten for Kids, Youth, or Adults on every session card.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-ink">Family Split-and-Sync</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    Parallel age tracks with walking times and meetup spots.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-ink">Seat-Filler nudges</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    Alerts for underfilled workshops starting in 15 minutes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onGoToProgram}
                className="text-sm font-medium text-accent underline underline-offset-4 hover:text-accent-hover cursor-pointer"
              >
                Or browse all {sessions.length} sessions manually
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-line bg-surface overflow-hidden">
              {/* Synced Official Agenda Badge */}
              <div className="px-5 sm:px-6 py-2.5 border-b border-line bg-accent-soft/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-accent font-medium">
                  Synced with {programSourceLabel || 'Official MASCON / Whova Agenda'} • Last updated{' '}
                  {formatSyncedAgo(programUpdatedAt)}
                </span>
                <button
                  type="button"
                  onClick={onOpenSyncModal}
                  className="inline-flex items-center gap-1 font-semibold text-accent hover:text-accent-hover underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Sync agenda
                </button>
              </div>

              {/* Header */}
              <div className="px-5 sm:px-6 py-5 border-b border-line space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-2xl font-semibold text-ink">
                    {recommendation.familyMode ? 'Family Split-and-Sync Plan' : 'Your Sync Timeline'}
                  </h2>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono-tabular text-ink-muted">
                      {keptRecommendations.length} of {recommendation.recommendations.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-line bg-canvas text-xs font-semibold text-ink-secondary hover:text-ink inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Start Over
                    </button>
                  </div>
                </div>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  {recommendation.summary}
                </p>

                {recommendation.familyMode && recommendation.overallMeetupSpot && (
                  <p className="text-xs text-ink bg-surface-muted border border-line rounded-lg px-3.5 py-2.5 inline-flex items-start gap-2 w-full">
                    <Users className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>Suggested family meetup spot:</strong> {recommendation.overallMeetupSpot}
                    </span>
                  </p>
                )}

                {recommendation.notice && (
                  <p className="text-xs text-warn bg-warn-soft rounded-lg px-3 py-2 border border-warn/20">
                    {recommendation.notice}
                  </p>
                )}
              </div>

              {/* Silent Seat-Filler Nudge Banner */}
              {nudge && !nudgeDismissed && (
                <div className="px-5 sm:px-6 py-3.5 bg-warn-soft/80 border-b border-warn/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Ticket className="h-4 w-4 text-warn shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5 text-xs min-w-0">
                      <p className="font-semibold text-ink">
                        Starting in {nudge.startsInMinutes} min · Simulated seat-filler alert
                      </p>
                      <p className="text-ink-secondary leading-snug">
                        {nudgeCheckedIn
                          ? `Checked in to ${nudge.room}. Show code ${nudge.perkCode} at Bazaar Hall B1 for your ${nudge.perkLabel}.`
                          : nudge.message}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    {nudgeCheckedIn ? (
                      <button
                        type="button"
                        onClick={() => void handleCopyPerkCode(nudge.perkCode)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-ink text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        {codeCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            {nudge.perkCode}
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setNudgeCheckedIn(true)}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-warn text-white text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                      >
                        Check in now
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNudgeDismissed(true)}
                      aria-label="Dismiss seat-filler nudge"
                      className="min-h-[36px] min-w-[36px] rounded-lg text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {/* Structured Timeline Blocks */}
              {recommendation.blocks.length === 0 ? (
                <div className="p-6 space-y-3">
                  <p className="text-sm text-ink-secondary">
                    No sessions matched those exact filters. Try picking another day or widening
                    your interests.
                  </p>
                  <button
                    type="button"
                    onClick={onGoToProgram}
                    className="text-sm font-semibold text-accent underline underline-offset-4 cursor-pointer"
                  >
                    Browse full program
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-line">
                    {recommendation.blocks.map((block) => (
                      <div key={block.id} className="px-5 sm:px-6 py-5 space-y-4">
                        {/* Walking time connector from previous block */}
                        {block.walkNote && (
                          <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted font-mono-tabular">
                            <Footprints className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                            <span>{block.walkNote}</span>
                          </p>
                        )}

                        {/* Time block header */}
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular text-ink">
                            <span className="font-semibold">{block.day}</span>
                            <span aria-hidden="true" className="text-ink-muted">·</span>
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                              {block.timeLabel}
                            </span>
                          </div>
                          {block.isSplit && (
                            <span className="text-xs font-medium text-accent">
                              Parallel family block · {block.items.length} options
                            </span>
                          )}
                        </div>

                        {/* Sessions inside this block (side-by-side when split on md+) */}
                        <div
                          className={
                            block.isSplit
                              ? 'grid grid-cols-1 md:grid-cols-2 gap-3.5'
                              : 'space-y-3'
                          }
                        >
                          {block.items.map((item) => {
                            const s = item.session;
                            const included = !excludedIds[item.sessionId];
                            const liveCount = countsBySession[s.id] ?? item.savedCount ?? 0;
                            const occ = getOccupancyStatus(liveCount, s.capacity);
                            const alreadySaved = savedSet.has(s.id);
                            const ageLabelList = item.targetAgeGroups
                              .map((g) => AGE_GROUP_LABELS[g])
                              .join(', ');

                            return (
                              <article
                                key={item.sessionId}
                                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                                  included
                                    ? 'border-line bg-surface'
                                    : 'border-line bg-canvas/70 opacity-65'
                                }`}
                              >
                                <div className="flex items-start gap-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setJustSavedCount(null);
                                      setExcludedIds((prev) => ({
                                        ...prev,
                                        [item.sessionId]: !prev[item.sessionId],
                                      }));
                                    }}
                                    aria-pressed={included}
                                    aria-label={included ? `Remove ${s.title}` : `Include ${s.title}`}
                                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                      included
                                        ? 'bg-accent border-accent text-white'
                                        : 'bg-surface border-line text-ink-muted hover:border-ink/40'
                                    }`}
                                  >
                                    {included ? (
                                      <Check className="h-4 w-4" aria-hidden="true" />
                                    ) : (
                                      <span className="h-3.5 w-3.5 rounded-sm border border-current" />
                                    )}
                                  </button>

                                  <div className="min-w-0 flex-1 space-y-1">
                                    <p className="text-[11px] text-ink-muted">
                                      <span>{ageLabelList}</span>
                                      {block.isSplit && (
                                        <>
                                          <span aria-hidden="true"> · </span>
                                          <span className="font-mono-tabular">
                                            {formatTimeRange(s.startTime, s.endTime)}
                                          </span>
                                        </>
                                      )}
                                      {s.track && (
                                        <>
                                          <span aria-hidden="true"> · </span>
                                          <span>{s.track}</span>
                                        </>
                                      )}
                                    </p>

                                    <h3 className="text-[15px] font-semibold leading-snug text-ink">
                                      {s.title}
                                    </h3>
                                  </div>
                                </div>

                                <SessionCardTabs
                                  sessionId={s.id}
                                  availableAgeGroups={availableSummaryAges}
                                  defaultAgeGroup={item.targetAgeGroups[0] ?? defaultSummaryAge}
                                  summaryCache={summaryCache}
                                  voicePlayer={voicePlayer}
                                  onCacheSummary={onCacheSummary}
                                  detailsContent={
                                    <div className="space-y-1.5 text-xs">
                                      <p className="text-sm leading-snug text-ink-secondary">
                                        {item.reason}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted pt-0.5">
                                        <span className="inline-flex items-center gap-1">
                                          <MapPin className="h-3 w-3" aria-hidden="true" />
                                          {s.room} · {item.area}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span
                                          className={`font-mono-tabular ${
                                            occ.status === 'over' || occ.status === 'full'
                                              ? 'text-danger font-medium'
                                              : occ.status === 'filling'
                                              ? 'text-warn font-medium'
                                              : 'text-ink-muted'
                                          }`}
                                        >
                                          {liveCount} / {s.capacity} seats ({occ.label})
                                        </span>
                                        {alreadySaved && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-accent font-medium">Already saved</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  }
                                />
                              </article>
                            );
                          })}
                        </div>

                        {/* Per-split-block meetup spot */}
                        {block.meetupSpot && (
                          <p className="text-xs text-ink-secondary bg-surface-muted rounded-lg px-3 py-2 inline-flex items-start gap-2 w-full">
                            <Users className="h-3.5 w-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="text-ink">Reunite after this block:</strong>{' '}
                              {block.meetupSpot}
                            </span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Matching Bazaar Stands inside the generated plan */}
                  {recommendation.suggestedBazaarStands &&
                    recommendation.suggestedBazaarStands.length > 0 && (
                      <div className="px-5 sm:px-6 py-5 border-t border-line bg-canvas/50 space-y-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Store className="h-4 w-4 text-accent" aria-hidden="true" />
                            <h3 className="font-display text-lg font-semibold text-ink">
                              Matching Bazaar Stands (Hall B1)
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={onGoToBazaar}
                            className="text-xs font-semibold text-accent underline underline-offset-4 cursor-pointer whitespace-nowrap"
                          >
                            View all stands
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {recommendation.suggestedBazaarStands.map(({ stand, reason }) => {
                            const isClaimed = Boolean(claimedCodes[stand.id]);
                            const claims = bazaarClaims[stand.id] ?? 0;

                            return (
                              <div
                                key={stand.id}
                                className="rounded-xl border border-line bg-surface p-3.5 flex flex-col justify-between gap-2.5"
                              >
                                <div className="space-y-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="text-[11px] font-mono-tabular text-ink-muted">
                                      <strong className="text-ink">{stand.boothNumber}</strong> · {stand.category}
                                    </span>
                                    {stand.sponsored && (
                                      <span className="shrink-0 rounded-md border border-warn/30 bg-warn-soft px-1.5 py-0.5 text-[10px] font-semibold text-warn whitespace-nowrap">
                                        Sponsored Match
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm font-semibold text-ink leading-snug">
                                    {stand.name}
                                  </p>
                                  <p className="text-xs text-ink-secondary leading-snug">{reason}</p>
                                  <p className="text-[11px] text-ink-muted inline-flex items-center gap-1 pt-0.5">
                                    <Tag className="h-3 w-3 text-accent shrink-0" aria-hidden="true" />
                                    {stand.promoTag}
                                    {claims > 0 ? ` · ${claims} claimed` : ''}
                                  </p>
                                </div>

                                {stand.discountCode && (
                                  isClaimed ? (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await navigator.clipboard.writeText(stand.discountCode!);
                                          setCopiedStandId(stand.id);
                                          window.setTimeout(
                                            () =>
                                              setCopiedStandId((curr) =>
                                                curr === stand.id ? null : curr
                                              ),
                                            2000
                                          );
                                        } catch {
                                          setCopiedStandId(null);
                                        }
                                      }}
                                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-accent bg-accent-soft text-accent text-xs font-semibold inline-flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                      <span className="font-mono-tabular">{stand.discountCode}</span>
                                      <span className="inline-flex items-center gap-1">
                                        {copiedStandId === stand.id ? (
                                          <>
                                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                            Copied
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                            Copy
                                          </>
                                        )}
                                      </span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void onClaimBazaarCode(stand.id)}
                                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      App-Only Discount Code
                                    </button>
                                  )
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Save row */}
                  <div className="px-5 sm:px-6 py-4 bg-surface-muted border-t border-line flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-xs text-ink-secondary">
                      {justSavedCount !== null ? (
                        <span className="text-accent font-semibold">
                          Saved {justSavedCount} {justSavedCount === 1 ? 'session' : 'sessions'} anonymously.{' '}
                          <button
                            type="button"
                            onClick={onGoToSchedule}
                            className="underline underline-offset-4 cursor-pointer"
                          >
                            View schedule
                          </button>
                        </span>
                      ) : (
                        <span>Saving updates your anonymous schedule on the organizer count.</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSavingSchedule || keptRecommendations.length === 0}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isSavingSchedule
                        ? 'Saving…'
                        : `Save schedule (${keptRecommendations.length})`}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
