# Recommended Audience Signals — US-Catch All-Pmax-NC

**Campaign:** US-Catch All-Pmax-NC (Performance Max)
**Asset group:** Catch All - No Feed - Catch All
**Current state:** Zero audience signals, zero search themes configured (verified via API, 2026-08-01)
**Status:** Recommendation only — not yet pushed live, pending sign-off

## Why this matters

Performance Max leans on audience signals as a starting point for its bidding/targeting algorithm, especially valuable with an account this thin on conversion volume (9 conversions in the last 30 days). Right now the algorithm has no signal input at all — this is a free lever that's been sitting unused.

## Recommended signals

### 1. Your data segments (first-party — strongest signal)
- Website visitors, all pages, last 30/180 days
- Product-page viewers / cart abandoners (if ecommerce event tracking is set up)
- **Customer Match** — a list built from real Shopify purchaser emails. Flagged separately: requires exporting/hashing real customer PII and needs its own explicit sign-off before building, distinct from the rest of this list. Also requires the privacy policy to disclose customer data may be used for advertising (Google Customer Match policy requirement) — not yet confirmed in place.

### 2. Custom segments (people who searched these terms / visited these sites recently)
- Search terms: "bamboo sheets," "cooling bed sheets," "sheets for hot sleepers," "moisture wicking sheets," "OEKO-TEX certified bedding," "luxury bamboo bedding," "bamboo duvet cover," "night sweats sheets," "cooling pillowcase"
- Competitor-adjacent terms/sites: Cozy Earth, Buffy, Ettitude — used as an audience-similarity signal, not as ad keywords
- Relevant publishers: Sleep Foundation, Apartment Therapy, sleep-wellness content
- Relevant apps: sleep-tracking apps (Sleep Cycle, Calm) as a proxy for "cares about sleep quality"

### 3. Interests & detailed demographics (Google's predefined categories)
- In-market: Bedding & Bath / Household Linens, Home Furnishings
- Affinity: Home Decor Enthusiasts, Green Living / Eco-Conscious Consumers (fits the OEKO-TEX/bamboo sustainability story)
- Life events: **Recently Moved / New Homeowners** — high-intent for bedding specifically, worth prioritizing
- Optionally a higher household-income bracket, given the premium ~$130 AOV price point

## Next step

Push the non-PII segments (sections 2 and 3) live via the Asset Group Signal API, same review-before-write process used for the other recent account changes. Customer Match (section 1) handled as its own separate approval once the privacy policy update is confirmed.
