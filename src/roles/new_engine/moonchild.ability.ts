/**
 * 月之子（Moonchild）新引擎技能实现
 */

import { isDrunkOrPoisoned, isGoodSeat } from "../../utils/bmrMechanics";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive } from "../../utils/seatAlive";

// 前置校验：月之子能力在死亡时触发
const preCheckOnDeath = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  // 月之子的能力是在死亡时触发的
  return { ...context, meta: { ...context.meta, isDeathTrigger: true } };
};

// 计算结果：选择目标并判断是否杀死
const calculateResult = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, meta, targetIds } = context;

  // 获取月之子座位（已死亡）
  const moonchildSeatId = context.actionNode.seatId;
  const moonchildSeat = snapshot.seats.find((s) => s.id === moonchildSeatId);

  /**
   * 🔴 官方范例（月之子 #1）：「和平主义者在场。月之子被处决但依然存活。
   *   月之子无法选择玩家，因为月之子没有死亡。」
   *   ⇒ 能力触发的前提是**月之子本人已死亡**。
   *   历史缺陷：原实现直接产出 `shouldKill`，存活时也会弹出选人并击杀，
   *   等于把「被救下的月之子」当成死人用。
   */
  if (
    !moonchildSeat ||
    isSeatAlive((moonchildSeat as { isDead?: boolean }))
  ) {
    return {
      ...context,
      aborted: true,
      abortReason: "月之子尚未死亡，能力不触发",
    };
  }

  // 获取目标座位
  const targetId = targetIds[0];
  const targetSeat = snapshot.seats.find((s) => s.id === targetId);

  if (!targetSeat) {
    return { ...context, aborted: true, abortReason: "未找到目标座位" };
  }

  // 判断选择时月之子是否醉酒/中毒
  const isAbilityEffective =
    meta.abilityEffective ?? !isDrunkOrPoisoned(moonchildSeat);

  // 判断目标是否为善良阵营
  const targetIsGood = isGoodSeat(targetSeat);

  const shouldKill = targetIsGood && isAbilityEffective;

  const result = {
    moonchildSeatId,
    targetId,
    targetIsGood,
    isAbilityEffective,
    shouldKill,
  };

  return { ...context, meta: { ...context.meta, abilityResult: result } };
};

// 状态更新：如果目标是善良的，则标记为死亡
const stateUpdate = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { meta, snapshot } = context;
  const result = meta.abilityResult;

  if (!result?.shouldKill || result.targetId == null) {
    return context;
  }

  const updatedSeats = (snapshot.seats ?? []).map((s: any) =>
    s.id === result.targetId
      ? {
          ...s,
          isDead: true,
          markedForDeath: true,
          diedAtNight: snapshot.nightCount,
          killedBy: "moonchild",
          deathSource: "moonchild_curse",
          statusDetails: [...(s.statusDetails ?? []), "月之子诅咒"],
        }
      : s
  );

  return {
    ...context,
    snapshot: {
      ...snapshot,
      seats: updatedSeats,
    },
    meta: {
      ...context.meta,
      stateUpdates: {
        type: "MARK_FOR_DEATH",
        targetId: result.targetId,
        reason: "月之子诅咒",
      },
    },
  };
};

export const moonchildAbility = createRoleAbility({
  roleId: "moonchild",
  abilityId: "moonchild_death_ability",
  abilityName: "死亡诅咒",
  triggerTiming: [AbilityTriggerTiming.ON_DEATH],
  firstNightPriority: null,
  otherNightPriority: 75,
  firstNightOnly: false,
  wakePromptId: "role.moonchild.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheckOnDeath],
  calculate: [calculateResult],
  stateUpdate: [stateUpdate],
  postProcess: [
    async (context) => {
      const { meta } = context;
      const result = meta.abilityResult;
      /**
       * 🔴 2026-10-22（X07-07 矩阵查出）：本分支原先**只 console.log**，
       *   不产 `displayInfo` ⇒ 说书人/玩家界面都没有结果页，
       *   玩家看不到「你选了谁 / 是否触发诅咒」，也没法留证。
       *   官方运作方式：「唤醒月之子，让他选择一名玩家。」
       */
      const targetNo = (result?.targetId ?? -1) + 1;
      const log = result?.shouldKill
        ? `月之子选择了${targetNo}号，该玩家是善良阵营，将在当晚死亡`
        : `月之子选择了${targetNo}号，该玩家是邪恶阵营，无事发生`;
      console.log(log);
      return {
        ...context,
        meta: {
          ...context.meta,
          abilityLog: log,
          prompt: `唤醒${(context.actionNode.seatId ?? 0) + 1}号【月之子】，选择一名玩家。告知：${log}`,
          displayInfo: {
            type: "moonchild_info",
            targetId: result?.targetId ?? null,
            shouldKill: Boolean(result?.shouldKill),
            isCorrupted: meta.abilityEffective === false,
            log,
          },
        },
      };
    },
  ],
});
