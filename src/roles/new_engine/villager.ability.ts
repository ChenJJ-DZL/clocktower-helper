/**
 * 村夫（Villager）新引擎技能实现
 */

import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import { isSeatAlive } from "../../utils/seatAlive";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";

// 前置校验：检查是否存活、是否醉酒
const preCheckAliveAndStatus = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const aliveCtx = await commonPreCheckAlive(context);
  if (aliveCtx.aborted) return aliveCtx;
  const { snapshot, actionNode } = aliveCtx;
  const seat = snapshot.seats.find((s) => s.id === actionNode.seatId);

  const isDrunk = aliveCtx.meta.isDrunk === true;
  const isPoisoned = aliveCtx.meta.isPoisoned === true;

  // 村夫的特殊醉酒机制：如果有多个村夫，其中一个会醉酒
  const villagerCount = snapshot.seats.filter(
    (s: any) => (s.role?.id ?? s.roleId) === "villager" && isSeatAlive(s)
  ).length;

  // 检查这个村夫是否是醉酒的那个
  const isVillagerDrunk =
    (villagerCount > 1 &&
      seat.statusDetails?.some(
        (d: any) => d?.type === "villager_drunk" || d === "villager_drunk"
      )) ||
    false;

  const effective = !(isDrunk || isPoisoned || isVillagerDrunk);
  return {
    ...aliveCtx,
    meta: {
      ...aliveCtx.meta,
      isDrunk: isDrunk || isVillagerDrunk,
      isPoisoned,
      isAbilityActive: effective,
      abilityEffective: effective,
      villagerCount,
    },
  };
};

// 计算结果：得知目标玩家阵营
const calculateResult = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, meta, actionNode } = context;
  const isAbilityActive =
    meta.abilityEffective !== false && meta.isAbilityActive !== false;

  // 获取目标玩家（由说书人选择或随机选择
  const targetSeatId =
    context.storytellerInput?.targetSeatId ??
    snapshot.seats.find((s) => isSeatAlive(s) && s.id !== actionNode.seatId)
      ?.id;

  const targetSeat = snapshot.seats.find((s) => s.id === targetSeatId);

  if (!targetSeat) {
    return { ...context, aborted: true, abortReason: "未找到目标玩家" };
  }

  let isEvil: boolean;

  if (!isAbilityActive) {
    // 🔧 醉酒/中毒时，返回 100% 错误信息（与真实阵营相反）
    const realIsEvil = isSeatEvil(targetSeat);
    isEvil = context.storytellerInput?.fakeAlignment ?? !realIsEvil;
  } else {
    // 正常情况：返回真实阵营
    isEvil = isSeatEvil(targetSeat);
  }

  const result = {
    targetSeatId,
    isEvil,
    isDrunk: !isAbilityActive,
  };

  return { ...context, meta: { ...context.meta, abilityResult: result } };
};

export const villagerAbility = createRoleAbility({
  roleId: "villager",
  abilityId: "villager_night_ability",
  abilityName: "阵营感知",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "role.villager.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheckAliveAndStatus],
  calculate: [calculateResult],
  stateUpdate: [],
  postProcess: [
    async (context) => {
      const { meta, actionNode } = context;
      const result = meta.abilityResult;
      const alignmentText = result.isEvil ? "邪恶" : "善良";
      const drunkText = result.isDrunk ? "（醉酒）" : "";
      const abilityLog = `村夫${drunkText}得知${result.targetSeatId + 1}号玩家是${alignmentText}阵营`;
      console.log(abilityLog);
      return {
        ...context,
        meta: {
          ...context.meta,
          isCorrupted: result.isDrunk,
          abilityLog,
          prompt: `唤醒${actionNode.seatId + 1}号【村夫】，告诉他 ${result.targetSeatId + 1}号玩家是${alignmentText}阵营。`,
          displayInfo: {
            type: "villager_info",
            targetSeatId: result.targetSeatId,
            isEvil: result.isEvil,
            isCorrupted: result.isDrunk,
            log: `${result.targetSeatId + 1}号玩家是${alignmentText}阵营`,
            playerFacingLog: `${result.targetSeatId + 1}号玩家是${alignmentText}阵营`,
          },
        },
      };
    },
  ],
});
