/**
 * 军团（Legion）新引擎技能实现
 *
 * 【角色能力】
 * "每个夜晚*，可能有一名玩家死亡。如果一项提名只有邪恶玩家投票，投票无效。你也会被当作是爪牙。[多数玩家为军团]"
 *
 * 【运作方式】
 * - 除首个夜晚以外的每个夜晚，由说书人决定今晚哪一名玩家死亡（通常建议每晚击杀一名军团以维持游戏平衡至最终日3人对局）。
 * - 支持僧侣保护、水手保护、士兵免疫等常规防刀机制。
 */

import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  getDemonKillImmunityType,
  isImmuneToDemonKill,
  isSeatProtected,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";
import { isSeatDead } from "../../utils/seatAlive";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const effective = ctx.meta.abilityEffective !== false;
  if (!effective) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: true,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: true,
          blockedByDrunkOrPoison: true,
          reason: "军团处于中毒/醉酒状态，今晚不产生击杀",
        },
      },
    };
  }
  const targetId = ctx.targetIds?.[0];
  if (targetId === undefined || targetId === null) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: false,
          reason: "说书人选择今晚无人死亡（空刀）",
        },
      },
    };
  }

  const seats = ctx.snapshot.seats;
  const target = seats.find((s: any) => s.id === targetId);
  if (!target || isSeatDead(target)) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: true,
          reason: "目标无效或已死亡",
        },
      },
    };
  }

  // 检查恶魔击杀保护与免疫（僧侣/茶艺师/旅店老板保护、士兵/水手/弄臣免疫）
  if (isSeatProtected(target)) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: true,
          targetId,
          reason: "目标受到保护（protected），免于死亡",
        },
      },
    };
  }
  if (isImmuneToDemonKill(target, true, undefined, seats)) {
    const immType = getDemonKillImmunityType(target);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: true,
          targetId,
          reason: `目标受到保护（${immType}），免于死亡`,
        },
      },
    };
  }
  if (target.role?.id === "zombuul" && !(target as any).zombuulTrulyDead) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: null,
          isBlocked: true,
          targetId,
          reason: "目标为僵怖首次免死",
        },
      },
    };
  }

  // 镇长弹刀判定
  const mayorResult = resolveMayorDemonKill(
    seats,
    target,
    undefined,
    undefined,
    ctx.storytellerInput?.mayorSubstituteId,
    `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|legion`
  );
  if (mayorResult.substituted && mayorResult.substituteSeat) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          killedPlayerId: mayorResult.substituteSeat.id,
          originalTargetId: targetId,
          isRedirected: true,
          reason: "镇长转嫁伤害至替代目标",
        },
      },
    };
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        killedPlayerId: targetId,
        isBlocked: false,
        reason: "军团夜杀成功",
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const result = ctx.meta.abilityResult as any;
  if (
    !result ||
    result.killedPlayerId === null ||
    result.killedPlayerId === undefined
  ) {
    return ctx;
  }

  const victimId = result.killedPlayerId;
  const baseSeats = [...(ctx.snapshot.seats ?? [])];
  const victimSeat = baseSeats.find((s: any) => s.id === victimId);
  if (victimSeat && isTaowuSeat(victimSeat)) {
    const sub = tryTaowuSubstitute(baseSeats, victimSeat);
    if (sub.saved) {
      return {
        ...ctx,
        snapshot: {
          ...ctx.snapshot,
          seats: sub.seats,
          _abilityResults: {
            ...((ctx.snapshot as any)._abilityResults ?? {}),
            legion: { ...result, killedPlayerId: null, isBlocked: true, taowuSubstituted: true },
          },
        },
      };
    }
  }
  const prevDeadThisNight: number[] = (ctx.snapshot as any).deadThisNight ?? [];
  const nextDeadThisNight = prevDeadThisNight.includes(victimId)
    ? prevDeadThisNight
    : [...prevDeadThisNight, victimId];

  const nextSeats = baseSeats.map((s: any) => {
    if (s.id === victimId) {
      return {
        ...s,
        isDead: true,
        markedForDeath: true,
        deathSource: "demon",
        deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? -1,
      };
    }
    return s;
  });

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      deadThisNight: nextDeadThisNight,
      seats: nextSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        legion: result,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const result = ctx.meta.abilityResult as any;
  const victimId = result?.killedPlayerId;
  const hasVictim = victimId !== null && victimId !== undefined;
  const victimLabel = hasVictim ? `${victimId + 1}号` : "无（空刀）";
  const log = hasVictim
    ? `[军团夜杀] 说书人决定：${victimId + 1}号玩家今晚死亡`
    : `[军团夜杀] 说书人决定：今晚无人死亡（${result?.reason || "空刀"}）`;

  const actorNo = ctx.actionNode.seatId + 1;

  /** 🌙 军团夜杀为**说书人代操作**：提示词给出去向与结果，便于说书人核对后宣布 */
  const prompt = hasVictim
    ? `唤醒${actorNo}号【军团】（说书人代操作），由说书人独立决定今晚死亡的玩家。（已选择 ${victimLabel}，请在天亮正常宣布其死亡）`
    : `唤醒${actorNo}号【军团】（说书人代操作），由说书人独立决定今晚死亡的玩家。（本次为空刀——但**不得**对外宣布平安夜，仍需说书人自行决定是否宣布死亡）`;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt,
      abilityLog: log,
      displayInfo: {
        type: "legion_night_kill",
        targetId: hasVictim ? victimId : null,
        targetLabel: victimLabel,
        killed: Boolean(hasVictim),
        isBlocked: Boolean(result?.isBlocked),
        reason: result?.reason ?? "",
        nightCount: (ctx.snapshot as any)?.nightCount ?? null,
        log,
      },
    },
  };
};

export const legionAbility = createRoleAbility({
  roleId: "legion",
  abilityId: "legion_night_kill",
  abilityName: "军团夜杀",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 44,
  firstNightOnly: false,
  wakePromptId: "prompt.legion.wake",
  targetConfig: {
    min: 0,
    max: 1,
    allowSelf: true,
    allowDead: false,
  },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
