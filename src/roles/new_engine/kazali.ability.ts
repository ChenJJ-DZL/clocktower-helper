/**
 * 卡扎力（Kazali）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家：他死亡。[由你决定谁是什么爪牙，-或+任意数量外来者]"
 */
import { roles as appRoles } from "../../../app/data";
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

  if (isFirstNight) {
    const replacements = ctx.storytellerInput?.kazaliReplacements as
      | Array<{ minionSeatId: number; targetDemonId: string }>
      | undefined;

    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        isCorrupted: !abilityEffective,
        abilityResult: {
          isFirstNightSetup: true,
          replacements: replacements ?? [],
          hasReplacement: (replacements?.length ?? 0) > 0,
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
      abortReason: "卡扎力未选择击杀目标",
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
        isFirstNightSetup: false,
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

  if (r?.isFirstNightSetup) {
    if (!r?.hasReplacement || !abilityEffective) return ctx;
    const updatedSeats = [...ctx.snapshot.seats];

    for (const rep of r.replacements) {
      const idx = updatedSeats.findIndex((s: any) => s.id === rep.minionSeatId);
      if (idx !== -1) {
        const matched = appRoles.find((x) => x.id === rep.targetDemonId);
        updatedSeats[idx] = {
          ...updatedSeats[idx],
          role: matched
            ? { ...matched }
            : {
                ...(updatedSeats[idx].role ?? {}),
                id: rep.targetDemonId,
                type: "minion",
                name: rep.targetDemonId,
              },
          roleId: rep.targetDemonId,
          roleType: matched?.type ?? "minion",
          isEvilConverted: true,
          isGoodConverted: false,
          statusDetails: [
            ...(updatedSeats[idx].statusDetails ?? []),
            `被卡扎利变为(${matched?.name ?? rep.targetDemonId})`,
          ],
        };
      }
    }

    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        seats: updatedSeats,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          kazali: r,
        },
      },
      meta: { ...ctx.meta, kazaliResult: r },
    };
  }

  if (r?.targetId == null || !abilityEffective) {
    return {
      ...ctx,
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          kazali: r,
        },
      },
      meta: { ...ctx.meta, kazaliResult: r },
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
            deathSource: "kazali_kill",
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
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        kazali: updatedResult,
      },
    },
    meta: {
      ...ctx.meta,
      abilityResult: updatedResult,
      kazaliResult: updatedResult,
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const seatNo = ctx.actionNode.seatId + 1;
  if (r?.isFirstNightSetup || r?.targetId == null) {
    const count = r?.replacements?.length ?? 0;
    const labels = (r?.replacements ?? [])
      .map((rep: any) => {
        const name =
          appRoles.find((x) => x.id === rep.targetDemonId)?.name ??
          rep.targetDemonId;
        return `${rep.minionSeatId + 1}号→${name}`;
      })
      .join("、");
    const log = `[卡扎利] 首夜爪牙指定完成（${count}名）：${labels || "沿用当前爪牙配置"}`;
    console.log(log);
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        prompt: `唤醒${seatNo}号【卡扎利】，在首夜指定爪牙归属。`,
        abilityLog: log,
        displayInfo: {
          type: "kazali_setup",
          log,
          isCorrupted: ctx.meta.isCorrupted ?? false,
        },
      },
    };
  }

  const playerFacingLog = `你选择了【${r.targetId + 1}号】`;
  const abilityLog = r.killed
    ? `[卡扎利] ${seatNo}号击杀了 ${r.targetId + 1}号玩家`
    : `[卡扎利] ${seatNo}号选择了 ${r.targetId + 1}号玩家（未造成死亡）`;
  console.log(abilityLog);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${seatNo}号【卡扎利】，选择一名玩家：他死亡。`,
      abilityLog,
      displayInfo: {
        type: "kazali_kill",
        targetId: r.targetId,
        killed: Boolean(r.killed),
        isCorrupted: ctx.meta.isCorrupted ?? false,
        log: abilityLog,
        playerFacingLog,
      },
    },
  };
};

export const kazaliAbility = createRoleAbility({
  roleId: "kazali",
  effectSemantics: "kill",
  abilityId: "kazali_replace",
  abilityName: "爪牙指定与击杀",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 9,
  otherNightPriority: 60,
  firstNightOnly: false,
  wakePromptId: "role.kazali.wake",
  targetConfig: {
    min: 0,
    max: 1,
    allowSelf: true,
    allowDead: true,
  },
  preCheck: [commonPreCheckAlive],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
