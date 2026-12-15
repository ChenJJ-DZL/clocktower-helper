/**
 * 侍女（Chambermaid）新引擎技能实现
 */

import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  createDeterministicRandom,
  type DeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive } from "../../utils/seatAlive";

// ─── 辅助函数 ─────────────────────────────────────────────────────────

/**
 * 醉酒/中毒/涡流时生成虚假的「被唤醒人数」。
 * 规则：结果必须 100% 错误，因此从 [0,1,2] 中排除真实值后随机。
 *
 * @param rng 确定性随机源（默认 Math.random，管线内传入按夜次播种的序列）
 */
export function pickFakeWokenCount(
  realWokenCount: number,
  rng: DeterministicRandom = Math.random
): number {
  const fakeCandidates = [0, 1, 2].filter((v) => v !== realWokenCount);
  return (
    fakeCandidates[Math.floor(rng() * fakeCandidates.length)] ??
    (realWokenCount === 0 ? 1 : 0)
  );
}

// 计算结果：选择两名玩家并计算被唤醒数量
const calculateResult = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, actionNode, meta, targetIds } = context;
  const isAbilityActive = meta.abilityEffective ?? true;

  // 获取侍女座位
  const chambermaidSeat = snapshot.seats.find(
    (s) => s.id === actionNode.seatId
  );
  if (!chambermaidSeat) {
    return { ...context, aborted: true, abortReason: "未找到侍女座位" };
  }

  // 验证目标数量
  if (!targetIds || targetIds.length !== 2) {
    return { ...context, aborted: true, abortReason: "需要选择2名玩家" };
  }

  // 🎲 确定性随机：同一夜、同一角色的重复计算（提示预演 / 实际执行）必须得到
  // 完全相同的数字，否则说书人照提示念的结果会与结果弹窗对不上。
  const rng = createDeterministicRandom(
    nightInfoSeed(
      "chambermaid",
      actionNode.seatId,
      snapshot.nightCount ?? 1
    )
  );

  // 计算被唤醒数量
  /**
   * 🔴 2026-09-22 修复（P1）：「真实值」的计算**必须放在门控之外**。
   *
   * 原实现把它整个包在 `if (isAbilityActive) { … } else { wokenCount = 1; }` 里
   * ⇒ 醉酒/中毒时走 `else` 分支，把展示值**硬编码成 1**。
   * 后果：只要真实值恰为 1（两名目标里恰有一人当晚被唤醒 —— 很常见），
   * 中毒者拿到的就是**与真值完全相同**的信息 ⇒ 违反官方
   * 「中毒的玩家会失去能力……他的能力**不会真实地影响游戏**」，
   * 也违反本文件 `pickFakeWokenCount` 自述的「结果必须 100% 错误」契约。
   * （附带：原内层 `!isAbilityActive || hasVortox` 中的 `!isAbilityActive` 是
   *   **死条件** —— 外层已保证 `isAbilityActive === true`。）
   *
   * ✅ 修法：先把真值算出来，再**统一**用 `pickFakeWokenCount(真值, rng)` 生成假值
   *   （该函数保证从 0~2 中**排除**真值）。
   */
  let wokenCount = 0;
  {
    // 从 snapshot 查询两名目标玩家是否有本晚因自身能力唤醒的记录
    const wokenPlayers = new Set<number>();

    // 1. 支持显式记录的本夜唤醒玩家列表
    const explicitWoken = (snapshot as any).wokenPlayerIds ?? (snapshot as any).wokenPlayers;
    if (Array.isArray(explicitWoken)) {
      for (const id of explicitWoken) {
        if (typeof id === "number") wokenPlayers.add(id);
      }
    }

    // 2. 从 _abilityResults 中收集主动行动的玩家（仅限执行者自身，不含被选择的目标）
    const abilityResults = (snapshot as any)._abilityResults ?? {};
    for (const [key, r] of Object.entries(abilityResults) as [string, any][]) {
      // 恶魔若被驱魔人驱逐阻止唤醒，则不算唤醒
      if (key === "exorcist" && r?.isTargetDemon) continue;
      if (r && typeof r.seatId === "number") {
        wokenPlayers.add(r.seatId);
      }
      if (r && typeof r.actorSeatId === "number") {
        wokenPlayers.add(r.actorSeatId);
      }
    }

    const realWokenCount = targetIds.filter((tid: number) =>
      wokenPlayers.has(tid)
    ).length;

    const hasVortox =
      Boolean(
        context.snapshot.globalEffects?.vortoxWorld ??
          (context.snapshot as any).vortoxWorld ??
          (context.snapshot as any).isVortoxWorld
      ) ||
      context.snapshot.seats.some(
        (s: any) => s.role?.id === "vortox" && isSeatAlive(s)
      );

    if (!isAbilityActive || hasVortox) {
      // 醉酒/中毒/涡流时：100% 返回错误结果（从 0~2 中排除 realWokenCount）
      wokenCount = pickFakeWokenCount(realWokenCount, rng);
    } else {
      wokenCount = realWokenCount;
    }
  }

  const result = {
    targetIds,
    wokenCount,
    isDrunk: !isAbilityActive,
  };

  return { ...context, meta: { ...context.meta, abilityResult: result } };
};

// 状态更新：将结果存入snapshot
const stateUpdate = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { meta } = context;
  const result = meta.abilityResult;

  return {
    ...context,
    snapshot: {
      ...context.snapshot,
      _abilityResults: {
        ...((context.snapshot as any)._abilityResults ?? {}),
        chambermaid: result,
      },
    },
    meta: {
      ...context.meta,
      chambermaidResult: result,
    },
  };
};

export const chambermaidAbility = createRoleAbility({
  roleId: "chambermaid",
  abilityId: "chambermaid_night_ability",
  abilityName: "夜间查验",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: 82,
  otherNightPriority: 114,
  firstNightOnly: false,
  wakePromptId: "role.chambermaid.wake",
  targetConfig: {
    min: 2,
    max: 2,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [commonPreCheckAlive],
  calculate: [calculateResult],
  stateUpdate: [stateUpdate],
  postProcess: [
    async (context) => {
      const { meta, actionNode } = context;
      const result = meta.abilityResult as any;
      const targetText = result?.targetIds
        ? result.targetIds.map((t: number) => `${t + 1}号`).join("、")
        : "无目标";
      const wokenText = result?.wokenCount ?? 0;
      const corruptedText = result?.isDrunk
        ? "（醉酒/中毒中，结果可能不准确）"
        : "";
      const log = `[Chambermaid] 查验 ${targetText}: ${wokenText} 人被唤醒${corruptedText}`;
      console.log(log);
      return {
        ...context,
        meta: {
          ...context.meta,
          // X03 矩阵（2026-10-22）：本角色原先只用内层 `isDrunk` 表达「可能不准确」，
          // 字段名与其他信息角色不统一（其余 12 个用 isCorrupted），
          // 且 displayInfo 里完全没有标记 ⇒ 消费方无法判定这条信息可信度。
          isCorrupted: Boolean(result?.isDrunk),
          prompt: `唤醒${actionNode.seatId + 1}号【侍女】，选择2名玩家（不含自己）。告知结果：${targetText} 中有 ${wokenText} 人曾因能力被唤醒。`,
          abilityLog: log,
          displayInfo: {
            type: "chambermaid_info",
            targetIds: result?.targetIds ?? [],
            wokenCount: wokenText,
            isCorrupted: Boolean(result?.isDrunk),
            log,
          },
        },
      };
    },
  ],
});
