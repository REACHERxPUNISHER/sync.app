import { useMemo, useState } from 'react';
import { Check, Copy, MapPin, Search, Tag } from 'lucide-react';
import { BAZAAR_CATEGORIES, SAMPLE_BAZAAR_STANDS } from '../../shared/bazaar.ts';
import { AGE_GROUP_LABELS } from '../../shared/mascon.ts';
import type { AgeGroupId, BazaarCategory } from '../../shared/types.ts';

interface BazaarViewProps {
  claimedCodes: Record<string, boolean>;
  bazaarClaims: Record<string, number>;
  selectedAgeGroups: AgeGroupId[];
  onClaimCode: (boothId: string) => Promise<void>;
}

export function BazaarView({
  claimedCodes,
  bazaarClaims,
  selectedAgeGroups,
  onClaimCode,
}: BazaarViewProps) {
  const [category, setCategory] = useState<BazaarCategory | 'All'>('All');
  const [ageFilter, setAgeFilter] = useState<AgeGroupId | 'all'>('all');
  const [sponsoredOnly, setSponsoredOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SAMPLE_BAZAAR_STANDS.filter((stand) => {
      if (category !== 'All' && stand.category !== category) return false;
      if (ageFilter !== 'all' && !stand.ageGroups.includes(ageFilter)) return false;
      if (sponsoredOnly && !stand.sponsored) return false;
      if (q) {
        const hay = `${stand.name} ${stand.boothNumber} ${stand.category} ${stand.promoTag} ${stand.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => Number(b.sponsored) - Number(a.sponsored));
  }, [category, ageFilter, sponsoredOnly, query]);

  const handleCopy = async (boothId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(boothId);
      window.setTimeout(() => setCopiedId((curr) => (curr === boothId ? null : curr)), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleClaim = async (boothId: string) => {
    setClaimingId(boothId);
    try {
      await onClaimCode(boothId);
    } finally {
      setClaimingId((curr) => (curr === boothId ? null : curr));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Bazaar Stands
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Sample directory representing MASCON’s 750+ booth Bazaar in North Building Hall B1.
          </p>
        </div>
        <p className="text-xs font-mono-tabular text-ink-muted shrink-0">
          {filtered.length} of {SAMPLE_BAZAAR_STANDS.length} sample stands
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-line bg-surface p-4 space-y-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="bazaar-search" className="sr-only">
            Search Bazaar stands
          </label>
          <input
            id="bazaar-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search booths, booth numbers, sweets, books, hijabs…"
            className="w-full min-h-[44px] rounded-lg border border-line bg-canvas pl-10 pr-4 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategory('All')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              category === 'All'
                ? 'bg-accent text-white border-accent'
                : 'bg-surface text-ink-secondary border-line hover:border-ink/30'
            }`}
          >
            All categories
          </button>
          {BAZAAR_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                category === cat
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-ink-secondary border-line hover:border-ink/30'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-line">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-ink-muted mr-1">Age fit:</span>
            <button
              type="button"
              onClick={() => setAgeFilter('all')}
              className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                ageFilter === 'all' ? 'bg-ink text-white' : 'bg-surface-muted text-ink-secondary hover:text-ink'
              }`}
            >
              All ages
            </button>
            {(['kids', 'youth', 'adults'] as AgeGroupId[]).map((age) => (
              <button
                key={age}
                type="button"
                onClick={() => setAgeFilter(age)}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  ageFilter === age ? 'bg-ink text-white' : 'bg-surface-muted text-ink-secondary hover:text-ink'
                }`}
              >
                {AGE_GROUP_LABELS[age]}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={sponsoredOnly}
            onClick={() => setSponsoredOnly((prev) => !prev)}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              sponsoredOnly
                ? 'bg-warn-soft border-warn/40 text-warn'
                : 'bg-surface border-line text-ink-secondary hover:text-ink'
            }`}
          >
            Sponsored Match only
          </button>
        </div>
      </div>

      {/* Booth cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center space-y-2">
          <p className="text-sm font-medium text-ink">No Bazaar stands match those filters.</p>
          <button
            type="button"
            onClick={() => {
              setCategory('All');
              setAgeFilter('all');
              setSponsoredOnly(false);
              setQuery('');
            }}
            className="text-sm font-medium text-accent underline underline-offset-4 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((stand) => {
            const isClaimed = Boolean(claimedCodes[stand.id]);
            const claimCount = bazaarClaims[stand.id] ?? 0;
            const matchesSelectedAge =
              selectedAgeGroups.length > 0 &&
              selectedAgeGroups.some((g) => stand.ageGroups.includes(g));

            return (
              <article
                key={stand.id}
                className="rounded-2xl border border-line bg-surface p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-mono-tabular text-ink-muted">
                      <span className="font-semibold text-ink">{stand.boothNumber}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{stand.aisle}</span>
                    </p>
                    {stand.sponsored && (
                      <span className="shrink-0 rounded-md border border-warn/30 bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn whitespace-nowrap">
                        Sponsored Match
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-base font-semibold leading-snug text-ink">{stand.name}</h2>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {stand.category}
                      <span aria-hidden="true"> · </span>
                      <span>
                        {stand.ageGroups.map((g) => AGE_GROUP_LABELS[g]).join(', ')}
                      </span>
                      {matchesSelectedAge && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-accent font-medium">Fits your group</span>
                        </>
                      )}
                    </p>
                  </div>

                  <p className="text-sm leading-relaxed text-ink-secondary">{stand.description}</p>
                </div>

                <div className="space-y-3 pt-3 border-t border-line">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-ink font-medium">
                      <Tag className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
                      {stand.promoTag}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      North Building Hall B1
                    </span>
                    {stand.discountCode && claimCount > 0 && (
                      <span className="font-mono-tabular">
                        {claimCount} claimed
                      </span>
                    )}
                  </div>

                  {stand.discountCode && (
                    isClaimed ? (
                      <button
                        type="button"
                        onClick={() => void handleCopy(stand.id, stand.discountCode!)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-accent bg-accent-soft text-accent text-xs font-semibold inline-flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-mono-tabular">{stand.discountCode}</span>
                        <span className="inline-flex items-center gap-1">
                          {copiedId === stand.id ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Copy ({stand.discountLabel})
                            </>
                          )}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={claimingId === stand.id}
                        onClick={() => void handleClaim(stand.id)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {claimingId === stand.id
                          ? 'Unlocking code…'
                          : 'App-Only Discount Code'}
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
