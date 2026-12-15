/**
 * W12.11.126 新版报告缺陷修复回归（2026-12-15 批次）
 * - P1 涡流/毒醉读取：king / villager / acrobat / ranger（含别名）/ dreamer
 * - P1 主动角色毒醉门控：legion / fearmonger / leech / harpy / psychopath /
 *   half_ogre / golem 与恶魔受干扰文案：fang_gu / vortox / gambler / pukka / zombuul
 * - P1 盗贼正身（负票）与哲学家目标数量 0~0
 */
import { describe, expect, it } from "vitest";
import { roles as ALL_ROLES } from "../../../app/data";
import { getRoleDefinition } from "../../roles";
import { board, runRole } from "./_tbHarness";
import { acrobatAbility } from "../new_engine/acrobat.ability";
import { dreamerAbility } from "../new_engine/dreamer.ability";
import { fang_guAbility } from "../new_engine/fang_gu.ability";
import { fearmongerAbility } from "../new_engine/fearmonger.ability";
import { gamblerAbility } from "../new_engine/gambler.ability";
import { golemAbility } from "../new_engine/golem.ability";
import { halfOgreAbility } from "../new_engine/half_ogre.ability";
import { harpyAbility } from "../new_engine/harpy.ability";
import { kingAbility } from "../new_engine/king.ability";
import { leechAbility } from "../new_engine/leech.ability";
import { legionAbility } from "../new_engine/legion.ability";
import { psychopathAbility } from "../new_engine/psychopath.ability";
import { pukkaAbility } from "../new_engine/pukka.ability";
import { rangerAbility } from "../new_engine/ranger.ability";
import { thiefAbility } from "../new_engine/thief.ability";
import { villagerAbility } from "../new_engine/villager.ability";
import { vortoxAbility } from "../new_engine/vortox.ability";
import { zombuulAbility } from "../new_engine/zombuul.ability";

const poisonSeat = (seats: any[], id = 0) =>
  seats.map((s) => (s.id === id ? { ...s, isPoisoned: true } : s));

const deadByIds = (seats: any[], ids: number[]) =>
  seats.map((s) => (ids.includes(s.id) ? { ...s, isDead: true } : s));

describe("P1 · 涡流/毒醉读取分叉", () => {
  it("国王：正常返回真实存活角色；中毒/涡流返回严格不同的错位信息", async () => {
    const base = deadByIds(
      board(["king", "chef", "empath", "imp", "poisoner"]),
      [2, 3, 4]
    );
    const normal = await runRole(kingAbility, base, 0, {
      night: 2,
      storytellerInput: { selectedSeatId: 1 },
    });
    expect(normal.meta.abilityResult.isCorrupted).toBe(false);
    expect(normal.meta.abilityResult.targetRoleName).toBe("厨师");

    const poisoned = await runRole(kingAbility, poisonSeat(base), 0, {
      night: 2,
      storytellerInput: { selectedSeatId: 1 },
    });
    expect(poisoned.meta.abilityResult.isCorrupted).toBe(true);
    expect(poisoned.meta.abilityResult.targetRoleName).not.toBe("厨师");

    const vortox = await runRole(kingAbility, base, 0, {
      night: 2,
      storytellerInput: { selectedSeatId: 1 },
      snapshot: { vortoxWorld: true, globalEffects: { vortoxWorld: true } },
    });
    expect(vortox.meta.isCorrupted).toBe(true);
    expect(vortox.meta.abilityResult.targetRoleName).not.toBe("厨师");
  });

  it("村夫：涡流世界信息必须反相（不能把真实阵营当真值输出）", async () => {
    const seats = board(["villager", "chef", "imp"]);
    const normal = await runRole(villagerAbility, seats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { targetSeatId: 1 },
    });
    expect(normal.meta.abilityResult.isDrunk).toBe(false);
    expect(normal.meta.abilityResult.isEvil).toBe(false);

    const vortox = await runRole(villagerAbility, seats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { targetSeatId: 1 },
      snapshot: { vortoxWorld: true, globalEffects: { vortoxWorld: true } },
    });
    expect(vortox.meta.abilityResult.isDrunk).toBe(true);
    expect(vortox.meta.abilityResult.isEvil).toBe(true);
  });

  it("杂技演员：目标仅 legacy isPoisoned=true（无 statusEffects）也必须判定死亡", async () => {
    const seats = board(["acrobat", "chef", "imp"]);
    const res = await runRole(acrobatAbility, poisonSeat(seats, 1), 0, {
      night: 2,
      targets: [1],
    });
    expect(res.meta.abilityResult.isDrunkOrPoisoned).toBe(true);
    expect(res.meta.abilityResult.acrobatDies).toBe(true);
  });

  it("巡山人（ranger）：非信息类镇民，涡流在场仍可正常发动", async () => {
    const seats = board(["ranger", "damsel", "imp"]);
    const res = await runRole(rangerAbility, seats, 0, {
      night: 2,
      targets: [1],
      snapshot: { vortoxWorld: true, globalEffects: { vortoxWorld: true } },
    });
    expect(res.aborted, res.abortReason).toBe(false);
    expect(res.meta.abilityResult.transformed).toBe(true);
  });

  it("筑梦师：涡流世界仍输出两条均为假的候选（不因 isAbilityActive 双翻转翻真）", async () => {
    const seats = board(["dreamer", "chef", "imp", "poisoner"]);
    const res = await runRole(dreamerAbility, seats, 0, {
      night: 2,
      targets: [1],
      snapshot: {
        vortoxWorld: true,
        isVortoxWorld: true,
        globalEffects: { vortoxWorld: true },
        availableRoles: (ALL_ROLES as any[]).filter((r: any) => r.type),
      },
    });
    expect(res.aborted, res.abortReason).toBe(false);
    const r: any = res.meta.abilityResult;
    const names = [r.roleA?.name, r.roleB?.name].filter(Boolean);
    expect(names).not.toContain("厨师");
  });
});

describe("P1 · 毒醉门控与受干扰文案", () => {
  it("军团/恐惧散布者/痢蛭/鹰身女妖/精神病患者/半兽人/魔像：中毒不落地效果", async () => {
    const legionSeats = poisonSeat(board(["legion", "chef", "imp"]));
    const leg = await runRole(legionAbility, legionSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(leg.meta.abilityResult.killedPlayerId).toBeNull();
    expect(leg.snapshot.seats[1].isDead).not.toBe(true);

    const fmSeats = poisonSeat(board(["fearmonger", "chef", "imp"]));
    const fm = await runRole(fearmongerAbility, fmSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(fm.meta.abilityResult.fearApplied).toBe(false);
    expect((fm.snapshot as any).fearTarget).toBeUndefined();

    const leechSeats = poisonSeat(board(["leech", "chef", "imp"]));
    const leech = await runRole(leechAbility, leechSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(leech.meta.abilityResult.applied).toBe(false);
    expect(
      ((leech.snapshot.seats[1] as any).statusEffects ?? []).some(
        (e: any) => e.type === "leech_host"
      )
    ).toBe(false);

    const harpySeats = poisonSeat(board(["harpy", "chef", "imp"]));
    const harpy = await runRole(harpyAbility, harpySeats, 0, {
      night: 2,
      targets: [1, 2],
    });
    expect(harpy.meta.abilityResult.harpyActive).toBe(false);
    expect((harpy.snapshot as any).harpyTargets).toBeUndefined();

    const psySeats = poisonSeat(board(["psychopath", "chef", "imp"]));
    const psy = await runRole(psychopathAbility, psySeats, 0, {
      phase: "day",
      targets: [1],
    });
    expect(psy.meta.abilityResult.killed).toBe(false);
    expect(psy.snapshot.seats[1].isDead).not.toBe(true);

    const ogreSeats = poisonSeat(board(["half_ogre", "chef", "imp"]));
    const ogre = await runRole(halfOgreAbility, ogreSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(ogre.meta.abilityResult.shouldKill).toBe(false);
    expect(ogre.snapshot.seats[1].markedForDeath).toBeUndefined();

    const golemSeats = poisonSeat(board(["golem", "chef", "imp"]));
    const golem = await runRole(golemAbility, golemSeats, 0, {
      phase: "day",
      targets: [1],
    });
    expect(golem.meta.abilityResult.targetDies).toBe(false);
    expect(golem.snapshot.seats[1].isDead).not.toBe(true);
  });

  it("方古/涡流/赌徒/普卡/僵怖：受干扰时日志不得再宣告击杀成功", async () => {
    const fgSeats = poisonSeat(board(["fang_gu", "chef", "imp"]));
    const fg = await runRole(fang_guAbility, fgSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(String(fg.meta.abilityLog)).toMatch(/受干扰/);
    expect(fg.meta.abilityLog).not.toContain("击杀");

    const vSeats = poisonSeat(board(["vortox", "chef", "imp"]));
    const v = await runRole(vortoxAbility, vSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(String(v.meta.abilityLog)).toMatch(/受干扰/);
    expect(v.meta.displayInfo.killed).toBe(false);

    const gSeats = poisonSeat(board(["gambler", "chef", "imp"]));
    const g = await runRole(gamblerAbility, gSeats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { guessedRole: "imp" },
    });
    expect(String(g.meta.abilityLog)).toMatch(/受干扰/);
    expect(g.snapshot.seats[0].isDead).not.toBe(true);

    const pSeats = poisonSeat(board(["pukka", "chef", "imp"]));
    const p = await runRole(pukkaAbility, pSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(String(p.meta.abilityLog)).toMatch(/受干扰/);
    expect(p.snapshot.seats[1].isDead).not.toBe(true);

    const zSeats = poisonSeat(board(["zombuul", "chef", "imp"]));
    const z = await runRole(zombuulAbility, zSeats, 0, {
      night: 2,
      targets: [1],
      snapshot: { nightCount: 2, todayExecuted: null, executedToday: null },
    });
    if (!z.aborted) {
      expect(String(z.meta.abilityLog)).toMatch(/受干扰/);
    }
    expect(z.snapshot.seats[1].isDead).not.toBe(true);
  });
});

describe("P1 · 盗贼正身 / 哲学家目标配置", () => {
  it("窃贼：目标落库 thiefTarget 且日志为负票说明，不再出现 [object Object]", async () => {
    const seats = board(["thief", "chef", "imp"]);
    const res = await runRole(thiefAbility, seats, 0, {
      night: 2,
      targets: [1],
    });
    expect(res.meta.abilityResult.applied).toBe(true);
    expect(res.meta.abilityResult.votePenalty).toBe(-1);
    expect((res.snapshot as any).thiefTarget).toBe(1);
    expect(String(res.meta.abilityLog)).toContain("负数");
    expect(String(res.meta.abilityLog)).not.toContain("[object Object]");
  });

  it("哲学家：RoleDefinition 的 night.target.count 统一为 0~0（选角色器承载）", () => {
    const def: any = getRoleDefinition("philosopher");
    expect(def?.night?.target?.count).toEqual({ min: 0, max: 0 });
  });
});
