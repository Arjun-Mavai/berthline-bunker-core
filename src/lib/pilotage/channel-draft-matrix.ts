import { TrmlStoreSnapshot, VslBerthRec } from '@/lib/store/terminal-state-store';

export interface ApproachChannelSpecV1 {
  channelCode: string;
  trmlCode: string;
  maxDraftMeters: number;
  maxBeamMeters: number;
  underKeelClearanceMeters: number;
  tidalWindowRequired: boolean;
}

export interface ChannelClearanceEvaluationV1 {
  vslId: string;
  channelCode: string;
  allowed: boolean;
  reasonCode: string;
  effectiveDraftMeters: number;
  marginMeters: number;
}

export const APPROACH_CHANNELS_V1: Record<string, ApproachChannelSpecV1> = {
  CHN_KDL_MAIN: {
    channelCode: 'CHN_KDL_MAIN',
    trmlCode: 'INKDL',
    maxDraftMeters: 14.5,
    maxBeamMeters: 46,
    underKeelClearanceMeters: 1.5,
    tidalWindowRequired: true,
  },
  CHN_PUS_NORTH: {
    channelCode: 'CHN_PUS_NORTH',
    trmlCode: 'KRPUS',
    maxDraftMeters: 16.0,
    maxBeamMeters: 52,
    underKeelClearanceMeters: 1.8,
    tidalWindowRequired: false,
  },
  CHN_JEA_DEEP: {
    channelCode: 'CHN_JEA_DEEP',
    trmlCode: 'AEJEA',
    maxDraftMeters: 17.0,
    maxBeamMeters: 55,
    underKeelClearanceMeters: 2.0,
    tidalWindowRequired: false,
  },
  CHN_RTM_MAAS: {
    channelCode: 'CHN_RTM_MAAS',
    trmlCode: 'NLRTM',
    maxDraftMeters: 18.5,
    maxBeamMeters: 58,
    underKeelClearanceMeters: 2.2,
    tidalWindowRequired: false,
  },
};

export function evaluateVesselChannelClearanceV1(
  store: TrmlStoreSnapshot,
  vslId: string,
  channelCode: string,
  beamMeters: number,
  squatAllowanceMeters = 0.4
): ChannelClearanceEvaluationV1 {
  const vsl: VslBerthRec | undefined = store.vessels[vslId];
  const spec = Object.prototype.hasOwnProperty.call(APPROACH_CHANNELS_V1, channelCode)
    ? APPROACH_CHANNELS_V1[channelCode]
    : undefined;

  if (!vsl) {
    return {
      vslId,
      channelCode,
      allowed: false,
      reasonCode: 'VESSEL_NOT_FOUND',
      effectiveDraftMeters: 0,
      marginMeters: 0,
    };
  }
  if (!spec) {
    return {
      vslId,
      channelCode,
      allowed: false,
      reasonCode: 'UNKNOWN_CHANNEL',
      effectiveDraftMeters: vsl.draftMeters,
      marginMeters: 0,
    };
  }
  if (spec.trmlCode !== vsl.trmlCode) {
    return {
      vslId,
      channelCode,
      allowed: false,
      reasonCode: 'CHANNEL_TERMINAL_MISMATCH',
      effectiveDraftMeters: vsl.draftMeters,
      marginMeters: 0,
    };
  }

  const safeSquat = Math.max(0, squatAllowanceMeters);
  const effectiveDraftMeters = Number(
    (vsl.draftMeters + safeSquat + spec.underKeelClearanceMeters).toFixed(3)
  );
  const marginMeters = Number((spec.maxDraftMeters - effectiveDraftMeters).toFixed(3));

  if (beamMeters > spec.maxBeamMeters) {
    return {
      vslId,
      channelCode,
      allowed: false,
      reasonCode: 'BEAM_EXCEEDS_CHANNEL',
      effectiveDraftMeters,
      marginMeters,
    };
  }

  if (effectiveDraftMeters > spec.maxDraftMeters) {
    return {
      vslId,
      channelCode,
      allowed: false,
      reasonCode: 'DRAFT_EXCEEDS_CHANNEL',
      effectiveDraftMeters,
      marginMeters,
    };
  }

  return {
    vslId,
    channelCode,
    allowed: true,
    reasonCode: 'CHANNEL_CLEAR',
    effectiveDraftMeters,
    marginMeters,
  };
}