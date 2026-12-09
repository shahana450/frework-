// Depreciation under the Income-tax Act, 1961 (section 32, Appendix I of the Rules): written-down value, block by block.
// Additions put to use for fewer than 180 days in the year get half the rate (second proviso to s.32(1)). Money received
// on a sale reduces the block first; if it is more than the block, there is no depreciation (and s.50 gain arises).
export type ItBlock = { key: string; label: string; rate: number; hint: RegExp };

export const IT_BLOCKS: ItBlock[] = [
  { key: "land", label: "Land (not depreciable)", rate: 0, hint: /\bland\b|\bplot\b|\bsite\b/i },
  { key: "goodwill", label: "Goodwill (not depreciable)", rate: 0, hint: /goodwill/i },
  { key: "building_res", label: "Building — residential", rate: 5, hint: /residential|staff quarters|flat|house/i },
  { key: "building", label: "Building — office / factory", rate: 10, hint: /building|premises|office space|factory shed|godown|warehouse|construction/i },
  { key: "furniture", label: "Furniture & fittings", rate: 10, hint: /furniture|fixture|fitting|interior|electrical fitting|table|chair|cupboard|almirah/i },
  { key: "computer", label: "Computers & software", rate: 40, hint: /computer|laptop|desktop|server|printer|scanner|software|tally licen|ups\b|monitor|cpu/i },
  { key: "car", label: "Motor car / vehicle (own use)", rate: 15, hint: /\bcar\b|vehicle|scooter|bike|motor ?cycle|two wheeler|jeep|van\b/i },
  { key: "vehicle_hire", label: "Vehicle used for hire", rate: 30, hint: /taxi|vehicle.*hire|hire.*vehicle|lorry|truck|bus\b|goods carrier/i },
  { key: "intangible", label: "Intangibles (patent, trademark, licence)", rate: 25, hint: /patent|trade ?mark|copyright|licen[cs]e|franchise|know[- ]how/i },
  { key: "books", label: "Books (professionals)", rate: 40, hint: /\bbooks?\b|library/i },
  { key: "energy", label: "Energy saving / solar / pollution control", rate: 40, hint: /solar|energy saving|pollution|wind/i },
  { key: "plant", label: "Plant & machinery (general)", rate: 15, hint: /.*/ },
];

export const blockByKey = (k: string) => IT_BLOCKS.find(b => b.key === k) ?? IT_BLOCKS[IT_BLOCKS.length - 1];
/** A sensible block from the ledger's name — the person can change it */
export function guessBlock(name: string): ItBlock {
  // Order matters: "vehicle on hire" before "vehicle"; residential before building
  for (const k of ["land", "goodwill", "vehicle_hire", "building_res", "computer", "car", "furniture", "building", "intangible", "energy", "books"]) {
    const b = blockByKey(k);
    if (b.hint.test(name)) return b;
  }
  return blockByKey("plant");
}

export type Movement = { date: string; amount: number };
export type AssetCalc = { opening: number; addFull: number; addHalf: number; sales: number; fullBase: number; halfBase: number; depreciation: number; closing: number; stcg: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Days the asset is used in the year: from the date it came in to the last day of the year, both counted */
export const daysUsed = (date: string, fyEnd: string) => Math.round((Date.parse(fyEnd + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000) + 1;

/** Depreciation for one asset (or one block) for the year at `rate` % */
export function itDepreciation(opening: number, additions: Movement[], sales: Movement[], rate: number, fyEnd: string): AssetCalc {
  const addFull = r2(additions.filter(a => daysUsed(a.date, fyEnd) >= 180).reduce((s, a) => s + a.amount, 0));
  const addHalf = r2(additions.filter(a => daysUsed(a.date, fyEnd) < 180).reduce((s, a) => s + a.amount, 0));
  const sold = r2(sales.reduce((s, a) => s + a.amount, 0));
  const op = Math.max(0, r2(opening));
  // Sale money comes off the full-rate part first, then the half-rate part
  const fullBase = Math.max(0, r2(op + addFull - sold));
  const left = Math.max(0, r2(sold - op - addFull));
  const halfBase = Math.max(0, r2(addHalf - left));
  const stcg = Math.max(0, r2(sold - op - addFull - addHalf));
  const depreciation = r2((fullBase * rate) / 100 + (halfBase * rate) / 200);
  return { opening: op, addFull, addHalf, sales: sold, fullBase, halfBase, depreciation, closing: r2(fullBase + halfBase - depreciation), stcg };
}
