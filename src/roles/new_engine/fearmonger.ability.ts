/**
 * 恐惧散布者（Fearmonger）新引擎技能实现
 *
 * 【角色能力】"每个白天，选择一名玩家。如果恶魔被处决时该玩家还存活，邪恶获胜。"
 *
 * DAY 触发，选择一名玩家成为恐惧目标
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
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
  if (!effective) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: true,
        abilityResult: {
          targetId,
          fearApplied: false,
          blockedByDrunkOrPoison: true,
        },
      },
    };
  }
  return {
    ...ctx,
    meta: { ...ctx.meta, abilityResult: { targetId, fearApplied: true } },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.fearApplied || r?.targetId == null) return ctx;
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      fearTarget: r.targetId,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        fearmonger: r,
      },
    },
    meta: { ...ctx.meta, fearmongerResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = r?.blockedByDrunkOrPoison
    ? "[恐惧散布者] 处于中毒/醉酒状态，恐惧未生效"
    : r?.targetId != null
      ? `[恐惧散布者] ${r.targetId + 1}号成为恐惧目标`
      : "[恐惧散布者] 未选择";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【恐惧散布者】，选择一名玩家散布恐惧。`,
      abilityLog: log,
    },
  };
};

export const fearmongerAbility = createRoleAbility({
  roleId: "fearmonger",
  abilityId: "fearmonger_fear",
  abilityName: "散布恐惧",
  // ⚠️ 2026-09-20 修正：官方原文「每个夜晚，你要选择一名玩家…」
  //   旧值 [AbilityTriggerTiming.DAY] 是错的 → 导致该爪牙错误出现在**日间**按钮列表，
  //   说书人白天可误触发。夜间优先级 firstNightPriority/otherNightPriority 本已存在，
  //   说明真实设计意图就是夜间唤醒，DAY 标记属残留。
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 41,
  otherNightPriority: 31,
  firstNightOnly: false,
  wakePromptId: "role.fearmonger.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
