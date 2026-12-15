/**
 * 瘟疫医生（Plague Doctor）死后「说书人获得一个爪牙能力」代行结算
 * ────────────────────────────────────────────────────────────────
 * 官方：「当你死亡时，说书人会获得一个爪牙能力。」
 *
 * 数据面：瘟疫医生死亡时 `plague_doctor.ability` 把获得的能力写到其座位
 *   `storytellerGrantedMinion` / `storytellerGrantedMinionName`（座位字段可持久化）。
 * 执行面（本文件）：说书人通过控制台入口选定目标后，复用新引擎标准能力管道
 *   `runAbilityPipeline` 执行该爪牙能力，并把快照中的座位变更合并回 React 座位表。
 *
 * 关键口径：
 *   · 行动者为「说书人」而非座位 ⇒ 管道上下文把瘟疫医生座位临时视为存活以通过
 *     `commonPreCheckAlive`（能力已归属说书人，官方明确死亡/醉酒不剥夺）；
 *     结算合并时**保留瘟疫医生座位本身的死亡状态与原始角色**，只回写其他座位变更。
 *   · 不使用 `executeViaNewEngine`（依赖夜序队列/弹窗上下文），改为纯异步函数，
 *     可在日间/夜间任意时刻由 UI 调用，也便于单测直接驱动。
 */
import type { GamePhase, Role, Seat } from "../../app/data";
import { getAbilityForRole } from "../roles/new_engine/abilityRegistry";
import { runAbilityPipeline } from "./middlewarePipeline";
import type { MiddlewareContext } from "./middlewareTypes";

export interface PlagueDoctorMinionInput {
  seats: Seat[];
  roles: Role[];
  /** 死亡瘟疫医生座位号（能力持有标记所在） */
  sourceSeatId: number;
  /** 获得的爪牙角色 id（如 poisoner） */
  minionRoleId: string;
  targetIds: number[];
  storytellerInput?: Record<string, any>;
  gamePhase: GamePhase;
  nightCount: number;
  vortoxWorld?: boolean;
}

export interface PlagueDoctorMinionResult {
  success: boolean;
  abortReason?: string;
  abilityResult?: any;
  abilityLog?: string;
  displayInfo?: any;
  /** 合并后的座位表（失败时为原样） */
  seats: Seat[];
}

export function getPlagueDoctorMinionTargetConfig(minionRoleId: string) {
  const ability = getAbilityForRole(minionRoleId);
  return (
    ability?.targetConfig ?? {
      min: 1,
      max: 1,
      allowSelf: false,
      allowDead: false,
    }
  );
}

export async function executePlagueDoctorMinionAbility(
  input: PlagueDoctorMinionInput
): Promise<PlagueDoctorMinionResult> {
  const ability = getAbilityForRole(input.minionRoleId);
  if (!ability) {
    return {
      success: false,
      abortReason: `爪牙角色 ${input.minionRoleId} 没有新引擎能力`,
      seats: input.seats,
    };
  }

  const sourceSeat = input.seats.find((s) => s.id === input.sourceSeatId);
  if (!sourceSeat) {
    return {
      success: false,
      abortReason: "未找到获取该爪牙能力的瘟疫医生座位",
      seats: input.seats,
    };
  }

  // 行动者临时以「存活 + 无干扰」进入管道；结算后原座位死亡状态原样保留
  const runSeats: any[] = input.seats.map((s: any) => {
    const base = {
      ...s,
      statusEffects: [...(s.statusEffects ?? [])],
    };
    if (s.id !== input.sourceSeatId) return base;
    return {
      ...base,
      isDead: false,
      hasAbilityEvenDead: true,
      isDrunk: false,
      isPoisoned: false,
      statusEffects: (base.statusEffects ?? []).filter(
        (e: any) => e?.type !== "drunk" && e?.type !== "poisoned"
      ),
    };
  });

  const grantedRoleName =
    input.roles.find((r) => r.id === input.minionRoleId)?.name ??
    input.minionRoleId;
  const roleName = `${input.sourceSeatId + 1}号-${grantedRoleName}`;
  const middlewareContext: MiddlewareContext = {
    snapshot: {
      nightCount: input.nightCount ?? 0,
      seats: runSeats,
      statusEffects: {},
      gamePhase: input.gamePhase,
      todayExecutedId: null,
      globalEffects: { vortoxWorld: !!input.vortoxWorld },
      vortoxWorld: !!input.vortoxWorld,
      isVortoxWorld: !!input.vortoxWorld,
    } as any,
    actionNode: {
      seatId: input.sourceSeatId,
      roleId: input.minionRoleId,
      roleName,
      priority: 0,
      isFirstNightOnly: false,
      abilityId: ability.abilityId ?? `${input.minionRoleId}_ability`,
      wakeMessage: "",
      firstNightPriority: null,
      otherNightPriority: null,
      targetIds: input.targetIds ?? [],
      processed: false,
      success: false,
      meta: {},
    },
    targetIds: input.targetIds ?? [],
    storytellerInput: input.storytellerInput ?? {},
    meta: {},
    aborted: false,
    preview: false,
  };

  try {
    const ctx = await runAbilityPipeline(ability, middlewareContext);
    if (ctx.meta._preCheckAborted || ctx.aborted) {
      return {
        success: false,
        abortReason:
          ctx.abortReason ?? (ctx.meta._abortReason as string) ?? "管道中止",
        seats: input.seats,
      };
    }

    const updatedSeatsRaw = (ctx.snapshot as any).seats as any[] | undefined;
    let seats = input.seats;
    if (Array.isArray(updatedSeatsRaw)) {
      const byId = new Map(updatedSeatsRaw.map((s) => [s.id, s]));
      seats = input.seats.map((orig: any) => {
        // 瘟疫医生座位保留原始状态（死亡事实与角色），说书人只是代使能力
        if (orig.id === input.sourceSeatId) return orig;
        const u = byId.get(orig.id);
        if (!u) return orig;
        const effects: any[] = u.statusEffects ?? [];
        const hasPoison = effects.some((e: any) => e.type === "poisoned");
        const hasDrunk = effects.some((e: any) => e.type === "drunk");
        const hasProtect = effects.some((e: any) => e.type === "protected");
        const next: any = {
          ...orig,
          ...u,
          id: orig.id,
          statusEffects: effects,
          isPoisoned: hasPoison,
          isDrunk: hasDrunk,
          isProtected: hasProtect,
          statusDetails: Array.from(
            new Set([
              ...(orig.statusDetails ?? []),
              ...(u.statusDetails ?? []),
            ])
          ),
        };
        return next as Seat;
      });
    }

    return {
      success: true,
      abilityResult: ctx.meta.abilityResult,
      abilityLog:
        (ctx.meta.abilityLog as string | undefined) ??
        (ctx.meta.displayInfo as any)?.log,
      displayInfo: ctx.meta.displayInfo,
      seats,
    };
  } catch (err) {
    return {
      success: false,
      abortReason: `执行异常: ${(err as Error)?.message ?? String(err)}`,
      seats: input.seats,
    };
  }
}
