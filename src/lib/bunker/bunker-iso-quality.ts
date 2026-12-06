import { FuelGradeCode } from '@/lib/store/terminal-state-store';

export interface BunkerQualitySpecV1 {
  grade: FuelGradeCode;
  maxSulfurPct: number;
  minFlashPointCelsius: number;
  maxViscosityCstAt50C: number;
  maxWaterPct: number;
}

export interface BunkerSampleReadingV1 {
  sampleId: string;
  grade: FuelGradeCode;
  measuredSulfurPct: number;
  measuredFlashPointCelsius: number;
  measuredViscosityCstAt50C: number;
  measuredWaterPct: number;
}

export interface BunkerQualityVerdictV1 {
  sampleId: string;
  grade: FuelGradeCode;
  compliant: boolean;
  breachCodes: string[];
  recommendedDiscountBps: number;
}

export const BUNKER_ISO_SPECS_V1: Record<FuelGradeCode, BunkerQualitySpecV1> = {
  VLSFO_05: {
    grade: 'VLSFO_05',
    maxSulfurPct: 0.5,
    minFlashPointCelsius: 60,
    maxViscosityCstAt50C: 380,
    maxWaterPct: 0.5,
  },
  MGO_01: {
    grade: 'MGO_01',
    maxSulfurPct: 0.1,
    minFlashPointCelsius: 60,
    maxViscosityCstAt50C: 11,
    maxWaterPct: 0.3,
  },
  LNG_CRYO: {
    grade: 'LNG_CRYO',
    maxSulfurPct: 0.01,
    minFlashPointCelsius: -160,
    maxViscosityCstAt50C: 2,
    maxWaterPct: 0.05,
  },
  BIO_B30: {
    grade: 'BIO_B30',
    maxSulfurPct: 0.5,
    minFlashPointCelsius: 62,
    maxViscosityCstAt50C: 240,
    maxWaterPct: 0.5,
  },
};

export function evaluateBunkerQualitySampleV1(reading: BunkerSampleReadingV1): BunkerQualityVerdictV1 {
  const spec = BUNKER_ISO_SPECS_V1[reading.grade] || BUNKER_ISO_SPECS_V1.VLSFO_05;
  const breachCodes: string[] = [];

  if (reading.measuredSulfurPct > spec.maxSulfurPct) {
    breachCodes.push('HIGH_SULFUR');
  }
  if (reading.measuredFlashPointCelsius < spec.minFlashPointCelsius) {
    breachCodes.push('LOW_FLASH_POINT');
  }
  if (reading.measuredViscosityCstAt50C > spec.maxViscosityCstAt50C) {
    breachCodes.push('HIGH_VISCOSITY');
  }
  if (reading.measuredWaterPct > spec.maxWaterPct) {
    breachCodes.push('EXCESS_WATER');
  }

  const recommendedDiscountBps = Math.min(2500, breachCodes.length * 400);
  return {
    sampleId: reading.sampleId,
    grade: reading.grade,
    compliant: breachCodes.length === 0,
    breachCodes,
    recommendedDiscountBps,
  };
}