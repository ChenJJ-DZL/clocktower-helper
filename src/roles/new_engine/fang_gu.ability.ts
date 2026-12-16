/**
 * 方古（Fang Gu）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家：他死亡。
 *   如果该玩家是外来者，他变成方古且不死亡。在你死后你变成死亡的方古。
 *   [+1外来者]"
 *
 * 每夜杀一人。如目标是外来者，目标变成方古且不死亡。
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
  const seats = ctx.snapshot.seats ?? [];
  const target =
    targetId != null
      ? seats.find((s: any) => s.id === targetId)
      : null;
  const isOutsider = target?.role?.type === "outsider";
  const hasAlreadyJumped = !!(ctx.snapshot as any).fangGuHasJumped;
  const isTargetAlive = target == null || isSeatAlive(target);
  const isProtected = isSeatProtected(target);
  const aliveCount = seats.filter((s: any) => isSeatAlive(s)).length;
  const isSoldierImmune = isImmuneToDemonKill(target, true, aliveCount, seats);
  const zombuulPretend =
    target?.role?.id === "zombuul" && !(target as any)?.zombuulTrulyDead;
  const blocked = isProtected || isSoldierImmune || zombuulPretend;
  const canJump = !blocked && isOutsider && isTargetAlive && !hasAlreadyJumped;

  let mayorSaved = false;
  let substituteId: number | null = null;
  let mayorResolution: any = null;

  if (target && !blocked && !canJump && isTargetAlive) {
    const mayorRes = resolveMayorDemonKill(
      seats,
      target,
      aliveCount,
      undefined,
      ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|fang_gu`
    );
    if (mayorRes.isMayor) {
      console.log(`[FangGu] ${mayorRes.logMessage}`);
      mayorResolution = mayorRes;
      if (mayorRes.substituted && mayorRes.substituteSeat) {
        mayorSaved = true;
        substituteId = mayorRes.substituteSeat.id;
      }
    }
  }

  const killed = !blocked && !canJump && isTargetAlive;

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
        becomesFangGu: canJump,
        isOutsider,
        targetWasDead: !isTargetAlive,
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
          demonRole: "fang_gu",
          killed: false,
        },
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          fang_gu: { ...r, blockedByDrunkOrPoison: true },
        },
      },
      meta: { ...ctx.meta, isCorrupted: true },
    };
  }

  if (r?.targetId == null) return ctx;
  const fangGuSeatId = ctx.actionNode.seatId;
  const actualKilledId = r?.mayorSaved ? r?.substituteId : r.targetId;
  let baseSeats = [...(ctx.snapshot.seats ?? [])];
  let taowuSaved = false;
  if (r.killed && !r.mayorSaved && !r.becomesFangGu) {
    const victimSeat = baseSeats.find((s: any) => s.id === actualKilledId);
    if (victimSeat && isTaowuSeat(victimSeat)) {
      const sub = tryTaowuSubstitute(baseSeats, victimSeat);
      if (sub.saved) {
        baseSeats = sub.seats;
        taowuSaved = true;
      }
    }
  }
  const effectiveKilled = r.killed && !taowuSaved;
  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      lastKill: {
        demonId: fangGuSeatId,
        targetId: effectiveKilled || r.becomesFangGu ? actualKilledId : null,
        demonRole: "fang_gu",
      },
      fangGuJump: r.becomesFangGu ? r.targetId : null,
      fangGuHasJumped: !!(ctx.snapshot as any).fangGuHasJumped || r.becomesFangGu,
      seats: baseSeats.map((seat: any) => {
        // 原方古（行动者）：跳变时死亡
        if (r.becomesFangGu && seat.id === fangGuSeatId && isSeatAlive(seat)) {
          return {
            ...seat,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            killedBy: "fang_gu_jump",
            deathSource: "fang_gu_jump",
            deathSourceSeatId: r.targetId,
          };
        }
        // 镇长替死：镇长存活
        if (r?.mayorSaved && seat.id === r.targetId) {
          return seat;
        }
        // 替死者替代死亡
        if (r?.substituteId != null && seat.id === r.substituteId) {
          return {
            ...seat,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            killedBy: "mayor_substitute",
            deathSource: "mayor_substitute",
            deathSourceSeatId: (ctx.actionNode as any)?.seatId ?? null,
          };
        }
        // 普通击杀（非外来者）：目标死亡
        if (seat.id === r.targetId && effectiveKilled && isSeatAlive(seat)) {
          return {
            ...seat,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            killedBy: "fang_gu",
            deathSource: "fang_gu_kill",
            deathSourceSeatId: fangGuSeatId,
          };
        }
        // 外来者变方古（不死亡）：只改角色，阵营转邪恶
        if (seat.id === r.targetId && r.becomesFangGu) {
          return {
            ...seat,
            role: {
              ...seat.role,
              id: "fang_gu",
              name: "方古",
              type: "demon",
            },
            isEvilConverted: true,
            isGoodConverted: false,
          };
        }
        return seat;
      }),
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        fang_gu: { ...r, fangGuSeatId, oldFangGuDied: r.becomesFangGu },
      },
    },
    meta: { ...ctx.meta, fangGuResult: { ...r, fangGuSeatId } },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const corrupted =
    ctx.meta.abilityEffective === false ||
    ctx.meta.isCorrupted === true ||
    r?.blockedByDrunkOrPoison === true;
  let action = "";
  if (corrupted) {
    action = "处于受干扰（中毒/醉酒）状态，今晚未造成死亡";
  } else if (r?.becomesFangGu) {
    action = "→ 外来者变方古（不死亡）";
  } else if (r?.mayorSaved && r?.substituteId != null) {
    action = `攻击了 ${r.targetId + 1} 号镇长，触发替死，由 ${r.substituteId + 1} 号替代死亡`;
  } else {
    action = `击杀${r?.targetId != null ? `${r.targetId + 1}号` : ""}`;
  }
  const log = `[FangGu] ${action}`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【方古】，选择一名玩家杀害。`,
      abilityLog: log,
    },
  };
};

export const fang_guAbility = createRoleAbility({
  roleId: "fang_gu",
  effectSemantics: "kill",
  abilityId: "fang_gu_kill",
  abilityName: "外来者猎杀",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 50,
  firstNightOnly: false,
  wakePromptId: "role.fang_gu.wake",
  targetConfig: { min: 1, max: 1, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
