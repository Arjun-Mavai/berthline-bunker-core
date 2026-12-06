import { describe, it, expect, beforeEach } from 'vitest';
import { getTerminalStoreV1, resetTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { evaluateBondedCargoLinesV1, isRestrictedHsCodeV1 } from '@/lib/customs/bonded-cargo-gate';
import { calcLineCustomsDutyMicrosV1, lookupHsTariffScheduleV1 } from '@/lib/customs/hs-tariff-classifier';

describe('Bonded cargo gate and HS tariff classification', () => {
  beforeEach(() => {
    resetTerminalStoreV1();
  });

  it('flags restricted HS prefixes and puts vessel on customs hold', () => {
    expect(isRestrictedHsCodeV1('9301.90')).toBe(true);
    expect(isRestrictedHsCodeV1('2710.19')).toBe(false);

    const store = getTerminalStoreV1();
    const res = evaluateBondedCargoLinesV1(
      store,
      'VSL_KANDLA_01',
      [
        {
          lineNo: 'L_RES_1',
          hsCode: '9301.10',
          cargoSku: 'SKU_DEF_01',
          qtyUnits: 10,
          unitValMicros: 500_000,
          ccy: 'USD',
        },
      ],
      800,
      Date.UTC(2026, 0, 11, 12, 0, 0)
    );
    expect(res.clearanceStatus).toBe('CUSTOMS_HOLD');
    expect(store.vessels.VSL_KANDLA_01.phase).toBe('HELD');
  });

  it('classifies HS tariff schedules and calculates customs duty micros', () => {
    const sched = lookupHsTariffScheduleV1('8479.89');
    expect(sched.baseDutyBps).toBe(750);

    const duty = calcLineCustomsDutyMicrosV1(100, 1_000_000, '8479.89');
    expect(duty.dutyMicros).toBe(7_500_000);
  });
});