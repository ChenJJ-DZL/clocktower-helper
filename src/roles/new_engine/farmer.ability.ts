/**
 * 农夫（Farmer）新引擎技能实现（实验角色）
 *
 * 【官方百科能力】"当你在夜晚死亡时，一名存活的善良玩家会变成农夫。"
 *
 * 运作方式：
 * - 只有在夜晚死亡才触发农夫传承。白天处决或白天暴毙不触发。
 * - 随机选择一名存活的善良玩家继承农夫角色（间谍若被当作善良也可被选中，但保持其实际阵营）。
 * - 被选中的善良玩家角色变为农夫，失去原有能力。
 * - 如果多名农夫连续或在同一夜晚死亡，多次传承，场上可有多个农夫（含已死亡农夫）。
 * - 醉酒或中毒时不触发传承。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";
import { getEligibleFarmerSuccessors } from "../../utils/expansionMechanics";
import { isSeatEvil } from "../../utils/seatAlignment";
import {
  createDeterministicRandom,
  type DeterministicRandom,
  nightInfoSeed,
} from "../core/deterministicRandom";
import { isSeatDead } from "../../utils/seatAlive";
import { isBaristaCleared } from "../../utils/gameRules";
import { isSeatDisabled } from "../../utils/seatDisabled";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const seat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  if (!seat) return { ...ctx, aborted: true, abortReason: "未找到座位" };

  const effects = seat.statusEffects ?? ctx.snapshot.statusEffects?.[seat.id] ?? [];
  const disabledByStatus =
    !isBaristaCleared(seat as any) &&
    isSeatDisabled({ ...(seat as any), statusEffects: effects }, ctx.snapshot.seats as any);
  const isDrunk =
    effects.some((e: any) => e.type === "drunk") ||
    seat.isDrunk === true ||
    ctx.meta.isDrunk === true;
  const isPoisoned =
    effects.some((e: any) => e.type === "poisoned" || e.type === "poison") ||
    seat.isPoisoned === true ||
    ctx.meta.isPoisoned === true ||
    (disabledByStatus && !isDrunk);
  const isAbilityActive =
    ctx.meta.abilityEffective !== false &&
    ctx.meta.isAbilityActive !== false &&
    !disabledByStatus &&
    !isDrunk &&
    !isPoisoned;

  // 只有在夜晚死亡才触发农夫传递
  const isNight =
    ctx.snapshot.gamePhase === "night" ||
    ctx.snapshot.gamePhase === "firstNight";
  const diedAtNight =
    isNight &&
    (isSeatDead(seat) ||
      (ctx.snapshot.deadThisNight ?? []).includes(seat.id) ||
      (ctx.actionNode as any).diedAtNight === true);

  if (!diedAtNight) {
    return { ...ctx, aborted: true, abortReason: "非夜晚死亡，不触发农夫传承" };
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isDrunk,
      isPoisoned,
      isAbilityActive,
    },
  };
};

/**
 * 从合格继承者中挑一名（模拟说书人的随机指定）。
 *
 * rng 必须由调用方注入：calculate 会被执行两次（生成"当前的行动"预演 +
 * 真正结算），若两处各自调用 Math.random()，两次会挑到不同的继承者。
 */
export function pickFarmerSuccessor(
  candidates: any[],
  rng: DeterministicRandom = Math.random
): any | null {
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const isAbilityActive =
    ctx.meta.abilityEffective !== false && ctx.meta.isAbilityActive !== false;

  // 🎲 确定性随机：同一夜、同一农夫的重复计算（提示预演 / 实际执行）必须挑到
  // 同一名继承者，否则「当前的行动」提示与实际改写的座位会对不上。
  const rng = createDeterministicRandom(
    nightInfoSeed("farmer", ctx.actionNode.seatId, ctx.snapshot.nightCount ?? 1)
  );
  if (!isAbilityActive) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          newFarmerId: null,
          hasTransfer: false,
        },
        isCorrupted: true,
      },
    };
  }

  // 获取所有合格的存活善良玩家（考虑间谍等）
  const eligibleCandidates = getEligibleFarmerSuccessors(
    ctx.snapshot.seats,
    ctx.actionNode.seatId
  );

  let chosen: any = null;
  if (ctx.storytellerInput?.newFarmerSeatId !== undefined) {
    chosen = ctx.snapshot.seats.find(
      (s: any) => s.id === ctx.storytellerInput.newFarmerSeatId
    );
  } else {
    chosen = pickFarmerSuccessor(eligibleCandidates, rng);
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        newFarmerId: chosen?.id ?? null,
        hasTransfer: chosen != null,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.hasTransfer || r.newFarmerId == null) return ctx;

  const updatedSeats = ctx.snapshot.seats.map((s: any) => {
    if (s.id === r.newFarmerId) {
      const cleanedStatusEffects = (s.statusEffects ?? []).filter(
        (e: any) =>
          ![
            "farmer_ability",
            "cannibal_farmer",
            "philosopher_farmer",
            "pixie_farmer",
          ].includes(e.type)
      );
      // 农夫角色本身的类型永远是 townsfolk（镇民角色）
      // 若间谍被转为农夫，保持其实际邪恶阵营（isEvilConverted: true 或保持 evil 标记）
      // 阵营判定统一走 utils/seatAlignment
      const isOriginalEvil = isSeatEvil(s);
      return {
        ...s,
        role: {
          id: "farmer",
          name: "农夫",
          type: "townsfolk",
        },
        roleId: "farmer",
        roleName: "农夫",
        roleType: "townsfolk",
        isEvilConverted: isOriginalEvil ? true : s.isEvilConverted,
        alignment: isOriginalEvil ? "evil" : s.alignment,
        hasAbilityEvenDead: false,
        statusEffects: cleanedStatusEffects,
        acquiredAbilities: [],
        statusDetails: [...(s.statusDetails || []), "成为新农夫"],
      };
    }
    return s;
  });

  return {
    ...ctx,
    meta: { ...ctx.meta, farmerResult: r },
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        farmer: r,
      },
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r?.hasTransfer) {
    console.log("[Farmer] 无可用继承目标");
    return ctx;
  }
  const log = `[Farmer] 农夫在夜晚死亡，${r.newFarmerId + 1}号玩家转变为新农夫！`;
  console.log(log);
  return { ...ctx, meta: { ...ctx.meta, abilityLog: log } };
};

export const farmerAbility = createRoleAbility({
  roleId: "farmer",
  abilityId: "farmer_death_transfer",
  abilityName: "农夫继承",
  /**
   * 【官方原文】"当你在夜晚死亡时，一名存活的善良玩家会变成农夫。"
   * 【运作方式】"如果农夫在夜晚死亡，**唤醒**一名存活的善良玩家。"
   *
   * ⚠️⚠️ 2026-09-21 修复 P1-6：原为 `[PASSIVE]` → **农夫死亡当晚永不入队**。
   *   根因：`useNightEngine.ts:194` 用 `triggerTiming.includes(ON_DEATH)` 打
   *   `deathTriggered` 标，`dynamicQueueGenerator.ts:414` 据此门控"仅在当晚死亡时才入队"。
   *   声明 PASSIVE ⇒ deathTriggered=false ⇒ 门控不生效 ⇒ **农夫死亡那一夜，
   *   新农夫的传承步骤永远不出现在队列里**（说书人看不到"唤醒 X 号，告知他成为农夫"）。
   *
   *   这与 ravenkeeper(80) / banshee(86) / moonchild(75) / plague_doctor(83) 的结构
   *   **完全一致**（一律 firstNightPriority:null + otherNightPriority:N），
   *   它们都正确声明了 ON_DEATH。farmer 是唯一一个"死亡触发却写 PASSIVE"的数据错误。
   *   详见 `roles/__tests__/poppyganda_ability_path_truth.test.ts` 的真值表护栏。
   */
  triggerTiming: [AbilityTriggerTiming.ON_DEATH],
  firstNightPriority: null,
  otherNightPriority: 85,
  firstNightOnly: false,
  wakePromptId: "role.farmer.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
