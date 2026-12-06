import {
  PortCcyCode,
  TrmlStoreSnapshot,
  convertPortMicrosV1,
} from '@/lib/store/terminal-state-store';

export interface OperatorGuaranteeRecV1 {
  instrId: string;
  opId: string;
  ccy: PortCcyCode;
  faceMicros: number;
  haircutBps: number;
  active: boolean;
}

export interface OperatorExposureRowV1 {
  opId: string;
  reportCcy: PortCcyCode;
  exposureMicros: number;
  collateralMicros: number;
  headroomMicros: number;
  deficitMicros: number;
  coverageRatio: number;
  statusTag: 'COVERED' | 'TIGHT' | 'DEFICIT' | 'NO_COLLATERAL';
}

export function evalOperatorCollateralMatrixV1(
  store: TrmlStoreSnapshot,
  opByVessel: Record<string, string>,
  instruments: OperatorGuaranteeRecV1[],
  reportCcy: PortCcyCode
): OperatorExposureRowV1[] {
  const exposureByOp: Record<string, number> = {};
  const collateralByOp: Record<string, number> = {};

  for (const vsl of Object.values(store.vessels)) {
    if (vsl.phase === 'SETTLED' || vsl.phase === 'CANCELLED') continue;
    const opId = Object.prototype.hasOwnProperty.call(opByVessel, vsl.vslId)
      ? opByVessel[vsl.vslId]
      : 'UNASSIGNED_OP';
    const expInReport = Math.max(0, convertPortMicrosV1(vsl.trfGrossMicros, vsl.accCcy, reportCcy));
    exposureByOp[opId] = (exposureByOp[opId] || 0) + expInReport;
  }

  for (const inst of instruments) {
    if (!inst.active || inst.faceMicros <= 0) continue;
    const inReport = convertPortMicrosV1(inst.faceMicros, inst.ccy, reportCcy);
    const bps = Math.max(0, Math.min(9000, Math.round(inst.haircutBps)));
    const netVal = Math.max(0, Math.round((inReport * (10_000 - bps)) / 10_000));
    collateralByOp[inst.opId] = (collateralByOp[inst.opId] || 0) + netVal;
  }

  const allOps = new Set<string>([...Object.keys(exposureByOp), ...Object.keys(collateralByOp)]);
  const rows: OperatorExposureRowV1[] = [];

  for (const opId of allOps) {
    const exposureMicros = exposureByOp[opId] || 0;
    const collateralMicros = collateralByOp[opId] || 0;
    const diff = collateralMicros - exposureMicros;
    const headroomMicros = diff > 0 ? diff : 0;
    const deficitMicros = diff < 0 ? Math.abs(diff) : 0;

    let coverageRatio = 99999;
    if (exposureMicros > 0) {
      coverageRatio = Math.min(99999, Number((collateralMicros / exposureMicros).toFixed(4)));
    }

    let statusTag: OperatorExposureRowV1['statusTag'] = 'COVERED';
    if (collateralMicros <= 0 && exposureMicros > 0) statusTag = 'NO_COLLATERAL';
    else if (deficitMicros > 0) statusTag = 'DEFICIT';
    else if (exposureMicros > 0 && coverageRatio < 1.15) statusTag = 'TIGHT';

    rows.push({
      opId,
      reportCcy,
      exposureMicros,
      collateralMicros,
      headroomMicros,
      deficitMicros,
      coverageRatio,
      statusTag,
    });
  }

  return rows;
}