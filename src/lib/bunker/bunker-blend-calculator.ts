import { FuelGradeCode, PortCcyCode, convertPortMicrosV1 } from '@/lib/store/terminal-state-store';
import { quoteBunkerBatchPriceV1 } from '@/lib/bunker/bunker-price-curve';

export interface BlendComponentInputV1 {
  grade: FuelGradeCode;
  ratioPct: number;
}

export interface BlendedBunkerQuoteV1 {
  totalUnits: number;
  outCcy: PortCcyCode;
  validRatio: boolean;
  blendedQuotedMicros: number;
  components: Array<{
    grade: FuelGradeCode;
    units: number;
    componentMicros: number;
  }>;
}

export function computeBlendedBunkerQuoteV1(
  totalUnits: number,
  components: BlendComponentInputV1[],
  outCcy: PortCcyCode,
  customFx?: Partial<Record<PortCcyCode, number>>
): BlendedBunkerQuoteV1 {
  const ratioSum = components.reduce((acc, c) => acc + c.ratioPct, 0);
  const validRatio = Math.abs(ratioSum - 100) < 0.001 && components.length > 0;

  let blendedQuotedMicros = 0;
  const breakdown: BlendedBunkerQuoteV1['components'] = [];

  for (const comp of components) {
    const units = Math.max(0, Math.round((totalUnits * comp.ratioPct) / 100));
    const single = quoteBunkerBatchPriceV1(comp.grade, units, outCcy, customFx);
    const converted = convertPortMicrosV1(single.quotedMicros, outCcy, outCcy, customFx);
    blendedQuotedMicros += converted;
    breakdown.push({
      grade: comp.grade,
      units,
      componentMicros: converted,
    });
  }

  return {
    totalUnits,
    outCcy,
    validRatio,
    blendedQuotedMicros,
    components: breakdown,
  };
}