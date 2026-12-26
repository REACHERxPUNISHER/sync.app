import { useEffect } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { DemoStats } from '../lib/demoStats.ts';

interface DemoStatsModalProps {
  open: boolean;
  stats: DemoStats;
  onClose: () => void;
  onStartOver: () => void;
  onResetMetrics: () => void;
}

export function DemoStatsModal({
  open,
  stats,
  onClose,
  onStartOver,
  onResetMetrics,
}: DemoStatsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const avgTime =
    stats.plansBuilt > 0 ? Math.round((stats.totalPlanSec / stats.plansBuilt) * 10) / 10 : null;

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
        aria-label="Demo Stats and Proof"
        className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-line bg-surface p-6 space-y-5 shadow-2xl pb-safe"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line pb-3.5">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">Demo Stats / Proof</h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Real on-device metrics stored locally in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Demo Stats"
            className="min-h-[40px] min-w-[40px] rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <div className="rounded-xl border border-line bg-canvas px-4 py-3.5 flex items-baseline justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-ink">Time to Plan</p>
              <p className="text-xs text-ink-muted">
                {stats.plansBuilt > 0 && avgTime !== null
                  ? `Avg ${avgTime}s across ${stats.plansBuilt} ${stats.plansBuilt === 1 ? 'run' : 'runs'}`
                  : 'Starts when onboarding opens'}
              </p>
            </div>
            <p className="font-mono-tabular text-2xl font-semibold text-accent shrink-0">
              {stats.lastTimeToPlanSec !== null ? `${stats.lastTimeToPlanSec}s` : '—'}
            </p>
          </div>

          <div className="rounded-xl border border-line bg-canvas px-4 py-3.5 flex items-baseline justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-ink">Voice Replies Played</p>
              <p className="text-xs text-ink-muted">ElevenLabs audio clips played</p>
            </div>
            <p className="font-mono-tabular text-2xl font-semibold text-ink shrink-0">
              {stats.voiceRepliesPlayed}
            </p>
          </div>

          <div className="rounded-xl border border-line bg-canvas px-4 py-3.5 flex items-baseline justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-ink">Booth Codes Unlocked</p>
              <p className="text-xs text-ink-muted">App-Only Bazaar promo codes tapped</p>
            </div>
            <p className="font-mono-tabular text-2xl font-semibold text-ink shrink-0">
              {stats.boothCodesUnlocked}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onStartOver();
              onClose();
            }}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Start Over
          </button>
          <button
            type="button"
            onClick={onResetMetrics}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-surface text-xs font-medium text-ink-secondary hover:text-danger hover:border-danger/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            Reset metrics
          </button>
        </div>
      </div>
    </div>
  );
}
