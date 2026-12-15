/**
 * 精神病患者（Psychopath）新引擎技能实现
 *
 * 【角色能力】"每个白天，在提名开始前，你可以公开选择一名玩家：他死亡。"
 *
 * DAY 触发，选择一个目标使其死亡。
 * targetConfig: min:1, max:1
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
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetId,
        killed: targetId != null && effective,
        blockedByDrunkOrPoison: !effective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, meta, actionNode } = ctx;
  const r = meta.abilityResult as any;

  if (!r?.killed) return ctx;

  const newSnapshot = {
    ...snapshot,
    seats: snapshot.seats.map((seat: any) => {
      if (seat.id === r.targetId) {
        return {
          ...seat,
          isDead: true,
          deathSource: "psychopath_kill",
          deathSourceSeatId: actionNode.seatId,
        };
      }
      return seat;
    }),
  };

  return {
    ...ctx,
    snapshot: newSnapshot,
    meta: {
      ...ctx.meta,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        psychopath: r,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { meta, actionNode } = ctx;
  const r = meta.abilityResult as any;

  const log = r?.blockedByDrunkOrPoison
    ? "[Psychopath] 处于中毒/醉酒状态，公开处刑未生效"
    : r?.killed
      ? `[Psychopath] 精神病患者（${actionNode.seatId + 1}号）公开杀死了${r.targetId + 1}号`
      : "[Psychopath] 未行动";

  console.log(log);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${actionNode.seatId + 1}号【精神病患者】，公开选择一名玩家杀死。`,
      abilityLog: log,
    },
  };
};

export const psychopathAbility = createRoleAbility({
  roleId: "psychopath",
  abilityId: "psychopath_day_kill",
  abilityName: "公开处刑",
  triggerTiming: [AbilityTriggerTiming.DAY],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "role.psychopath.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
