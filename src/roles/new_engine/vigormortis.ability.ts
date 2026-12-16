/**
 * 亡骨魔（Vigormortis）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家：他死亡。
 *   被你杀死的爪牙保留他的能力，且与他邻近的两名镇民之一中毒。
 *   [-1外来者]"
 *
 * 每夜杀一人。被杀的爪牙保留能力。邻近镇民中毒。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  AbilityTriggerTiming,
  createRoleAbility,
  commonPreCheckAlive,
} from "../core/roleAbility.types";
import {
  isImmuneToDemonKill,
  isSeatProtected,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import { isSeatMinion, isSeatTownsfolk } from "../../utils/seatAlignment";
import { isSeatAlive } from "../../utils/seatAlive";

/**
 * 🔴 2026-10-22 修复：官方「与你杀死的爪牙**邻近的两名镇民之一中毒**」。
 *
 * 原实现的 `poisonedTownsfolkId` 只从 `storytellerInput?.poisonedTownsfolkId` 读，
 * 而**全仓没有任何地方传这个字段**（`grep poisonedTownsfolkId src/ app/` 只命中本文件）
 * ⇒ 邻近镇民**永不中毒**（与主谋 / 莽夫同型的「判据齐全、零传入点」）。
 *
 * 修法：说书人没指定时，按官方语义**确定性推导** —— 取被杀爪牙左右邻座中
 *   第一个存活的镇民（官方是「之一」，此处不引入随机，保证 E2E 可复现）。
 */
function pickAdjacentTownsfolk(
  seats: any[],
  centerSeatId: number | null
): number | null {
  if (centerSeatId == null) return null;
  const alive = seats.filter((s) => s && isSeatAlive(s));
  if (alive.length === 0) return null;
  const n = seats.length;
  const order = seats.map((s) => s?.id).filter((x) => typeof x === "number") as number[];
  const pos = order.indexOf(centerSeatId);
  if (pos < 0) return null;
  const candidates = [
    order[(pos - 1 + n) % n],
    order[(pos + 1) % n],
  ];
  for (const id of candidates) {
    const seat = seats.find((s) => s.id === id);
    if (seat && isSeatAlive(seat) && isSeatTownsfolk(seat)) return id;
  }
  return null;
}

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  // 检查目标是否为爪牙
  const seats = ctx.snapshot.seats ?? [];
  const target = seats.find((s: any) => s.id === targetId);
  const isMinion = isSeatMinion(target);
  const declaredPoison = ctx.storytellerInput?.poisonedTownsfolkId ?? null;
  const isProtected = isSeatProtected(target);
  const aliveCount = seats.filter((s: any) => isSeatAlive(s)).length;
  const isSoldierImmune = isImmuneToDemonKill(target, true, aliveCount, seats);
  const zombuulPretend =
    target?.role?.id === "zombuul" && !(target as any)?.zombuulTrulyDead;
  let mayorSaved = false;
  let substituteId: number | null = null;
  let mayorResolution: any = null;

  if (target && !isProtected && !isSoldierImmune && !zombuulPretend) {
    const mayorRes = resolveMayorDemonKill(
      seats,
      target,
      aliveCount,
      undefined,
      ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|vigormortis`
    );
    if (mayorRes.isMayor) {
      console.log(`[Vigormortis] ${mayorRes.logMessage}`);
      mayorResolution = mayorRes;
      if (mayorRes.substituted && mayorRes.substituteSeat) {
        mayorSaved = true;
        substituteId = mayorRes.substituteSeat.id;
      }
    }
  }

  const killed = Boolean(
    target && !isProtected && !isSoldierImmune && !zombuulPretend
  );

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        targetId,
        killed,
        mayorSaved,
        substituteId,
        mayorResolution,
        minionKeepsAbility: isMinion && killed && !mayorSaved,
        /**
         * 官方：「与被杀爪牙邻近的两名镇民之一中毒」。
         * 说书人显式指定优先；未指定则自动取邻座第一个存活镇民（见 `pickAdjacentTownsfolk`）。
         */
        poisonedTownsfolkId:
          isMinion && killed && !mayorSaved
            ? (declaredPoison ?? pickAdjacentTownsfolk(ctx.snapshot.seats as any[], targetId))
            : null,
        blockedByProtection: isProtected,
        blockedBySoldier: isSoldierImmune,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  /**
   * ⚠️⚠️ 2026-09-21 修复 P0-B（醉酒/中毒门控缺失）：
   *   本 `stateUpdate` 此前**完全不消费 `ctx.meta.abilityEffective`**
   *   ⇒ 中毒/醉酒的该角色照样施加效果（与已修的 cerenovus / vortox 同类）。
   *
   * 🔒 blocked 分支**只记「选择」与「已受干扰」**，刻意**不写**：
   *   · `snapshot.seats`（死亡 / 状态效果本身就是"效果"，写了就等于能力生效）
   *   · 各角色的特征副作用字段（如相邻中毒名单 / 变身标记 / 交换标记）
   *   ⇒ 说书人能看到技能被发动过，但世界没有变化。
   */

  const abilityEffective = ctx.meta.abilityEffective ?? true;
  if (!abilityEffective) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        lastKill: {
          demonId: ctx.actionNode.seatId,
          targetId: null,
          demonRole: "vigormortis",
          killed: false,
        },
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          vigormortis: { ...r, blockedByDrunkOrPoison: true },
        },
      },
      meta: { ...ctx.meta, isCorrupted: true },
    };
  }

  if (!r?.killed) return ctx;
  const actualKilledId = r?.mayorSaved ? r?.substituteId : r?.targetId;
  let baseSeats = [...(ctx.snapshot.seats ?? [])];
  let taowuSaved = false;
  if (!r?.mayorSaved && actualKilledId != null) {
    const victimSeat = baseSeats.find((s: any) => s.id === actualKilledId);
    if (victimSeat && isTaowuSeat(victimSeat)) {
      const sub = tryTaowuSubstitute(baseSeats, victimSeat);
      if (sub.saved) {
        baseSeats = sub.seats;
        taowuSaved = true;
      }
    }
  }
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      lastKill: {
        demonId: ctx.actionNode.seatId,
        targetId: taowuSaved ? null : actualKilledId,
        demonRole: "vigormortis",
        minionKeepsAbility: taowuSaved ? false : r.minionKeepsAbility,
      },
      vigormortisPoisonedTownsfolkId: taowuSaved ? null : r.poisonedTownsfolkId,
      // 🔧 修复：亡骨魔击杀目标必须落地死亡标记（与三恶魔一致）。
      seats: baseSeats.map((seat: any) => {
        let updated = seat;
        // 镇长替死：镇长存活
        if (r?.mayorSaved && seat.id === r.targetId) {
          // 镇长存活
        } else if (r?.substituteId != null && seat.id === r.substituteId) {
          updated = {
            ...updated,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            killedBy: "mayor_substitute",
            deathSource: "mayor_substitute",
            deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
          };
        } else if (!taowuSaved && seat.id === r.targetId && isSeatAlive(seat)) {
          updated = {
            ...updated,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            killedBy: "vigormortis",
            deathSource: "vigormortis_kill",
            deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
            keepsAbilityDead: r.minionKeepsAbility,
            /**
             * 🔴 2026-10-22 修复：官方「被你杀死的爪牙**保留他的能力**」。
             *
             * 原实现只写了 `keepsAbilityDead` —— 而**全仓没有任何消费点**
             * （`grep keepsAbilityDead` 只命中本文件这一行）。
             * 真正决定「死亡后能否继续发动能力」的字段是 `hasAbilityEvenDead`：
             *   · `useDayActions.ts:1028`：`if (sourceSeat.isDead && !sourceSeat.hasAbilityEvenDead) return`
             *   · `useGameController.ts:1354`：入队时置 `hasAbilityEvenDead = true`
             * ⇒ 两个字段名分叉 ⇒ 亡骨魔「爪牙保留能力」从未生效（僵怖假死同型）。
             */
            hasAbilityEvenDead:
              r.minionKeepsAbility === true ? true : seat.hasAbilityEvenDead,
          };
        }
        if (r.poisonedTownsfolkId != null && seat.id === r.poisonedTownsfolkId) {
          const effects = [...(updated.statusEffects ?? [])];
          if (!effects.some((e: any) => e.type === "poisoned" && e.source === "vigormortis")) {
            effects.push({
              type: "poisoned",
              source: "vigormortis",
              sourceSeatId: ctx.actionNode.seatId,
            });
          }
          updated = {
            ...updated,
            isPoisoned: true,
            statusEffects: effects,
          };
        }
        return updated;
      }),
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        vigormortis: r,
      },
    },
    meta: { ...ctx.meta, vigormortisResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  let log = "";
  if (r?.mayorSaved && r?.substituteId != null) {
    log = `[Vigormortis] 亡骨魔攻击了 ${r.targetId + 1} 号镇长，触发替死，由 ${r.substituteId + 1} 号替代死亡`;
  } else if (r?.targetId != null) {
    const minionNote = r?.minionKeepsAbility ? "（爪牙保留能力）" : "";
    log = `[Vigormortis] 击杀${r.targetId + 1}号${minionNote}`;
  } else {
    log = "[Vigormortis] 无目标";
  }
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【亡骨魔】，选择一名玩家杀害。`,
      abilityLog: log,
    },
  };
};

export const vigormortisAbility = createRoleAbility({
  roleId: "vigormortis",
  effectSemantics: "kill",
  abilityId: "vigormortis_kill",
  abilityName: "锁魂杀",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 53,
  firstNightOnly: false,
  wakePromptId: "role.vigormortis.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
