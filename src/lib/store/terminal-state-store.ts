export type VslPhaseCode = 'PLANNED' | 'BERTHED' | 'BUNKERING' | 'CLEARED' | 'HELD' | 'SETTLED' | 'CANCELLED';
export type FuelGradeCode = 'VLSFO_05' | 'MGO_01' | 'LNG_CRYO' | 'BIO_B30';
export type PortCcyCode = 'USD' | 'EUR' | 'SGD' | 'JPY' | 'INR';
export type TrfNoteState = 'DRAFT' | 'POSTED' | 'VOIDED' | 'SUPERSEDED';

export interface VslBerthRec {
  vslId: string;
  vslName: string;
  brthCode: string;
  trmlCode: string;
  arrEpochMs: number;
  etdEpochMs: number;
  loMeters: number;
  draftMeters: number;
  phase: VslPhaseCode;
  holdTag?: string;
  accCcy: PortCcyCode;
  trfGrossMicros: number;
  bnkrFeeMicros: number;
  crnUsageUnits: number;
}

export interface BnkrPoolRec {
  poolId: string;
  trmlCode: string;
  grade: FuelGradeCode;
  availUnits: number;
  reservedUnits: number;
  unitCostMicros: number;
}

export interface BnkrDrawRec {
  drawId: string;
  vslId: string;
  poolId: string;
  grade: FuelGradeCode;
  reqUnits: number;
  grantedUnits: number;
  costMicros: number;
  priorUnits: number;
  priorCostMicros: number;
  drawnEpochMs: number;
}

export interface TrfNoteRec {
  noteId: string;
  vslId: string;
  opId: string;
  ccy: PortCcyCode;
  amtMicros: number;
  state: TrfNoteState;
  issuedEpochMs: number;
  replacedByNoteId?: string;
  noteKind?: 'DEMURRAGE_WAIVER' | 'FUEL_REBATE' | 'CRANE_CREDIT' | 'CLAWBACK';
}

export interface CrnTelemetrySample {
  smplId: string;
  vslId: string;
  brthCode: string;
  crnId: string;
  tempCelsius: number;
  maxSafeCelsius: number;
  windKnots: number;
  maxSafeWindKnots: number;
  tsEpochMs: number;
  sevCode: 'NORMAL' | 'WARN' | 'CRITICAL';
}

export interface VslManifestLine {
  lineNo: string;
  hsCode: string;
  cargoSku: string;
  qtyUnits: number;
  unitValMicros: number;
  ccy: PortCcyCode;
}

export interface VslManifestRevRec {
  revSeq: number;
  revTag: string;
  vslId: string;
  submittedEpochMs: number;
  lines: VslManifestLine[];
  linesDigest: string;
  holdTriggered: boolean;
}

export interface TrmlJrnEntry {
  seqNo: number;
  kindTag:
    | 'BRTH_ALLOC_V1'
    | 'BNKR_DRAW_V1'
    | 'CRN_TELEM_V1'
    | 'BRTH_LOCK_V1'
    | 'BRTH_RELEASE_V1'
    | 'MNF_REV_V1'
    | 'MNF_HOLD_V1'
    | 'STTL_CLEAR_V1';
  entityId: string;
  vslId: string;
  ccy: PortCcyCode;
  amtMicros: number;
  tsEpochMs: number;
  payloadJson: string;
  prevHashHex: string;
  entryHashHex: string;
}

export interface TrmlStoreSnapshot {
  vessels: Record<string, VslBerthRec>;
  pools: Record<string, BnkrPoolRec>;
  draws: BnkrDrawRec[];
  notes: TrfNoteRec[];
  samples: CrnTelemetrySample[];
  revisionsByVsl: Record<string, VslManifestRevRec[]>;
  journal: TrmlJrnEntry[];
  jrnFilePath?: string;
}

const DEFAULT_FX_MICRO_PER_USD: Record<PortCcyCode, number> = {
  USD: 1_000_000,
  EUR: 1_085_000,
  SGD: 742_000,
  JPY: 6_520,
  INR: 11_900,
};

export function fxMicrosForCcyV1(ccy: PortCcyCode, customMap?: Partial<Record<PortCcyCode, number>>): number {
  if (customMap && Object.prototype.hasOwnProperty.call(customMap, ccy)) {
    const raw = customMap[ccy];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.round(raw);
    }
  }
  return DEFAULT_FX_MICRO_PER_USD[ccy];
}

export function convertPortMicrosV1(
  amtMicros: number,
  fromCcy: PortCcyCode,
  toCcy: PortCcyCode,
  customMap?: Partial<Record<PortCcyCode, number>>
): number {
  if (fromCcy === toCcy) return Math.round(amtMicros);
  const fromRate = fxMicrosForCcyV1(fromCcy, customMap);
  const toRate = fxMicrosForCcyV1(toCcy, customMap);
  const usdMicros = (amtMicros * fromRate) / 1_000_000;
  return Math.round((usdMicros * 1_000_000) / toRate);
}

export function computeSimpleDigestV1(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}`;
}

function buildSeedStateV1(): TrmlStoreSnapshot {
  const vessels: Record<string, VslBerthRec> = {
    VSL_KANDLA_01: {
      vslId: 'VSL_KANDLA_01',
      vslName: 'MV Arabian Tide',
      brthCode: 'BTH_W1',
      trmlCode: 'INKDL',
      arrEpochMs: Date.UTC(2026, 0, 10, 6, 0, 0),
      etdEpochMs: Date.UTC(2026, 0, 14, 18, 0, 0),
      loMeters: 245,
      draftMeters: 12.4,
      phase: 'BERTHED',
      accCcy: 'USD',
      trfGrossMicros: 24_000_000,
      bnkrFeeMicros: 8_500_000,
      crnUsageUnits: 140,
    },
    VSL_BUSAN_02: {
      vslId: 'VSL_BUSAN_02',
      vslName: 'MV Hanjin Crest',
      brthCode: 'BTH_E2',
      trmlCode: 'KRPUS',
      arrEpochMs: Date.UTC(2026, 1, 2, 12, 0, 0),
      etdEpochMs: Date.UTC(2026, 1, 8, 8, 0, 0),
      loMeters: 310,
      draftMeters: 14.1,
      phase: 'BUNKERING',
      accCcy: 'EUR',
      trfGrossMicros: 19_200_000,
      bnkrFeeMicros: 6_400_000,
      crnUsageUnits: 210,
    },
    VSL_JEBEL_03: {
      vslId: 'VSL_JEBEL_03',
      vslName: 'MV Gulf Horizon',
      brthCode: 'BTH_N1',
      trmlCode: 'AEJEA',
      arrEpochMs: Date.UTC(2026, 2, 1, 4, 0, 0),
      etdEpochMs: Date.UTC(2026, 2, 3, 20, 0, 0),
      loMeters: 198,
      draftMeters: 10.8,
      phase: 'CLEARED',
      accCcy: 'SGD',
      trfGrossMicros: 15_500_000,
      bnkrFeeMicros: 4_200_000,
      crnUsageUnits: 95,
    },
    VSL_ROTTER_04: {
      vslId: 'VSL_ROTTER_04',
      vslName: 'MV Maas Star',
      brthCode: 'BTH_S3',
      trmlCode: 'NLRTM',
      arrEpochMs: Date.UTC(2026, 3, 5, 9, 0, 0),
      etdEpochMs: Date.UTC(2026, 3, 12, 15, 0, 0),
      loMeters: 280,
      draftMeters: 13.2,
      phase: 'HELD',
      holdTag: 'CRN_THERMAL_EXCURSION',
      accCcy: 'EUR',
      trfGrossMicros: 31_000_000,
      bnkrFeeMicros: 11_000_000,
      crnUsageUnits: 260,
    },
    VSL_YOKOH_05: {
      vslId: 'VSL_YOKOH_05',
      vslName: 'MV Kanto Breeze',
      brthCode: 'BTH_W4',
      trmlCode: 'JPYOK',
      arrEpochMs: Date.UTC(2026, 4, 1, 0, 0, 0),
      etdEpochMs: Date.UTC(2026, 4, 4, 12, 0, 0),
      loMeters: 220,
      draftMeters: 11.5,
      phase: 'SETTLED',
      accCcy: 'JPY',
      trfGrossMicros: 45_000_000,
      bnkrFeeMicros: 9_000_000,
      crnUsageUnits: 120,
    },
  };

  const pools: Record<string, BnkrPoolRec> = {
    POOL_VLSFO_A: {
      poolId: 'POOL_VLSFO_A',
      trmlCode: 'INKDL',
      grade: 'VLSFO_05',
      availUnits: 1200,
      reservedUnits: 200,
      unitCostMicros: 620_000,
    },
    POOL_MGO_B: {
      poolId: 'POOL_MGO_B',
      trmlCode: 'KRPUS',
      grade: 'MGO_01',
      availUnits: 850,
      reservedUnits: 100,
      unitCostMicros: 740_000,
    },
    POOL_LNG_C: {
      poolId: 'POOL_LNG_C',
      trmlCode: 'AEJEA',
      grade: 'LNG_CRYO',
      availUnits: 950,
      reservedUnits: 50,
      unitCostMicros: 580_000,
    },
  };

  const notes: TrfNoteRec[] = [
    {
      noteId: 'N_KDL_01',
      vslId: 'VSL_KANDLA_01',
      opId: 'OP_MARITIME_ALPHA',
      ccy: 'USD',
      amtMicros: 3_500_000,
      state: 'POSTED',
      issuedEpochMs: Date.UTC(2026, 0, 11, 8, 0, 0),
      noteKind: 'FUEL_REBATE',
    },
    {
      noteId: 'N_KDL_02',
      vslId: 'VSL_KANDLA_01',
      opId: 'OP_MARITIME_ALPHA',
      ccy: 'USD',
      amtMicros: 1_200_000,
      state: 'DRAFT',
      issuedEpochMs: Date.UTC(2026, 0, 12, 8, 0, 0),
      noteKind: 'CRANE_CREDIT',
    },
    {
      noteId: 'N_BSN_01',
      vslId: 'VSL_BUSAN_02',
      opId: 'OP_PACIFIC_BETA',
      ccy: 'EUR',
      amtMicros: 2_000_000,
      state: 'POSTED',
      issuedEpochMs: Date.UTC(2026, 1, 3, 10, 0, 0),
      noteKind: 'DEMURRAGE_WAIVER',
    },
  ];

  const revisionsByVsl: Record<string, VslManifestRevRec[]> = {
    VSL_KANDLA_01: [
      {
        revSeq: 1,
        revTag: 'REV_SEED_1',
        vslId: 'VSL_KANDLA_01',
        submittedEpochMs: Date.UTC(2026, 0, 10, 5, 0, 0),
        lines: [
          {
            lineNo: 'LN_01',
            hsCode: '2710.19',
            cargoSku: 'SKU_FUEL_90',
            qtyUnits: 120,
            unitValMicros: 600_000,
            ccy: 'USD',
          },
          {
            lineNo: 'LN_02',
            hsCode: '8479.89',
            cargoSku: 'SKU_PUMP_12',
            qtyUnits: 45,
            unitValMicros: 400_000,
            ccy: 'USD',
          },
        ],
        linesDigest: computeSimpleDigestV1('VSL_KANDLA_01:REV_SEED_1:120:45'),
        holdTriggered: false,
      },
    ],
  };

  return {
    vessels,
    pools,
    draws: [],
    notes,
    samples: [],
    revisionsByVsl,
    journal: [],
  };
}

let activeStoreV1: TrmlStoreSnapshot = buildSeedStateV1();

export function getTerminalStoreV1(): TrmlStoreSnapshot {
  return activeStoreV1;
}

export function resetTerminalStoreV1(jrnFilePath?: string): TrmlStoreSnapshot {
  activeStoreV1 = buildSeedStateV1();
  if (jrnFilePath) {
    activeStoreV1.jrnFilePath = jrnFilePath;
  }
  return activeStoreV1;
}

export function appendTerminalJournalV1(
  store: TrmlStoreSnapshot,
  entryDraft: Omit<TrmlJrnEntry, 'seqNo' | 'prevHashHex' | 'entryHashHex'>
): TrmlJrnEntry {
  const prev = store.journal.length > 0 ? store.journal[store.journal.length - 1] : undefined;
  const seqNo = prev ? prev.seqNo + 1 : 1;
  const prevHashHex = prev ? prev.entryHashHex : '0000000000000000';
  const rawCanonical = `${seqNo}|${entryDraft.kindTag}|${entryDraft.entityId}|${entryDraft.vslId}|${entryDraft.ccy}|${entryDraft.amtMicros}|${entryDraft.tsEpochMs}|${entryDraft.payloadJson}|${prevHashHex}`;
  const entryHashHex = computeSimpleDigestV1(rawCanonical);
  const fullEntry: TrmlJrnEntry = {
    ...entryDraft,
    seqNo,
    prevHashHex,
    entryHashHex,
  };
  store.journal.push(fullEntry);
  return fullEntry;
}