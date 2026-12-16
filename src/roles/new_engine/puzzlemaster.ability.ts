/**
 * 谜题大师（Puzzlemaster）新引擎技能实现
 *
 * 【角色能力】"一名玩家醉酒（即使你已死亡）。每局限一次，白天猜是谁。猜对则解除醉酒。"
 *
 * 谜题大师使一名玩家进入醉酒状态。白天可猜测是谁被醉酒，猜对则解除。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatDemon } from "../../utils/seatAlignment";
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
  const guessSeat =
    ctx.storytellerInput?.guessSeatId ??
    ctx.targetIds?.[0] ??
    ctx.actionNode.targetIds?.[0] ??
    null;
  const seats = ctx.snapshot.seats ?? [];
  const effective = ctx.meta.abilityEffective !== false;
  const drunkTarget =
    ctx.storytellerInput?.puzzlemasterDrunkSeatId ??
    ctx.snapshot.puzzlemasterDrunkSeatId ??
    seats.find((s: any) =>
      (s.statusEffects ?? []).some(
        (e: any) => e?.source === "puzzlemaster" && e?.type === "drunk"
      )
    )?.id ??
    null;
  const correct = Boolean(
    effective && guessSeat !== null && drunkTarget !== null && guessSeat === drunkTarget
  );
  const realDemonSeat = seats.find((s: any) => isSeatDemon(s)) ?? null;
  const fakeDemonSeat =
    seats.find((s: any) => !isSeatDemon(s) && s.id !== ctx.actionNode.seatId) ??
    null;
  const revealedDemonSeatId = correct
    ? (realDemonSeat?.id ?? null)
    : (ctx.storytellerInput?.wrongDemonSeatId ?? fakeDemonSeat?.id ?? null);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        guessSeat,
        drunkTarget,
        correct,
        revealedDemonSeatId,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return {
    ...ctx,
    meta: { ...ctx.meta, puzzlemasterResult: ctx.meta.abilityResult },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  console.log("[Puzzlemaster] 谜题大师触发");
  return ctx;
};

export const puzzlemasterAbility = createRoleAbility({
  roleId: "puzzlemaster",
  abilityId: "puzzlemaster_guess",
  abilityName: "解谜猜测",
  triggerTiming: [AbilityTriggerTiming.DAY],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "role.puzzlemaster.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
