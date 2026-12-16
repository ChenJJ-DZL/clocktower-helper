/**
 * 异端分子（Heretic）新引擎技能实现
 *
 * 【官方角色能力】"对调胜负结果，即使你已死亡。"
 *
 * 全局被动规则：在场（无论存活或死亡）且未醉酒/中毒时，
 * 将所有终局胜负结果对调（善良↔邪恶）。终局反转由
 * `app/gameLogic.ts::checkGameEndCore` 与 `utils/actorVictory.ts::applyHereticVictoryFlip`
 * 统一执行；本能力节点用于状态观测与注册表对齐。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  // 异端分子死亡后能力依然生效，不因死亡而中止
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const effective = ctx.meta.abilityEffective !== false;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        hereticSwapActive: effective,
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
      hereticSwapActive: Boolean(r?.hereticSwapActive),
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        heretic: r,
      },
    },
    meta: { ...ctx.meta, hereticResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const status = r?.hereticSwapActive
    ? "在场生效中 → 终局胜负将对调"
    : "受醉酒/中毒影响，胜负对调暂时失效";
  const log = `[异端分子] ${status}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: "检测异端分子胜负对调状态。",
      abilityLog: log,
    },
  };
};

export const hereticAbility = createRoleAbility({
  roleId: "heretic",
  abilityId: "heretic_win_swap",
  abilityName: "胜负对调",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: true },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
