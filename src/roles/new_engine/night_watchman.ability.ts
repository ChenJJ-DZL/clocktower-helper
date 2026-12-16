/**
 * 守夜人（Night Watchman）新引擎技能实现
 *
 * 【官方角色能力】"每局游戏限一次，在夜晚时，你可以选择一名玩家：他会得知你是守夜人。"
 *
 * 规则要点：
 * - 首夜与后续夜晚均可触发，每局仅限一次（接入 LimitedAbilityManager）；
 * - 若守夜人处于醉酒或中毒（!abilityEffective 且非涡流干扰），照常消耗一次能力，
 *   但不通知目标玩家；
 * - 若涡流在场且守夜人健康清醒，目标仍会被唤醒但得知一名错误的守夜人座位。
 */
import {
  canUseLimitedAbility,
  consumeLimitedAbility,
} from "../../utils/LimitedAbilityManager";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isVortoxWorldActive } from "../../utils/vortoxWorld";
import {
  createDeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const aliveCtx = await commonPreCheckAlive(ctx);
  if (aliveCtx.aborted) return aliveCtx;

  const seat = aliveCtx.snapshot.seats.find(
    (s: any) => s.id === aliveCtx.actionNode.seatId
  );
  if (
    !seat ||
    (seat as any).hasUsedNightWatchman === true ||
    !canUseLimitedAbility(seat.id, "night_watchman")
  ) {
    return {
      ...aliveCtx,
      aborted: true,
      abortReason: "守夜人本局已使用过能力",
    };
  }

  return aliveCtx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  const selfSeatId = ctx.actionNode.seatId;

  if (targetId == null) {
    return { ...ctx, aborted: true, abortReason: "未选择目标" };
  }

  const effective = ctx.meta.abilityEffective !== false;
  const isVortox =
    ctx.meta.prioritySource === "vortox" ||
    isVortoxWorldActive(ctx.snapshot.seats as any) ||
    Boolean(
      (ctx.snapshot as any)?.vortoxWorld ||
        (ctx.snapshot as any)?.isVortoxWorld ||
        (ctx.snapshot as any)?.globalEffects?.vortoxWorld
    );
  const isDrunkOrPoisoned = Boolean(
    ctx.meta.isDrunk ||
      ctx.meta.isPoisoned ||
      (!effective && ctx.meta.prioritySource !== "vortox")
  );
  // 官方规则：醉酒/中毒时消耗限次但不唤醒目标；涡流在场且守夜人健康时唤醒目标给错误守夜人
  const targetNotified = !isDrunkOrPoisoned;

  let revealedWatchmanId = selfSeatId;
  if (targetNotified && isVortox) {
    const candidates = (ctx.snapshot.seats ?? [])
      .map((s: any) => s.id)
      .filter((id: number) => id !== selfSeatId && id !== targetId);
    const pool =
      candidates.length > 0
        ? candidates
        : (ctx.snapshot.seats ?? [])
            .map((s: any) => s.id)
            .filter((id: number) => id !== selfSeatId);
    if (pool.length > 0) {
      const rng = createDeterministicRandom(
        `night-watchman-vortox|${nightInfoSeed(
          "night_watchman",
          selfSeatId,
          Number(ctx.snapshot.nightCount ?? 1)
        )}`
      );
      revealedWatchmanId = pool[Math.floor(rng() * pool.length)] ?? pool[0];
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !targetNotified || (isVortox && revealedWatchmanId !== selfSeatId),
      abilityResult: {
        actorSeatId: selfSeatId,
        targetId,
        revealedWatchmanId,
        effective: targetNotified,
        targetNotified,
        isCorrupted: !targetNotified || (isVortox && revealedWatchmanId !== selfSeatId),
        vortoxMisled: targetNotified && isVortox && revealedWatchmanId !== selfSeatId,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const targetId = r?.targetId;
  const actorSeatId = r?.actorSeatId;
  const revealedId = r?.revealedWatchmanId ?? actorSeatId;

  if (typeof actorSeatId === "number" && actorSeatId >= 0) {
    consumeLimitedAbility(actorSeatId, "night_watchman");
  }

  // 记录守夜人已使用能力（即使中毒/醉酒也消耗次数）；仅在能力未被毒醉屏蔽时记录目标得知状态
  const updatedSeats = ctx.snapshot.seats.map((s: any) => {
    if (s.id === actorSeatId) {
      return {
        ...s,
        hasUsedNightWatchman: true,
        statusDetails: [
          ...(s.statusDetails || []).filter(
            (d: string) => d !== "已使用守夜人技能"
          ),
          "已使用守夜人技能",
        ],
      };
    }
    if (s.id === targetId && r?.targetNotified) {
      return {
        ...s,
        statusDetails: [
          ...(s.statusDetails || []).filter((d: any) =>
            typeof d === "string" ? !d.startsWith("得知守夜人:") : true
          ),
          `得知守夜人:${revealedId + 1}号`,
        ],
      };
    }
    return s;
  });

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        night_watchman: r,
      },
    },
    meta: { ...ctx.meta, watchmanResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const targetLabel = r?.targetId != null ? `${r.targetId + 1}号` : "无";
  const actorLabel = `${r?.actorSeatId + 1}号`;
  const revealedLabel = `${(r?.revealedWatchmanId ?? r?.actorSeatId) + 1}号`;
  const tag = r?.isCorrupted ? "【受干扰】" : "";

  const log = r?.targetNotified
    ? `[NightWatchman]${tag} 守夜人(${actorLabel})选择了${targetLabel}，${targetLabel}得知${revealedLabel}是守夜人`
    : `[NightWatchman]${tag} 守夜人(${actorLabel})选择了${targetLabel}，但因中毒/醉酒能力失效（限次已消耗，目标未得知）`;
  console.log(log);

  const prompt = r?.targetNotified
    ? `守夜人选择了${targetLabel}。请唤醒${targetLabel}并告知其【${revealedLabel}是守夜人】。`
    : `守夜人选择了${targetLabel}，但因中毒/醉酒能力失效（限次已消耗），请勿唤醒${targetLabel}！`;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt,
      abilityLog: log,
      displayInfo: {
        type: "night_watchman_info",
        actorSeatId: r?.actorSeatId,
        targetId: r?.targetId,
        revealedWatchmanId: r?.revealedWatchmanId ?? r?.actorSeatId,
        targetNotified: Boolean(r?.targetNotified),
        log,
        playerFacingLog: "你的选择已记录，请闭眼入睡。",
        storytellerCorrection: !r?.targetNotified
          ? `⚠️ 守夜人处于中毒/醉酒状态：每局限一次能力已消耗，请勿唤醒${targetLabel}告知！`
          : undefined,
      },
    },
  };
};

export const night_watchmanAbility = createRoleAbility({
  roleId: "night_watchman",
  abilityId: "night_watchman_once_ability",
  abilityName: "守夜人",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 73,
  otherNightPriority: 106,
  firstNightOnly: false,
  wakePromptId: "role.night_watchman.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
