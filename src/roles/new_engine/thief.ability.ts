/**
 * 窃贼（Thief）新引擎技能实现 —— 官方旅行者正身
 *
 * 【角色能力】"每个夜晚，你要选择除你以外的一名玩家：
 *   明天白天他的投票会被算作负数（−1 票）。"
 *
 * 与官员（Bureaucrat）对称：选 1 名存活非自己玩家，次日其投票权重记为 -1。
 * 实际票型结算仍由暮色面板 / `useExecutionHandlers::submitVotes` 承载；
 * 本能力仅负责「选择目标 → 落快照标记」的标准新引擎产物，不再实现错误的
 * 「偷取角色」旧技能，也消除 `[object Object]` 日志。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  const effective = ctx.meta.abilityEffective !== false;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetId,
        negativeVote: true,
        votePenalty: -1,
        applied: targetId != null && effective,
        blockedByDrunkOrPoison: !effective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.applied || r?.targetId == null) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          thief: r,
        },
      },
      meta: { ...ctx.meta, thiefResult: r },
    };
  }
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      // 与官员 tripleVote 对称的负票标记（明日白天生效；票型结算读 TwilightPanel 链路）
      thiefTarget: r.targetId,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        thief: r,
      },
    },
    meta: { ...ctx.meta, thiefResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = r?.blockedByDrunkOrPoison
    ? "[窃贼] 处于中毒/醉酒状态，负票效果未生效"
    : r?.applied && r?.targetId != null
      ? `[窃贼] ${r.targetId + 1}号明天白天投票会被算作负数（−1票）`
      : "[窃贼] 未选择目标";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【窃贼】，选择一名玩家（除自己外）使其明天投票算作负数。`,
      abilityLog: log,
      displayInfo: {
        type: "thief_negative_vote",
        targetId: r?.applied ? (r?.targetId ?? null) : null,
        votePenalty: -1,
        applied: Boolean(r?.applied),
        isCorrupted: Boolean(r?.blockedByDrunkOrPoison),
        log,
      },
    },
  };
};

export const thiefAbility = createRoleAbility({
  roleId: "thief",
  abilityId: "thief_night",
  abilityName: "负票",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 33,
  firstNightOnly: false,
  wakePromptId: "role.thief.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
