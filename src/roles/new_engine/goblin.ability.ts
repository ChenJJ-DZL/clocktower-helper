/**
 * 哥布林（Goblin）新引擎技能实现
 *
 * 【角色能力】"如果你在白天被处决，你的阵营获胜。"
 *
 * PASSIVE 触发：被处决时标记 goblinExecuted，由引擎判定胜利。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const seat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  const claimed = (seat as any)?.goblinClaimedToday === true;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: { goblinExecuted: claimed, claimed },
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
      ...(r?.goblinExecuted ? { goblinExecuted: true } : {}),
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        goblin: r,
      },
    },
    meta: { ...ctx.meta, goblinResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = r?.goblinExecuted
    ? "[哥布林] 已公开宣称且被处决，邪恶阵营获胜"
    : "[哥布林] 被处决但今日未公开宣称，游戏继续";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: r?.goblinExecuted
        ? "哥布林已公开宣称且被处决，邪恶阵营获胜！"
        : "哥布林被处决，但今日未公开宣称，不触发邪恶胜利。",
      abilityLog: log,
    },
  };
};

export const goblinAbility = createRoleAbility({
  roleId: "goblin",
  abilityId: "goblin_execution",
  abilityName: "被处决则邪恶获胜",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
