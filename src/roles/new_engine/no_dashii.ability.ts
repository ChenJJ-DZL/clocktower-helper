/**
 * 诺-达鲺（No Dashii）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家：他死亡。
 *   与你邻近的两名镇民中毒。"
 *
 * 每夜杀一人。邻近镇民中毒。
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
import { isSeatAlive } from "../../utils/seatAlive";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  const seats = ctx.snapshot.seats;
  const selfId = ctx.actionNode.seatId;
  if (targetId === null) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: { targetId: null, killed: false },
      },
    };
  }

  const targetSeat = seats.find((s: any) => s.id === targetId);
  const isProtected = isSeatProtected(targetSeat);
  const aliveCount = seats.filter((s: any) => isSeatAlive(s)).length;
  const isSoldierImmune = isImmuneToDemonKill(
    targetSeat,
    true,
    aliveCount,
    seats
  );
  const zombuulPretend =
    targetSeat?.role?.id === "zombuul" && !(targetSeat as any)?.zombuulTrulyDead;
  let mayorSaved = false;
  let substituteId: number | null = null;
  let mayorResolution: any = null;

  if (targetSeat && !isProtected && !isSoldierImmune && !zombuulPretend) {
    const mayorRes = resolveMayorDemonKill(
      seats,
      targetSeat,
      aliveCount,
      undefined,
      ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|no_dashii`
    );
    if (mayorRes.isMayor) {
      console.log(`[NoDashii] ${mayorRes.logMessage}`);
      mayorResolution = mayorRes;
      if (mayorRes.substituted && mayorRes.substituteSeat) {
        mayorSaved = true;
        substituteId = mayorRes.substituteSeat.id;
      }
    }
  }

  const killed = Boolean(
    targetSeat && !isProtected && !isSoldierImmune && !zombuulPretend
  );

  const { getNoDashiiPoisonTargets } = await import("../../utils/snvMechanics");
  const poisonedAdjacent = getNoDashiiPoisonTargets(selfId, seats);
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
        poisonedAdjacent,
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
          demonRole: "no_dashii",
          killed: false,
        },
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          no_dashii: { ...r, blockedByDrunkOrPoison: true },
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
        demonRole: "no_dashii",
      },
      noDashiiPoisoned: r.poisonedAdjacent,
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
            killedBy: "no_dashii",
            deathSource: "no_dashii_kill",
            deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
          };
        }
        if (r.poisonedAdjacent?.includes(seat.id)) {
          const effects = [...(updated.statusEffects ?? [])];
          if (!effects.some((e: any) => e.type === "poisoned" && e.source === "no_dashii")) {
            effects.push({
              type: "poisoned",
              source: "no_dashii",
              sourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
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
        no_dashii: r,
      },
    },
    meta: { ...ctx.meta, noDashiiResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  let log = "";
  if (r?.mayorSaved && r?.substituteId != null) {
    log = `[NoDashii] 诺-达鲺攻击了 ${r.targetId + 1} 号镇长，触发替死，由 ${r.substituteId + 1} 号替代死亡，邻近${r.poisonedAdjacent?.length ?? 0}名镇民中毒`;
  } else if (r?.targetId != null) {
    log = `[NoDashii] 击杀${r.targetId + 1}号，邻近${r.poisonedAdjacent?.length ?? 0}名镇民中毒`;
  } else {
    log = "[NoDashii] 无目标";
  }
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【诺-达鲺】，选择一名玩家杀害。`,
      abilityLog: log,
    },
  };
};

export const no_dashiiAbility = createRoleAbility({
  roleId: "no_dashii",
  effectSemantics: "kill",
  abilityId: "no_dashii_kill",
  abilityName: "毒素杀",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 51,
  firstNightOnly: false,
  wakePromptId: "role.no_dashii.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
