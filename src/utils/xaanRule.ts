import type { Seat } from "../../app/data";
import { isBaristaCleared } from "./gameRules";
import { isSeatDisabled } from "./seatDisabled";

export const XAAN_POISON_DESCRIPTION =
  "新引擎中毒：大限将至（至下个黄昏清除）";

export interface XaanResolution {
  triggered: boolean;
  nightCount: number;
  initialOutsiderCount: number;
  xaanSeatId: number | null;
  targetTownsfolkIds: number[];
}

/**
 * 统计初始外来者数量（优先读取 initialSeats 中有角色的座位，回退到当前 seats）。
 * 官方：中途改变外来者数量不改变限的能力生效夜晚。
 */
export function countInitialOutsiders(
  initialSeats?: readonly Partial<Seat>[] | null,
  currentSeats?: readonly Partial<Seat>[] | null
): number {
  const hasInitialRoles =
    Array.isArray(initialSeats) && initialSeats.some((s) => Boolean(s?.role));
  const source = hasInitialRoles ? initialSeats : (currentSeats ?? []);
  return source.filter((s) => s?.role?.type === "outsider").length;
}

/**
 * 判定当前夜晚限（Xaan）是否触发群体中毒，并给出受影响的镇民座位。
 * 官方：在等同于初始外来者数量的夜晚，所有镇民玩家中毒直到下个黄昏。限需要存活。
 */
export function resolveXaanNightPoison(params: {
  seats: readonly Partial<Seat>[];
  initialSeats?: readonly Partial<Seat>[] | null;
  nightCount: number;
  explicitInitialOutsiderCount?: number;
  /** 若调用方已在流水线中检验过 abilityEffective=true，可跳过重复失能重判 */
  skipDisableCheck?: boolean;
}): XaanResolution {
  const {
    seats,
    initialSeats,
    nightCount,
    explicitInitialOutsiderCount,
    skipDisableCheck = false,
  } = params;

  const initialOutsiderCount =
    typeof explicitInitialOutsiderCount === "number" &&
    Number.isFinite(explicitInitialOutsiderCount)
      ? Math.max(0, Math.floor(explicitInitialOutsiderCount))
      : countInitialOutsiders(initialSeats, seats);

  if (initialOutsiderCount <= 0 || nightCount !== initialOutsiderCount) {
    return {
      triggered: false,
      nightCount,
      initialOutsiderCount,
      xaanSeatId: null,
      targetTownsfolkIds: [],
    };
  }

  const xaanSeat = seats.find(
    (s) =>
      s?.role?.id === "xaan" &&
      !s.isDead &&
      (skipDisableCheck ||
        isBaristaCleared(s) ||
        !isSeatDisabled(s as Seat, seats as Seat[]))
  );

  if (!xaanSeat || typeof xaanSeat.id !== "number") {
    return {
      triggered: false,
      nightCount,
      initialOutsiderCount,
      xaanSeatId: null,
      targetTownsfolkIds: [],
    };
  }

  const targetTownsfolkIds = seats
    .filter(
      (s): s is Partial<Seat> & { id: number } =>
        typeof s?.id === "number" &&
        s?.role?.type === "townsfolk" &&
        !isBaristaCleared(s)
    )
    .map((s) => s.id);

  return {
    triggered: true,
    nightCount,
    initialOutsiderCount,
    xaanSeatId: xaanSeat.id,
    targetTownsfolkIds,
  };
}

/**
 * 在进入夜晚时，为所有受限（Xaan）影响的镇民幂等写入持续到下个黄昏的中毒效果。
 */
export function applyXaanDoomPoison<T extends Partial<Seat>>(
  seats: readonly T[],
  initialSeats: readonly Partial<Seat>[] | null | undefined,
  nightCount: number,
  options?: {
    explicitInitialOutsiderCount?: number;
    skipDisableCheck?: boolean;
  }
): {
  seats: T[];
  resolution: XaanResolution;
  statusEffectsPatch: Record<number, any[]>;
} {
  const resolution = resolveXaanNightPoison({
    seats,
    initialSeats,
    nightCount,
    explicitInitialOutsiderCount: options?.explicitInitialOutsiderCount,
    skipDisableCheck: options?.skipDisableCheck,
  });

  if (!resolution.triggered || resolution.xaanSeatId === null) {
    return {
      seats: [...seats],
      resolution,
      statusEffectsPatch: {},
    };
  }

  const targetSet = new Set(resolution.targetTownsfolkIds);
  const statusEffectsPatch: Record<number, any[]> = {};

  const updatedSeats = seats.map((s) => {
    if (typeof s.id !== "number" || !targetSet.has(s.id)) {
      return s;
    }

    const existingEffects = Array.isArray((s as any).statusEffects)
      ? ((s as any).statusEffects as any[])
      : [];
    const xaanEffect = {
      type: "poisoned",
      source: "xaan",
      sourceSeatId: resolution.xaanSeatId,
      expiresAtDusk: true,
      duration: "until_dusk",
      description: XAAN_POISON_DESCRIPTION,
    };
    const nextEffects = [
      ...existingEffects.filter(
        (e: any) => !(e?.type === "poisoned" && e?.source === "xaan")
      ),
      xaanEffect,
    ];
    statusEffectsPatch[s.id] = nextEffects;

    const existingDetails = Array.isArray(s.statusDetails)
      ? s.statusDetails
      : [];
    const nextDetails = existingDetails.includes(XAAN_POISON_DESCRIPTION)
      ? existingDetails
      : [...existingDetails, XAAN_POISON_DESCRIPTION];

    return {
      ...s,
      isPoisoned: true,
      statusEffects: nextEffects,
      statusDetails: nextDetails,
    };
  });

  return {
    seats: updatedSeats,
    resolution,
    statusEffectsPatch,
  };
}
