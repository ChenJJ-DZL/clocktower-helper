/**
 * W0-5 · P3 官方实验角色（Tier 1–2）数据与核心能力契约
 * ======================================================================
 * 这 7 个角色此前只在 `abilityRegistry` / `nightOrder` 中存在，
 * `app/data.ts` 无定义、`roles/index.ts` 无 legacy 定义 ⇒ 前台不可见。
 * 本文件锁死「已接入」后的最小闭环：数据 / 注册 / 夜序 / 核心判据。
 */
import { describe, expect, it } from "vitest";
import { roles, scripts } from "../../../app/data";
import { checkGameEnd } from "../../../app/gameLogic";
import nightOrder from "../../data/nightOrder.json";
import { getRoleDefinition } from "../../roles";
import { generateDynamicNightQueue } from "../../utils/dynamicQueueGenerator";
import { buildFullNightOrder } from "../../utils/invariantTesting/engineConfig";
import { resetLimitedAbilityUses } from "../../utils/LimitedAbilityManager";
import { computeSetupComposition } from "../../utils/setupComposition";
import {
  getAbilityForRole,
  isRoleAbilitiesRegistered,
} from "../new_engine/abilityRegistry";
import { cultLeaderAbility } from "../new_engine/cult_leader.ability";
import { generalAbility } from "../new_engine/general.ability";
import { goblinAbility } from "../new_engine/goblin.ability";
import { lil_monstaAbility } from "../new_engine/lil_monsta.ability";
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

  it("守夜人进入夜间队列：首夜/他夜均会被唤醒，使用后（含毒醉消耗）不再入队", () => {
    const order = buildFullNightOrder();
    const seats = board(["night_watchman", "chef", "empath", "poisoner", "imp"]);
    const snap = (over: Record<string, any> = {}) =>
      ({
        nightCount: 1,
        seats,
        phase: "firstNight",
        deadThisNight: [],
        todayExecutedId: null,
        ...over,
      }) as any;

    const first = generateDynamicNightQueue(order, snap(), {
      isFirstNight: true,
    });
    expect(first.some((n) => n.roleId === "night_watchman" && n.seatId === 0)).toBe(
      true
    );

    const other = generateDynamicNightQueue(
      order,
      snap({ nightCount: 2, phase: "night", isFirstNight: false }),
      { isFirstNight: false }
    );
    expect(other.some((n) => n.roleId === "night_watchman" && n.seatId === 0)).toBe(
      true
    );

    const usedSeats = seats.map((s: any) =>
      s.id === 0 ? { ...s, hasUsedNightWatchman: true } : s
    );
    const usedOther = generateDynamicNightQueue(
      order,
      { ...snap({ nightCount: 2, phase: "night" }), seats: usedSeats },
      { isFirstNight: false }
    );
    expect(
      usedOther.some((n) => n.roleId === "night_watchman")
    ).toBe(false);
  });

  it("nightOrder.json：守夜人(night_watchman)双夜独立存在，打更人已拆为 dagengren", () => {
    const fnWatchman = (nightOrder.firstNight as any[]).find(
      (n) => n.id === "night_watchman"
    );
    const onWatchman = (nightOrder.otherNights as any[]).find(
      (n) => n.id === "night_watchman"
    );
    const dagengren = (nightOrder.otherNights as any[]).find(
      (n) => n.id === "dagengren"
    );
    expect(fnWatchman?.chineseName).toBe("守夜人");
    expect(onWatchman?.chineseName).toBe("守夜人");
    expect(dagengren?.chineseName).toBe("打更人");
  });

  it("守夜人：中毒消耗限次但不通知目标；涡流在场时误导守夜人编号", async () => {
    resetLimitedAbilityUses();
    const seats = board(["night_watchman", "chef", "empath", "imp"]);
    seats[0] = {
      ...seats[0],
      isPoisoned: true,
      statusEffects: [{ type: "poisoned", source: "poisoner", duration: "night" }],
    };
    const poisonedRun = await runRole(night_watchmanAbility, seats, 0, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(poisonedRun.snapshot.seats[0].hasUsedNightWatchman).toBe(true);
    expect(poisonedRun.meta.abilityResult.targetNotified).toBe(false);
    expect(
      (poisonedRun.snapshot.seats[1].statusDetails ?? []).some((d: string) =>
        d.includes("得知守夜人")
      )
    ).toBe(false);
    const secondRun = await runRole(
      night_watchmanAbility,
      poisonedRun.snapshot.seats,
      0,
      { night: 2, targets: [2] }
    );
    expect(secondRun.aborted).toBe(true);

    resetLimitedAbilityUses();
    const vSeats = board(["night_watchman", "chef", "empath", "vortox"]);
    const vortoxRun = await runRole(night_watchmanAbility, vSeats, 0, {
      night: 1,
      phase: "firstNight",
      targets: [1],
      snapshot: { vortoxWorld: true, globalEffects: { vortoxWorld: true } },
    });
    expect(vortoxRun.meta.abilityResult.targetNotified).toBe(true);
    expect(vortoxRun.meta.abilityResult.revealedWatchmanId).not.toBe(0);
    expect(
      (vortoxRun.snapshot.seats[1].statusDetails ?? []).some((d: string) =>
        d.includes("得知守夜人")
      )
    ).toBe(true);
  });

  it("异教领袖：夜间双邪/双善邻座转化，中毒不转化；hasAbilityEvenDead 放行", async () => {
    const evilBoth = board(["cult_leader", "poisoner", "chef", "imp"]);
    const convEvil = await runRole(cultLeaderAbility, evilBoth, 0, { night: 2 });
    expect(convEvil.snapshot.seats[0].isEvilConverted).toBe(true);

    const goodBoth = board(["cult_leader", "chef", "imp", "empath"]);
    goodBoth[0] = { ...goodBoth[0], isEvilConverted: true };
    const convGood = await runRole(cultLeaderAbility, goodBoth, 0, { night: 2 });
    expect(convGood.snapshot.seats[0].isEvilConverted).toBe(false);
    expect(convGood.snapshot.seats[0].isGoodConverted).toBe(true);

    const poisonedBoth = board(["cult_leader", "poisoner", "chef", "imp"]);
    poisonedBoth[0] = {
      ...poisonedBoth[0],
      isPoisoned: true,
      statusEffects: [{ type: "poisoned" }],
    };
    const noConv = await runRole(cultLeaderAbility, poisonedBoth, 0, { night: 2 });
    expect(noConv.snapshot.seats[0].isEvilConverted).not.toBe(true);

    const deadWithBone = board(["cult_leader", "chef", "imp", "empath"]);
    deadWithBone[0] = { ...deadWithBone[0], isDead: true, hasAbilityEvenDead: true };
    const revivedRun = await runRole(cultLeaderAbility, deadWithBone, 0, { night: 2 });
    expect(revivedRun.aborted).toBe(false);
  });

  it("小怪宝：官方文案无邪恶处决胜、首夜有优先级、标记照看者且照看者死亡触发恶魔全灭或红唇继任", async () => {
    const def = roles.find((r) => r.id === "lil_monsta");
    expect(def?.ability).not.toContain("邪恶获胜");
    expect(lil_monstaAbility.firstNightPriority).toBeGreaterThan(0);

    const seats = board(["lil_monsta", "poisoner", "chef", "empath"]);
    const r1 = await runRole(lil_monstaAbility, seats, 0, {
      night: 1,
      phase: "firstNight",
      storytellerInput: { lilMonstaHolder: 1 },
    });
    expect(r1.snapshot.lilMonstaHolder).toBe(1);
    expect(r1.snapshot.seats[1].isLilMonstaHolder).toBe(true);
    expect(r1.snapshot.seats[1].statusDetails).toContain("is_lil_monsta");

    // 第2夜：同时更新照看者并击杀目标 2 号
    const r2 = await runRole(lil_monstaAbility, r1.snapshot.seats, 0, {
      night: 2,
      storytellerInput: { lilMonstaHolder: 1, killTargetId: 2 },
    });
    expect(r2.snapshot.seats[2].isDead).toBe(true);

    // 照看者（1号）被处决死亡且无红唇继任 ⇒ 善良获胜（即使 lil_monsta 原占位仍在场上）
    const holderExecuted = r2.snapshot.seats.map((s: any) =>
      s.id === 1 ? { ...s, isDead: true } : s
    );
    const end = checkGameEnd(holderExecuted, "execution", 1);
    expect(end.isGameOver).toBe(true);
    expect(end.winner).toBe("Good");
    expect(end.reasonCode).toBe("DEMON_ALL_DEAD");
  });

  it("牙噶巴卜：首夜给秘密短语、中毒不杀人、死后赋权可运行", async () => {
    const def = roles.find((r) => r.id === "yaggababble");
    expect(def?.ability).toContain("首个夜晚");
    expect(def?.ability).not.toContain("字数");

    const seats = board(["yaggababble", "chef", "empath", "imp"]);
    const fn = await runRole(yaggababbleAbility, seats, 0, {
      night: 1,
      phase: "firstNight",
      storytellerInput: { phrase: "月亮很圆" },
    });
    expect(fn.meta.abilityResult.firstNightPhrase).toBe(true);
    expect(fn.snapshot.yaggababblePhrase).toBe("月亮很圆");
    expect(fn.snapshot.seats.every((s: any) => !s.markedForDeath)).toBe(true);

    const poisonedSeats = board(["yaggababble", "chef", "empath", "imp"]);
    poisonedSeats[0] = {
      ...poisonedSeats[0],
      isPoisoned: true,
      statusEffects: [{ type: "poisoned" }],
    };
    const poisonedKill = await runRole(yaggababbleAbility, poisonedSeats, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { curseSpoken: true },
    });
    expect(poisonedKill.snapshot.seats[1].markedForDeath).toBeUndefined();
    expect(poisonedKill.snapshot.seats[1].isDead).toBe(false);

    // 多杀支持：今日说出 2 次 ⇒ 可击杀 2 名目标
    const multi = await runRole(yaggababbleAbility, seats, 0, {
      night: 2,
      targets: [1, 2],
      storytellerInput: { curseSpoken: true, spokenCount: 2 },
    });
    expect(multi.snapshot.seats[1].isDead).toBe(true);
    expect(multi.snapshot.seats[2].isDead).toBe(true);
  });

  it("异教领袖：白天入口存在，且全体善良同意时按当前阵营判胜", async () => {
    const def = getRoleDefinition("cult_leader");
    expect(def?.day, "cult_leader 缺少白天 day 入口").toBeTruthy();
    expect(def?.day?.name).toContain("入教");

    const goodBoard = board(["cult_leader", "chef", "empath", "soldier", "imp"]);
    const goodEnd = checkGameEnd(goodBoard, "check_phase", null, {
      cultLeaderUnanimousSeatId: 0,
    });
    expect(goodEnd.isGameOver).toBe(true);
    expect(goodEnd.winner).toBe("Good");
    expect(goodEnd.reasonCode).toBe("CULT_LEADER_GOOD_WIN");

    const evilBoard = board(["cult_leader", "chef", "empath", "soldier", "imp"]);
    evilBoard[0] = { ...evilBoard[0], isEvilConverted: true };
    const evilEnd = checkGameEnd(evilBoard, "check_phase", null, {
      cultLeaderUnanimousSeatId: 0,
    });
    expect(evilEnd.isGameOver).toBe(true);
    expect(evilEnd.winner).toBe("Evil");
    expect(evilEnd.reasonCode).toBe("CULT_LEADER_EVIL_WIN");
  });
});
