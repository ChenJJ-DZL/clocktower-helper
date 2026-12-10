/**
 * 女祭司（High Priestess）新引擎技能实现
 *
 * 【角色能力】"每个夜晚，你会得知一名说书人认为你最应该与其交流的玩家。"
 *
 * 每夜得知一名玩家（由说书人决定，或随机选择）。
 * 得知的玩家可以是存活或死亡，善良或邪恶。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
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

/**
 * 说书人未指定时，从候选中随机挑一名「最值得交流」的玩家。
 *
 * 抽取 rng 参数：同一夜同一角色的「提示预演」与「实际执行」必须选中同一名
 * 玩家，否则说书人照提示念的座位与结果弹窗对不上。
 */
export function pickPriestessTarget(
  candidates: any[],
  rng: DeterministicRandom = Math.random
): any | undefined {
  if (candidates.length === 0) return undefined;
  return candidates[Math.floor(rng() * candidates.length)];
}

/** 受干扰（醉酒/中毒/涡流）时从非正常目标的其它候选中选出误导玩家。 */
export function pickFakePriestessTarget(
  candidates: any[],
  realTargetId: number | undefined,
  rng: DeterministicRandom = Math.random
): any | undefined {
  if (candidates.length === 0) return undefined;
  const alt = candidates.filter((s: any) => s.id !== realTargetId);
  const pool = alt.length > 0 ? alt : candidates;
  return pool[Math.floor(rng() * pool.length)];
}

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const candidates = ctx.snapshot.seats.filter(
    (s: any) => s.id !== ctx.actionNode.seatId
  );
  // 🎲 确定性随机：同一夜、同一角色的重复计算（提示预演 / 实际执行）必须一致
  const rng = createDeterministicRandom(
    nightInfoSeed(
      "priestess",
      ctx.actionNode.seatId,
      ctx.snapshot.nightCount ?? 1
    )
  );
  const isCorrupted = ctx.meta.abilityEffective === false;
  const realTarget = pickPriestessTarget(candidates, rng);
  // prefer storyteller input, fallback to deterministic random (or corrupted alternate)
  const target =
    ctx.storytellerInput?.targetId != null
      ? candidates.find((s: any) => s.id === ctx.storytellerInput.targetId)
      : isCorrupted
        ? pickFakePriestessTarget(candidates, realTarget?.id, rng)
        : realTarget;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted,
      playerInfoAlreadyMasked: isCorrupted,
      abilityResult: {
        targetId: target?.id ?? candidates[0]?.id ?? 0,
        isCorrupted,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (r?.targetId == null) return ctx;
  return {
    ...ctx,
    meta: { ...ctx.meta, priestessResult: r },
    snapshot: {
      ...ctx.snapshot,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        priestess: r,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (r?.targetId == null) return ctx;
  const log = `[Priestess] 告知 ${r.targetId + 1}号玩家最值得交流`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【女祭司】，告知${r.targetId + 1}号是最值得交流的玩家。`,
      abilityLog: log,
      displayInfo: { type: "priestess_info", player: r.targetId, log },
    },
  };
};

export const priestessAbility = createRoleAbility({
  roleId: "priestess",
  abilityId: "priestess_nightly_ability",
  abilityName: "神谕指引",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 19,
  otherNightPriority: 19,
  firstNightOnly: false,
  wakePromptId: "role.priestess.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: true },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
