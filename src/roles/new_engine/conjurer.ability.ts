/**
 * 戏法师 / Alsaahir（Conjurer）新引擎技能实现
 *
 * 【角色能力】每个白天，你可以公开进行一次谁是爪牙，谁是恶魔的猜测。
 *   如果你猜对，善良阵营获胜。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  isSeatDemon,
  isSeatEvil,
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

  // 实际在场的非旅行者邪恶玩家
  const nonTravelers = (ctx.snapshot.seats ?? []).filter(
    (s: any) => !isSeatTraveler(s)
  );
  const actualDemons = new Set(
    nonTravelers.filter((s: any) => isSeatDemon(s)).map((s: any) => s.id)
  );
  const actualEvils = new Set(
    nonTravelers.filter((s: any) => isSeatEvil(s)).map((s: any) => s.id)
  );

  let isCorrect = false;
  if (isAbilityActive && hasStructuredGuess && actualEvils.size > 0) {
    if (guessedDemonIds.length > 0 || guessedMinionIds.length > 0) {
      const guessedEvils = new Set([...guessedDemonIds, ...guessedMinionIds]);
      const demonOk =
        actualDemons.size === guessedDemonIds.length &&
        guessedDemonIds.every((id) => actualDemons.has(id));
      const evilOk =
        actualEvils.size === guessedEvils.size &&
        [...guessedEvils].every((id) => actualEvils.has(id));
      isCorrect = demonOk && evilOk;
    } else {
      const guessedSet = new Set(rawEvilIds);
      isCorrect =
        actualEvils.size === guessedSet.size &&
        [...guessedSet].every((id) => actualEvils.has(id));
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
