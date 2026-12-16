/**
 * 教授（Professor）新引擎技能实现
 */

import {
  canUseLimitedAbility,
  consumeLimitedAbility,
} from "../../utils/LimitedAbilityManager";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive } from "../../utils/seatAlive";

// 前置校验：检查是否已使用能力
const preCheckLimitedAbility = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { actionNode } = context;
  const seatId = actionNode.seatId;

  if (!canUseLimitedAbility(seatId, "professor_resurrect")) {
    return {
      ...context,
      aborted: true,
      abortReason: "教授已经使用过复活能力了",
    };
  }

  return context;
};

// 前置校验：检查目标是否已死亡
const preCheckTargetDead = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, targetIds } = context;
  const targetId = targetIds?.[0];

  // 🔧 修复：!targetId 在 targetId===0（1号玩家）时误判为未选择 → 复活能力静默失败
  // 🔧 preview 阶段尚未选目标时，只要场上有已死亡玩家则放行以打开确认选人窗
  if (targetId == null) {
    if (context.preview === true) {
      const hasDead = snapshot.seats.some((s) => !isSeatAlive(s));
      if (hasDead) return context;
      return {
        ...context,
        aborted: true,
        abortReason: "当前没有已死亡的玩家",
      };
    }
    return {
      ...context,
      aborted: true,
      abortReason: "请选择一名死亡的玩家",
    };
  }

  const targetSeat = snapshot.seats.find((s) => s.id === targetId);
  if (!targetSeat || isSeatAlive(targetSeat)) {
    return {
      ...context,
      aborted: true,
      abortReason: "只能选择已死亡的玩家",
    };
  }

  return context;
};

// 状态更新：复活目标玩家（如果是镇民且能力有效）
const updateResurrectionStatus = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, targetIds, meta, actionNode } = context;
  const isAbilityEffective = meta.abilityEffective ?? true;
  const targetId = targetIds?.[0];

  // 🔧 修复：!targetId 在 targetId===0（1号玩家）时误判为未选择 → 复活能力静默空转
  if (targetId == null) {
    return context;
  }

  const targetSeat = snapshot.seats.find((s) => s.id === targetId);
  if (!targetSeat) {
    return context;
  }

  // 获取目标角色类型
  const actualRole =
    targetSeat.role?.id === "drunk" ? targetSeat.charadeRole : targetSeat.role;

  /**
   * 官方【角色能力】：「…选择一名死亡的玩家：**如果他是镇民**，你会将他起死回生。」
   * 【角色简介】：「如果教授选择了外来者、爪牙或恶魔，则无事发生，并且教授失去自己的能力。」
   * 官方范例：「…该玩家实际上是疯子（外来者）。无人被复活。」
   * ⇒ **只能复活镇民**，不是「镇民或外来者」（2026-10-22 曾误改，被
   *   `bmr_townsfolk_examples.test.ts` 的官方范例逐条验证抓回）。
   */
  const isTownsfolk = actualRole?.type === "townsfolk";
  const shouldResurrect = isAbilityEffective && isTownsfolk;

  // 创建新的快照
  let newSnapshot = { ...snapshot };

  if (shouldResurrect) {
    // 复活目标玩家
    newSnapshot = {
      ...snapshot,
      seats: snapshot.seats.map((seat) => {
        if (seat.id === targetId) {
          return {
            ...seat,
            isDead: false,
            markedForDeath: false,
            diedAtNight: undefined,
            killedBy: undefined,
            deathSource: undefined,
            deathSourceSeatId: undefined,
            isEvilConverted: false,
            /**
             * 🌅 黎明播报「宣布哪些玩家复活了」的唯一判据（官方沙巴洛斯/哈迪寂亚同款）。
             * 只打本夜戳；`statusEffects.resurrected` 是永久记录，
             * 收集时必须用 `utils/dawnAnnouncement::collectRevivedThisNight`。
             */
            revivedAtNight: snapshot.nightCount,
            statusEffects: [
              ...(seat.statusEffects ?? []),
              {
                type: "resurrected",
                source: "professor",
                sourceSeatId: actionNode.seatId,
              },
            ],
          };
        }
        return seat;
      }),
    };
  }

  // 无论成功与否，都标记能力已使用
  consumeLimitedAbility(actionNode.seatId, "professor_resurrect");

  return {
    ...context,
    snapshot: newSnapshot,
    meta: {
      ...context.meta,
      resurrectionSuccess: shouldResurrect,
      targetIsTownsfolk: isTownsfolk,
    },
  };
};

export const professorAbility = createRoleAbility({
  roleId: "professor",
  effectSemantics: "revive",
  abilityId: "professor_night_ability",
  abilityName: "起死回生",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 87,
  firstNightOnly: false,
  wakePromptId: "role.professor.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: false,
    allowDead: true,
  },
  preCheck: [commonPreCheckAlive, preCheckLimitedAbility, preCheckTargetDead],
  calculate: [],
  stateUpdate: [updateResurrectionStatus],
  postProcess: [
    async (context) => {
      const { meta, targetIds, actionNode } = context;
      const targetId = targetIds?.[0];
      const resurrectionSuccess = meta.resurrectionSuccess;
      const targetIsTownsfolk = meta.targetIsTownsfolk;

      // 🔧 补结算产物（此前只 console.log → I9 违规：技能执行成功但无结算产物）
      let abilityLog = "";
      if (resurrectionSuccess && targetId) {
        abilityLog = `${actionNode.seatId + 1}号(教授) 成功复活了 ${targetId + 1}号玩家`;
        console.log(`🎓 ${abilityLog}`);
      } else if (targetId) {
        const reason = !targetIsTownsfolk ? "目标不是镇民" : "教授醉酒或中毒";
        abilityLog = `${actionNode.seatId + 1}号(教授) 尝试复活 ${targetId + 1}号玩家，但失败了（${reason}）`;
        console.log(`🎓 ${abilityLog}`);
      }

      return {
        ...context,
        meta: {
          ...context.meta,
          abilityLog,
          displayInfo: {
            type: "professor_resurrect",
            targetId: targetId ?? null,
            success: !!resurrectionSuccess,
            log: abilityLog,
          },
          abilityResult: {
            revived: !!resurrectionSuccess,
            targetId: targetId ?? null,
          },
        },
      };
    },
  ],
});
