/**
 * 无神论者（Atheist）新引擎技能实现（实验角色）
 *
 * 【角色能力】"不能有邪恶角色在场。只要无神论者在场，说书人可以打破游戏规则；
 *   如果说书人被处决，善良阵营获胜，即使你已死亡。"
 *
 * PASSIVE 触发：黄昏阶段允许玩家通过中央说书人/传奇按钮提名说书人（77号位），
 * 处决说书人时由终局判据触发 ATHEIST_STORYTELLER_EXECUTED（善良阵营获胜）。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const seat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  if (!seat) return { ...ctx, aborted: true, abortReason: "未找到座位" };
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        atheistInPlay: true,
        canBreakRules: true,
        winOnStorytellerExecuted: true,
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
    meta: { ...ctx.meta, atheistResult: r },
    snapshot: {
      ...ctx.snapshot,
      atheistInPlay: true,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        atheist: r,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const log = "[Atheist] 无神论者在场，说书人可被提名并处于可执行任意规则状态";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
      prompt: "无神论者在场：场上无邪恶角色，若说书人被处决则善良阵营获胜。",
    },
  };
};

export const atheistAbility = createRoleAbility({
  roleId: "atheist",
  abilityId: "atheist_win_invert",
  abilityName: "无神领域",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "role.atheist.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
