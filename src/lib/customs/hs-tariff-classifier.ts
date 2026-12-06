export interface HsTariffScheduleItemV1 {
  hsPrefix: string;
  categoryLabel: string;
  baseDutyBps: number;
  inspectionPriority: 'STANDARD' | 'ELEVATED' | 'MANDATORY';
}

export const HS_TARIFF_SCHEDULES_V1: HsTariffScheduleItemV1[] = [
  { hsPrefix: '2710', categoryLabel: 'Petroleum Oils & Bunker Fuels', baseDutyBps: 500, inspectionPriority: 'ELEVATED' },
  { hsPrefix: '2711', categoryLabel: 'Liquefied Gases & Cryo Fuels', baseDutyBps: 450, inspectionPriority: 'MANDATORY' },
  { hsPrefix: '8479', categoryLabel: 'Marine & Industrial Machinery', baseDutyBps: 750, inspectionPriority: 'STANDARD' },
  { hsPrefix: '8901', categoryLabel: 'Cargo Vessels & Barges', baseDutyBps: 250, inspectionPriority: 'ELEVATED' },
  { hsPrefix: '9301', categoryLabel: 'Controlled Defense & Restricted Goods', baseDutyBps: 2500, inspectionPriority: 'MANDATORY' },
];

export function lookupHsTariffScheduleV1(hsCode: string): HsTariffScheduleItemV1 {
  const clean = hsCode.trim();
  const exactOrPrefix = HS_TARIFF_SCHEDULES_V1.find((item) => clean.startsWith(item.hsPrefix));
  if (exactOrPrefix) {
    return exactOrPrefix;
  }
  return {
    hsPrefix: 'GENERAL',
    categoryLabel: 'General Maritime Cargo',
    baseDutyBps: 600,
    inspectionPriority: 'STANDARD',
  };
}

export function calcLineCustomsDutyMicrosV1(
  qtyUnits: number,
  unitValMicros: number,
  hsCode: string
): {
  hsPrefix: string;
  dutyBps: number;
  dutyMicros: number;
  inspectionPriority: HsTariffScheduleItemV1['inspectionPriority'];
} {
  const sched = lookupHsTariffScheduleV1(hsCode);
  const safeQty = Number.isFinite(qtyUnits) && qtyUnits > 0 ? qtyUnits : 0;
  const safeVal = Number.isFinite(unitValMicros) && unitValMicros > 0 ? unitValMicros : 0;
  const cargoMicros = Math.round(safeQty * safeVal);
  const dutyMicros = Math.round((cargoMicros * sched.baseDutyBps) / 10_000);
  return {
    hsPrefix: sched.hsPrefix,
    dutyBps: sched.baseDutyBps,
    dutyMicros,
    inspectionPriority: sched.inspectionPriority,
  };
}