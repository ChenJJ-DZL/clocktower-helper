/**
 * 风琴手（Organ Grinder）新引擎技能实现
 *
 * 【角色能力】"当风琴手存活时，好人不能确定谁投了谁的票。"
 *
 * PASSIVE 触发，标记 organGrinderActive 到 snapshot，效果由 UI 层实现隐藏投票。
 * 风琴手死亡后 organGrinderActive 消失。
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
  const effective = ctx.meta.abilityEffective !== false;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        organGrinderActive: effective,
        isCorrupted: !effective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const active = Boolean(r?.organGrinderActive);
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      organGrinderActive: active,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        organGrinder: r,
      },
    },
    meta: { ...ctx.meta, organGrinderResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = r?.organGrinderActive
    ? "[风琴手] 风琴手存活，投票显示已隐藏"
    : "[风琴手] 风琴手处于醉酒/中毒状态，投票显示未隐藏";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt:
        "唤醒" +
        (ctx.actionNode.seatId + 1) +
        "号【风琴手】，投票信息已对好人隐藏。",
      abilityLog: log,
    },
  };
};

export const organ_grinderAbility = createRoleAbility({
  roleId: "organ_grinder",
  abilityId: "organ_vote_hide",
  abilityName: "风琴手",
  triggerTiming: [
    AbilityTriggerTiming.PASSIVE,
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 36,
  otherNightPriority: 27,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
