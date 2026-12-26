import type {
  AgeGroupId,
  AttendeePreferences,
  BazaarCategory,
  BazaarStand,
  SuggestedBazaarStand,
} from './types.ts';

export const BAZAAR_CATEGORIES: BazaarCategory[] = [
  'Food & Sweets',
  'Clothing & Hijabs',
  'Books & Art',
  'Hajj & Travel',
  'Youth & Tech',
  'Charity',
];

export const SAMPLE_BAZAAR_STANDS: BazaarStand[] = [
  {
    id: 'bazaar-420',
    name: 'Saffron & Pistachio Bakery',
    boothNumber: 'Booth #420',
    aisle: 'Aisle 400',
    category: 'Food & Sweets',
    ageGroups: ['kids', 'youth', 'adults'],
    promoTag: 'Free baklava bite with any box',
    description: 'Fresh kunafa cups, pistachio baklava tins, and warm cardamom sweets baked for Chicago convention days.',
    sponsored: true,
    discountCode: 'MASCON-SWEET15',
    discountLabel: '15% off pastry boxes',
  },
  {
    id: 'bazaar-432',
    name: 'Lakefront Chai & Coffee Bar',
    boothNumber: 'Booth #432',
    aisle: 'Aisle 400',
    category: 'Food & Sweets',
    ageGroups: ['youth', 'adults'],
    promoTag: 'BOGO iced chai 2–4 PM',
    description: 'Hand-pulled Adeni chai, rose lattes, and quick energy bites between Main Hall lectures.',
    sponsored: false,
    discountCode: 'MASCON-CHAI2',
    discountLabel: '$2 off any specialty drink',
  },
  {
    id: 'bazaar-446',
    name: 'Al-Noor Honey & Medjool Dates',
    boothNumber: 'Booth #446',
    aisle: 'Aisle 400',
    category: 'Food & Sweets',
    ageGroups: ['kids', 'adults'],
    promoTag: 'Sample flight available all day',
    description: 'Single-origin Sidr honey, stuffed chocolate dates, and gift tins packed for travel.',
    sponsored: false,
  },
  {
    id: 'bazaar-460',
    name: 'Ayah Silk & Modest Co.',
    boothNumber: 'Booth #460',
    aisle: 'Aisle 400',
    category: 'Clothing & Hijabs',
    ageGroups: ['youth', 'adults'],
    promoTag: '3-for-$35 chiffon hijab bundle',
    description: 'Breathable modal wraps, silk-touch everyday hijabs, and magnetic pins built for long conference days.',
    sponsored: true,
    discountCode: 'MASCON-AYAH20',
    discountLabel: '20% off first bundle',
  },
  {
    id: 'bazaar-512',
    name: 'Cedar Street Thobes & Kurtas',
    boothNumber: 'Booth #512',
    aisle: 'Aisle 500',
    category: 'Clothing & Hijabs',
    ageGroups: ['kids', 'youth', 'adults'],
    promoTag: 'Matching father-son sizing',
    description: 'Tailored everyday thobes, embroidered Eid sets, and crisp winter layers for all ages.',
    sponsored: false,
  },
  {
    id: 'bazaar-528',
    name: 'Mina Prayer Mats & Essentials',
    boothNumber: 'Booth #528',
    aisle: 'Aisle 500',
    category: 'Clothing & Hijabs',
    ageGroups: ['youth', 'adults'],
    promoTag: 'Free carry pouch with purchase',
    description: 'Memory-foam prayer rugs, travel wudu kits, and minimal linen abayas.',
    sponsored: false,
  },
  {
    id: 'bazaar-604',
    name: 'Crescent Press Books',
    boothNumber: 'Booth #604',
    aisle: 'Aisle 600',
    category: 'Books & Art',
    ageGroups: ['youth', 'adults'],
    promoTag: 'Signed speaker editions in stock',
    description: 'Curated history, spirituality, and modern leadership titles including books from MASCON speakers.',
    sponsored: true,
    discountCode: 'MASCON-READ15',
    discountLabel: '15% off 2+ books',
  },
  {
    id: 'bazaar-618',
    name: 'Kufic & Canvas Studio',
    boothNumber: 'Booth #618',
    aisle: 'Aisle 600',
    category: 'Books & Art',
    ageGroups: ['youth', 'adults'],
    promoTag: 'Free mini calligraphy bookmark',
    description: 'Framed geometric prints, live custom Arabic calligraphy, and archival home art.',
    sponsored: false,
  },
  {
    id: 'bazaar-624',
    name: 'Little Lantern Stories',
    boothNumber: 'Booth #624',
    aisle: 'Aisle 600',
    category: 'Books & Art',
    ageGroups: ['kids', 'adults'],
    promoTag: 'Storytime corner every hour',
    description: 'Illustrated children’s books, sticker activity packs, and bedtime reflection journals for young readers.',
    sponsored: false,
  },
  {
    id: 'bazaar-702',
    name: 'Haramain Horizon Journeys',
    boothNumber: 'Booth #702',
    aisle: 'Aisle 700',
    category: 'Hajj & Travel',
    ageGroups: ['adults'],
    promoTag: '$150 early-bird Umrah credit',
    description: 'Guided 2027 Umrah and Hajj packages with family-friendly hotels, scholars, and visa planning.',
    sponsored: true,
    discountCode: 'MASCON-UMRAH150',
    discountLabel: '$150 off 2027 deposit',
  },
  {
    id: 'bazaar-716',
    name: 'Andalus Heritage Tours',
    boothNumber: 'Booth #716',
    aisle: 'Aisle 700',
    category: 'Hajj & Travel',
    ageGroups: ['youth', 'adults'],
    promoTag: 'Free Spain & Turkey route guide',
    description: 'Small-group cultural trips covering Islamic Spain, Istanbul, and Morocco during school breaks.',
    sponsored: false,
  },
  {
    id: 'bazaar-730',
    name: 'Hijrah Travel Essentials',
    boothNumber: 'Booth #730',
    aisle: 'Aisle 700',
    category: 'Hajj & Travel',
    ageGroups: ['kids', 'youth', 'adults'],
    promoTag: 'Complete Umrah kit — save $12',
    description: 'Ihram sets, unscented travel toiletries, anti-theft pouches, and compact shoe bags.',
    sponsored: false,
  },
  {
    id: 'bazaar-808',
    name: 'DeenQuest VR Experience',
    boothNumber: 'Booth #808',
    aisle: 'Aisle 800',
    category: 'Youth & Tech',
    ageGroups: ['kids', 'youth'],
    promoTag: 'Free 5-min VR demo pass',
    description: 'Interactive virtual reality walk-throughs of historic mosques and timed family trivia challenges.',
    sponsored: true,
    discountCode: 'MASCON-VRPASS',
    discountLabel: 'Skip-the-line priority pass',
  },
  {
    id: 'bazaar-822',
    name: 'Ummah Builders Robotics',
    boothNumber: 'Booth #822',
    aisle: 'Aisle 800',
    category: 'Youth & Tech',
    ageGroups: ['kids', 'youth'],
    promoTag: 'Hands-on mini build table',
    description: 'STEM kits, coding challenges, and student robotics demos led by university mentors.',
    sponsored: false,
  },
  {
    id: 'bazaar-836',
    name: 'HafizPath Study App',
    boothNumber: 'Booth #836',
    aisle: 'Aisle 800',
    category: 'Youth & Tech',
    ageGroups: ['kids', 'youth', 'adults'],
    promoTag: '3 months free for attendees',
    description: 'Spaced-repetition Quran memorization tracker and family progress check-ins.',
    sponsored: false,
  },
  {
    id: 'bazaar-904',
    name: 'Chicago Relief Foundation',
    boothNumber: 'Booth #904',
    aisle: 'Aisle 900',
    category: 'Charity',
    ageGroups: ['kids', 'youth', 'adults'],
    promoTag: '2x matching on local meal packs',
    description: 'Pack winter hygiene kits live at the booth and learn about year-round Chicago food pantries.',
    sponsored: true,
    discountCode: 'MASCON-MATCH2X',
    discountLabel: 'Unlock $10 donor match boost',
  },
  {
    id: 'bazaar-918',
    name: 'Warm Hearts Winter Drive',
    boothNumber: 'Booth #918',
    aisle: 'Aisle 900',
    category: 'Charity',
    ageGroups: ['youth', 'adults'],
    promoTag: 'Volunteer shift sign-up board',
    description: 'Community coat distribution and youth service-hour opportunities across Chicagoland.',
    sponsored: false,
  },
  {
    id: 'bazaar-932',
    name: 'Wells of Mercy',
    boothNumber: 'Booth #932',
    aisle: 'Aisle 900',
    category: 'Charity',
    ageGroups: ['adults'],
    promoTag: 'Live well impact map',
    description: 'Clean-water projects, orphan sponsorship updates, and family sadaqah jariyah planning.',
    sponsored: false,
  },
];

function interestMatchesCategory(interests: string[], category: BazaarCategory): boolean {
  const lower = interests.map((i) => i.toLowerCase());
  const map: Record<BazaarCategory, string[]> = {
    'Food & Sweets': ['food', 'sweets'],
    'Clothing & Hijabs': ['clothing', 'hijabs'],
    'Books & Art': ['books', 'art', 'spirituality'],
    'Hajj & Travel': ['hajj', 'travel', 'spirituality'],
    'Youth & Tech': ['youth', 'leadership', 'family'],
    Charity: ['charity', 'family', 'spirituality'],
  };
  return lower.some((i) => map[category].some((kw) => i.includes(kw)));
}

function buildOneLineStandReason(
  stand: BazaarStand,
  preferences: AttendeePreferences
): string {
  const vibe = preferences.vibe;
  const ageHit =
    preferences.ageGroups.length > 0 &&
    preferences.ageGroups.some((g) => stand.ageGroups.includes(g));
  const interestHit = interestMatchesCategory(preferences.interests, stand.category);

  if (stand.id === 'bazaar-808' && vibe === 'fun') {
    return 'Hands-on VR experience that fits a fun, interactive Bazaar stop.';
  }
  if (stand.category === 'Food & Sweets' && vibe === 'fun') {
    return 'Popular quick treat stop matching your fun, lively Bazaar vibe.';
  }
  if (stand.category === 'Books & Art' && vibe === 'learn') {
    return 'Ideal follow-up stop for deeper reading and speaker titles.';
  }
  if (stand.category === 'Hajj & Travel' && vibe === 'learn') {
    return 'Practical planning and Q&A right along Aisle 700 for your learning focus.';
  }
  if (stand.category === 'Charity' && vibe === 'learn') {
    return 'Meaningful service stop to turn session takeaways into local impact.';
  }
  if (interestHit) {
    return `Matches your selected ${stand.category.toLowerCase()} interest in Hall B1.`;
  }
  if (vibe === 'exploring') {
    return `Standout pick on ${stand.aisle} for a well-rounded Bazaar walk-through.`;
  }
  if (ageHit && preferences.ageGroups.length > 1) {
    return 'Welcomes multiple age groups so the whole family can stop together.';
  }
  return `Top ${stand.category.toLowerCase()} stop in North Building Hall B1.`;
}

export function suggestBazaarStands(
  preferences: AttendeePreferences,
  count = 4
): SuggestedBazaarStand[] {
  const vibePriorities: Record<AttendeePreferences['vibe'], BazaarCategory[]> = {
    learn: ['Books & Art', 'Charity', 'Hajj & Travel'],
    fun: ['Food & Sweets', 'Youth & Tech'],
    exploring: [
      'Food & Sweets',
      'Books & Art',
      'Clothing & Hijabs',
      'Youth & Tech',
      'Hajj & Travel',
      'Charity',
    ],
  };

  const preferredCats = vibePriorities[preferences.vibe] ?? vibePriorities.exploring;

  const scored = SAMPLE_BAZAAR_STANDS.map((stand) => {
    let score = 0;
    if (preferredCats.includes(stand.category)) {
      score += 10;
    }
    if (interestMatchesCategory(preferences.interests, stand.category)) {
      score += 7;
    }
    if (
      preferences.ageGroups.length > 0 &&
      preferences.ageGroups.some((g: AgeGroupId) => stand.ageGroups.includes(g))
    ) {
      score += 4;
    }
    if (stand.sponsored) {
      score += 5;
    }
    if (preferences.vibe === 'fun' && stand.id === 'bazaar-808') {
      score += 6;
    }
    return { stand, score };
  }).sort((a, b) => b.score - a.score);

  const picked: BazaarStand[] = [];
  const usedCategories = new Set<BazaarCategory>();

  // First pass: diversify across aisles/categories
  for (const item of scored) {
    if (picked.length >= count) break;
    if (preferences.vibe === 'exploring' && usedCategories.has(item.stand.category)) {
      continue;
    }
    if (
      preferences.vibe !== 'exploring' &&
      picked.length < 3 &&
      usedCategories.has(item.stand.category) &&
      preferredCats.length >= 2
    ) {
      continue;
    }
    picked.push(item.stand);
    usedCategories.add(item.stand.category);
  }

  // Second pass fill if needed
  for (const item of scored) {
    if (picked.length >= count) break;
    if (!picked.some((s) => s.id === item.stand.id)) {
      picked.push(item.stand);
    }
  }

  return picked.map((stand) => ({
    stand,
    reason: buildOneLineStandReason(stand, preferences),
  }));
}
