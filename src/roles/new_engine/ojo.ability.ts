/**
 * 奥乔（Ojo）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，选择一个角色：该角色的玩家死亡。
 *   如果该角色不在场，说书人选择谁死亡。"
 *
 * 按角色名狙杀，不是按玩家选择。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive } from "../../utils/seatAlive";
import {
  getDemonKillImmunityType,
  isImmuneToDemonKill,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const isSeatProtected = (seat: any): boolean =>
  seat?.isProtected === true ||
  (seat?.statusEffects ?? []).some(
    (e: any) => e.type === "protected" || e.type === "safeguard"
  );

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const base = await commonPreCheckAlive(ctx);
  if (base.aborted) return base;
  if (ctx.snapshot.isFirstNight || Number(ctx.snapshot.nightCount ?? 2) === 1) {
    return { ...base, aborted: true, abortReason: "首夜奥乔不行动" };
  }
  return base;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetRoleId = ctx.storytellerInput?.targetRoleId ?? null;
  const seats = (ctx.snapshot.seats ?? []) as any[];
  const effective = ctx.meta.abilityEffective !== false;

  // 找到拥有该角色的存活玩家
  const targetSeat = targetRoleId
    ? seats.find((s: any) => s.role?.id === targetRoleId && isSeatAlive(s))
    : null;

  // 如果角色不在场，说书人手动指定目标
  const fallbackTargetId = ctx.storytellerInput?.fallbackTargetId ?? null;
  const rawTargetId = targetSeat?.id ?? fallbackTargetId;

  let actualKilledId: number | null = null;
  let blocked = false;
  let blockReason: string | undefined;
  let mayorSaved = false;
  let substituteId: number | null = null;
  let mayorResolution: any = null;

  if (!effective) {
    blocked = true;
    blockReason = "能力处于受干扰（醉酒/中毒）状态，未造成死亡";
  } else if (rawTargetId != null) {
    const chosenSeat = seats.find((s: any) => s.id === rawTargetId);
    const aliveCount = seats.filter((s: any) => isSeatAlive(s)).length;
    if (!chosenSeat || !isSeatAlive(chosenSeat)) {
      blocked = true;
      blockReason = "目标无效或已死亡";
    } else if (isSeatProtected(chosenSeat)) {
      blocked = true;
      blockReason = "目标受保护，免于死亡";
    } else if (isImmuneToDemonKill(chosenSeat, true, aliveCount)) {
      const immType =
        getDemonKillImmunityType(chosenSeat, aliveCount) ?? "immune";
      blocked = true;
      blockReason = `目标具有恶魔免疫（${immType}），免于死亡`;
    } else if (chosenSeat.role?.id === "zombuul") {
      blocked = true;
      blockReason = "僵怖夜晚不会被直接杀死";
    } else {
      const mayorRes = resolveMayorDemonKill(
        seats,
        chosenSeat,
        aliveCount,
        undefined,
        ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|ojo`
      );
      if (mayorRes.isMayor) {
        console.log(`[Ojo] ${mayorRes.logMessage}`);
        mayorResolution = mayorRes;
        if (mayorRes.substituted && mayorRes.substituteSeat) {
          mayorSaved = true;
          substituteId = mayorRes.substituteSeat.id;
          const sub = mayorRes.substituteSeat;
          if (
            isSeatProtected(sub) ||
            isImmuneToDemonKill(sub, true, aliveCount)
          ) {
            blocked = true;
            blockReason = "镇长替死目标受保护或免疫，今夜无人死亡";
          } else {
            actualKilledId = sub.id;
          }
        } else {
          actualKilledId = chosenSeat.id;
        }
      } else {
        actualKilledId = chosenSeat.id;
      }
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetRoleId,
        targetId: rawTargetId,
        targetSeatId: actualKilledId,
        killed: effective && !blocked && actualKilledId !== null,
        killedPlayerId: actualKilledId,
        mayorSaved,
        substituteId,
        mayorResolution,
        roleFound: !!targetSeat,
        killByRoleName: true,
        blocked,
        blockedByDrunkOrPoison: !effective,
        blockReason,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (r?.blockedByDrunkOrPoison) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        lastKill: {
          demonId: ctx.actionNode.seatId,
          targetId: null,
          demonRole: "ojo",
          killed: false,
        },
      },
      meta: { ...ctx.meta, ojoResult: r },
    };
  }
  if (!r?.killed || r?.killedPlayerId == null) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        lastKill: {
          demonId: ctx.actionNode.seatId,
          targetId: null,
          demonRole: "ojo",
          killed: false,
        },
      },
      meta: { ...ctx.meta, ojoResult: r },
    };
  }
  let updatedSeats = [...((ctx.snapshot.seats ?? []) as any[])];
  const actualKilledId = r.killedPlayerId as number;
  let taowuSaved = false;
  const victimIdx = updatedSeats.findIndex((s) => s.id === actualKilledId);
  if (victimIdx !== -1) {
    const victim = updatedSeats[victimIdx];
    if (isTaowuSeat(victim)) {
      const sub = tryTaowuSubstitute(updatedSeats, victim);
      if (sub.saved) {
        updatedSeats = sub.seats;
        taowuSaved = true;
      }
    }
    if (!taowuSaved && isSeatAlive(victim)) {
      updatedSeats[victimIdx] = {
        ...victim,
        isDead: true,
        markedForDeath: true,
        diedAtNight: ctx.snapshot.nightCount,
        killedBy: r?.mayorSaved ? "mayor_substitute" : "ojo",
        deathSource: r?.mayorSaved ? "mayor_substitute" : "ojo",
        deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
      };
    }
  }
  const finalResult = taowuSaved
    ? {
        ...r,
        killed: false,
        killedPlayerId: null,
        taowuSubstituted: true,
        blockReason: "梼杌由爪牙替死，未死亡",
      }
    : r;
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      lastKill: {
        demonId: ctx.actionNode.seatId,
        targetId: finalResult.killed ? actualKilledId : null,
        demonRole: "ojo",
        killed: Boolean(finalResult.killed),
      },
      seats: updatedSeats,
    },
    meta: { ...ctx.meta, abilityResult: finalResult, ojoResult: finalResult },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = ctx.meta.isCorrupted ? "【受干扰】" : "";
  let log = "";
  if (r?.blockedByDrunkOrPoison) {
    log = `[Ojo]${tag} 处于醉酒/中毒状态，狙杀（${r.targetRoleId ?? "未指定"}）未生效`;
  } else if (r?.mayorSaved && r?.killed && r?.killedPlayerId != null) {
    log = `[Ojo] 奥乔狙杀触发镇长替死，由 ${r.killedPlayerId + 1}号替代死亡`;
  } else if (r?.killed && r?.killedPlayerId != null) {
    log = `[Ojo] 奥乔击杀 ${r.killedPlayerId + 1}号（${r.targetRoleId ?? "说书人指定"}）`;
  } else if (r?.blockReason) {
    log = `[Ojo] 狙杀未能击杀目标：${r.blockReason}`;
  } else {
    log = "[Ojo] 奥乔无目标";
  }
  return { ...ctx, meta: { ...ctx.meta, abilityLog: log } };
};

export const ojoAbility = createRoleAbility({
  roleId: "ojo",
  effectSemantics: "kill",
  abilityId: "ojo_night_kill",
  abilityName: "奥乔",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 54,
  firstNightOnly: false,
  otherNightOnly: true,
  wakePromptId: "role.ojo.wake",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
