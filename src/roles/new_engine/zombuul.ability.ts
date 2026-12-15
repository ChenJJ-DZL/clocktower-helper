import { createSettlementPostProcess } from "../../utils/abilitySettlement";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import type { GameStateSnapshot } from "../../utils/nightStateMachine";
import {
  isImmuneToDemonKill,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import {
  isTaowuSeat,
  taowuSubstituteLog,
  tryTaowuSubstitute,
} from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";
import { isSeatAlive, isSeatDead } from "../../utils/seatAlive";

const preCheckAlive = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, actionNode } = context;
  const selfSeat = snapshot.seats.find((seat) => seat.id === actionNode.seatId);

  // 官方规则：僵怖首次死亡时被当作已死亡，但仍存活且保有能力。只有真正第二次死亡时才彻底死亡。
  const isTrulyDead =
    (selfSeat as any)?.isZombuulTrulyDead === true ||
    (selfSeat as any)?.zombuulTrulyDead === true;
  if (
    !selfSeat ||
    (isTrulyDead &&
      isSeatDead(selfSeat) &&
      (selfSeat as any).hasAbilityEvenDead !== true)
  ) {
    return {
      ...context,
      aborted: true,
      abortReason: "僵怖已真正死亡，无法使用能力",
    };
  }

  return context;
};

const calculateKillTargets = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, targetIds } = context;

  /**
   * ⚠️⚠️ 2026-10-21 修复 P0（无上愉悦剧本：僵怖每夜都杀不了人）
   * ==================================================================
   * 现象：僵怖的「僵怖击杀」弹窗点得动、也走完了确认窗，但引擎每夜都直接跳过：
   *      游戏日志写「[系统] ⚠️ zombuul 能力被跳过: 今天白天有人死亡，僵怖不会被唤醒」，
   *      而实际白天**无人死亡** ⇒ 僵怖等于没有夜间攻击能力（本剧本的恶魔彻底失效）。
   * 根因：中间件快照（`useNightActionHandler.executeViaNewEngine` 构造的
   *      `GameStateSnapshot`）**不含 `lastDuskExecution` 字段** ⇒ 解构得到 `undefined`，
   *      而判据写的是 `lastDuskExecution !== null` ⇒ `undefined !== null` 为真
   *      ⇒ 每夜都被误判成「今天白天有人死亡」而中止。
   *      （`src/roles/__tests__/integration/bmr_demon_l5.test.ts` 早就用
   *        `snapshot: { lastDuskExecution: null }` 绕开了这个坑，并留言「更稳的写法是 `!= null`」）
   * 修法：判据改成「**有值**才算白天有人死亡」——
   *      · `lastDuskExecution`：字段缺失（undefined）不再被误判；
   *      · 另取应用内「**当日**被处决」的权威字段 `todayExecutedId`
   *        （`useExecutionHandlers.ts` 已注明：进入夜晚仍有效，新白天才清空）；
   *      · `dayDeathsToday / anyoneDiedToday` 保留（供显式传入的调用方使用）。
   */
  const dayDeaths =
    (snapshot as any).dayDeathsToday ??
    ((snapshot as any).anyoneDiedToday ? 1 : 0);
  const lastDuskExecution = (snapshot as any).lastDuskExecution ?? null;
  const executedToday = (snapshot as any).todayExecutedId ?? null;
  if (lastDuskExecution !== null || executedToday !== null || dayDeaths > 0) {
    // 白天有人死亡，僵怖不发动攻击
    return {
      ...context,
      aborted: true,
      abortReason: "今天白天有人死亡，僵怖不会被唤醒",
    };
  }

  // 验证目标合法性
  const validTargets = targetIds.filter((targetId) => {
    const targetSeat = snapshot.seats.find((seat) => seat.id === targetId);
    return (targetSeat == null || isSeatAlive(targetSeat));
  });

  /**
   * ⭐ 2026-10-21：**选了人、但没有一个是活人** ⇒ 显式中止并留痕。
   *
   * 为什么必须显式中止（而不是「安静地什么都不做」）：
   *   `ws_l2_matrix` 的「静默空转护栏」要求每种边界场景**要么中止、要么有产出、
   *   要么改变状态**；`目标为已死亡的座位` 这一场景在修掉「白天死亡误判」之后
   *   变成了纯静默（`meta.validTargets=[]`，无 abort、无日志、无状态变化）
   *   ⇒ 说书人看到确认窗走完但什么都不发生，事后也无法从日志追溯原因。
   *   官方语义也支持中止：对已死亡玩家攻击没有任何效果。
   *
   * ⚠️ `targetIds` 为空（说书人主动跳过）**不算**异常，保持原行为不自中止。
   */
  if (targetIds.length > 0 && validTargets.length === 0) {
    return {
      ...context,
      meta: { ...context.meta, validTargets },
      aborted: true,
      abortReason: "所选目标均已死亡，僵怖本次攻击无效",
    };
  }

  return {
    ...context,
    meta: { ...context.meta, validTargets },
  };
};

const updateKillState = async (
  context: MiddlewareContext
): Promise<MiddlewareContext> => {
  const { snapshot, meta, storytellerInput } = context;
  const validTargets = meta?.validTargets as number[];

  /**
   * ⚠️⚠️ 2026-09-21 修复 P0-B（醉酒/中毒门控缺失）：
   *   本 `updateKillState` 此前**完全不消费 `context.meta.abilityEffective`**
   *   ⇒ 中毒/醉酒的恶魔照样杀人（与已修的 cerenovus / vortox 同类）。
   *
   * 🔒 blocked 分支**只记「选择」**，刻意**不写** `snapshot.seats`
   *   （死亡本身就是"效果"，写了就等于能力生效）。
   *   ⚠️ 但**必须写 `lastKill`（`killed:false`）** ——
   *   `invariantTesting/invariants.ts:605` 把 `snap.lastKill !== undefined`
   *   列为 kill 语义的通过条件之一，缺了会触发不变量违规。
   */

  const abilityEffective = context.meta.abilityEffective ?? true;
  if (!abilityEffective) {
    return {
      ...context,
      snapshot: {
        ...context.snapshot,
        lastKill: {
          demonId: context.actionNode.seatId,
          targetId: null,
          demonRole: "zombuul",
          killed: false,
        },
      },
      meta: { ...context.meta, isCorrupted: true },
    };
  }

  if (!validTargets || validTargets.length === 0) {
    return context;
  }

  const targetId = validTargets[0];

  // 生成新的状态快照（不可变）
  const aliveCount = snapshot.seats.filter((s: any) => isSeatAlive(s)).length;
  let seats = snapshot.seats.map((seat) => seat); // 拷贝数组

  // 🔧 镇长替死机制判定（5%自己死亡，95%存活镇民替代死亡）
  const targetSeat0 = seats.find((s: any) => s.id === targetId);
  let mayorSubstitute: any = null;
  let mayorSaved = false;
  if (targetSeat0) {
    const mayorRes = resolveMayorDemonKill(
      seats,
      targetSeat0,
      aliveCount,
      undefined,
      storytellerInput?.mayorSubstituteId,
      `mayorKill|${(snapshot as any)?.nightCount ?? 0}|zombuul`
    );
    if (mayorRes.isMayor) {
      console.log(`[Zombuul] ${mayorRes.logMessage}`);
      if (mayorRes.substituted && mayorRes.substituteSeat) {
        mayorSaved = true;
        mayorSubstitute = mayorRes.substituteSeat;
      }
    }
  }

  // 🔧 梼杌替死（wiki 官方规则）：梼杌将死时若有存活且有能力的爪牙 → 不死亡，爪牙失去能力
  let taowuSaved = false;
  if (targetSeat0 && isTaowuSeat(targetSeat0)) {
    const r = tryTaowuSubstitute(seats, targetSeat0);
    if (r.saved) {
      seats = r.seats;
      taowuSaved = true;
      console.log(
        `[Zombuul] ${taowuSubstituteLog(
          targetSeat0,
          seats.find((s: any) => s.id === r.lostMinionId)
        )}`
      );
    }
  }
  const isTargetProtected =
    targetSeat0?.statusEffects?.some((e: any) => e.type === "protected") ||
    (targetSeat0 as any)?.isProtected;
  const isSoldierImmune = targetSeat0
    ? isImmuneToDemonKill(targetSeat0, true, aliveCount)
    : false;
  const isKilled =
    !isTargetProtected && !isSoldierImmune && !mayorSaved && !taowuSaved;

  const newSnapshot: GameStateSnapshot = {
    ...snapshot,
    lastKill: {
      demonId: context.actionNode.seatId,
      targetId,
      demonRole: "zombuul",
      killed: isKilled || !!mayorSubstitute,
    },
    seats: seats.map((seat) => {
      if (seat.id === targetId) {
        // 🔧 梼杌替死成功 → 不死亡
        if (taowuSaved) return seat;
        // 🔧 镇长替死成功 → 镇长不死亡
        if (mayorSaved) return seat;

        const isProtected =
          seat.statusEffects?.some((e: any) => e.type === "protected") ||
          (seat as any).isProtected;
        // 🔧 士兵免疫：恶魔攻击士兵时士兵不死亡（官方规则）
        const soldierImmune = isImmuneToDemonKill(seat, true, aliveCount);

        if (isProtected || soldierImmune) {
          return seat; // 目标被保护 / 士兵免疫，不死亡
        }

        return {
          ...seat,
          isDead: true,
          markedForDeath: true,
          diedAtNight: snapshot.nightCount,
          killedBy: "zombuul",
          deathSource: "zombuul_kill",
          deathSourceSeatId: (context.actionNode as any)?.seatId ?? null,
        };
      }
      // 🔧 镇长替代死亡：被选中的镇民替代镇长死亡
      if (mayorSubstitute && seat.id === mayorSubstitute.id) {
        return {
          ...seat,
          isDead: true,
          markedForDeath: true,
          diedAtNight: snapshot.nightCount,
          killedBy: "mayor_substitute",
          deathSource: "mayor_substitute",
          deathSourceSeatId: (context.actionNode as any)?.seatId ?? null,
        };
      }
      return seat;
    }),
  };

  return { ...context, snapshot: newSnapshot };
};

// 🔧 结算产物：僵怖击杀的提示/日志/UI 数据（此前 postProcess 为空 → I9 违规）
const settlementPostProcess = createSettlementPostProcess("僵怖", {
  resultType: "zombuul_kill",
});

export const zombuulAbility = createRoleAbility({
  roleId: "zombuul",
  effectSemantics: "kill",
  abilityId: "zombuul_kill",
  abilityName: "僵怖击杀",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 46,
  targetConfig: { min: 0, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheckAlive],
  calculate: [calculateKillTargets],
  stateUpdate: [updateKillState],
  postProcess: [settlementPostProcess],
});
