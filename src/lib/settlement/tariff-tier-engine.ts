export interface TariffRateBracketV1 {
  bracketCode: string;
  minMicros: number;
  maxMicros: number;
  rateBps: number;
}

export const PORT_TARIFF_BRACKETS_V1: TariffRateBracketV1[] = [
  { bracketCode: 'TIER_SMALL', minMicros: 0, maxMicros: 10_000_000, rateBps: 120 },
  { bracketCode: 'TIER_MEDIUM', minMicros: 10_000_001, maxMicros: 50_000_000, rateBps: 90 },
  { bracketCode: 'TIER_LARGE', minMicros: 50_000_001, maxMicros: Number.MAX_SAFE_INTEGER, rateBps: 65 },
];

export function selectTariffBracketV1(grossMicros: number): TariffRateBracketV1 {
  const safe = Math.max(0, Math.round(grossMicros));
  for (const b of PORT_TARIFF_BRACKETS_V1) {
    if (safe >= b.minMicros && safe <= b.maxMicros) {
      return b;
    }
  }
  return PORT_TARIFF_BRACKETS_V1[PORT_TARIFF_BRACKETS_V1.length - 1];
}

export function calcPortTariffFeeMicrosV1(grossMicros: number): {
  bracketCode: string;
  rateBps: number;
  feeMicros: number;
  totalWithFeeMicros: number;
} {
  const safeGross = Math.max(0, Math.round(grossMicros));
  const bracket = selectTariffBracketV1(safeGross);
  const feeMicros = Math.round((safeGross * bracket.rateBps) / 10_000);
  return {
    bracketCode: bracket.bracketCode,
    rateBps: bracket.rateBps,
    feeMicros,
    totalWithFeeMicros: safeGross + feeMicros,
  };
}