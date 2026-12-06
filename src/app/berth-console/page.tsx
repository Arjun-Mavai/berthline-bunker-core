import { getTerminalStoreV1 } from '@/lib/store/terminal-state-store';
import { buildPortGovernanceBoardV1 } from '@/lib/settlement/port-governance-board';

export default function BerthConsolePage() {
  const store = getTerminalStoreV1();
  const board = buildPortGovernanceBoardV1(
    store,
    {
      VSL_KANDLA_01: 'OP_MARITIME_ALPHA',
      VSL_BUSAN_02: 'OP_PACIFIC_BETA',
      VSL_JEBEL_03: 'OP_GULF_GAMMA',
      VSL_ROTTER_04: 'OP_NORTHSEA_DELTA',
    },
    [
      {
        instrId: 'GUA_ALPHA_01',
        opId: 'OP_MARITIME_ALPHA',
        ccy: 'USD',
        faceMicros: 40_000_000,
        haircutBps: 500,
        active: true,
      },
      {
        instrId: 'GUA_BETA_01',
        opId: 'OP_PACIFIC_BETA',
        ccy: 'EUR',
        faceMicros: 35_000_000,
        haircutBps: 800,
        active: true,
      },
    ],
    'USD'
  );

  return (
    <main className="p-6 space-y-4">
      <h1 className="text-xl font-semibold">Berthline Bunker Core — Governance Console</h1>
      <p className="text-sm">
        Reconciled Vessels: {board.reconcileCount} | Mismatches: {board.mismatchCount}
      </p>
      <ul className="space-y-2 text-sm">
        {board.exposureRows.map((row) => (
          <li key={row.opId}>
            {row.opId} — {row.statusTag} (Exposure: {row.exposureMicros}, Collateral: {row.collateralMicros})
          </li>
        ))}
      </ul>
    </main>
  );
}