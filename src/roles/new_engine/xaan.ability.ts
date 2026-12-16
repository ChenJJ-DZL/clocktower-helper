/**
 * 限（Xaan）新引擎技能实现
 *
 * 【角色能力】"在等同于初始外来者数量的夜晚，所有镇民玩家中毒直到下个黄昏。[外来者数量任意]"
 */
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import {
  applyXaanDoomPoison,
  resolveXaanNightPoison,
} from "../../utils/xaanRule";
import {
  AbilityTriggerTiming,
  commonPreCheckAlive,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  return commonPreCheckAlive(ctx);
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const effective = ctx.meta.abilityEffective !== false;
  if (!effective) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        abilityResult: {
          triggered: false,
          effective: false,
          nightCount: ctx.snapshot.nightCount ?? 1,
          initialOutsiderCount: 0,
          xaanSeatId: null,
          targetTownsfolkIds: [],
        },
      },
    };
  }

  const seats = Array.isArray(ctx.snapshot?.seats) ? ctx.snapshot.seats : [];
  const initialSeats = Array.isArray(ctx.snapshot?.initialSeats)
    ? ctx.snapshot.initialSeats
    : undefined;
  const nightCount = ctx.snapshot?.nightCount ?? 1;
  const explicitInitialOutsiderCount =
    typeof ctx.snapshot?.initialOutsiderCount === "number"
      ? ctx.snapshot.initialOutsiderCount
      : undefined;

  const resolution = resolveXaanNightPoison({
    seats,
    initialSeats,
    nightCount,
    explicitInitialOutsiderCount,
    skipDisableCheck: ctx.meta.abilityEffective === true,
  });

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        ...resolution,
        effective: true,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const result = ctx.meta.abilityResult;
  if (!result?.triggered) {
    return { ...ctx, meta: { ...ctx.meta, xaanResult: result } };
  }

  const seats = Array.isArray(ctx.snapshot?.seats) ? ctx.snapshot.seats : [];
  const initialSeats = Array.isArray(ctx.snapshot?.initialSeats)
    ? ctx.snapshot.initialSeats
    : undefined;
  const nightCount = ctx.snapshot?.nightCount ?? 1;
  const explicitInitialOutsiderCount =
    typeof ctx.snapshot?.initialOutsiderCount === "number"
      ? ctx.snapshot.initialOutsiderCount
      : undefined;

  const applied = applyXaanDoomPoison(seats, initialSeats, nightCount, {
    explicitInitialOutsiderCount,
    skipDisableCheck: true,
  });

  const nextStatusEffects = {
    ...(ctx.snapshot.statusEffects || {}),
  };
  for (const [sidStr, effects] of Object.entries(applied.statusEffectsPatch)) {
    nextStatusEffects[Number(sidStr)] = effects;
  }

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: applied.seats,
      statusEffects: nextStatusEffects,
    },
    meta: {
      ...ctx.meta,
      xaanResult: result,
    },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const res = ctx.meta.abilityResult;
  const log = res?.triggered
    ? `[Xaan] 第 ${res.nightCount} 夜大限将至：${res.targetTownsfolkIds.length} 名镇民中毒至下个黄昏`
    : "[Xaan] 本夜未触发大限将至";
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityLog: log,
    },
  };
};

export const xaanAbility = createRoleAbility({
  roleId: "xaan",
  abilityId: "xaan_doom_poison",
  abilityName: "大限将至",
  triggerTiming: [AbilityTriggerTiming.PASSIVE],
  effectSemantics: "poison",
  firstNightPriority: null,
  otherNightPriority: null,
  firstNightOnly: false,
  wakePromptId: "",
  targetConfig: { min: 0, max: 0, allowSelf: false, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
