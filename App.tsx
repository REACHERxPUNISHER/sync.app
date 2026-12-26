import { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart3, Bookmark, Compass, List, RefreshCw, Store } from 'lucide-react';
import type {
  AttendeePreferences,
  ProgramSession,
  RecommendResponse,
  SummaryResponse,
  VibeId,
} from '../shared/types.ts';
import { buildInstantItinerary, inferMcCormickArea } from '../shared/mascon.ts';
import { ForYouView, type OnboardingState } from './components/ForYouView.tsx';
import { ScheduleView } from './components/ScheduleView.tsx';
import { ProgramView } from './components/ProgramView.tsx';
import { BazaarView } from './components/BazaarView.tsx';
import { OrganizerView } from './components/OrganizerView.tsx';
import { MasconGuideDrawer } from './components/MasconGuideDrawer.tsx';
import { VoiceSettingsModal } from './components/VoiceSettingsModal.tsx';
import { DemoStatsModal } from './components/DemoStatsModal.tsx';
import { ScheduleSyncModal } from './components/ScheduleSyncModal.tsx';
import { useVoicePlayer } from './lib/tts.ts';
import {
  createInitialDemoStats,
  loadDemoStats,
  persistDemoStats,
  type DemoStats,
} from './lib/demoStats.ts';
import {
  claimBazaarCode,
  deleteAnonymousSchedule,
  fetchBazaarStats,
  fetchProgram,
  fetchRecommendations,
  fetchSavedSchedule,
  saveAnonymousSchedule,
} from './lib/api.ts';
import {
  getOrCreateScheduleId,
  loadLocalSchedule,
  persistLocalSchedule,
} from './lib/storage.ts';

type AppTab = 'for-you' | 'schedule' | 'program' | 'bazaar' | 'organizer';

const INITIAL_ONBOARDING: OnboardingState = {
  ageGroups: [],
  vibe: null,
  duration: 'half-day',
  interests: [],
  selectedDays: [],
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('for-you');
  const [organizerInitialTab, setOrganizerInitialTab] = useState<'capacity' | 'program'>('capacity');
  const [onboarding, setOnboarding] = useState<OnboardingState>(INITIAL_ONBOARDING);

  const [scheduleId] = useState<string>(() => getOrCreateScheduleId());
  const [sessions, setSessions] = useState<ProgramSession[]>([]);
  const [countsBySession, setCountsBySession] = useState<Record<string, number>>({});
  const [programUpdatedAt, setProgramUpdatedAt] = useState<string | null>(null);
  const [programSourceLabel, setProgramSourceLabel] = useState<string>('Official MASCON / Whova Agenda');
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [isLoadingProgram, setIsLoadingProgram] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savedSessionIds, setSavedSessionIds] = useState<string[]>(() => loadLocalSchedule()?.sessionIds ?? []);
  const [reasonsBySession, setReasonsBySession] = useState<Record<string, string>>(
    () => loadLocalSchedule()?.reasonsBySession ?? {}
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => loadLocalSchedule()?.updatedAt ?? null);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  const [isRecommending, setIsRecommending] = useState(false);
  const [recommendError, setRecommendError] = useState<string | null>(null);
  const [recommendation, setRecommendation] = useState<RecommendResponse | null>(null);
  const [summaryCache, setSummaryCache] = useState<Record<string, SummaryResponse>>({});
  const [demoStats, setDemoStats] = useState<DemoStats>(() => loadDemoStats());
  const [demoStatsOpen, setDemoStatsOpen] = useState(false);

  const updateDemoStats = useCallback((updater: (prev: DemoStats) => DemoStats) => {
    setDemoStats((prev) => {
      const next = updater(prev);
      persistDemoStats(next);
      return next;
    });
  }, []);

  const handleVoicePlayed = useCallback(() => {
    updateDemoStats((prev) => ({
      ...prev,
      voiceRepliesPlayed: prev.voiceRepliesPlayed + 1,
    }));
  }, [updateDemoStats]);

  const voicePlayer = useVoicePlayer({ onPlaybackStarted: handleVoicePlayed });
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const [claimedCodes, setClaimedCodes] = useState<Record<string, boolean>>({});
  const [bazaarClaims, setBazaarClaims] = useState<Record<string, number>>({});
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const handleCacheSummary = useCallback((key: string, summary: SummaryResponse) => {
    setSummaryCache((prev) => ({ ...prev, [key]: summary }));
  }, []);

  const refreshProgram = useCallback(async () => {
    try {
      setLoadError(null);
      const data = await fetchProgram();
      setSessions(data.sessions);
      setCountsBySession(data.countsBySession);
      setProgramUpdatedAt(data.updatedAt);
      if (data.sourceLabel) setProgramSourceLabel(data.sourceLabel);

      // Keep savedSessionIds aligned with valid program IDs while preserving surviving reasons
      const validIds = new Set(data.sessions.map((s) => s.id));
      setSavedSessionIds((prev) => {
        const filtered = prev.filter((id) => validIds.has(id));
        if (filtered.length !== prev.length) {
          setReasonsBySession((prevReasons) => {
            const nextReasons: Record<string, string> = {};
            for (const id of filtered) {
              if (prevReasons[id]) nextReasons[id] = prevReasons[id];
            }
            persistLocalSchedule(
              filtered.length > 0
                ? { sessionIds: filtered, reasonsBySession: nextReasons, updatedAt: new Date().toISOString() }
                : null
            );
            return nextReasons;
          });
        }
        return filtered;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load MASCON program.');
    } finally {
      setIsLoadingProgram(false);
    }
  }, []);

  // Load official program + sync anonymous saved schedule on boot
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [programData, serverScheduleRes, bazaarStats] = await Promise.all([
          fetchProgram(),
          fetchSavedSchedule(scheduleId).catch(() => ({ schedule: null })),
          fetchBazaarStats().catch(() => ({ claimsByBooth: {} })),
        ]);
        if (!active) return;

        setSessions(programData.sessions);
        setCountsBySession(programData.countsBySession);
        setProgramUpdatedAt(programData.updatedAt);
        if (programData.sourceLabel) setProgramSourceLabel(programData.sourceLabel);
        setBazaarClaims(bazaarStats.claimsByBooth);

        // Open straight to a live conflict-free itinerary with zero input
        const instant = buildInstantItinerary(programData.sessions, programData.countsBySession);
        if (instant) {
          setRecommendation((curr) => curr ?? instant);
        }

        const validIds = new Set(programData.sessions.map((s) => s.id));

        if (serverScheduleRes.schedule) {
          const validServerIds = serverScheduleRes.schedule.sessionIds.filter((id) =>
            validIds.has(id)
          );
          setSavedSessionIds(validServerIds);
          setReasonsBySession(serverScheduleRes.schedule.reasonsBySession);
          setLastSavedAt(serverScheduleRes.schedule.updatedAt);
          persistLocalSchedule({
            sessionIds: validServerIds,
            reasonsBySession: serverScheduleRes.schedule.reasonsBySession,
            updatedAt: serverScheduleRes.schedule.updatedAt,
          });
        } else {
          // If this device had a local schedule from before a server restart, keep valid ones and sync once
          const local = loadLocalSchedule();
          if (local && local.sessionIds.length > 0) {
            const validLocal = local.sessionIds.filter((id) => validIds.has(id));
            setSavedSessionIds(validLocal);
            setReasonsBySession(local.reasonsBySession);
            setLastSavedAt(local.updatedAt);
            if (validLocal.length > 0) {
              const synced = await saveAnonymousSchedule(
                scheduleId,
                validLocal,
                local.reasonsBySession
              ).catch(() => null);
              if (synced && active) {
                setCountsBySession(synced.countsBySession);
              }
            }
          }
        }
      } catch (err) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load MASCON program.');
        }
      } finally {
        if (active) setIsLoadingProgram(false);
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, [scheduleId]);

  const showNotice = useCallback((msg: string) => {
    setActionBanner(msg);
    window.setTimeout(() => {
      setActionBanner((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const handleClaimBazaarCode = useCallback(
    async (boothId: string) => {
      try {
        const res = await claimBazaarCode(boothId);
        setClaimedCodes((prev) => ({ ...prev, [boothId]: true }));
        setBazaarClaims((prev) => ({ ...prev, [boothId]: res.claims }));
        updateDemoStats((prev) =>
          prev.unlockedBoothIds.includes(boothId)
            ? prev
            : {
                ...prev,
                boothCodesUnlocked: prev.boothCodesUnlocked + 1,
                unlockedBoothIds: [...prev.unlockedBoothIds, boothId],
              }
        );
        showNotice(`Discount code unlocked: ${res.discountCode}`);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not unlock discount code.');
      }
    },
    [showNotice, updateDemoStats]
  );

  const persistScheduleChange = useCallback(
    async (nextIds: string[], nextReasons: Record<string, string>, message?: string) => {
      setIsSavingSchedule(true);
      try {
        const result = await saveAnonymousSchedule(scheduleId, nextIds, nextReasons);
        setSavedSessionIds(result.schedule.sessionIds);
        setReasonsBySession(result.schedule.reasonsBySession);
        setLastSavedAt(result.schedule.updatedAt);
        setCountsBySession(result.countsBySession);
        persistLocalSchedule({
          sessionIds: result.schedule.sessionIds,
          reasonsBySession: result.schedule.reasonsBySession,
          updatedAt: result.schedule.updatedAt,
        });
        if (message) showNotice(message);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not save your schedule.');
      } finally {
        setIsSavingSchedule(false);
      }
    },
    [scheduleId, showNotice]
  );

  const handleRecommend = async (preferences: AttendeePreferences) => {
    setIsRecommending(true);
    setRecommendError(null);
    try {
      const result = await fetchRecommendations(preferences);
      setRecommendation(result);
      updateDemoStats((prev) => {
        const elapsed = Math.max(0.1, Math.round(((Date.now() - prev.quizStartedAt) / 1000) * 10) / 10);
        return {
          ...prev,
          lastTimeToPlanSec: elapsed,
          plansBuilt: prev.plansBuilt + 1,
          totalPlanSec: Math.round((prev.totalPlanSec + elapsed) * 10) / 10,
        };
      });
    } catch (err) {
      setRecommendError(
        err instanceof Error ? err.message : 'Could not generate recommendations.'
      );
    } finally {
      setIsRecommending(false);
    }
  };

  const handleSaveRecommended = async (
    sessionIds: string[],
    reasons: Record<string, string>
  ) => {
    await persistScheduleChange(
      sessionIds,
      reasons,
      `Saved ${sessionIds.length} ${sessionIds.length === 1 ? 'session' : 'sessions'} to your schedule.`
    );
  };

  const handleToggleProgramSession = async (sessionId: string) => {
    const exists = savedSessionIds.includes(sessionId);
    const nextIds = exists
      ? savedSessionIds.filter((id) => id !== sessionId)
      : [...savedSessionIds, sessionId];
    const nextReasons = { ...reasonsBySession };
    if (exists) delete nextReasons[sessionId];
    await persistScheduleChange(
      nextIds,
      nextReasons,
      exists ? 'Removed from schedule.' : 'Added to schedule.'
    );
  };

  const handleSwapSession = async (removeIds: string[], addId: string) => {
    const removeSet = new Set(removeIds);
    const nextIds = [...savedSessionIds.filter((id) => !removeSet.has(id)), addId];
    const nextReasons = { ...reasonsBySession };
    for (const id of removeIds) delete nextReasons[id];
    await persistScheduleChange(nextIds, nextReasons, 'Schedule updated.');
  };

  const handleUpdateVibeFromChat = useCallback(
    (vibe: VibeId) => {
      setOnboarding((prev) => ({ ...prev, vibe }));
      const label =
        vibe === 'learn'
          ? 'Here to Learn'
          : vibe === 'fun'
          ? 'Here to Have Fun'
          : 'Just Exploring';
      showNotice(`Vibe updated to ${label}.`);
    },
    [showNotice]
  );

  const handleSwapStopFromChat = useCallback(
    async (removeId: string, addId: string, reason: string) => {
      const addSession = sessions.find((s) => s.id === addId);
      if (!addSession) return;

      // Update saved schedule if the removed session was saved
      if (savedSessionIds.includes(removeId)) {
        const nextIds = Array.from(
          new Set([...savedSessionIds.filter((id) => id !== removeId), addId])
        );
        const nextReasons = { ...reasonsBySession };
        delete nextReasons[removeId];
        nextReasons[addId] = reason;
        await persistScheduleChange(nextIds, nextReasons, `Swapped to ${addSession.title}.`);
      } else {
        showNotice(`Itinerary updated to ${addSession.title}.`);
      }

      // Update generated itinerary view immediately as well
      setRecommendation((prev) => {
        if (!prev) return prev;
        const replaceItem = (item: RecommendResponse['recommendations'][number]) =>
          item.sessionId === removeId
            ? {
                ...item,
                sessionId: addSession.id,
                session: addSession,
                reason,
                savedCount: countsBySession[addSession.id] ?? 0,
                area: inferMcCormickArea(addSession),
              }
            : item;

        return {
          ...prev,
          recommendations: prev.recommendations.map(replaceItem),
          blocks: prev.blocks.map((block) => ({
            ...block,
            items: block.items.map(replaceItem),
          })),
        };
      });
    },
    [sessions, savedSessionIds, reasonsBySession, countsBySession, persistScheduleChange, showNotice]
  );

  const handleRemoveFromSchedule = async (sessionId: string) => {
    const nextIds = savedSessionIds.filter((id) => id !== sessionId);
    const nextReasons = { ...reasonsBySession };
    delete nextReasons[sessionId];
    await persistScheduleChange(nextIds, nextReasons, 'Removed from schedule.');
  };

  const handleClearSchedule = async () => {
    setIsSavingSchedule(true);
    try {
      const result = await deleteAnonymousSchedule(scheduleId);
      setSavedSessionIds([]);
      setReasonsBySession({});
      setLastSavedAt(null);
      setCountsBySession(result.countsBySession);
      persistLocalSchedule(null);
      showNotice('Saved schedule cleared.');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not clear schedule.');
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const stopVoice = voicePlayer.stop;

  const handleProgramSynced = useCallback(
    (payload: {
      sessions: ProgramSession[];
      countsBySession: Record<string, number>;
      updatedAt: string | null;
      sourceLabel?: string;
    }) => {
      setSessions(payload.sessions);
      setCountsBySession(payload.countsBySession);
      setProgramUpdatedAt(payload.updatedAt);
      if (payload.sourceLabel) setProgramSourceLabel(payload.sourceLabel);
      setSummaryCache({});

      const validIds = new Set(payload.sessions.map((s) => s.id));
      setSavedSessionIds((prev) => prev.filter((id) => validIds.has(id)));

      const fresh = buildInstantItinerary(payload.sessions, payload.countsBySession, {
        ageGroups: onboarding.ageGroups,
        vibe: onboarding.vibe ?? 'exploring',
        duration: onboarding.duration,
        interests: onboarding.interests,
        selectedDays: onboarding.selectedDays,
      });
      setRecommendation(fresh);
      showNotice(
        `Synced ${payload.sessions.length} sessions live — itinerary, summaries, and Sync Guide updated.`
      );
    },
    [onboarding, showNotice]
  );

  const handleStartOver = useCallback(() => {
    stopVoice();
    setOnboarding(INITIAL_ONBOARDING);
    setRecommendation(buildInstantItinerary(sessions, countsBySession));
    setRecommendError(null);
    updateDemoStats((prev) => ({ ...prev, quizStartedAt: Date.now() }));
    setActiveTab('for-you');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showNotice('Quiz reset — ready for a new plan.');
  }, [stopVoice, sessions, countsBySession, updateDemoStats, showNotice]);

  const handleResetMetrics = useCallback(() => {
    const fresh = createInitialDemoStats();
    persistDemoStats(fresh);
    setDemoStats(fresh);
    showNotice('Demo stats cleared.');
  }, [showNotice]);

  const goToOrganizerImport = () => {
    setOrganizerInitialTab('program');
    setActiveTab('organizer');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigate = (tab: AppTab) => {
    if (tab === 'organizer') {
      setOrganizerInitialTab('capacity');
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      {/* Top Bar Contract (3 zones on desktop, compact on mobile) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-surface/95 backdrop-blur-md border-b border-line">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 md:gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Brand wordmark + subtle subtitle */}
          <button
            type="button"
            onClick={() => navigate('for-you')}
            className="text-left shrink-0 cursor-pointer leading-tight min-w-0"
          >
            <span className="block font-display text-lg md:text-xl font-bold tracking-tight text-ink whitespace-nowrap">
              Sync
            </span>
            <span className="hidden sm:block text-[10px] font-medium text-ink-muted whitespace-nowrap">
              Voice-first navigation • Debuting at MASCON 2026
            </span>
          </button>

          {/* Zone 2: Single-line text nav links (desktop) */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-ink-secondary">
            <button
              type="button"
              onClick={() => navigate('for-you')}
              className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                activeTab === 'for-you'
                  ? 'text-ink border-accent'
                  : 'border-transparent hover:text-ink'
              }`}
            >
              For You
            </button>
            <button
              type="button"
              onClick={() => navigate('schedule')}
              className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                activeTab === 'schedule'
                  ? 'text-ink border-accent'
                  : 'border-transparent hover:text-ink'
              }`}
            >
              My Schedule
            </button>
            <button
              type="button"
              onClick={() => navigate('program')}
              className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                activeTab === 'program'
                  ? 'text-ink border-accent'
                  : 'border-transparent hover:text-ink'
              }`}
            >
              Program
            </button>
            <button
              type="button"
              onClick={() => navigate('bazaar')}
              className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                activeTab === 'bazaar'
                  ? 'text-ink border-accent'
                  : 'border-transparent hover:text-ink'
              }`}
            >
              Bazaar
            </button>
            <button
              type="button"
              onClick={() => navigate('organizer')}
              className={`py-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors border-b-2 ${
                activeTab === 'organizer'
                  ? 'text-ink border-accent'
                  : 'border-transparent hover:text-ink'
              }`}
            >
              Organizer
            </button>
          </nav>

          {/* Zone 3: Admin Sync Official Schedule + Demo Stats */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              aria-label="Sync Official Schedule (Whova / MASCON)"
              title="Sync Official Schedule (Whova / MASCON)"
              className="min-h-[38px] md:min-h-[40px] px-2.5 md:px-3 py-2 rounded-lg border border-line bg-surface text-ink-secondary text-xs font-semibold hover:border-accent/40 hover:text-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span className="hidden lg:inline">Sync Agenda</span>
            </button>

            <button
              type="button"
              onClick={() => setDemoStatsOpen(true)}
              className="min-h-[38px] md:min-h-[40px] px-3 md:px-3.5 py-2 rounded-lg border border-line bg-surface text-ink text-xs font-semibold hover:border-accent/40 hover:text-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Activity className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>Demo Stats</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pt-8 md:pb-16 space-y-5">
        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger flex items-center justify-between gap-4"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshProgram()}
              className="text-xs font-semibold underline underline-offset-4 whitespace-nowrap cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {actionBanner && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-accent/25 bg-accent-soft px-4 py-3 text-sm font-medium text-accent"
          >
            {actionBanner}
          </div>
        )}

        {activeTab === 'for-you' && (
          <ForYouView
            sessions={sessions}
            countsBySession={countsBySession}
            isLoadingProgram={isLoadingProgram}
            isRecommending={isRecommending}
            recommendError={recommendError}
            recommendation={recommendation}
            savedSessionIds={savedSessionIds}
            isSavingSchedule={isSavingSchedule}
            onboarding={onboarding}
            summaryCache={summaryCache}
            voicePlayer={voicePlayer}
            claimedCodes={claimedCodes}
            bazaarClaims={bazaarClaims}
            programUpdatedAt={programUpdatedAt}
            programSourceLabel={programSourceLabel}
            onClaimBazaarCode={handleClaimBazaarCode}
            onCacheSummary={handleCacheSummary}
            onChangeOnboarding={setOnboarding}
            onResetOnboarding={handleStartOver}
            onRecommend={handleRecommend}
            onSaveRecommended={handleSaveRecommended}
            onOpenSyncModal={() => setSyncModalOpen(true)}
            onGoToOrganizerImport={goToOrganizerImport}
            onGoToProgram={() => navigate('program')}
            onGoToSchedule={() => navigate('schedule')}
            onGoToBazaar={() => navigate('bazaar')}
          />
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            sessions={sessions}
            savedSessionIds={savedSessionIds}
            reasonsBySession={reasonsBySession}
            countsBySession={countsBySession}
            lastSavedAt={lastSavedAt}
            isSaving={isSavingSchedule}
            selectedAgeGroups={onboarding.ageGroups}
            summaryCache={summaryCache}
            voicePlayer={voicePlayer}
            onCacheSummary={handleCacheSummary}
            onRemoveSession={handleRemoveFromSchedule}
            onClearSchedule={handleClearSchedule}
            onGoToForYou={() => navigate('for-you')}
            onGoToProgram={() => navigate('program')}
          />
        )}

        {activeTab === 'program' && (
          <ProgramView
            sessions={sessions}
            countsBySession={countsBySession}
            savedSessionIds={savedSessionIds}
            isSaving={isSavingSchedule}
            selectedAgeGroups={onboarding.ageGroups}
            summaryCache={summaryCache}
            voicePlayer={voicePlayer}
            onCacheSummary={handleCacheSummary}
            onToggleSession={handleToggleProgramSession}
            onSwapSession={handleSwapSession}
            onGoToOrganizerImport={goToOrganizerImport}
          />
        )}

        {activeTab === 'bazaar' && (
          <BazaarView
            claimedCodes={claimedCodes}
            bazaarClaims={bazaarClaims}
            selectedAgeGroups={onboarding.ageGroups}
            onClaimCode={handleClaimBazaarCode}
          />
        )}

        {activeTab === 'organizer' && (
          <OrganizerView
            initialTab={organizerInitialTab}
            bazaarClaims={bazaarClaims}
            onProgramChanged={refreshProgram}
          />
        )}
      </main>

      {/* Quiet desktop footer */}
      <footer className="hidden md:block border-t border-line bg-surface/60">
        <div className="mx-auto max-w-6xl px-8 py-5 flex items-center justify-between text-xs text-ink-muted">
          <span>Sync · Voice-first navigation • Debuting at MASCON 2026</span>
          <span>No names, emails, or contact details are collected.</span>
        </div>
      </footer>

      {/* Mobile fixed bottom tab bar (56px, total sticky height 108px <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[56px] pt-1.5 pb-safe bg-surface/95 backdrop-blur-md border-t border-line grid grid-cols-5"
      >
        <button
          type="button"
          onClick={() => navigate('for-you')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
            activeTab === 'for-you' ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          <Compass className="h-5 w-5" aria-hidden="true" />
          <span className="whitespace-nowrap">For You</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('schedule')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
            activeTab === 'schedule' ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          <Bookmark className="h-5 w-5" aria-hidden="true" />
          <span className="whitespace-nowrap">
            {savedSessionIds.length > 0 ? `Saved (${savedSessionIds.length})` : 'Saved'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('program')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
            activeTab === 'program' ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          <List className="h-5 w-5" aria-hidden="true" />
          <span className="whitespace-nowrap">Program</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('bazaar')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
            activeTab === 'bazaar' ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          <Store className="h-5 w-5" aria-hidden="true" />
          <span className="whitespace-nowrap">Bazaar</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('organizer')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
            activeTab === 'organizer' ? 'text-accent' : 'text-ink-muted'
          }`}
        >
          <BarChart3 className="h-5 w-5" aria-hidden="true" />
          <span className="whitespace-nowrap">Organizer</span>
        </button>
      </nav>

      {/* Persistent floating Sync Guide button & slide-up drawer */}
      <MasconGuideDrawer
        profile={{
          ageGroups: onboarding.ageGroups,
          vibe: onboarding.vibe,
          duration: onboarding.duration,
          interests: onboarding.interests,
        }}
        itinerarySessionIds={recommendation?.recommendations.map((r) => r.sessionId) ?? []}
        savedSessionIds={savedSessionIds}
        voicePlayer={voicePlayer}
        onOpenVoiceSettings={() => setVoiceSettingsOpen(true)}
        onUpdateVibe={handleUpdateVibeFromChat}
        onSwapSession={handleSwapStopFromChat}
      />

      <VoiceSettingsModal
        open={voiceSettingsOpen}
        onClose={() => setVoiceSettingsOpen(false)}
        voicePlayer={voicePlayer}
      />

      <DemoStatsModal
        open={demoStatsOpen}
        stats={demoStats}
        onClose={() => setDemoStatsOpen(false)}
        onStartOver={handleStartOver}
        onResetMetrics={handleResetMetrics}
      />

      <ScheduleSyncModal
        open={syncModalOpen}
        sessionCount={sessions.length}
        programUpdatedAt={programUpdatedAt}
        programSourceLabel={programSourceLabel}
        onClose={() => setSyncModalOpen(false)}
        onProgramSynced={handleProgramSynced}
      />
    </div>
  );
}
