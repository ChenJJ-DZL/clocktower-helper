/**
 * 女裁缝（Seamstress）新引擎技能实现
 *
 * 每局游戏限一次，在夜晚时，你可以选择除你以外的两名玩家：你会得知他们是否为同一阵营。
 */

import type { Seat } from "../../../app/data";
import {
  canUseLimitedAbility,
  consumeLimitedAbility,
} from "../../utils/LimitedAbilityManager";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

// 前置校验：检查是否已使用能力
const preCheckLimitedAbility = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { actionNode } = context;
  const seatId = actionNode?.seatId;

  /**
   * 🔴 2026-10-22：队列生成/预览阶段**没有 actionNode**。
   *   旧写法 `actionNode.seatId` 会在这里抛 TypeError，
   *   导致女裁缝在「这夜要不要唤醒」的判定中被剔掉 —— 表现为首夜永远不进队列。
   *   ⇒ 没有 actionNode 时直接放行（是否真用得上由执行阶段再判）。
   */
  if (typeof seatId !== "number") return context;

  if (!canUseLimitedAbility(seatId, "seamstress_check")) {
    return {
      ...context,
      aborted: true,
      abortReason: "女裁缝已经使用过能力了",
    };
  }

  return context;
};

/**
 * 前置校验：目标数量（**只在「已经选了目标」时才校验**）
 *
 * 🔴 2026-10-23 修复 P0：女裁缝的能力此前**完全无法使用**。
 *
 * 病灶：旧写法定死 `targetIds.length !== 2` 就 abort。但流水线在
 *   **唤醒/预览阶段**（`preview = true`，此时玩家还没选目标，`targetIds` 为空）也会跑
 *   preCheck；一 abort 就置 `meta._preCheckAborted = true`，
 *   而 `useNightActionHandler:510` 对 `_preCheckAborted` 的处理是
 *   「记日志 → 关弹窗 → 直接推进下一位」—— **连选目标的弹窗都不会打开**。
 *   ⇒ 说书人永远没有机会为她选那两名玩家。
 *
 * 为什么只有她一个角色踩到：其余 2 目标角色（管家/旅店老板/占卜师/麻脸巫婆…）
 *   的 preCheck 只有 `commonPreCheckAlive`，数量完全交给 `targetConfig.min/max`
 *   由 UI 强制（弹窗在 `selectedTargets.length < min` 时确认键 disabled）。
 *   女裁缝是唯一在 preCheck 里自己数目标的。
 *
 * 修法：**「空手」放行，「选错」才拦**。
 *   · 没目标（唤醒/预览）⇒ 放行，让 targetConfig(min=2) 把弹窗打开；
 *   · 有目标但不是 2 个 ⇒ 仍中止（防止程序化调用传错数量）；
 *   · 选中自己 ⇒ 仍中止（`allowSelf: false` 之外的第二道防线）。
 */
const preCheckTargets = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { targetIds, actionNode } = context;

  const provided = Array.isArray(targetIds)
    ? targetIds.filter((x) => typeof x === "number")
    : [];
  if (provided.length === 0) {
    /**
     * 分两种「空手」，语义完全不同，必须分开：
     *   · `preview === true` = **唤醒/预览阶段**（`useGameController:1744` 恒以 preview 进入）。
     *     此时玩家还没看到弹窗、更没选人 ⇒ 放行，让 `targetConfig.min = 2`
     *     把「请选择目标玩家（最少 2 人）」弹窗打开。
     *   · 非 preview = **真实结算却没带目标** ⇒ 就是官方说的「她可以摇头不使用能力」，
     *     中止并给出原因（不能静默空转 —— L2 矩阵契约要求「有明确去向」）。
     */
    if (context.preview === true) return context;
    return {
      ...context,
      aborted: true,
      abortReason: "女裁缝选择不使用能力（未选择目标）",
    };
  }

  if (provided.length !== 2) {
    return {
      ...context,
      aborted: true,
      abortReason: "需要选择两名玩家",
    };
  }

  // 确保没有选择自己
  if (targetIds.includes(actionNode?.seatId as number)) {
    return {
      ...context,
      aborted: true,
      abortReason: "女裁缝不能选择自己",
    };
  }

  return context;
};

// 计算结果：判断两名玩家是否为同一阵营
const calculateResult = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, meta, targetIds } = context;
  const isAbilityActive =
    meta.abilityEffective !== undefined
      ? meta.abilityEffective
      : (meta.isAbilityActive ?? true);

  if (!targetIds || targetIds.length !== 2) {
    return context;
  }

  const [targetId1, targetId2] = targetIds;
  const target1 = snapshot.seats.find((s: Seat) => s.id === targetId1);
  const target2 = snapshot.seats.find((s: Seat) => s.id === targetId2);

  if (!target1 || !target2) {
    return context;
  }

  // 判断玩家1是否为邪恶（陌客默认邪恶造成干扰，间谍默认善良造成干扰）
  /**
   * 判断目标是否为「邪恶」。
   *
   * ⚠️ 这里与真实阵营（isSeatEvil）刻意不同：陌客/间谍会**登记**为对方阵营，
   * 属「对外呈现」层面，需优先处理（见 seatAlignment.ts 文档「登记 vs 真实阵营」）。
   * 除去登记分支后，其余一律走统一权威 isSeatEvil。
   */
  const isEvilForSeamstress = (seat: typeof target1): boolean => {
    if (seat.role?.id === "recluse") {
      return (seat as any).registerAsEvil !== false;
    }
    if (seat.role?.id === "spy") {
      return (seat as any).registerAsEvil === true;
    }
    return isSeatEvil(seat);
  };

  const isTarget1Evil = isEvilForSeamstress(target1);

  // 判断玩家2是否为邪恶（陌客默认邪恶造成干扰，间谍默认善良造成干扰）
  const isTarget2Evil = isEvilForSeamstress(target2);

  // 实际结果：是否同一阵营（考虑陌客/间谍伪装注册）
  const actualSameAlignment = isTarget1Evil === isTarget2Evil;

  // 最终显示的信息
  let finalSameAlignment = actualSameAlignment;

  if (!isAbilityActive) {
    // 🔧 醉酒/中毒时，返回 100% 错误信息（与真实相反）
    finalSameAlignment = !actualSameAlignment;
  }

  const isCorrupted = !isAbilityActive;
  const result = {
    targetId1,
    targetId2,
    isTarget1Evil,
    isTarget2Evil,
    actualSameAlignment,
    finalSameAlignment,
    sameAlignment: finalSameAlignment,
    isCorrupted,
  };

  return {
    ...context,
    meta: {
      ...context.meta,
      isCorrupted,
      abilityResult: result,
    },
  };
};

// 状态更新：标记能力已使用
const markAbilityUsed = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { actionNode, meta } = context;

  if (meta.abilityResult && !context.aborted) {
    consumeLimitedAbility(actionNode.seatId, "seamstress_check");
  }

  return context;
};

export const seamstressAbility = createRoleAbility({
  roleId: "seamstress",
  abilityId: "seamstress_once_ability",
  abilityName: "阵营辨识",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 63,
  otherNightPriority: 99,
  firstNightOnly: false,
  wakePromptId: "role.seamstress.wake",
  targetConfig: {
    min: 2,
    max: 2,
    allowSelf: false,
    allowDead: true,
  },
  preCheck: [commonPreCheckAlive, preCheckLimitedAbility, preCheckTargets],
  calculate: [calculateResult],
  stateUpdate: [markAbilityUsed],
  postProcess: [
    async (context) => {
      const { meta } = context;
      const result = meta.abilityResult;
      const isCorrupted = meta.isCorrupted ?? result?.isCorrupted ?? false;
      if (result) {
        const answer = result.finalSameAlignment ? "是" : "不是";
        const tag = isCorrupted ? "【受干扰】" : "";
        const log = `女裁缝得知${tag}：${result.targetId1 + 1}号和${result.targetId2 + 1}号玩家${answer}同一阵营`;
        console.log(log);
        return {
          ...context,
          meta: {
            ...context.meta,
            isCorrupted,
            abilityLog: log,
            displayInfo: {
              type: "seamstress_info",
              targetId1: result.targetId1,
              targetId2: result.targetId2,
              sameAlignment: result.finalSameAlignment ?? false,
              isCorrupted,
              log,
            },
          },
        };
      }
      return context;
    },
  ],
});
