/**
 * 提图斯（Titus）新引擎技能实现
 *
 * 【角色能力】"实验性恶魔，恶魔处决，获得邪恶玩家阵营。"
 *
 * 每夜选择一名玩家将其处决（死亡），并获知其是否为邪恶阵营。
 * 说书人选择目标后，目标被标记为死亡，提图斯得知该玩家的阵营信息。
 */

import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import { isImmuneToDemonKill, isSeatProtected } from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";
import { isSeatAlive, isSeatDead } from "../../utils/seatAlive";

// ─── 辅助类型 ────────────────────────────────────────────────────────

interface PlayerLookup {
  id: number;
  isDead?: boolean;
  playerName?: string;
  role?: { id: string; name: string; type: string };
  roleId?: string;
  roleType?: string;
  alignment?: string;
  isGood?: boolean;
  isEvil?: boolean;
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
    return { ...aliveCtx, aborted: true, abortReason: "提图斯已死亡，技能失效" };
  }

  // 🔴 effect_gate_contract（2026-10-08）：kill 类能力必须消费全局门控——
  //    提图斯醉酒/中毒时处决失效（官方通用规则：醉酒/中毒能力失效）
  const effective = aliveCtx.meta.abilityEffective ?? true;
  if (!effective) {
    return {
      ...aliveCtx,
      aborted: true,
      abortReason: "提图斯醉酒或中毒，处决失效",
    };
  }

  return aliveCtx;
};

// ─── 计算中间件 ───────────────────────────────────────────────────────

/**
 * calculate：确定处决目标，分析阵营
 */
const calculateExecution = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId =
    context.targetIds?.[0] ?? context.actionNode.targetIds?.[0] ?? null;

  if (targetId == null) {
    return {
      ...context,
      aborted: true,
      abortReason: "提图斯必须选择一名玩家",
    };
  }

  const target = context.snapshot.seats.find((s: any) => s.id === targetId);
  if (!target) {
    return {
      ...context,
      aborted: true,
      abortReason: "目标玩家不存在",
    };
  }

  // 判断目标是否为邪恶阵营（统一走 utils/seatAlignment）
  const isEvil = isSeatEvil(target);

  return {
    ...context,
    meta: {
      ...context.meta,
      abilityResult: {
        targetId,
        isEvil,
        isDead: isSeatDead(target),
      },
    },
  };
};

// ─── 状态更新中间件 ──────────────────────────────────────────────────

/**
 * stateUpdate：标记目标为死亡
 */
const updateState = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = context.meta.abilityResult as any;
  if (r?.targetId == null) return context;

  const { snapshot } = context;
  const record = {
    targetId: r.targetId,
    isEvil: r.isEvil,
    nightCount: snapshot.nightCount ?? 0,
    timestamp: Date.now(),
  };

  // 如果目标存活且未受保护/免疫，标记死亡（梼杌替死时消耗爪牙能力并免死）
  let updatedSeats = [...(snapshot.seats ?? [])];
  const target = updatedSeats.find((s: any) => s.id === r.targetId);
  const aliveCount = updatedSeats.filter((s: any) => isSeatAlive(s)).length;
  const blocked =
    !target ||
    !isSeatAlive(target) ||
    isSeatProtected(target) ||
    isImmuneToDemonKill(target, true, aliveCount, updatedSeats) ||
    (target.role?.id === "zombuul" && !(target as any).zombuulTrulyDead);
  let taowuSaved = false;
  if (!blocked && isTaowuSeat(target)) {
    const sub = tryTaowuSubstitute(updatedSeats, target);
    if (sub.saved) {
      updatedSeats = sub.seats;
      taowuSaved = true;
    }
  }
  if (!blocked && !taowuSaved) {
    updatedSeats = updatedSeats.map((seat: any) => {
      if (seat.id === r.targetId && isSeatAlive(seat)) {
        return {
          ...seat,
          isDead: true,
          markedForDeath: true,
          deathSource: "titus_execution",
          deathSourceSeatId: context.actionNode.seatId,
        };
      }
      return seat;
    });
  }

  const killed = !blocked && !taowuSaved;
  const updatedResult = {
    ...r,
    killed,
    blocked,
    taowuSubstituted: taowuSaved,
  };
  const updatedRecord = {
    ...record,
    killed,
    blocked,
    taowuSubstituted: taowuSaved,
  };

  return {
    ...context,
    snapshot: {
      ...snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((snapshot as any)._abilityResults ?? {}),
        titus: updatedRecord,
      },
    },
    meta: {
      ...context.meta,
      abilityResult: updatedResult,
      titusResult: updatedRecord,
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

  if (r?.targetId == null) {
    return {
      ...context,
      meta: {
        ...context.meta,
        prompt: `唤醒${selfId + 1}号【提图斯】，选择一名玩家处决。`,
        abilityLog: `提图斯（${selfId + 1}号）未选择目标`,
      },
    };
  }

  const alignmentLabel = r.isEvil ? "邪恶阵营" : "善良阵营";
  const targetLabel = `${r.targetId + 1}号`;

  // 如果目标已死亡（空刀），则无人死亡
  const executionNote = isSeatAlive(r)
    ? `，${targetLabel}将在今晚被处决`
    : `，但${targetLabel}已死亡（无人被处决）`;

  const abilityLog = `提图斯（${selfId + 1}号）处决${targetLabel}：${alignmentLabel}`;
  const storytellerPrompt = `唤醒${selfId + 1}号【提图斯】，选择一名玩家处决。（选择了${targetLabel}${executionNote}，提图斯得知其为${alignmentLabel}）`;

  console.log(`[Titus] ${abilityLog}`);

  return {
    ...context,
    meta: {
      ...context.meta,
      prompt: storytellerPrompt,
      abilityLog,
    },
  };
};

// ─── 导出能力注册 ─────────────────────────────────────────────────────

export const titusAbility = createRoleAbility({
  roleId: "titus",
  effectSemantics: "kill", // 官方「每夜处决一名玩家并获知阵营」= 杀型；此前缺省 info
  abilityId: "titus_night_ability",
  abilityName: "恶魔处决",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 48,
  firstNightOnly: false,
  wakePromptId: "role.titus.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheckAlive],
  calculate: [calculateExecution],
  stateUpdate: [updateState],
  postProcess: [postProcess],
});
