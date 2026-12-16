/**
 * 痢蛭（Lleech）新引擎技能实现
 *
 * 【官方角色能力】
 *   "每个夜晚*，你要选择一名玩家：他死亡。在你的首个夜晚，你要选择一名存活的玩家：
 *    他中毒，只有当他处于死亡状态时你才会立即死亡。"
 *
 * 双阶段职责：
 * - 首夜（isFirstNight）：选择一名存活玩家作为宿主（使其永久中毒并标记 `leech_host`）；
 *   若痢蛭此时醉酒/中毒，宿主绑定与中毒不生效。
 * - 除首夜外的每夜（nightCount >= 2）：选择一名玩家击杀；受保护/免疫/镇长替死/梼杌替死/
 *   醉酒中毒时均按规则拦截。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive, isSeatDead } from "../../utils/seatAlive";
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
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0];
  if (targetId === undefined || targetId === null) {
    return { ...ctx, aborted: true, abortReason: "痢蛭未选择目标" };
  }

  const seats = (ctx.snapshot.seats ?? []) as any[];
  const targetSeat = seats.find((s) => s.id === targetId);
  if (!targetSeat) {
    return { ...ctx, aborted: true, abortReason: "目标玩家不存在" };
  }
  if (isSeatDead(targetSeat)) {
    return { ...ctx, aborted: true, abortReason: "不能选择已死亡的玩家" };
  }

  const effective = ctx.meta.abilityEffective !== false;
  const isFirstNight = Boolean(
    ctx.snapshot.isFirstNight || Number(ctx.snapshot.nightCount ?? 1) === 1
  );

  if (isFirstNight) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: !effective,
        abilityResult: {
          hostId: effective ? targetId : undefined,
          selectedHostId: targetId,
          hosted: effective,
          applied: effective,
          blockedByDrunkOrPoison: !effective,
          killed: false,
          isFirstNight: true,
        },
      },
    };
  }

  // 除首夜外：执行恶魔击杀计算
  let actualKilledId: number | null = null;
  let blocked = false;
  let blockReason: string | undefined;
  let mayorSubstituted = false;

  if (!effective) {
    blocked = true;
    blockReason = "能力处于受干扰（醉酒/中毒）状态，未造成死亡";
  } else if (isSeatProtected(targetSeat)) {
    blocked = true;
    blockReason = "目标受保护，免于死亡";
  } else {
    const aliveCount = seats.filter((s) => isSeatAlive(s)).length;
    if (isImmuneToDemonKill(targetSeat, true, aliveCount)) {
      const immType = getDemonKillImmunityType(targetSeat, aliveCount) ?? "immune";
      blocked = true;
      blockReason = `目标具有恶魔免疫（${immType}），免于死亡`;
    } else if (targetSeat.role?.id === "zombuul") {
      blocked = true;
      blockReason = "僵怖夜晚不会被直接杀死";
    } else {
      const mayorRes = resolveMayorDemonKill(
        seats,
        targetSeat,
        aliveCount,
        undefined,
        ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${ctx.snapshot.nightCount ?? 0}|leech`
      );
      if (mayorRes.isMayor && mayorRes.substituted && mayorRes.substituteSeat) {
        const sub = mayorRes.substituteSeat;
        if (
          isSeatProtected(sub) ||
          isImmuneToDemonKill(sub, true, aliveCount)
        ) {
          blocked = true;
          blockReason = "镇长替死目标受保护或免疫，今夜无人死亡";
        } else {
          actualKilledId = sub.id;
          mayorSubstituted = true;
        }
      } else {
        actualKilledId = targetId;
      }
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !effective,
      abilityResult: {
        targetId,
        killed: effective && !blocked && actualKilledId !== null,
        killedPlayerId: actualKilledId,
        applied: effective,
        blocked,
        blockedByDrunkOrPoison: !effective,
        blockReason,
        mayorSubstituted,
        taowuSubstituted: false,
        isFirstNight: false,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (!r) return ctx;

  const nightCount = Number(ctx.snapshot.nightCount ?? 1);
  const leechId = ctx.actionNode.seatId;

  if (r.isFirstNight) {
    if (!r.applied || r.hostId == null) {
      return {
        ...ctx,
        snapshot: {
          ...ctx.snapshot,
          _abilityResults: {
            ...((ctx.snapshot as any)._abilityResults ?? {}),
            lleech: r,
          },
        },
        meta: { ...ctx.meta, lleechResult: r },
      };
    }

    const updatedSeats = (ctx.snapshot.seats ?? []).map((s: any) => {
      const cleanedEffects = (s.statusEffects ?? []).filter(
        (e: any) => e?.source !== "leech"
      );
      const cleanedDetails = (s.statusDetails ?? []).filter(
        (d: any) => !(typeof d === "string" && d.includes("痢蛭"))
      );
      if (s.id !== r.hostId) {
        return cleanedEffects.length === (s.statusEffects ?? []).length &&
          cleanedDetails.length === (s.statusDetails ?? []).length
          ? s
          : {
              ...s,
              statusEffects: cleanedEffects,
              statusDetails: cleanedDetails,
              isPoisoned: cleanedEffects.some(
                (e: any) => e?.type === "poisoned"
              ),
            };
      }
      return {
        ...s,
        isPoisoned: true,
        statusEffects: [
          ...cleanedEffects,
          { type: "poisoned", source: "leech", sourceSeatId: leechId },
          { type: "leech_host", source: "leech", sourceSeatId: leechId },
        ],
        statusDetails: [...cleanedDetails, "痢蛭宿主（中毒）"],
      };
    });

    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        seats: updatedSeats,
        lleechHost: r.hostId,
        leechId,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          lleech: r,
        },
      },
      meta: { ...ctx.meta, lleechResult: r },
    };
  }

  // 非首夜：落库击杀或僵怖/受干扰记录
  if (r.blockedByDrunkOrPoison) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        lastKill: {
          demonId: leechId,
          targetId: null,
          demonRole: "leech",
          killed: false,
        },
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          lleech: r,
        },
      },
      meta: { ...ctx.meta, lleechResult: r },
    };
  }

  let updatedSeats = [...(ctx.snapshot.seats ?? [])] as any[];
  let taowuSaved = false;
  if (r.killed && r.killedPlayerId != null) {
    const victimIdx = updatedSeats.findIndex((s) => s.id === r.killedPlayerId);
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
          markedForDeath: true,
          diedAtNight: nightCount,
          killedBy: "leech",
          deathSource: r.mayorSubstituted ? "mayor_substitute" : "leech_kill",
          deathSourceSeatId: leechId,
        };
      }
    }
  } else if (r.targetId != null) {
    const targetSeat = updatedSeats.find((s) => s.id === r.targetId);
    if (targetSeat?.role?.id === "zombuul") {
      updatedSeats = updatedSeats.map((s) =>
        s.id === r.targetId
          ? { ...s, zombuulNightSaved: true, zombuulSavedSource: "leech" }
          : s
      );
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
      seats: updatedSeats,
      lastKill: {
        demonId: leechId,
        targetId: finalResult.killed ? finalResult.killedPlayerId : null,
        demonRole: "leech",
        killed: Boolean(finalResult.killed),
      },
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        lleech: finalResult,
      },
    },
    meta: {
      ...ctx.meta,
      abilityResult: finalResult,
      lleechResult: finalResult,
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const tag = ctx.meta.isCorrupted ? "【受干扰】" : "";
  let log: string;
  let prompt: string;

  if (r?.isFirstNight) {
    const hostLabel = r?.selectedHostId != null ? `${r.selectedHostId + 1}号` : "无";
    log = r?.applied
      ? `[痢蛭] 首夜寄生 ${hostLabel}，宿主中毒且与痢蛭共生`
      : `[痢蛭]${tag} 首夜选择 ${hostLabel}，但因醉酒/中毒寄生未生效`;
    prompt = `唤醒${ctx.actionNode.seatId + 1}号【痢蛭】，选择一名存活玩家作为宿主（中毒，宿主死亡前痢蛭不死）。`;
  } else {
    const targetLabel = r?.targetId != null ? `${r.targetId + 1}号` : "无";
    if (r?.blockedByDrunkOrPoison) {
      log = `[痢蛭]${tag} 选择 ${targetLabel}，因醉酒/中毒未造成击杀`;
    } else if (r?.killed && r?.killedPlayerId != null) {
      log = `[痢蛭] 击杀 ${r.killedPlayerId + 1}号${r.mayorSubstituted ? "（镇长替死）" : ""}`;
    } else {
      log = `[痢蛭] 选择 ${targetLabel}，${r?.blockReason ?? "未造成死亡"}`;
    }
    prompt = `唤醒${ctx.actionNode.seatId + 1}号【痢蛭】，选择一名玩家使其死亡。`;
  }

  console.log(log);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt,
      abilityLog: log,
      displayInfo: {
        type: "lleech_action",
        hostId: r?.hostId ?? null,
        killedPlayerId: r?.killedPlayerId ?? null,
        killed: Boolean(r?.killed),
        isCorrupted: Boolean(ctx.meta.isCorrupted),
        log,
      },
    },
  };
};

export const lleechAbility = createRoleAbility({
  roleId: "leech",
  effectSemantics: "kill",
  abilityId: "lleech_host",
  abilityName: "宿主寄生与夜杀",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 27,
  otherNightPriority: 57,
  firstNightOnly: false,
  wakePromptId: "role.lleech.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
