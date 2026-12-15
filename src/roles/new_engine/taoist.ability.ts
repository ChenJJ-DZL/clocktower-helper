/** 道士（Taoist）新引擎技能实现\n * 【角色能力】"驱邪，保护一名玩家免受邪恶影响。" */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";

const pc = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};
const calc = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const t = ctx.targetIds?.[0] ?? null;
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: { protectedId: t, protecting: t !== null },
    },
  };
};
const su = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  return {
    ...ctx,
    meta: { ...ctx.meta, taoistResult: ctx.meta.abilityResult },
  };
};
const pp = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  console.log(
    r?.protecting ? `[Taoist] 保护${r.protectedId + 1}号` : "[Taoist] 未驱邪"
  );
  return ctx;
};
export const taoistAbility = createRoleAbility({
  roleId: "taoist",
  abilityId: "taoist_protect",
  abilityName: "道士",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [pc],
  calculate: [calc],
  stateUpdate: [su],
  postProcess: [pp],
});
