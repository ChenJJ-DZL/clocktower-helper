/**
 * W0-5 · P3 官方实验角色（Tier 1–2）数据与核心能力契约
 * ======================================================================
 * 这 7 个角色此前只在 `abilityRegistry` / `nightOrder` 中存在，
 * `app/data.ts` 无定义、`roles/index.ts` 无 legacy 定义 ⇒ 前台不可见。
 * 本文件锁死「已接入」后的最小闭环：数据 / 注册 / 夜序 / 核心判据。
 */
import { describe, expect, it } from "vitest";
import { roles, scripts } from "../../../app/data";
import { getRoleDefinition } from "../../roles";
import { computeSetupComposition } from "../../utils/setupComposition";
import {
  getAbilityForRole,
  isRoleAbilitiesRegistered,
} from "../new_engine/abilityRegistry";
import { cultLeaderAbility } from "../new_engine/cult_leader.ability";
import { generalAbility } from "../new_engine/general.ability";
import { goblinAbility } from "../new_engine/goblin.ability";
import { night_watchmanAbility } from "../new_engine/night_watchman.ability";
import { ojoAbility } from "../new_engine/ojo.ability";
import { yaggababbleAbility } from "../new_engine/yaggababble.ability";
import { board, runRole } from "./_tbHarness";

const P3 = [
  { id: "ojo", type: "demon" },
  { id: "lil_monsta", type: "demon" },
  { id: "goblin", type: "minion" },
  { id: "night_watchman", type: "townsfolk" },
  { id: "general", type: "townsfolk" },
  { id: "cult_leader", type: "townsfolk" },
  { id: "yaggababble", type: "demon" },
] as const;

describe("P3 角色数据 / 注册 / 夜序", () => {
  it("app/data 有定义、type 正确，且不在任何内置剧本 roleIds 中", () => {
    for (const p of P3) {
      const role = roles.find((r) => r.id === p.id);
      expect(role, `${p.id} 应进入前台花名册`).toBeTruthy();
      expect(role!.type, `${p.id} type`).toBe(p.type);
      expect(role!.script, `${p.id} 应标记为实验性角色`).toBe("实验性角色");
      for (const s of scripts) {
        expect(
          (s.roleIds ?? []).includes(p.id),
          `${p.id} 不应进入内置剧本「${s.name}」的固定配比`
        ).toBe(false);
      }
    }
  });

  it("legacy RoleDefinition 与 abilityRegistry 均已注册", () => {
    for (const p of P3) {
      expect(
        getRoleDefinition(p.id),
        `${p.id} 缺少 legacy RoleDefinition`
      ).toBeTruthy();
      expect(isRoleAbilitiesRegistered(p.id), `${p.id} 能力未注册`).toBe(true);
      expect(getAbilityForRole(p.id), `${p.id} 能力不可解析`).toBeTruthy();
    }
  });

  it("小怪宝 [+1 爪牙]：8 人局为 4 镇民 / 1 外来者 / 2 爪牙 / 1 恶魔", () => {
    const c = computeSetupComposition(8, {
      baronInPlay: false,
      inPlayRoleIds: ["lil_monsta"],
    });
    expect(c.counts).toEqual({
      townsfolk: 4,
      outsider: 1,
      minion: 2,
      demon: 1,
    });
  });
});

describe("P3 核心判据", () => {
  it("哥布林：只有已公开宣称才产出 goblinExecuted", async () => {
    const notClaimed = board(["goblin", "chef", "empath", "imp"]);
    const r1 = await runRole(goblinAbility, notClaimed, 0, { night: 2 });
    expect(r1.meta.abilityResult.goblinExecuted).toBe(false);

    const claimed = board(["goblin", "chef", "empath", "imp"]);
    claimed[0] = { ...claimed[0], goblinClaimedToday: true };
    const r2 = await runRole(goblinAbility, claimed, 0, { night: 2 });
    expect(r2.meta.abilityResult.goblinExecuted).toBe(true);
    expect(r2.snapshot.goblinExecuted).toBe(true);
  });

  it("守夜人：目标落库「得知守夜人」，第二次使用被限次拦截", async () => {
    const seats = board(["night_watchman", "chef", "empath", "imp"]);
    const r1 = await runRole(night_watchmanAbility, seats, 0, {
      night: 2,
      targets: [1],
    });
    expect(r1.snapshot.seats[0].hasUsedNightWatchman).toBe(true);
    expect(
      (r1.snapshot.seats[1].statusDetails ?? []).some((d: string) =>
        d.includes("得知守夜人")
      )
    ).toBe(true);

    const r2 = await runRole(night_watchmanAbility, r1.snapshot.seats, 0, {
      night: 3,
      targets: [2],
    });
    expect(r2.aborted).toBe(true);
  });

  it("牙噶巴卜：短语已说出才杀死目标；未说出不死", async () => {
    const seats = board(["yaggababble", "chef", "empath", "imp"]);
    const spoken = await runRole(yaggababbleAbility, seats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { curseSpoken: true },
    });
    expect(spoken.snapshot.seats[1].markedForDeath).toBe(true);

    const silent = await runRole(yaggababbleAbility, seats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { curseSpoken: false },
    });
    expect(silent.snapshot.seats[1].markedForDeath).toBeUndefined();
  });

  it("奥乔：在场角色被狙杀；不在场时使用说书人指定的替代目标", async () => {
    const seats = board(["ojo", "chef", "empath", "imp"]);
    const inPlay = await runRole(ojoAbility, seats, 0, {
      night: 2,
      storytellerInput: { targetRoleId: "chef" },
    });
    expect(inPlay.snapshot.seats[1].isDead).toBe(true);

    const fallback = await runRole(ojoAbility, seats, 0, {
      night: 2,
      storytellerInput: {
        targetRoleId: "not_in_play",
        fallbackTargetId: 2,
      },
    });
    expect(fallback.snapshot.seats[2].isDead).toBe(true);
  });

  it("将军：按存活人数给出局势；异教领袖：邻座恰一邪恶时报「是」", async () => {
    const generalSeats = board([
      "general",
      "chef",
      "empath",
      "poisoner",
      "imp",
    ]);
    const g = await runRole(generalAbility, generalSeats, 0, { night: 2 });
    expect(g.meta.abilityResult.goodCount).toBe(3);
    expect(g.meta.abilityResult.evilCount).toBe(2);
    expect(g.meta.abilityResult.status).toBe("善良占优");

    const cultSeats = board(["cult_leader", "chef", "poisoner", "imp"]);
    const c = await runRole(cultLeaderAbility, cultSeats, 0, { night: 2 });
    expect(c.meta.abilityResult.evilNeighborCount).toBe(1);
    expect(c.meta.abilityResult.result).toBe(true);
  });
});
