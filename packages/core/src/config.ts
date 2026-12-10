/** Every tunable number in the rules. Playtest tuning happens here only. */
export const CONFIG = {
  /** Monthly views at or above this are fully famous (obscurity 0). */
  famousViews: 1_000_000,
  /** Monthly views at or below this are fully obscure (obscurity 1). */
  obscureViews: 1_000,
  /** Hop cost = 1 + weight × obscurity of the landing node. */
  hopObscurityWeight: 0.5,
  /** Added to the rounded route cost, by the target's Vital Articles level. */
  levelModifier: { 4: 0, 5: 1 } as Record<number, number>,
  /** Obscurity cut points between Common|Uncommon|Rare|Epic|Legendary. */
  tierCuts: [0.2, 0.4, 0.6, 0.8] as const,
  points: {
    /** Every scored node earns this. */
    base: 10,
    /** Off-list nodes add up to this much, scaled by obscurity. */
    obscurityBonus: 40,
  },
  /** Paths with hops > par + this still finish but score 0. */
  maxOverParForPoints: 1,
  branches: {
    /** How many branches each node shows (PRD: 5 to 8). */
    count: 6,
    /** How many of those come from the lead section first. */
    fromLead: 3,
  },
} as const;

export type Config = typeof CONFIG;
