import { FuelGradeCode, PortCcyCode, convertPortMicrosV1 } from '@/lib/store/terminal-state-store';

export interface BunkerCurveTierV1 {
  minUnits: number;
  maxUnits: number;
  discountBps: number;
}

const GRADE_BASE_USD_MICROS: Record<FuelGradeCode, number> = {
  VLSFO_05: 620_000,
  MGO_01: 740_000,
  LNG_CRYO: 580_000,
  BIO_B30: 810_000,
};

const CURVE_TIERS_V1: BunkerCurveTierV1[] = [
  { minUnits: 1, maxUnits: 100, discountBps: 0 },
  { minUnits: 101, maxUnits: 500, discountBps: 150 },
  { minUnits: 501, maxUnits: Number.MAX_SAFE_INTEGER, discountBps: 300 },
];

export function resolveTierDiscountBpsV1(units: number): number {
  if (!Number.isFinite(units) || units <= 0) return 0;
  for (const tier of CURVE_TIERS_V1) {
    if (units >= tier.minUnits && units <= tier.maxUnits) {
      return tier.discountBps;
    }
  }
  return 0;
}

export function quoteBunkerBatchPriceV1(
  grade: FuelGradeCode,
  units: number,
  outCcy: PortCcyCode,
  customFx?: Partial<Record<PortCcyCode, number>>
): {
  baseUsdMicros: number;
  netUsdMicros: number;
  quotedMicros: number;
  appliedDiscountBps: number;
} {
  const safeUnits = Math.max(0, Math.round(units));
  const basePerUnit = GRADE_BASE_USD_MICROS[grade] ?? 600_000;
  const grossUsd = safeUnits * basePerUnit;
  const bps = resolveTierDiscountBpsV1(safeUnits);
  const netUsdMicros = Math.round((grossUsd * (10_000 - bps)) / 10_000);
  const quotedMicros = convertPortMicrosV1(netUsdMicros, 'USD', outCcy, customFx);
  return {
    baseUsdMicros: grossUsd,
    netUsdMicros,
    quotedMicros,
    appliedDiscountBps: bps,
  };
}