/**
 * 堤丰之首（Lord of Typhon）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家：他死亡。[邪恶角色全部邻座，你靠近正中，+1爪牙，-或+任意数量外来者]"
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { isSeatAlive } from "../../utils/seatAlive";
import { isImmuneToDemonKill, isSeatProtected } from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const abilityEffective = ctx.meta.abilityEffective ?? true;
  const isFirstNight =
    (ctx.snapshot.nightCount ?? 1) === 1 ||
    ctx.snapshot.gamePhase === "firstNight";
  const extraMinions = ctx.storytellerInput?.typhonExtraMinions ?? 2;

  if (isFirstNight) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: !abilityEffective,
        abilityResult: {
          typhonActive: true,
          extraMinions,
          isFirstNightSetup: true,
          killed: false,
        },
      },
    };
  }

  const targetId =
    ctx.targetIds?.[0] ??
    ctx.actionNode.targetIds?.[0] ??
    ctx.storytellerInput?.targetSeatId ??
    null;

  if (targetId === null || targetId === undefined) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "堤丰之首未选择击杀目标",
      meta: {
        ...ctx.meta,
        isCorrupted: !abilityEffective,
      },
    };
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      isCorrupted: !abilityEffective,
      abilityResult: {
        typhonActive: true,
        extraMinions,
        targetId,
        killed: false,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const abilityEffective = ctx.meta.abilityEffective ?? true;

  if (r?.isFirstNightSetup || r?.targetId == null || !abilityEffective) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        typhonActive: r?.typhonActive ?? true,
        typhonExtraMinions: r?.extraMinions ?? 2,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          typhon: r,
        },
      },
      meta: { ...ctx.meta, typhonResult: r },
    };
  }

  const seats = ctx.snapshot.seats ?? [];
  const targetSeat = seats.find((s: any) => s.id === r.targetId);
  const aliveCount = seats.filter((s: any) => isSeatAlive(s)).length;
  const isProtected = isSeatProtected(targetSeat);
  const isImmune = isImmuneToDemonKill(targetSeat, true, aliveCount, seats);
  const zombuulPretend =
    targetSeat?.role?.id === "zombuul" && !(targetSeat as any)?.zombuulTrulyDead;
  let updatedSeats = [...seats];
  let taowuSaved = false;
  let shouldKill =
    isSeatAlive(targetSeat) && !isProtected && !isImmune && !zombuulPretend;
  if (shouldKill && isTaowuSeat(targetSeat)) {
    const sub = tryTaowuSubstitute(updatedSeats, targetSeat);
    if (sub.saved) {
      updatedSeats = sub.seats;
      taowuSaved = true;
      shouldKill = false;
    }
  }

  const updatedResult = {
    ...r,
    actualVictimId: shouldKill ? r.targetId : null,
    taowuSubstituted: taowuSaved,
    killed: shouldKill,
  };
  if (shouldKill) {
    updatedSeats = updatedSeats.map((s: any) =>
      s.id === r.targetId
        ? {
            ...s,
            isDead: true,
            markedForDeath: true,
            diedAtNight: ctx.snapshot.nightCount,
            deathSource: "lord_of_typhon_kill",
            deathSourceSeatId: ctx.actionNode.seatId,
          }
        : s
    );
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      typhonActive: true,
      typhonExtraMinions: r?.extraMinions ?? 2,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        typhon: updatedResult,
      },
    },
    meta: {
      ...ctx.meta,
      abilityResult: updatedResult,
      typhonResult: updatedResult,
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const extraMinions = r?.extraMinions ?? 2;
  const seatNo = ctx.actionNode.seatId + 1;
  if (r?.isFirstNightSetup || r?.targetId == null) {
    const log = `[堤丰之首] 已激活：额外${extraMinions}名爪牙，邪恶玩家连座`;
    console.log(log);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        prompt: `${seatNo}号【堤丰之首】：设置生效（邪恶连座）。`,
        abilityLog: log,
      },
    };
  }

  const playerFacingLog = `你选择了【${r.targetId + 1}号】`;
  const abilityLog = r.killed
    ? `[堤丰之首] ${seatNo}号击杀了 ${r.targetId + 1}号玩家`
    : `[堤丰之首] ${seatNo}号选择了 ${r.targetId + 1}号玩家（未造成死亡）`;
  console.log(abilityLog);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${seatNo}号【堤丰之首】，选择一名玩家：他死亡。`,
      abilityLog,
      displayInfo: {
        type: "lord_of_typhon_kill",
        targetId: r.targetId,
        killed: Boolean(r.killed),
        isCorrupted: ctx.meta.isCorrupted ?? false,
        log: abilityLog,
        playerFacingLog,
      },
    },
  };
};

export const lord_of_typhonAbility = createRoleAbility({
  roleId: "lord_of_typhon",
  effectSemantics: "kill",
  abilityId: "lord_of_typhon_passive",
  abilityName: "邪恶连座与击杀",
  triggerTiming: [
    AbilityTriggerTiming.PASSIVE,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: null,
  otherNightPriority: 55,
  firstNightOnly: false,
  otherNightOnly: true,
  wakePromptId: "role.lord_of_typhon.wake",
  targetConfig: {
    min: 1,
    max: 1,
    allowSelf: true,
    allowDead: true,
  },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
