import type {
  AgeGroupId,
  AttendeePreferences,
  McCormickArea,
  ProgramSession,
  RecommendResponse,
  RecommendedSessionItem,
  SeatFillerNudge,
  TimelineBlock,
  VibeId,
} from './types.ts';
import { suggestBazaarStands } from './bazaar.ts';
import {
  compareSessionsChronologically,
  formatTimeRange,
  normalizeDay,
  sessionsOverlap,
} from './time.ts';

export const AGE_GROUP_LABELS: Record<AgeGroupId, string> = {
  kids: 'Kids (5–12)',
  youth: 'Youth (13–22)',
  adults: 'Adults (23+)',
};

export const VIBE_LABELS: Record<VibeId, string> = {
  learn: 'Learn',
  fun: 'Have Fun',
  exploring: 'Exploring',
};

export function inferMcCormickArea(session: Pick<ProgramSession, 'room' | 'track' | 'title'>): McCormickArea {
  const hay = `${session.room} ${session.track ?? ''} ${session.title}`.toLowerCase();

  if (/bazaar|hall b1|north building|booth|expo|market|food|sweets|clothing|hijab|shopping/.test(hay)) {
    return 'Bazaar (North Building Hall B1)';
  }
  if (/youth|teen|kid|child|junior|family fun|game|sport|tournament|msa|campus/.test(hay)) {
    return 'Youth Area';
  }
  if (/main hall|grand ballroom|ballroom|keynote|plenary|hall a|hall s|general session/.test(hay)) {
    return 'Main Hall';
  }
  return 'Lecture Rooms';
}

export function inferAgeGroupsForSession(session: ProgramSession): AgeGroupId[] {
  if (Array.isArray(session.ageGroups) && session.ageGroups.length > 0) {
    return session.ageGroups;
  }
  const hay = `${session.title} ${session.track ?? ''} ${session.room} ${session.description ?? ''}`.toLowerCase();
  const tags: AgeGroupId[] = [];
  if (/kid|child|junior|puppet|story carpet|craft|mini-maker|family|game show|all ages|bazaar|nasheed/.test(hay)) {
    tags.push('kids');
  }
  if (/youth|teen|msa|campus|student|college|makers|trivia|bazaar|keynote|art|calligraphy|spirituality|nasheed|charity/.test(hay)) {
    tags.push('youth');
  }
  if (/adult|parent|marriage|raising|hajj|umrah|keynote|plenary|charity|quran|panel|fashion|books|art|family|bazaar|spirituality/.test(hay)) {
    tags.push('adults');
  }
  return tags.length > 0 ? Array.from(new Set(tags)) : ['adults', 'youth'];
}

export function inferVibesForSession(session: ProgramSession): VibeId[] {
  if (Array.isArray(session.vibes) && session.vibes.length > 0) {
    return session.vibes;
  }
  const hay = `${session.title} ${session.track ?? ''} ${session.room} ${session.description ?? ''}`.toLowerCase();
  const vibes: VibeId[] = [];
  if (/keynote|lecture|workshop|clinic|panel|quran|reflection|raising|marriage|campus|leadership|deep|lab|talk/.test(hay)) {
    vibes.push('learn');
  }
  if (/fun|game|trivia|puppet|story|craft|maker|sweet|food|treat|nasheed|bazaar|sing|art|studio/.test(hay)) {
    vibes.push('fun');
  }
  if (/bazaar|tour|walk-through|kickoff|art|fashion|charity|travel|hajj|showcase|opening|closing|family/.test(hay)) {
    vibes.push('exploring');
  }
  return vibes.length > 0 ? Array.from(new Set(vibes)) : ['exploring', 'learn'];
}

// Approximate indoor walking minutes at McCormick Place between key MASCON zones
const WALK_MINUTES: Record<McCormickArea, Record<McCormickArea, number>> = {
  'Main Hall': {
    'Main Hall': 2,
    'Lecture Rooms': 5,
    'Youth Area': 7,
    'Bazaar (North Building Hall B1)': 9,
  },
  'Lecture Rooms': {
    'Main Hall': 5,
    'Lecture Rooms': 3,
    'Youth Area': 6,
    'Bazaar (North Building Hall B1)': 8,
  },
  'Youth Area': {
    'Main Hall': 7,
    'Lecture Rooms': 6,
    'Youth Area': 2,
    'Bazaar (North Building Hall B1)': 6,
  },
  'Bazaar (North Building Hall B1)': {
    'Main Hall': 9,
    'Lecture Rooms': 8,
    'Youth Area': 6,
    'Bazaar (North Building Hall B1)': 3,
  },
};

export function getWalkMinutes(from: McCormickArea, to: McCormickArea): number {
  return WALK_MINUTES[from]?.[to] ?? 6;
}

export function getFamilyMeetupSpot(areas: McCormickArea[]): string {
  const unique = Array.from(new Set(areas));
  if (unique.length === 1) {
    if (unique[0] === 'Bazaar (North Building Hall B1)') {
      return 'Bazaar Hall B1 Welcome Desk near the North Building escalators';
    }
    if (unique[0] === 'Main Hall') {
      return 'Main Hall West Foyer seating area by the water stations';
    }
    if (unique[0] === 'Youth Area') {
      return 'Youth Area check-in lounge just outside the activity rooms';
    }
    return 'South Building Level 1 Atrium outside the Lecture Rooms';
  }

  const hasBazaar = unique.includes('Bazaar (North Building Hall B1)');
  const hasMain = unique.includes('Main Hall');
  const hasYouth = unique.includes('Youth Area');

  if (hasBazaar && hasMain) {
    return 'Grand Concourse Skybridge landing (midway between Main Hall and Bazaar Hall B1)';
  }
  if (hasBazaar && hasYouth) {
    return 'North Building Hall B1 escalator lobby near the café kiosks';
  }
  if (hasMain && hasYouth) {
    return 'Level 2.5 Concourse coffee stand between Main Hall and Youth Area';
  }
  return 'Grand Concourse central info desk (equal walk from Main Hall, Lecture Rooms, and Hall B1)';
}

export function formatWalkTransition(from: McCormickArea, to: McCormickArea): string {
  const mins = getWalkMinutes(from, to);
  if (from === to) {
    return `Same zone (${to}) · ~${mins} min between rooms`;
  }
  return `~${mins} min walk from ${from} to ${to}`;
}

export function buildSeatFillerNudge(
  program: ProgramSession[],
  countsBySession: Record<string, number>,
  vibe: VibeId,
  interests: string[],
  excludedIds: Set<string>
): SeatFillerNudge | undefined {
  if (program.length === 0) return undefined;

  const interestLower = interests.map((i) => i.toLowerCase());
  const vibeKeywords: Record<VibeId, string[]> = {
    learn: ['workshop', 'lecture', 'session', 'panel', 'deep', 'leadership', 'spirituality', 'qa', 'q&a'],
    fun: ['fun', 'interactive', 'game', 'youth', 'kids', 'bazaar', 'food', 'sweets', 'live', 'quiz'],
    exploring: ['bazaar', 'expo', 'art', 'books', 'travel', 'hajj', 'charity', 'walk', 'intro', 'tour'],
  };

  const candidates = program
    .filter((s) => !excludedIds.has(s.id))
    .map((s) => {
      const saved = countsBySession[s.id] ?? 0;
      const openSeats = Math.max(0, s.capacity - saved);
      const fillRatio = s.capacity > 0 ? saved / s.capacity : 0;
      const text = `${s.title} ${s.track ?? ''} ${s.description ?? ''} ${s.room}`.toLowerCase();

      let score = (1 - fillRatio) * 10;
      if (interestLower.some((tag) => tag.split(/[&\s]+/).some((w) => w.length > 3 && text.includes(w)))) {
        score += 6;
      }
      if (vibeKeywords[vibe].some((kw) => text.includes(kw))) {
        score += 4;
      }
      if (/workshop|room|s\d+|n\d+/i.test(`${s.title} ${s.room}`)) {
        score += 2;
      }

      return { session: s, openSeats, score };
    })
    .filter((c) => c.openSeats > 0)
    .sort((a, b) => b.score - a.score);

  const pick = candidates[0]?.session ?? program[0];
  const saved = countsBySession[pick.id] ?? 0;
  const openSeats = Math.max(3, pick.capacity - saved);
  const area = inferMcCormickArea(pick);

  const roomCode = pick.room.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'B1';
  const perkCode = `SYNC-${roomCode}-2`;

  return {
    sessionId: pick.id,
    title: pick.title,
    room: pick.room,
    area,
    seatsOpen: openSeats,
    startsInMinutes: 15,
    perkCode,
    perkLabel: '$2 Bazaar snack code',
    message: `${openSeats} seats open in ${pick.room} (${pick.title}) — check in now to unlock a $2 Bazaar snack code.`,
    simulated: true,
  };
}

/**
 * Generates an immediate conflict-free starter itinerary directly from the synced
 * schedule so attendees open Sync straight to a live timeline with zero input.
 */
export function buildInstantItinerary(
  program: ProgramSession[],
  countsBySession: Record<string, number>,
  preferences: Partial<AttendeePreferences> = {}
): RecommendResponse | null {
  if (program.length === 0) return null;

  const targetAges: AgeGroupId[] =
    preferences.ageGroups && preferences.ageGroups.length > 0
      ? preferences.ageGroups
      : ['adults'];
  const familyMode = targetAges.length > 1;
  const vibe: VibeId = preferences.vibe ?? 'exploring';
  const duration = preferences.duration ?? 'half-day';
  const interests = preferences.interests ?? [];
  const interestWords = interests
    .flatMap((t) => t.toLowerCase().split(/[&\s,]+/))
    .filter((w) => w.length > 2);

  const targetBlocks = duration === '1-hour' ? 2 : duration === 'full-day' ? 6 : 4;

  const scored = [...program]
    .sort(compareSessionsChronologically)
    .map((s) => {
      const ages = inferAgeGroupsForSession(s);
      const vibes = inferVibesForSession(s);
      const hay = `${s.title} ${s.track ?? ''} ${s.description ?? ''}`.toLowerCase();
      let score = 0;
      if (vibes.includes(vibe)) score += 6;
      const matchingAges = ages.filter((a) => targetAges.includes(a));
      score += matchingAges.length * 4;
      if (interestWords.some((w) => hay.includes(w))) score += 5;
      if (inferMcCormickArea(s) === 'Main Hall') score += 1;
      const seatsOpen = Math.max(0, s.capacity - (countsBySession[s.id] ?? 0));
      if (seatsOpen > 0) score += 1;

      const reasonParts: string[] = [];
      if (vibes.includes(vibe)) reasonParts.push(`Great fit for ${VIBE_LABELS[vibe]}`);
      if (matchingAges.length > 0) {
        reasonParts.push(`suited for ${matchingAges.map((g) => AGE_GROUP_LABELS[g].split(' ')[0]).join(' & ')}`);
      }
      const area = inferMcCormickArea(s);
      const reason =
        reasonParts.length > 0
          ? `${reasonParts.join(', ')} in ${area}.`
          : `Featured highlight in ${area} from the synced MASCON agenda.`;

      return {
        session: s,
        ages: matchingAges.length > 0 ? matchingAges : targetAges,
        score,
        area,
        reason,
      };
    });

  // Sort high score while keeping chronological tie-break
  const orderedByScore = [...scored].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return compareSessionsChronologically(a.session, b.session);
  });

  const accepted: RecommendedSessionItem[] = [];
  for (const cand of orderedByScore) {
    if (accepted.length >= (familyMode ? targetBlocks * 2 : targetBlocks)) break;
    if (!familyMode) {
      if (accepted.some((a) => sessionsOverlap(a.session, cand.session))) continue;
      accepted.push({
        sessionId: cand.session.id,
        reason: cand.reason,
        session: cand.session,
        savedCount: countsBySession[cand.session.id] ?? 0,
        area: cand.area,
        targetAgeGroups: targetAges,
      });
    } else {
      const freeAges = cand.ages.filter(
        (age) =>
          !accepted.some(
            (picked) => picked.targetAgeGroups.includes(age) && sessionsOverlap(picked.session, cand.session)
          )
      );
      if (freeAges.length === 0) continue;
      accepted.push({
        sessionId: cand.session.id,
        reason: cand.reason,
        session: cand.session,
        savedCount: countsBySession[cand.session.id] ?? 0,
        area: cand.area,
        targetAgeGroups: freeAges,
      });
    }
  }

  accepted.sort((a, b) => compareSessionsChronologically(a.session, b.session));

  const blocks: TimelineBlock[] = [];
  for (const item of accepted) {
    const overlappingBlock = familyMode
      ? blocks.find(
          (b) =>
            normalizeDay(b.day) === normalizeDay(item.session.day) &&
            b.items.some((existing) => sessionsOverlap(existing.session, item.session))
        )
      : undefined;

    if (overlappingBlock) {
      overlappingBlock.items.push(item);
      overlappingBlock.isSplit = true;
    } else {
      blocks.push({
        id: `instant-${blocks.length + 1}-${item.session.id}`,
        day: item.session.day,
        timeLabel: formatTimeRange(item.session.startTime, item.session.endTime),
        isSplit: false,
        items: [item],
      });
    }
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.isSplit && block.items.length > 1) {
      block.meetupSpot = getFamilyMeetupSpot(block.items.map((it) => it.area));
    }
    if (i > 0 && normalizeDay(blocks[i - 1].day) === normalizeDay(block.day)) {
      block.walkNote = formatWalkTransition(blocks[i - 1].items[0].area, block.items[0].area);
    }
  }

  const pickedIds = new Set(accepted.map((a) => a.sessionId));
  const seatFillerNudge = buildSeatFillerNudge(program, countsBySession, vibe, interests, pickedIds);
  const suggestedBazaarStands = suggestBazaarStands(
    {
      ageGroups: targetAges,
      vibe,
      duration,
      interests,
      selectedDays: preferences.selectedDays ?? [],
      selectedPeriods: [],
    },
    4
  );

  return {
    summary: `Live highlights pulled from the synced MASCON / Whova agenda — customize anytime on the left and tap Build My Sync Plan for Gemini-tailored picks.`,
    familyMode,
    overallMeetupSpot: familyMode
      ? getFamilyMeetupSpot(accepted.map((a) => a.area))
      : undefined,
    recommendations: accepted,
    blocks,
    seatFillerNudge,
    suggestedBazaarStands,
  };
}

export function formatSyncedAgo(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'just now';
  const parsed = new Date(isoTimestamp).getTime();
  if (!Number.isFinite(parsed)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(parsed).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
