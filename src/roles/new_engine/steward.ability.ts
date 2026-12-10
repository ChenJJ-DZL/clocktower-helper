/**
 * 事务官（Steward）新引擎技能实现
 * ======================================================================
 * 官方原文（`officialRoleDocs.json` · 事务官）：
 *   「在你的首个夜晚，你会得知一名善良玩家。」
 *
 * 运作方式：
 *   在首个夜晚，唤醒事务官，并指向一名善良玩家。让事务官重新入睡。
 *   若事务官醉酒或中毒，可告知任意玩家（包括邪恶玩家）。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil, isSeatGood } from "../../utils/seatAlignment";
import { isSeatAlive } from "../../utils/seatAlive";
import {
  createDeterministicRandom,
  type DeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

/** 受干扰（醉酒/中毒/涡流）时优先指代一名邪恶玩家（无可指再指任意其他玩家）。 */
export function pickFakeStewardTarget(
  seats: any[],
  selfSeatId: number,
  rng: DeterministicRandom = Math.random
): number | null {
  const evilCandidates = seats.filter(
    (s: any) => s.id !== selfSeatId && isSeatAlive(s) && isSeatEvil(s)
  );
  if (evilCandidates.length > 0) {
    return evilCandidates[Math.floor(rng() * evilCandidates.length)].id;
  }
  const otherAlive = seats.filter(
    (s: any) => s.id !== selfSeatId && isSeatAlive(s)
  );
  return otherAlive.length > 0
    ? otherAlive[Math.floor(rng() * otherAlive.length)].id
    : null;
}

export function resolveStewardTargetId(
  seats: any[],
  selfSeatId: number,
  abilityEffective: boolean,
  rng: DeterministicRandom = Math.random
): number | null {
  if (!abilityEffective) {
    return pickFakeStewardTarget(seats, selfSeatId, rng);
  }
  const goodCandidates = seats.filter(
    (s: any) => s.id !== selfSeatId && isSeatAlive(s) && isSeatGood(s)
  );
  if (goodCandidates.length > 0) {
    return goodCandidates[Math.floor(rng() * goodCandidates.length)].id;
  }
  const otherAlive = seats.filter(
    (s: any) => s.id !== selfSeatId && isSeatAlive(s)
  );
  return otherAlive[0]?.id ?? null;
}

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const base = await commonPreCheckAlive(ctx);
  if (base.aborted) return base;
  const isFirstNight =
    ctx.snapshot.gamePhase === "firstNight" || ctx.snapshot.nightCount === 1;
  if (!isFirstNight) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "事务官仅在首夜获取信息",
    };
  }
  return base;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, actionNode, meta, storytellerInput } = ctx;
  const abilityEffective = meta.abilityEffective ?? true;
  const selfSeatId = actionNode.seatId;

  const specifiedTarget =
    storytellerInput?.targetId ??
    storytellerInput?.overrideResult?.targetId ??
    null;

  const rng = createDeterministicRandom(
    nightInfoSeed("steward", selfSeatId, snapshot.nightCount ?? 1)
  );
  const seats = (snapshot.seats ?? []) as any[];
  const targetId: number | null =
    specifiedTarget !== null
      ? specifiedTarget
      : resolveStewardTargetId(seats, selfSeatId, abilityEffective, rng);

  const targetSeat = snapshot.seats?.find((s: any) => s.id === targetId);
  const targetName =
    targetSeat?.playerName ?? (targetId !== null ? `P${targetId + 1}` : "");

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !abilityEffective,
      abilityResult: {
        targetId,
        targetName,
        isGood: abilityEffective,
        isCorrupted: !abilityEffective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        steward: r,
      },
    },
    meta: { ...ctx.meta, stewardResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const isCorrupted = ctx.meta.isCorrupted ?? r?.isCorrupted ?? false;
  const tag = isCorrupted ? "【受干扰】" : "";
  const log =
    r?.targetId !== null
      ? `事务官${tag}得知：${r.targetId + 1}号玩家(${r.targetName}) 是善良玩家`
      : "[Steward] 事务官未获得信息";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt:
        r?.targetId !== null
          ? `唤醒${ctx.actionNode.seatId + 1}号【事务官】，指向${r.targetId + 1}号玩家，告知其是善良阵营。`
          : `唤醒${ctx.actionNode.seatId + 1}号【事务官】。`,
      abilityLog: log,
      displayInfo:
        r?.targetId !== null
          ? {
              type: "steward_info",
              targetId: r.targetId,
              isCorrupted,
              log,
            }
          : undefined,
    },
  };
};

export const stewardAbility = createRoleAbility({
  roleId: "steward",
  abilityId: "steward_info",
  abilityName: "得知善良玩家",
  triggerTiming: [AbilityTriggerTiming.FIRST_NIGHT],
  firstNightPriority: 64,
  otherNightPriority: null,
  firstNightOnly: true,
  wakePromptId: "role.steward.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
