import { useMemo, useState } from 'react';
import { Check, Clock, Copy, MapPin, Trash2 } from 'lucide-react';
import type { AgeGroupId, ProgramSession, SummaryResponse } from '../../shared/types.ts';
import { inferMcCormickArea } from '../../shared/mascon.ts';
import {
  compareSessionsChronologically,
  findConflicts,
  formatScheduleAsText,
  formatTimeRange,
  getOccupancyStatus,
  getUniqueDays,
  normalizeDay,
} from '../../shared/time.ts';
import { SessionCardTabs } from './SessionCardTabs.tsx';
import type { VoicePlayerController } from '../lib/tts.ts';

interface ScheduleViewProps {
  sessions: ProgramSession[];
  savedSessionIds: string[];
  reasonsBySession: Record<string, string>;
  countsBySession: Record<string, number>;
  lastSavedAt: string | null;
  isSaving: boolean;
  selectedAgeGroups: AgeGroupId[];
  summaryCache: Record<string, SummaryResponse>;
  voicePlayer: VoicePlayerController;
  onCacheSummary: (key: string, summary: SummaryResponse) => void;
  onRemoveSession: (sessionId: string) => Promise<void>;
  onClearSchedule: () => Promise<void>;
  onGoToForYou: () => void;
  onGoToProgram: () => void;
}

export function ScheduleView({
  sessions,
  savedSessionIds,
  reasonsBySession,
  countsBySession,
  lastSavedAt,
  isSaving,
  selectedAgeGroups,
  summaryCache,
  voicePlayer,
  onCacheSummary,
  onRemoveSession,
  onClearSchedule,
  onGoToForYou,
  onGoToProgram,
}: ScheduleViewProps) {
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const savedSessions = useMemo(() => {
    const idSet = new Set(savedSessionIds);
    return sessions.filter((s) => idSet.has(s.id)).sort(compareSessionsChronologically);
  }, [sessions, savedSessionIds]);

  const groupedByDay = useMemo(() => {
    const days = getUniqueDays(savedSessions);
    return days.map((day) => ({
      day,
      items: savedSessions.filter((s) => normalizeDay(s.day) === normalizeDay(day)),
    }));
  }, [savedSessions]);

  const conflictCount = useMemo(() => {
    let pairs = 0;
    for (let i = 0; i < savedSessions.length; i += 1) {
      for (let j = i + 1; j < savedSessions.length; j += 1) {
        if (findConflicts(savedSessions[i], [savedSessions[j]]).length > 0) {
          pairs += 1;
        }
      }
    }
    return pairs;
  }, [savedSessions]);

  const handleCopy = async () => {
    const text = formatScheduleAsText(savedSessions, reasonsBySession);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback if clipboard API unavailable
      setCopied(false);
    }
  };

  const formattedSavedTime = useMemo(() => {
    if (!lastSavedAt) return null;
    const d = new Date(lastSavedAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }, [lastSavedAt]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            My schedule
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Saved anonymously on this device and counted toward room capacity. No personal details stored.
          </p>
        </div>
        {savedSessions.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-surface text-sm font-medium text-ink hover:border-ink/30 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-accent" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copy schedule
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {savedSessions.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 md:p-10 space-y-4 max-w-2xl">
          <h2 className="font-display text-2xl font-semibold text-ink">No saved sessions yet</h2>
          <p className="text-[15px] leading-relaxed text-ink-secondary">
            Answer the three quick questions to build a conflict-free plan, or pick sessions
            directly from the official program.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={onGoToForYou}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Get recommendations
            </button>
            <button
              type="button"
              onClick={onGoToProgram}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-line bg-surface text-sm font-medium text-ink hover:border-ink/30 transition-colors whitespace-nowrap cursor-pointer"
            >
              Browse program
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Timeline */}
          <div className="lg:col-span-8 space-y-6">
            {groupedByDay.map((group) => (
              <section key={group.day} className="rounded-2xl border border-line bg-surface overflow-hidden">
                <div className="px-6 py-3.5 bg-surface-muted border-b border-line flex items-baseline justify-between gap-4">
                  <h2 className="font-display text-lg font-semibold text-ink">{group.day}</h2>
                  <span className="text-xs font-mono-tabular text-ink-muted">
                    {group.items.length} {group.items.length === 1 ? 'session' : 'sessions'}
                  </span>
                </div>
                <ul className="divide-y divide-line">
                  {group.items.map((session) => {
                    const liveCount = countsBySession[session.id] ?? 0;
                    const occ = getOccupancyStatus(liveCount, session.capacity);
                    const conflicts = findConflicts(session, savedSessions);
                    const reason = reasonsBySession[session.id];

                    return (
                      <li key={session.id} className="px-6 py-5 flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular text-ink-muted">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {formatTimeRange(session.startTime, session.endTime)}
                            </span>
                            {session.track && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">{session.track}</span>
                              </>
                            )}
                          </div>

                          <h3 className="text-base font-semibold text-ink leading-snug">
                            {session.title}
                          </h3>

                          <SessionCardTabs
                            sessionId={session.id}
                            availableAgeGroups={selectedAgeGroups}
                            defaultAgeGroup={selectedAgeGroups[0] ?? 'adults'}
                            summaryCache={summaryCache}
                            voicePlayer={voicePlayer}
                            onCacheSummary={onCacheSummary}
                            detailsContent={
                              <div className="space-y-1.5">
                                {reason && (
                                  <p className="text-sm text-ink-secondary leading-snug">{reason}</p>
                                )}

                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 text-xs text-ink-muted">
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3 w-3" aria-hidden="true" />
                                    {session.room} · {inferMcCormickArea(session)}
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
                                    {liveCount} / {session.capacity} seats ({occ.label})
                                  </span>
                                </div>

                                {conflicts.length > 0 && (
                                  <p className="mt-2 text-xs text-warn bg-warn-soft border border-warn/20 rounded-lg px-3 py-1.5">
                                    Overlaps with {conflicts.map((c) => c.title).join(', ')}.
                                  </p>
                                )}
                              </div>
                            }
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemoveSession(session.id)}
                          disabled={isSaving}
                          aria-label={`Remove ${session.title} from schedule`}
                          className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl border border-line text-ink-muted hover:text-danger hover:border-danger/40 hover:bg-danger-soft/50 transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          {/* Summary rail */}
          <aside className="lg:col-span-4 rounded-2xl border border-line bg-surface p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-ink">Schedule summary</h2>
            <dl className="divide-y divide-line text-sm">
              <div className="py-2.5 flex items-baseline justify-between gap-4">
                <dt className="text-ink-secondary">Saved sessions</dt>
                <dd className="font-mono-tabular font-semibold text-ink">{savedSessions.length}</dd>
              </div>
              <div className="py-2.5 flex items-baseline justify-between gap-4">
                <dt className="text-ink-secondary">Days covered</dt>
                <dd className="font-mono-tabular font-semibold text-ink">{groupedByDay.length}</dd>
              </div>
              <div className="py-2.5 flex items-baseline justify-between gap-4">
                <dt className="text-ink-secondary">Time conflicts</dt>
                <dd
                  className={`font-semibold ${
                    conflictCount === 0 ? 'text-accent' : 'text-warn'
                  }`}
                >
                  {conflictCount === 0 ? 'None' : `${conflictCount} overlap${conflictCount === 1 ? '' : 's'}`}
                </dd>
              </div>
              {formattedSavedTime && (
                <div className="py-2.5 flex items-baseline justify-between gap-4">
                  <dt className="text-ink-secondary">Last saved</dt>
                  <dd className="font-mono-tabular text-ink-muted">{formattedSavedTime}</dd>
                </div>
              )}
            </dl>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onGoToProgram}
                className="w-full min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-ink/30 transition-colors cursor-pointer"
              >
                Add or swap sessions
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full min-h-[44px] rounded-xl px-4 py-2 text-sm font-medium text-danger hover:bg-danger-soft transition-colors cursor-pointer"
                >
                  Clear saved schedule
                </button>
              ) : (
                <div className="rounded-xl border border-danger/25 bg-danger-soft p-3 space-y-2.5">
                  <p className="text-xs text-danger font-medium">
                    Remove all saved sessions and release your seat counts?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        await onClearSchedule();
                        setConfirmClear(false);
                      }}
                      className="flex-1 min-h-[40px] rounded-lg bg-danger text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Yes, clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="flex-1 min-h-[40px] rounded-lg border border-line bg-surface text-xs font-medium text-ink cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
