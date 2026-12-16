/**
 * 小怪宝（Lil' Monsta）新引擎技能实现
 *
 * 【官方角色能力】"每个夜晚，所有爪牙要秘密决定由哪名玩家来照看小怪宝并且“是恶魔”。每个夜晚*，可能会有一名玩家死亡。[+1爪牙]"
 *
 * - 每个夜晚（含首夜）：所有非提线木偶爪牙共同决定谁照看小怪宝（`lilMonstaHolder`）；
 *   持有者在座位上标记 `isLilMonstaHolder = true` 与 `"is_lil_monsta"`，被处决时按恶魔死亡结算。
 * - 除首个夜晚外（nightCount >= 2）：说书人决定今晚是否有一名玩家死亡（`killTargetId`），
 *   遵守士兵免疫、僧侣/旅店老板/茶艺师保护与镇长弹刀。
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { MARIONETTE_NO_WAKE_NOTE } from "../../utils/roleFlags";
import {
  hasAliveLilMonstaHolder,
  isSeatAlive,
} from "../../utils/seatAlive";
import {
  getDemonKillImmunityType,
  isImmuneToDemonKill,
  isSeatProtected,
  resolveMayorDemonKill,
} from "../../utils/soldierImmunity";
import { isTaowuSeat, tryTaowuSubstitute } from "../../utils/taowuImmunity";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  // 小怪宝作为团队共同照看的标记：
  // 1) 原占位玩家存活时正常行动；
  // 2) 原占位玩家已死亡但仍有其他存活玩家照看小怪宝（或持有死后保留能力/includeDead）时继续行动；
  // 3) 若小怪宝占位已死且场上再无存活照看者，则能力失效中止（满足 I3 死亡能力拦截）。
  const seats = (ctx.snapshot.seats ?? []) as any[];
  const actor = seats.find((s) => s.id === ctx.actionNode.seatId);
  if (!actor) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "未找到小怪宝行动座位，能力失效",
    };
  }
  const allowedDead =
    Boolean((actor as any).hasAbilityEvenDead) ||
    Boolean((ctx.snapshot as any).includeDead) ||
    hasAliveLilMonstaHolder(seats, actor.id);
  if (!isSeatAlive(actor) && !allowedDead) {
    return {
      ...ctx,
      aborted: true,
      abortReason: "小怪宝持有者已死亡，能力失效",
    };
  }
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const holderIdRaw =
    (ctx.storytellerInput as any)?.lilMonstaHolder ?? ctx.targetIds?.[0];
  const holderId =
    typeof holderIdRaw === "number" && Number.isFinite(holderIdRaw)
      ? holderIdRaw
      : undefined;

  const isFirstNight = Boolean(
    ctx.snapshot.isFirstNight || Number(ctx.snapshot.nightCount ?? 1) === 1
  );
  const rawKillTargetId = (ctx.storytellerInput as any)?.killTargetId as
    | number
    | null
    | undefined;
  const effective = ctx.meta.abilityEffective !== false;

  let actualKilledId: number | null = null;
  let originalTargetId: number | null = null;
  let isBlocked = false;
  let isRedirected = false;
  let killReason = isFirstNight ? "首夜不产生恶魔击杀" : "说书人选择今夜平安夜";

  if (!isFirstNight && rawKillTargetId != null) {
    originalTargetId = rawKillTargetId;
    const seats = ctx.snapshot.seats ?? [];
    const target = seats.find((s: any) => s.id === rawKillTargetId);
    if (!effective) {
      isBlocked = true;
      killReason = "能力处于受干扰（失效）状态，未造成死亡";
    } else if (!target || !isSeatAlive(target)) {
      isBlocked = true;
      killReason = "目标无效或已死亡";
    } else if (isSeatProtected(target)) {
      isBlocked = true;
      killReason = "目标受到保护（protected），免于死亡";
    } else if (isImmuneToDemonKill(target, true, undefined, seats)) {
      const immType = getDemonKillImmunityType(target);
      isBlocked = true;
      killReason = `目标受到保护（${immType}），免于死亡`;
    } else if (
      target.role?.id === "zombuul" &&
      !(target as any).zombuulTrulyDead
    ) {
      isBlocked = true;
      killReason = "目标为僵怖首次免死";
    } else {
      const mayorResult = resolveMayorDemonKill(
        seats,
        target,
        undefined,
        undefined,
        ctx.storytellerInput?.mayorSubstituteId,
        `mayorKill|${(ctx.snapshot as any)?.nightCount ?? 0}|lil_monsta`
      );
      if (mayorResult.substituted && mayorResult.substituteSeat) {
        actualKilledId = mayorResult.substituteSeat.id;
        isRedirected = true;
        killReason = "镇长转嫁伤害至替代目标";
      } else {
        actualKilledId = rawKillTargetId;
        killReason = "小怪宝夜杀成功";
      }
    }
  }

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        holderId: holderId ?? null,
        hasHolder: holderId !== undefined,
        killedPlayerId: actualKilledId,
        originalTargetId,
        isBlocked,
        isRedirected,
        killReason,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const hasHolder = Boolean(r?.hasHolder && r?.holderId != null);
  const holderId: number | null = hasHolder
    ? r.holderId
    : ((ctx.snapshot as any).lilMonstaHolder ?? null);
  const killedId: number | null = r?.killedPlayerId ?? null;
  const nightCount = Number(ctx.snapshot.nightCount ?? 1);

  if (!hasHolder && killedId == null) {
    return ctx;
  }

  let nextSeats = [...(ctx.snapshot.seats ?? [])];
  let taowuSaved = false;
  if (killedId != null) {
    const victimSeat = nextSeats.find((s: any) => s.id === killedId);
    if (victimSeat && isTaowuSeat(victimSeat)) {
      const sub = tryTaowuSubstitute(nextSeats, victimSeat);
      if (sub.saved) {
        nextSeats = sub.seats;
        taowuSaved = true;
      }
    }
  }
  const effectiveKilledId = taowuSaved ? null : killedId;
  const updatedSeats = nextSeats.map((s: any) => {
    let next = s;
    if (hasHolder) {
      const isHolder = s.id === holderId;
      const cleanedDetails = (s.statusDetails || []).filter(
        (d: any) =>
          typeof d === "string" && d !== "照看小怪宝" && d !== "is_lil_monsta"
      );
      next = {
        ...next,
        isLilMonstaHolder: isHolder,
        statusDetails: isHolder
          ? [...cleanedDetails, "is_lil_monsta", "照看小怪宝"]
          : cleanedDetails,
      };
    }
    if (effectiveKilledId != null && s.id === effectiveKilledId && isSeatAlive(next)) {
      next = {
        ...next,
        isDead: true,
        markedForDeath: true,
        diedAtNight: nightCount,
        deathSource: "lil_monsta",
        deathSourceSeatId: ctx.actionNode.seatId,
      };
    }
    return next;
  });

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: updatedSeats,
      lilMonstaHolder: holderId,
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        lilMonsta: r,
      },
    },
    meta: { ...ctx.meta, lilMonstaResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  const holderLabel = r?.holderId != null ? `${r.holderId + 1}号` : "无";
  const killLabel =
    r?.killedPlayerId != null
      ? `，今晚死亡目标：${r.killedPlayerId + 1}号`
      : r?.isBlocked
        ? `（${r.killReason}）`
        : "";
  const log = `[小怪宝] 照看者：${holderLabel}${killLabel}`;
  const playerFacingLog =
    r?.holderId != null
      ? `今晚由【${holderLabel}】照看小怪宝。`
      : "小怪宝行动已完成。";
  console.log(log);

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt:
        `邪恶阵营选择谁照看【小怪宝】并且“是恶魔”。（当前照看者：${holderLabel}）` +
        MARIONETTE_NO_WAKE_NOTE +
        " 提线木偶不参与这次共同决定。",
      abilityLog: log,
      displayInfo: {
        type: "lil_monsta_action",
        holderId: r?.holderId ?? null,
        killedPlayerId: r?.killedPlayerId ?? null,
        isBlocked: Boolean(r?.isBlocked),
        log,
        playerFacingLog,
        storytellerCorrection: r?.isBlocked ? r.killReason : undefined,
      },
    },
  };
};

export const lil_monstaAbility = createRoleAbility({
  roleId: "lil_monsta",
  effectSemantics: "info",
  abilityId: "lil_monsta_pass",
  abilityName: "照看小怪宝",
  triggerTiming: [
    AbilityTriggerTiming.FIRST_NIGHT,
    AbilityTriggerTiming.EVERY_NIGHT,
  ],
  firstNightPriority: 32,
  otherNightPriority: 45,
  firstNightOnly: false,
  wakePromptId: "role.lil_monsta.wake",
  targetConfig: {
    min: 0,
    max: 0,
    allowSelf: false,
    allowDead: false,
  },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
