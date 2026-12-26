import type { ProgramSession } from './types.ts';

const DAY_ORDER: Record<string, number> = {
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
  sun: 7, sunday: 7,
};

export const PERIOD_WINDOWS: Record<
  'morning' | 'midday' | 'afternoon' | 'evening',
  { label: string; shortLabel: string; startMinutes: number; endMinutes: number; rangeText: string }
> = {
  morning: {
    label: 'Morning',
    shortLabel: 'Morning',
    startMinutes: 7 * 60,
    endMinutes: 12 * 60,
    rangeText: 'Before 12:00 PM',
  },
  midday: {
    label: 'Midday',
    shortLabel: 'Midday',
    startMinutes: 12 * 60,
    endMinutes: 15 * 60,
    rangeText: '12:00–3:00 PM',
  },
  afternoon: {
    label: 'Afternoon',
    shortLabel: 'Afternoon',
    startMinutes: 15 * 60,
    endMinutes: 18 * 60,
    rangeText: '3:00–6:00 PM',
  },
  evening: {
    label: 'Evening',
    shortLabel: 'Evening',
    startMinutes: 18 * 60,
    endMinutes: 23 * 60 + 59,
    rangeText: 'After 6:00 PM',
  },
};

export function normalizeDay(day: string): string {
  return day.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getDaySortKey(day: string): number {
  const norm = normalizeDay(day);
  const firstWord = norm.split(/[\s,.-]+/)[0];
  if (firstWord && DAY_ORDER[firstWord] !== undefined) {
    return DAY_ORDER[firstWord];
  }
  const dateMatch = norm.match(/(\d{1,2})\/(\d{1,2})/);
  if (dateMatch) {
    return 100 + Number(dateMatch[1]) * 31 + Number(dateMatch[2]);
  }
  const numMatch = norm.match(/day\s*(\d+)/);
  if (numMatch) {
    return 20 + Number(numMatch[1]);
  }
  return 500;
}

export function parseTimeToMinutes(value: string): number | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/\./g, '');

  // Match 12-hour format: e.g. "9:30 am", "9am", "12:15pm"
  const twelveHour = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (twelveHour) {
    let hour = Number(twelveHour[1]);
    const minute = twelveHour[2] ? Number(twelveHour[2]) : 0;
    const meridiem = twelveHour[3];
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (meridiem === 'pm' && hour !== 12) hour += 12;
    return hour * 60 + minute;
  }

  // Match 24-hour format: e.g. "14:30", "09:00"
  const twentyFour = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFour) {
    const hour = Number(twentyFour[1]);
    const minute = Number(twentyFour[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  return null;
}

export function formatMinutesTo12Hour(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const meridiem = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, '0')} ${meridiem}`;
}

export function formatTimeRange(startTime: string, endTime: string): string {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  if (s !== null && e !== null) {
    return `${formatMinutesTo12Hour(s)} – ${formatMinutesTo12Hour(e)}`;
  }
  return `${startTime.trim()} – ${endTime.trim()}`;
}

export function sessionsOverlap(a: ProgramSession, b: ProgramSession): boolean {
  if (a.id === b.id) return false;
  if (normalizeDay(a.day) !== normalizeDay(b.day)) return false;

  const startA = parseTimeToMinutes(a.startTime);
  const endA = parseTimeToMinutes(a.endTime);
  const startB = parseTimeToMinutes(b.startTime);
  const endB = parseTimeToMinutes(b.endTime);

  if (startA === null || endA === null || startB === null || endB === null) {
    return a.startTime.trim().toLowerCase() === b.startTime.trim().toLowerCase();
  }

  return startA < endB && startB < endA;
}

export function sessionMatchesAvailability(
  session: ProgramSession,
  selectedDays: string[],
  selectedPeriods: Array<'morning' | 'midday' | 'afternoon' | 'evening'>
): boolean {
  if (selectedDays.length > 0) {
    const daySet = new Set(selectedDays.map(normalizeDay));
    if (!daySet.has(normalizeDay(session.day))) {
      return false;
    }
  }

  if (selectedPeriods.length > 0 && selectedPeriods.length < 4) {
    const start = parseTimeToMinutes(session.startTime);
    const end = parseTimeToMinutes(session.endTime);
    if (start === null || end === null) return true;
    const fitsPeriod = selectedPeriods.some((periodKey) => {
      const window = PERIOD_WINDOWS[periodKey];
      // Session overlaps substantially with or starts inside the selected window
      const overlapStart = Math.max(start, window.startMinutes);
      const overlapEnd = Math.min(end, window.endMinutes);
      return overlapEnd > overlapStart;
    });
    if (!fitsPeriod) return false;
  }

  return true;
}

export function compareSessionsChronologically(a: ProgramSession, b: ProgramSession): number {
  const dayDiff = getDaySortKey(a.day) - getDaySortKey(b.day);
  if (dayDiff !== 0) return dayDiff;
  const dayTextDiff = a.day.localeCompare(b.day);
  if (dayTextDiff !== 0 && getDaySortKey(a.day) === 500) return dayTextDiff;

  const startA = parseTimeToMinutes(a.startTime) ?? 9999;
  const startB = parseTimeToMinutes(b.startTime) ?? 9999;
  if (startA !== startB) return startA - startB;

  const endA = parseTimeToMinutes(a.endTime) ?? 9999;
  const endB = parseTimeToMinutes(b.endTime) ?? 9999;
  if (endA !== endB) return endA - endB;

  return a.title.localeCompare(b.title);
}

export function getUniqueDays(sessions: ProgramSession[]): string[] {
  const seen = new Map<string, string>();
  for (const session of sessions) {
    const norm = normalizeDay(session.day);
    if (!seen.has(norm) && session.day.trim()) {
      seen.set(norm, session.day.trim());
    }
  }
  return Array.from(seen.values()).sort((a, b) => {
    const keyDiff = getDaySortKey(a) - getDaySortKey(b);
    return keyDiff !== 0 ? keyDiff : a.localeCompare(b);
  });
}

export function getUniqueTracks(sessions: ProgramSession[]): string[] {
  const seen = new Map<string, string>();
  for (const session of sessions) {
    const t = session.track?.trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.set(t.toLowerCase(), t);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export function getOccupancyStatus(savedCount: number, capacity: number): {
  status: 'open' | 'filling' | 'full' | 'over';
  label: string;
  pct: number;
} {
  if (capacity <= 0) {
    return { status: savedCount > 0 ? 'over' : 'open', label: savedCount > 0 ? 'No limit set' : 'Open', pct: 0 };
  }
  const pct = Math.round((savedCount / capacity) * 100);
  if (savedCount > capacity) return { status: 'over', label: 'Over capacity', pct };
  if (savedCount === capacity) return { status: 'full', label: 'Full', pct };
  if (pct >= 75) return { status: 'filling', label: 'Filling fast', pct };
  return { status: 'open', label: 'Open', pct };
}

export function findConflicts(target: ProgramSession, schedule: ProgramSession[]): ProgramSession[] {
  return schedule.filter((s) => sessionsOverlap(target, s));
}

export function formatScheduleAsText(
  sessions: ProgramSession[],
  reasonsBySession: Record<string, string> = {}
): string {
  const sorted = [...sessions].sort(compareSessionsChronologically);
  const lines: string[] = ['Sync Schedule (MASCON 2026)', ''];
  let currentDay = '';
  for (const s of sorted) {
    if (normalizeDay(s.day) !== normalizeDay(currentDay)) {
      if (currentDay) lines.push('');
      currentDay = s.day;
      lines.push(currentDay);
      lines.push('-'.repeat(currentDay.length));
    }
    lines.push(`${formatTimeRange(s.startTime, s.endTime)} · ${s.title}`);
    lines.push(`  Room: ${s.room}${s.track ? ` · ${s.track}` : ''}`);
    const reason = reasonsBySession[s.id];
    if (reason) {
      lines.push(`  Why: ${reason}`);
    }
  }
  return lines.join('\n');
}

export function csvEscape(value: string | number | undefined): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
