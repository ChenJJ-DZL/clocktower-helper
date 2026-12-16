/**
 * 杂技演员（Acrobat）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，选择一名玩家：如果当晚他醉酒或中毒，你死亡。"
 *
 * 每夜选择一名玩家检测。如果该玩家醉酒或中毒，杂技演员死亡。
 * allowSelf: true — 可以检测自己
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive, isSeatDead } from "../../utils/seatAlive";
import { isSeatDisabled } from "../../utils/seatDisabled";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const base = await commonPreCheckAlive(ctx);
  if (base.aborted) return base;

  if (ctx.snapshot.isFirstNight || Number(ctx.snapshot.nightCount ?? 1) === 1) {
    return { ...base, aborted: true, abortReason: "首夜杂技演员不行动" };
  }

  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0];
  if (targetId === undefined || targetId === null) {
    return { ...base, aborted: true, abortReason: "杂技演员未选择目标" };
  }
  const target = (ctx.snapshot.seats ?? []).find((s: any) => s.id === targetId);
  if (!target || isSeatDead(target)) {
    return {
      ...base,
      aborted: true,
      abortReason: "杂技演员只能选择存活玩家",
    };
  }
  return base;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  const target = (ctx.snapshot.seats ?? []).find((s: any) => s.id === targetId);
  const effective = ctx.meta.abilityEffective !== false;
  const targetDrunkOrPoisoned = target
    ? isSeatDisabled(target, ctx.snapshot.seats as any)
    : false;
  const acrobatDies = Boolean(effective && targetDrunkOrPoisoned);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetId,
        isDrunkOrPoisoned: targetDrunkOrPoisoned,
        acrobatDies,
        killed: acrobatDies,
        applied: effective,
        blockedByDrunkOrPoison: !effective,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const selfSeatId = ctx.actionNode.seatId;
  const nightCount = Number(ctx.snapshot.nightCount ?? 1);
  let updatedSeats = (ctx.snapshot.seats ?? []) as any[];

  if (r?.acrobatDies) {
    updatedSeats = updatedSeats.map((s) =>
      s.id === selfSeatId && isSeatAlive(s)
        ? {
            ...s,
            markedForDeath: true,
            diedAtNight: nightCount,
            killedBy: "acrobat",
            deathSource: "acrobat_detect",
            deathSourceSeatId: selfSeatId,
          }
        : s
    );
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        acrobat: r,
      },
    },
    meta: { ...ctx.meta, acrobatResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = ctx.meta.isCorrupted ? "【受干扰】" : "";
  const status = r?.blockedByDrunkOrPoison
    ? "自身醉酒/中毒，能力无效"
    : r?.isDrunkOrPoisoned
      ? "中毒/醉酒 → 杂技演员死亡"
      : "正常";
  const log = `[Acrobat]${tag} ${r?.targetId != null ? `${r.targetId + 1}号: ${status}` : "无目标"}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【杂技演员】，选择一名玩家检测：若其今晚醉酒或中毒，你死亡。`,
      abilityLog: log,
    },
  };
};

export const acrobatAbility = createRoleAbility({
  roleId: "acrobat",
  effectSemantics: "kill",
  abilityId: "acrobat_detect",
  abilityName: "醉酒探测",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 22,
  firstNightOnly: false,
  otherNightOnly: true,
  wakePromptId: "role.acrobat.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
