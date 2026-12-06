import { PortCcyCode, TrmlStoreSnapshot } from '@/lib/store/terminal-state-store';
import { reconcileVesselTariffsV1 } from '@/lib/settlement/port-tariff-reconciler';
import {
  OperatorExposureRowV1,
  OperatorGuaranteeRecV1,
  evalOperatorCollateralMatrixV1,
} from '@/lib/settlement/collateral-cover-matrix';

export interface GovernanceBoardSnapshotV1 {
  reportCcy: PortCcyCode;
  reconcileCount: number;
  mismatchCount: number;
  exposureRows: OperatorExposureRowV1[];
}

export function buildPortGovernanceBoardV1(
  store: TrmlStoreSnapshot,
  opByVessel: Record<string, string>,
  instruments: OperatorGuaranteeRecV1[],
  reportCcy: PortCcyCode
): GovernanceBoardSnapshotV1 {
  const reconcileRows = reconcileVesselTariffsV1(store);
  const mismatchCount = reconcileRows.filter((r) => !r.matched).length;
  const exposureRows = evalOperatorCollateralMatrixV1(store, opByVessel, instruments, reportCcy);

  return {
    reportCcy,
    reconcileCount: reconcileRows.length,
    mismatchCount,
    exposureRows,
  };
}