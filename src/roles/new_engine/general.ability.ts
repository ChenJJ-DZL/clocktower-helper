/**
 * 将军（General）新引擎技能实现
 *
 * 【官方角色能力】"每个夜晚，你会得知说书人认为哪个阵营当前更有优势（善良/邪恶/均势）。"
 *
 * 将军可以感知场上双方阵营的当前局势优劣：
 * - 正常清醒且无涡流干扰：返回真实局势（善良占优 / 邪恶占优 / 势均力敌）；
 * - 受醉酒 / 中毒 / 涡流干扰（meta.abilityEffective === false）：返回确定性错误局势，
 *   绝不直接泄漏真实对比结果，并登记到 ENGINE_SELF_FAKING_ROLE_IDS。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive } from "../../utils/seatAlive";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  createDeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const GENERAL_STATUSES = ["善良占优", "邪恶占优", "势均力敌"] as const;
type GeneralStatus = (typeof GENERAL_STATUSES)[number];

/**
 * 为受干扰（醉酒/中毒/涡流）下的将军生成确定性错位局势，
 * 保证玩家得到的结论严格不同于真实局势。
 */
function pickFakeGeneralStatus(
  trueStatus: GeneralStatus,
  actorSeatId: number,
  nightCount: number
): GeneralStatus {
  const alternatives = GENERAL_STATUSES.filter((s) => s !== trueStatus);
  const rng = createDeterministicRandom(
    `general-fake|${nightInfoSeed("general", actorSeatId, nightCount)}`
  );
  return alternatives[Math.floor(rng() * alternatives.length)] ?? alternatives[0];
}

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const seats = ctx.snapshot.seats ?? [];
  const aliveSeats = seats.filter((s: any) => s?.role && isSeatAlive(s));
  const evil = aliveSeats.filter((s: any) => isSeatEvil(s)).length;
  const good = aliveSeats.filter((s: any) => !isSeatEvil(s)).length;

  const trueStatus: GeneralStatus =
    evil > good ? "邪恶占优" : good > evil ? "善良占优" : "势均力敌";

  const isEffective = ctx.meta.abilityEffective !== false;
  const nightCount = Number(ctx.snapshot.nightCount ?? 1);
  const status: GeneralStatus = isEffective
    ? trueStatus
    : pickFakeGeneralStatus(trueStatus, ctx.actionNode.seatId, nightCount);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !isEffective,
      abilityResultTrue: trueStatus,
      abilityResult: {
        goodCount: good,
        evilCount: evil,
        status,
        trueStatus,
        isCorrupted: !isEffective,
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
        general: r,
      },
    },
    meta: { ...ctx.meta, generalResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const status = r?.status ?? "未知";
  const tag = r?.isCorrupted ? "【受干扰】" : "";
  const trueNote =
    r?.isCorrupted && r?.trueStatus ? `，真实：${r.trueStatus}` : "";
  const log = `[General]${tag} 将军感知局势：${status}（善${r?.goodCount ?? 0}:恶${r?.evilCount ?? 0}${trueNote}）`;
  const playerFacingLog = `当前局势：${status}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【将军】，告知当前局势：${status}。`,
      displayInfo: {
        type: "general_info",
        status,
        goodCount: r?.goodCount ?? 0,
        evilCount: r?.evilCount ?? 0,
        isCorrupted: Boolean(r?.isCorrupted),
        log,
        playerFacingLog,
      },
    },
  };
};

export const generalAbility = createRoleAbility({
  roleId: "general",
  abilityId: "general_status",
  abilityName: "局势感知",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 80,
  otherNightPriority: 110,
  firstNightOnly: false,
  wakePromptId: "role.general.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
