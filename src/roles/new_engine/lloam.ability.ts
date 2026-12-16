/**
 * 罗姆（Lloam）新引擎技能实现
 *
 * 【角色能力】"实验性恶魔，夜晚中毒玩家死亡。"
 *
 * 每夜自动检测所有中毒玩家，将其标记为死亡。
 * 说书人操作（targetIds 为空），无需选择目标。
 */

import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { computeIsPoisoned, isBaristaCleared } from "../../utils/gameRules";
import { isImmuneToDemonKill, isSeatProtected } from "../../utils/soldierImmunity";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";
import { isSeatDead } from "../../utils/seatAlive";

// ─── 辅助类型 ────────────────────────────────────────────────────────

interface PlayerLookup {
  id: number;
  isDead?: boolean;
  playerName?: string;
  statusEffects?: Array<{ type: string; [key: string]: any }>;
  markedForDeath?: boolean;
  deathSource?: string;
  deathSourceSeatId?: number;
  [key: string]: any;
}

// ─── 前置校验中间件 ──────────────────────────────────────────────────

/**
 * preCheck：存活检测
 */
const preCheckAlive = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const aliveCtx = await commonPreCheckAlive(context);
  if (aliveCtx.aborted) return aliveCtx;

  const { snapshot, actionNode } = context;
  const seat = snapshot.seats.find((s: any) => s.id === actionNode.seatId);

  if (!seat) {
    return { ...aliveCtx, aborted: true, abortReason: "罗姆已死亡，技能失效" };
  }

  // 🔴 effect_gate_contract（2026-10-08）：kill 类能力必须消费全局门控——
  //    罗姆醉酒/中毒时「中毒玩家死亡」失效（官方通用规则：醉酒/中毒能力失效）
  const effective = aliveCtx.meta.abilityEffective ?? true;
  if (!effective) {
    return {
      ...aliveCtx,
      aborted: true,
      abortReason: "罗姆醉酒或中毒，能力失效",
    };
  }

  return aliveCtx;
};

// ─── 计算中间件 ───────────────────────────────────────────────────────

/**
 * calculate：查找所有中毒的存活玩家
 */
const findPoisonedTargets = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot } = context;

  const seats = snapshot.seats ?? [];
  const poisonedTargets = seats
    .filter((s: any) => {
      if (isSeatDead(s)) return false;
      if (isSeatProtected(s) || isImmuneToDemonKill(s, true, undefined, seats)) {
        return false;
      }
      if (isBaristaCleared(s)) return false;
      const effects = s.statusEffects ?? snapshot.statusEffects?.[s.id] ?? [];
      const candidateSeat =
        s.statusEffects === undefined ? { ...s, statusEffects: effects } : s;
      return computeIsPoisoned(candidateSeat, seats);
    })
    .map((s: any) => s.id);

  return {
    ...context,
    meta: {
      ...context.meta,
      abilityResult: {
        poisonedTargets,
        killCount: poisonedTargets.length,
      },
    },
  };
};

// ─── 状态更新中间件 ──────────────────────────────────────────────────

/**
 * stateUpdate：标记中毒玩家为死亡
 */
const updateState = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = context.meta.abilityResult as any;
  if (!r?.poisonedTargets?.length) return context;

  const { snapshot } = context;
  const targetSet = new Set<number>(r.poisonedTargets);

  const updatedSeats = snapshot.seats.map((seat: any) => {
    if (targetSet.has(seat.id)) {
      return {
        ...seat,
        markedForDeath: true,
        deathSource: "lloam_poison",
        deathSourceSeatId: context.actionNode.seatId,
      };
    }
    return seat;
  });

  const record = {
    poisonedTargets: r.poisonedTargets,
    nightCount: snapshot.nightCount ?? 0,
    timestamp: Date.now(),
  };

  return {
    ...context,
    snapshot: {
      ...snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((snapshot as any)._abilityResults ?? {}),
        lloam: record,
      },
    },
    meta: {
      ...context.meta,
      lloamResult: record,
    },
  };
};

// ─── 后置处理中间件 ───────────────────────────────────────────────────

/**
 * postProcess：日志与提示词
 */
const postProcess = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = context.meta.abilityResult as any;
  const selfId = context.actionNode.seatId;

  const targetsLabel =
    r?.poisonedTargets?.length > 0
      ? r.poisonedTargets.map((id: number) => `${id + 1}号`).join("、")
      : "无";

  const abilityLog = `罗姆（${selfId + 1}号）处决中毒玩家：${targetsLabel}`;
  const prompt =
    r?.poisonedTargets?.length > 0
      ? `唤醒${selfId + 1}号【罗姆】，中毒玩家${targetsLabel}将在今晚死亡`
      : `唤醒${selfId + 1}号【罗姆】，今晚无中毒玩家`;

  console.log(`[Lloam] ${abilityLog}`);

  return {
    ...context,
    meta: {
      ...context.meta,
      prompt,
      abilityLog,
    },
  };
};

// ─── 导出能力注册 ─────────────────────────────────────────────────────

export const lloamAbility = createRoleAbility({
  roleId: "lloam",
  effectSemantics: "kill", // 官方「夜晚中毒玩家死亡」= 杀型；此前缺省 info（I-S3 语义守恒违规）
  abilityId: "lloam_night_ability",
  abilityName: "毒杀处决",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 43,
  firstNightOnly: false,
  wakePromptId: "role.lloam.wake",
  targetConfig: {
    min: 0,
    max: 0,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheckAlive],
  calculate: [findPoisonedTargets],
  stateUpdate: [updateState],
  postProcess: [postProcess],
});
