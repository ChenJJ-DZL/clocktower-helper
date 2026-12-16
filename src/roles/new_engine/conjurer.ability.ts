/**
 * 戏法师 / Alsaahir（Conjurer）新引擎技能实现
 *
 * 【角色能力】每个白天，你可以公开进行一次谁是爪牙，谁是恶魔的猜测。
 *   如果你猜对，善良阵营获胜。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isLilMonstaHolderSeat } from "../../utils/seatAlive";
import {
  isSeatDemon,
  isSeatMinion,
  isSeatTraveler,
} from "../../utils/seatAlignment";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const isAbilityActive = ctx.meta.abilityEffective !== false;
  const guessedDemonIds: number[] = Array.isArray(
    ctx.storytellerInput?.guessedDemonIds
  )
    ? ctx.storytellerInput.guessedDemonIds
    : [];
  const guessedMinionIds: number[] = Array.isArray(
    ctx.storytellerInput?.guessedMinionIds
  )
    ? ctx.storytellerInput.guessedMinionIds
    : [];
  const rawEvilIds: number[] = Array.isArray(
    ctx.storytellerInput?.guessedEvilIds
  )
    ? ctx.storytellerInput.guessedEvilIds
    : (ctx.targetIds ?? ctx.actionNode.targetIds ?? []);

  const hasStructuredGuess =
    guessedDemonIds.length > 0 ||
    guessedMinionIds.length > 0 ||
    rawEvilIds.length > 0;

  // 官方【戏法师 / Alsaahir】：只需且必须猜中全部非旅行者的「恶魔」与「爪牙」
  // （含善良阵营恶魔/爪牙；军团视为恶魔；不含邪恶镇民/外来者与邪恶旅行者）
  const nonTravelers = (ctx.snapshot.seats ?? []).filter(
    (s: any) => !isSeatTraveler(s)
  );
  const hasExplicitLilHolder = nonTravelers.some((s: any) =>
    isLilMonstaHolderSeat(s)
  );
  const actualDemons = new Set<number>(
    nonTravelers
      .filter((s: any) => {
        const rid = s.role?.id ?? s.roleId;
        if (isLilMonstaHolderSeat(s)) return true;
        if (hasExplicitLilHolder && rid === "lil_monsta") return false;
        return isSeatDemon(s);
      })
      .map((s: any) => s.id)
  );
  const actualMinions = new Set<number>(
    nonTravelers
      .filter((s: any) => isSeatMinion(s) && !actualDemons.has(s.id))
      .map((s: any) => s.id)
  );
  const actualTargets = new Set<number>([...actualDemons, ...actualMinions]);

  const setsEqual = (a: Set<number>, b: Set<number>) =>
    a.size === b.size && [...a].every((id) => b.has(id));

  let isCorrect = false;
  if (isAbilityActive && hasStructuredGuess && actualTargets.size > 0) {
    if (guessedDemonIds.length > 0 || guessedMinionIds.length > 0) {
      const guessedDemonSet = new Set(guessedDemonIds);
      const guessedMinionSet = new Set(guessedMinionIds);
      const noDup =
        guessedDemonSet.size === guessedDemonIds.length &&
        guessedMinionSet.size === guessedMinionIds.length;
      isCorrect =
        noDup &&
        setsEqual(guessedDemonSet, actualDemons) &&
        setsEqual(guessedMinionSet, actualMinions);
    } else {
      const guessedSet = new Set(rawEvilIds);
      isCorrect = setsEqual(guessedSet, actualTargets);
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !isAbilityActive,
      abilityResult: {
        hasGuess: hasStructuredGuess,
        guessedDemonIds,
        guessedMinionIds,
        guessedEvilIds: rawEvilIds,
        isCorrect,
        goodWinTriggered: isCorrect,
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
      ...(r?.goodWinTriggered ? { goodWins: true, winner: "good" } : {}),
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        conjurer: r,
      },
    },
    meta: { ...ctx.meta, conjurerResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const log = !r?.hasGuess
    ? "[戏法师] 等待白天公开猜测谁是恶魔与爪牙"
    : r.goodWinTriggered
      ? "[戏法师] 公开猜测全部命中！善良阵营获胜！"
      : "[戏法师] 公开猜测未全中，游戏继续";
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `${ctx.actionNode.seatId + 1}号【戏法师】：每个白天可公开猜测一次谁是爪牙、谁是恶魔。`,
      abilityLog: log,
      displayInfo: {
        type: "conjurer_guess",
        log,
        goodWinTriggered: Boolean(r?.goodWinTriggered),
        isCorrupted: ctx.meta.isCorrupted ?? false,
      },
    },
  };
};

export const conjurerAbility = createRoleAbility({
  roleId: "conjurer",
  abilityId: "conjurer_setup",
  abilityName: "猜恶魔爪牙",
  triggerTiming: [AbilityTriggerTiming.PASSIVE, AbilityTriggerTiming.DAY],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "role.conjurer.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
