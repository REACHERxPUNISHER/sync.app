const DEMO_STATS_KEY = 'mascon_demo_stats_v1';

export interface DemoStats {
  lastTimeToPlanSec: number | null;
  plansBuilt: number;
  totalPlanSec: number;
  voiceRepliesPlayed: number;
  boothCodesUnlocked: number;
  unlockedBoothIds: string[];
  quizStartedAt: number;
}

export function createInitialDemoStats(now = Date.now()): DemoStats {
  return {
    lastTimeToPlanSec: null,
    plansBuilt: 0,
    totalPlanSec: 0,
    voiceRepliesPlayed: 0,
    boothCodesUnlocked: 0,
    unlockedBoothIds: [],
    quizStartedAt: now,
  };
}

export function loadDemoStats(): DemoStats {
  try {
    const raw = window.localStorage.getItem(DEMO_STATS_KEY);
    if (!raw) return createInitialDemoStats();
    const parsed = JSON.parse(raw) as Partial<DemoStats>;
    return {
      lastTimeToPlanSec:
        typeof parsed.lastTimeToPlanSec === 'number' && Number.isFinite(parsed.lastTimeToPlanSec)
          ? parsed.lastTimeToPlanSec
          : null,
      plansBuilt:
        typeof parsed.plansBuilt === 'number' && parsed.plansBuilt >= 0
          ? Math.round(parsed.plansBuilt)
          : 0,
      totalPlanSec:
        typeof parsed.totalPlanSec === 'number' && parsed.totalPlanSec >= 0
          ? parsed.totalPlanSec
          : 0,
      voiceRepliesPlayed:
        typeof parsed.voiceRepliesPlayed === 'number' && parsed.voiceRepliesPlayed >= 0
          ? Math.round(parsed.voiceRepliesPlayed)
          : 0,
      boothCodesUnlocked:
        typeof parsed.boothCodesUnlocked === 'number' && parsed.boothCodesUnlocked >= 0
          ? Math.round(parsed.boothCodesUnlocked)
          : 0,
      unlockedBoothIds: Array.isArray(parsed.unlockedBoothIds)
        ? parsed.unlockedBoothIds.filter((id): id is string => typeof id === 'string')
        : [],
      quizStartedAt:
        typeof parsed.quizStartedAt === 'number' && parsed.quizStartedAt > 0
          ? parsed.quizStartedAt
          : Date.now(),
    };
  } catch {
    return createInitialDemoStats();
  }
}

export function persistDemoStats(stats: DemoStats): void {
  try {
    window.localStorage.setItem(DEMO_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage errors in private browsing.
  }
}
