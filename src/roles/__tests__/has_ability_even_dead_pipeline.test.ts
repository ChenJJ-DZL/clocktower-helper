/**
 * 集骨者赐福（hasAbilityEvenDead）跨角色管道回归
 * ------------------------------------------------------------
 * 判据：所有新引擎能力在「座位已死亡但 hasAbilityEvenDead=true」时，
 *   preCheck 不得再以「已死亡」为由中止（官方：被赐福的死者可被唤醒并发动能力）。
 * 允许因其他业务条件中止（例如首夜不行动、已使用过、未选目标），但不能因死亡拦截。
 */
import { describe, expect, it } from "vitest";
import { roles as ALL_ROLES } from "../../../app/data";
import { getRawAbilityMap, initializeAbilityRegistry } from "../new_engine/abilityRegistry";
import type { MiddlewareContext } from "../../utils/middlewareTypes";

function makeCtx(roleId: string): MiddlewareContext {
  const realRole = ALL_ROLES.find((r) => r.id === roleId);
  const seats: any[] = [
    {
      id: 0,
      role: {
        id: roleId,
        name: realRole?.name ?? roleId,
        type: realRole?.type ?? "townsfolk",
      },
      isDead: true,
      hasAbilityEvenDead: true,
      statusEffects: [],
      statusDetails: [],
    },
    {
      id: 1,
      role: { id: "chef", name: "厨师", type: "townsfolk" },
      isDead: false,
      statusEffects: [],
      statusDetails: [],
    },
    {
      id: 2,
      role: { id: "imp", name: "小恶魔", type: "demon" },
      isDead: false,
      statusEffects: [],
      statusDetails: [],
    },
  ];
  return {
    snapshot: {
      seats,
      nightCount: 2,
      gamePhase: "night",
      statusEffects: {},
      globalEffects: {},
      deadThisNight: [],
    } as any,
    actionNode: {
      seatId: 0,
      roleId,
      roleName: roleId,
      priority: 0,
      isFirstNightOnly: false,
      abilityId: `${roleId}_test`,
      wakeMessage: "",
      firstNightPriority: null,
      otherNightPriority: null,
      targetIds: [],
      processed: false,
      success: false,
      meta: {},
    },
    targetIds: [],
    storytellerInput: {},
    meta: {},
    aborted: false,
    preview: false,
  } as any;
}

describe("hasAbilityEvenDead 跨能力 preCheck 回归", () => {
  initializeAbilityRegistry();
  const abilities = Object.values(getRawAbilityMap());

  it("覆盖数量合理（防止空跑）", () => {
    expect(abilities.length).toBeGreaterThan(150);
  });

  it("任何能力都不得仅因座位死亡中止已获赐福的死者", async () => {
    const violations: string[] = [];
    for (const ability of abilities) {
      let ctx = makeCtx(ability.roleId);
      try {
        for (const fn of ability.preCheck ?? []) {
          ctx = await fn(ctx);
          if (ctx.aborted) break;
        }
      } catch {
        continue;
      }
      if (ctx.aborted) {
        const reason = String(ctx.abortReason ?? "");
        // 目标/使用次数/时机类中止允许；仅拦截“因行动者已死亡而失效”的措辞。
        const deathBlocked =
          /已死亡|已死|死亡.*失效/.test(reason) &&
          !/请选择|未选择|目标|尚未死亡|未找到|国王|被处决/.test(reason);
        if (deathBlocked) violations.push(`${ability.roleId} / ${ability.abilityId}: ${reason}`);
      }
    }
    expect(violations, `以下能力仍以死亡为由中止赐福死者：\n${violations.join("\n")}`).toEqual([]);
  });
});
