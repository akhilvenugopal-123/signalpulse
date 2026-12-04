/**
 * Region names as reps and web pages write them ("United States", "Netherlands", "Europe")
 * mapped to the short codes the ICP uses ("US", "EU"), so they can be compared.
 */
const ALIASES: Record<string, string> = {
  "united states": "US",
  "united states of america": "US",
  usa: "US",
  "u.s.": "US",
  "u.s.a.": "US",
  america: "US",
  "north america": "US",
  europe: "EU",
  "european union": "EU",
  "united kingdom": "UK",
  britain: "UK",
  "great britain": "UK",
  england: "UK",
  "southeast asia": "SEA",
  "south east asia": "SEA",
  india: "India",
};

/** EU member states, so "Netherlands" or "Germany" counts as selling into the EU. */
const EU_COUNTRIES = new Set([
  "austria",
  "belgium",
  "bulgaria",
  "croatia",
  "cyprus",
  "czechia",
  "czech republic",
  "denmark",
  "estonia",
  "finland",
  "france",
  "germany",
  "greece",
  "hungary",
  "ireland",
  "italy",
  "latvia",
  "lithuania",
  "luxembourg",
  "malta",
  "netherlands",
  "the netherlands",
  "poland",
  "portugal",
  "romania",
  "slovakia",
  "slovenia",
  "spain",
  "sweden",
]);

/** One region name -> its code; unknown names are upper-cased so they still compare equal. */
export function regionCode(region: string): string {
  const key = region.toLowerCase().trim();
  if (ALIASES[key]) return ALIASES[key];
  if (EU_COUNTRIES.has(key)) return "EU";
  return region.trim().toUpperCase();
}

export function normalizeRegions(regions: readonly string[]): string[] {
  return [...new Set(regions.map(regionCode))].sort();
}
