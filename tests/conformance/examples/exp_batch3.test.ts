/**
 * 官方范例可执行夹具 · 实验/扩展 恶魔与爪牙批次（Demons & Minions）
 * ======================================================================
 * 严格按官方【范例】原文在真实管道（`runAbility`）+ 唯一判胜（`judge`）上断言。
 */
import { describe, expect, it } from "vitest";
import { getAbilityForRole } from "../../../src/roles/new_engine/abilityRegistry";
import { isPoisonEffectCurrentlyActive, computeIsPoisoned } from "../../../src/utils/gameRules";
import { isProtectedByAliveLeechHost, resolveLeechChainDeaths } from "../../../src/utils/leechHostRule";
import { resetLimitedAbilityUses } from "../../../src/utils/LimitedAbilityManager";
import { applyXaanDoomPoison, resolveXaanNightPoison } from "../../../src/utils/xaanRule";
import { ctx, ensureAbilityRegistry, judge, runAbility, seat, settleDeaths } from "./_harness";

async function run(
  roleId: string,
  seats: any[],
  options: {
    targets?: number[];
    storytellerInput?: any;
    snapshot?: Record<string, any>;
    night?: number;
    phase?: "firstNight" | "night" | "day" | "dusk";
    seatId?: number;
    meta?: Record<string, any>;
  } = {}
): Promise<{ info: any; seats: any[]; snapshot: any; meta: any; aborted: boolean }> {
  ensureAbilityRegistry();
  resetLimitedAbilityUses();
  const ability = getAbilityForRole(roleId);
  expect(ability, `能力注册表缺少 ${roleId}`).toBeTruthy();
  const result: any = await runAbility(
    ability,
    ctx(seats, options.seatId ?? 0, roleId, {
      night: options.night ?? 2,
      phase: options.phase ?? "night",
      targets: options.targets ?? [],
      storytellerInput: options.storytellerInput,
      snapshot: options.snapshot,
      meta: options.meta,
    })
  );
  return {
    info: result.meta?.abilityResult,
    seats: result.snapshot?.seats ?? seats,
    snapshot: result.snapshot,
    meta: result.meta,
    aborted: Boolean(result.aborted),
  };
}

describe("扩展恶魔 · 官方范例可执行夹具", () => {
  it("奥赫#0：在场角色直接死亡，不在场角色由说书人改杀他人", async () => {
    // 官方范例: 奥赫 #0
    // 官方范例: 奥赫（实验角色） #0
    const s1 = [
      seat(0, "ojo"),
      seat(1, "plague_doctor"),
      seat(2, "poppy_grower"),
      seat(3, "monk"),
    ];
    const r1 = await run("ojo", s1, {
      night: 2,
      storytellerInput: { targetRoleId: "plague_doctor" },
    });
    expect(r1.info?.killed).toBe(true);
    expect(r1.seats[1].isDead).toBe(true);

    const r2 = await run("ojo", r1.seats, {
      night: 3,
      storytellerInput: { targetRoleId: "poppy_grower" },
    });
    expect(r2.info?.killed).toBe(true);
    expect(r2.seats[2].isDead).toBe(true);

    // 共情者不在场 → 说书人改杀僧侣
    const r3 = await run("ojo", r2.seats, {
      night: 4,
      storytellerInput: { targetRoleId: "empath", fallbackTargetId: 3 },
    });
    expect(r3.info?.killed).toBe(true);
    expect(r3.seats[3].isDead).toBe(true);
  });

  it("暴乱#0：第3天进入暴乱转刀模式，所有暴乱死亡后善良获胜", async () => {
    // 官方范例: 暴乱 #0
    const base = [
      seat(0, "riot"),
      seat(1, "riot"),
      seat(2, "chef"),
      seat(3, "empath"),
      seat(4, "monk"),
    ];
    const day3 = await run("riot", base, {
      phase: "day",
      night: 3,
      snapshot: { dayCount: 3 },
    });
    expect(day3.info?.riotActive).toBe(true);
    expect(day3.snapshot.riotActive).toBe(true);

    const allRiotDead = base.map((x, idx) =>
      idx <= 1 ? { ...x, isDead: true, executedToday: idx === 1 } : x
    );
    const verdict = judge(allRiotDead, "execution", 1);
    expect(verdict.isGameOver).toBe(true);
    expect(verdict.winner).toBe("Good");
  });

  it("堤丰之首#0：邪恶连座激活，首夜不杀，次夜正常击杀", async () => {
    // 官方范例: 堤丰之首 #0
    // 官方范例: 堤丰之首（实验角色） #0
    const seats = [
      seat(0, "organ_grinder"),
      seat(1, "lord_of_typhon"),
      seat(2, "shaman"),
      seat(3, "chef"),
      seat(4, "empath"),
    ];
    const n1 = await run("lord_of_typhon", seats, {
      seatId: 1,
      night: 1,
      phase: "firstNight",
      storytellerInput: { typhonExtraMinions: 1 },
    });
    expect(n1.info?.isFirstNightSetup).toBe(true);
    expect(n1.info?.killed).toBe(false);
    expect(n1.snapshot.typhonActive).toBe(true);

    const n2 = await run("lord_of_typhon", seats, {
      seatId: 1,
      night: 2,
      targets: [3],
    });
    expect(n2.info?.killed).toBe(true);
    expect(n2.seats[3].isDead).toBe(true);
  });

  it("哈迪寂亚#0：选中三人生成生/死抉择弹窗；未选人则中止继续入夜", async () => {
    // 官方范例: 哈迪寂亚 #0
    // 官方范例: 哈迪寂亚（实验角色） #0
    const seats = [
      seat(0, "hadesia"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "artist", { isDead: true }),
    ];
    const chosen = await run("hadesia", seats, {
      night: 2,
      targets: [1, 2, 3],
    });
    expect(chosen.aborted).toBe(false);
    expect(chosen.snapshot.alHadikhiaTargets).toEqual([1, 2, 3]);
    expect(chosen.meta.modal?.type).toBe("HADESIA_KILL_CONFIRM");

    const skipped = await run("hadesia", seats, { night: 2, targets: [] });
    expect(skipped.aborted).toBe(true);
  });

  it("卡扎力#0：首夜指定多名善良玩家变成邪恶爪牙（风琴手/维齐尔/哥布林）", async () => {
    // 官方范例: 卡扎力 #0
    // 官方范例: 卡扎力（实验角色） #0
    const seats = [
      seat(0, "kazali"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "monk"),
      seat(4, "soldier"),
    ];
    const n1 = await run("kazali", seats, {
      night: 1,
      phase: "firstNight",
      storytellerInput: {
        kazaliReplacements: [
          { minionSeatId: 1, targetDemonId: "organ_grinder" },
          { minionSeatId: 2, targetDemonId: "vizier" },
          { minionSeatId: 3, targetDemonId: "goblin" },
        ],
      },
    });
    expect(n1.info?.hasReplacement).toBe(true);
    expect(n1.seats[1].role.id).toBe("organ_grinder");
    expect(n1.seats[2].role.id).toBe("vizier");
    expect(n1.seats[3].role.id).toBe("goblin");

    const n2 = await run("kazali", n1.seats, { night: 2, targets: [4] });
    expect(n2.info?.killed).toBe(false); // 士兵免疫
  });

  it("痢蛭#0 & #1：宿主中毒与免疫处决、宿主死共生、醉酒痢蛭失免疫", async () => {
    // 官方范例: 痢蛭 #0
    const base = [
      seat(0, "leech"),
      seat(1, "noble"),
      seat(2, "chef"),
      seat(3, "empath"),
    ];
    const n1 = await run("leech", base, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(computeIsPoisoned(n1.seats[1], n1.seats)).toBe(true);
    expect(isProtectedByAliveLeechHost(n1.seats, n1.seats[0])).toBe(true);

    // 宿主死亡 ⇒ 痢蛭联动死亡 ⇒ 善良获胜
    const hostDeadSeats = n1.seats.map((s: any) =>
      s.id === 1 ? { ...s, isDead: true, executedToday: true } : s
    );
    const chained = resolveLeechChainDeaths(hostDeadSeats, 1, {
      isExecution: true,
    });
    expect(chained).toContain(0);
    const afterHostExec = hostDeadSeats.map((s: any) =>
      chained.includes(s.id) ? { ...s, isDead: true } : s
    );
    expect(afterHostExec[0].isDead).toBe(true);
    const verdict0 = judge(afterHostExec, "execution", 1);
    expect(verdict0.isGameOver).toBe(true);
    expect(verdict0.winner).toBe("Good");

    // 官方范例: 痢蛭 #1：醉酒的痢蛭失去寄生免疫与共生
    const drunkLeech = n1.seats.map((s: any) =>
      s.id === 0 ? { ...s, isDrunk: true } : s
    );
    expect(isProtectedByAliveLeechHost(drunkLeech, drunkLeech[0])).toBe(false);
    const drunkHostDead = drunkLeech.map((s: any) =>
      s.id === 1 ? { ...s, isDead: true } : s
    );
    expect(resolveLeechChainDeaths(drunkHostDead, 1)).toEqual([]);
  });

  it("小怪宝#0：爪牙每晚可重新推选小怪宝照看者（寡妇→投毒者）", async () => {
    // 官方范例: 小怪宝 #0
    // 官方范例: 小怪宝（实验角色） #0
    const base = [
      seat(0, "lil_monsta"),
      seat(1, "widow"),
      seat(2, "poisoner"),
      seat(3, "chef"),
    ];
    const n1 = await run("lil_monsta", base, {
      night: 1,
      phase: "firstNight",
      storytellerInput: { lilMonstaHolder: 1 },
    });
    expect(n1.info?.holderId).toBe(1);
    expect(n1.seats[1].isLilMonstaHolder).toBe(true);

    const n2 = await run("lil_monsta", n1.seats, {
      night: 2,
      storytellerInput: { lilMonstaHolder: 2, killTargetId: 3 },
    });
    expect(n2.seats[2].isLilMonstaHolder).toBe(true);
    expect(n2.seats[1].isLilMonstaHolder).toBe(false);
    expect(n2.seats[3].markedForDeath).toBe(true);
  });

  it("牙噶巴卜#0：白天秘密短语说出 N 次当晚至多造成 N 人死亡", async () => {
    // 官方范例: 牙噶巴卜 #0
    // 官方范例: 牙噶巴卜（实验角色） #0
    const seats = [
      seat(0, "yaggababble"),
      seat(1, "witch"),
      seat(2, "heretic"),
      seat(3, "golem"),
      seat(4, "chef"),
    ];
    const spokenOnce = await run("yaggababble", seats, {
      night: 2,
      targets: [4],
      storytellerInput: { phrase: "这很可疑", curseSpoken: true, spokenCount: 1 },
    });
    expect(spokenOnce.info?.killedIds).toEqual([4]);

    const spokenThree = await run("yaggababble", seats, {
      night: 3,
      targets: [2, 3, 4],
      storytellerInput: { curseSpoken: true, spokenCount: 3 },
    });
    expect(spokenThree.info?.killedIds).toEqual([2, 3, 4]);
  });
});

describe("扩展爪牙 · 官方范例可执行夹具", () => {
  it("哥布林#0：宣称且被处决邪恶胜；未宣称或冒充者被处决游戏继续", async () => {
    // 官方范例: 哥布林 #0
    // 官方范例: 哥布林（实验角色） #0
    const claimedGoblin = [
      seat(0, "goblin", { isDead: true, goblinClaimedToday: true }),
      seat(1, "imp"),
      seat(2, "artist"),
      seat(3, "chef"),
    ];
    const resClaim = await run("goblin", claimedGoblin, {
      seatId: 0,
      phase: "day",
    });
    expect(resClaim.info?.goblinExecuted).toBe(true);

    const winGoblin = judge(
      claimedGoblin.map((s) =>
        s.id === 0 ? { ...s, executedToday: true, goblinClaimed: true } : s
      ),
      "execution",
      0,
      { goblinExecutedAndClaimed: true }
    );
    expect(winGoblin.isGameOver).toBe(true);
    expect(winGoblin.winner).toBe("Evil");

    const silentGoblin = [
      seat(0, "goblin", { isDead: true, goblinClaimedToday: false }),
      seat(1, "imp"),
      seat(2, "artist"),
      seat(3, "chef"),
    ];
    const silentRes = await run("goblin", silentGoblin, {
      seatId: 0,
      phase: "day",
    });
    expect(silentRes.info?.goblinExecuted).toBe(false);
    const contVerdict = judge(silentGoblin, "execution", 0);
    expect(contVerdict.isGameOver).toBe(false);
  });

  it("寡妇#0：首夜毒目标；旅店老板致醉寡妇期间毒暂失效，死后毒恢复", async () => {
    // 官方范例: 寡妇 #0
    // 官方范例: 寡妇（实验角色） #0
    const base = [
      seat(0, "widow"),
      seat(1, "sailor"),
      seat(2, "innkeeper"),
      seat(3, "imp"),
    ];
    const wRes = await run("widow", base, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(computeIsPoisoned(wRes.seats[1], wRes.seats)).toBe(true);

    const drunkWidow = wRes.seats.map((s: any) =>
      s.id === 0 ? { ...s, isDrunk: true } : s
    );
    expect(
      isPoisonEffectCurrentlyActive(
        drunkWidow[1].statusEffects.find((e: any) => e.source === "widow"),
        drunkWidow
      )
    ).toBe(false);
    expect(computeIsPoisoned(drunkWidow[1], drunkWidow)).toBe(false);

    const soberAgain = drunkWidow.map((s: any) =>
      s.id === 0 ? { ...s, isDrunk: false } : s
    );
    expect(computeIsPoisoned(soberAgain[1], soberAgain)).toBe(true);
  });

  it("街头风琴手#0：在场激活闭眼隐藏投票，恶魔被处决依然善良胜", async () => {
    // 官方范例: 街头风琴手 #0
    // 官方范例: 街头风琴手（实验角色） #0
    const seats = [
      seat(0, "organ_grinder"),
      seat(1, "imp", { isDead: true, executedToday: true }),
      seat(2, "noble"),
      seat(3, "pixie"),
    ];
    const res = await run("organ_grinder", seats, { night: 2 });
    expect(res.info?.organGrinderActive).toBe(true);
    const verdict = judge(seats, "execution", 1);
    expect(verdict.isGameOver).toBe(true);
    expect(verdict.winner).toBe("Good");
  });

  it("精神病患者#0：白天公开击杀；毒醉门控阻断击杀", async () => {
    // 官方范例: 精神病患者 #0
    // 官方范例: 精神病患者（实验角色） #0
    const seats = [seat(0, "psychopath"), seat(1, "chef"), seat(2, "imp")];
    const hit = await run("psychopath", seats, {
      phase: "day",
      targets: [1],
    });
    expect(hit.info?.killed).toBe(true);
    expect(hit.seats[1].isDead).toBe(true);

    const drunkHit = await run(
      "psychopath",
      seats.map((s) => (s.id === 0 ? { ...s, isPoisoned: true } : s)),
      { phase: "day", targets: [1] }
    );
    expect(drunkHit.info?.killed).toBe(false);
    expect(drunkHit.seats[1].isDead).toBe(false);
  });

  it("科学怪人#0：首夜配置恶魔额外获得一个不在场善良角色能力", async () => {
    // 官方范例: 科学怪人 #0
    // 官方范例: 科学怪人（实验角色） #0
    const seats = [
      seat(0, "boffin"),
      seat(1, "imp"),
      seat(2, "conjurer"),
    ];
    const res = await run("boffin", seats, {
      night: 1,
      phase: "firstNight",
      storytellerInput: { grantedAbility: "virgin", targetDemonId: 1 },
    });
    expect(res.info?.configured).toBe(true);
    expect(res.snapshot.boffinGrantedAbility).toBe("virgin");
    expect(res.snapshot.boffinTargetDemon).toBe(1);
  });

  it("恐惧之灵#0：指名+处决同一恐惧目标时邪恶胜；换目标或他人提名则继续", async () => {
    // 官方范例: 恐惧之灵 #0
    // 官方范例: 恐惧之灵（实验角色） #0
    const base = [
      seat(0, "fearmonger"),
      seat(1, "butler"),
      seat(2, "juggler"),
      seat(3, "soldier"),
      seat(4, "imp"),
    ];
    const n1 = await run("fearmonger", base, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(n1.snapshot.fearTarget).toBe(1);

    const winVerdict = judge(
      n1.seats.map((s: any) => (s.id === 1 ? { ...s, isDead: true } : s)),
      "execution",
      1,
      { fearmongerTargetId: 1, fearmongerNominated: true }
    );
    expect(winVerdict.isGameOver).toBe(true);
    expect(winVerdict.winner).toBe("Evil");
    expect(winVerdict.reasonCode).toBe("FEARMONGER_TARGET_EXECUTED");

    const contVerdict = judge(
      n1.seats.map((s: any) => (s.id === 2 ? { ...s, isDead: true } : s)),
      "execution",
      2,
      { fearmongerTargetId: 3, fearmongerNominated: true }
    );
    expect(contVerdict.isGameOver).toBe(false);
  });

  it("灵言师#0：清醒产关键词；醉酒灵言师不产有效转化条件", async () => {
    // 官方范例: 灵言师 #0
    // 官方范例: 灵言师（实验角色） #0
    const seats = [seat(0, "shaman"), seat(1, "barber"), seat(2, "imp")];
    const res = await run("shaman", seats, {
      night: 1,
      phase: "firstNight",
    });
    expect(typeof res.info?.keyword).toBe("string");
    expect(res.info.keyword.length).toBeGreaterThan(0);

    const drunkShaman = await run(
      "shaman",
      seats.map((s) => (s.id === 0 ? { ...s, isDrunk: true } : s)),
      { night: 1, phase: "firstNight" }
    );
    expect(drunkShaman.info?.keyword).toBeNull();
    expect(drunkShaman.info?.isCorrupted).toBe(true);
  });

  it("亡魂#0 & 维齐尔#0 & 巫师#0 & 鹰身女妖#0 & 炸弹人#0：各自引擎语义精确落地", async () => {
    // 官方范例: 亡魂 #0
    const wraithRes = await run(
      "wraith",
      [seat(0, "wraith"), seat(1, "imp"), seat(2, "chef")],
      { night: 2 }
    );
    expect(wraithRes.info?.isWraithAwake).toBe(true);

    // 官方范例: 维齐尔 #0
    // 官方范例: 维齐尔（实验角色） #0
    const vizierRes = await run(
      "vizier",
      [seat(0, "vizier"), seat(1, "king"), seat(2, "boomdandy")],
      { night: 1, phase: "firstNight" }
    );
    expect(vizierRes.info?.vizierRevealed).toBe(true);
    expect(vizierRes.snapshot.vizierRevealed).toBe(true);

    // 官方范例: 巫师 #0
    const wizardRes = await run(
      "wizard",
      [seat(0, "wizard"), seat(1, "imp"), seat(2, "chef")],
      { phase: "day" }
    );
    expect(wizardRes.info?.spellCast).toBe(true);

    // 官方范例: 鹰身女妖 #0
    const harpyRes = await run(
      "harpy",
      [seat(0, "harpy"), seat(1, "monk"), seat(2, "engineer")],
      { night: 2, targets: [1, 2] }
    );
    expect(harpyRes.info?.harpyActive).toBe(true);
    expect(harpyRes.snapshot.harpyTargets).toEqual([1, 2]);

    // 官方范例: 炸弹人 #0
    // 官方范例: 炸弹人（实验角色） #0
    const boomRes = await run(
      "boomdandy",
      [seat(0, "boomdandy", { isDead: true }), seat(1, "imp"), seat(2, "widow")],
      { phase: "day", snapshot: { executedToday: { seatId: 0 } } }
    );
    expect(boomRes.info?.boomdandyExecuted).toBe(true);
    expect(boomRes.snapshot.boomdandyDetonated).toBe(true);
  });

  it("限#0：3名初始外来者在第3夜毒所有镇民；1名则在首夜毒且后续新增外来者不改夜晚；0名永不毒", async () => {
    // 官方范例: 限 #0
    // 官方范例: 限（实验角色） #0
    const threeOutsiders = [
      seat(0, "xaan"),
      seat(1, "exorcist"),
      seat(2, "chef"),
      seat(3, "seamstress"),
      seat(4, "butler"),
      seat(5, "drunk"),
      seat(6, "saint"),
    ];
    expect(
      resolveXaanNightPoison({
        seats: threeOutsiders,
        initialSeats: threeOutsiders,
        nightCount: 2,
      }).triggered
    ).toBe(false);
    const n3 = await run("xaan", threeOutsiders, {
      night: 3,
      snapshot: { initialSeats: threeOutsiders },
    });
    expect(n3.info?.triggered).toBe(true);
    expect(n3.info?.targetTownsfolkIds).toEqual([1, 2, 3]);
    expect(computeIsPoisoned(n3.seats[3], n3.seats)).toBe(true);

    // 初始 1 名外来者：首夜全毒，次夜即使帽匠增加第 2 名外来者，也保持健康
    const initOne = [
      seat(0, "xaan"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "butler"),
    ];
    const laterTwo = [
      seat(0, "xaan"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "butler"),
      seat(4, "hatter"),
    ];
    const first = applyXaanDoomPoison(initOne, initOne, 1);
    expect(first.resolution.triggered).toBe(true);
    const second = applyXaanDoomPoison(laterTwo, initOne, 2);
    expect(second.resolution.triggered).toBe(false);

    // 0 外来者永不触发
    const none = applyXaanDoomPoison(
      [seat(0, "xaan"), seat(1, "chef"), seat(2, "imp")],
      [seat(0, "xaan"), seat(1, "chef"), seat(2, "imp")],
      1
    );
    expect(none.resolution.triggered).toBe(false);
  });

  it("召唤师#0：首夜得3伪装、第3夜转化指定玩家为恶魔；首日无恶魔且召唤师被处决善良胜", async () => {
    // 官方范例: 召唤师 #0
    // 官方范例: 召唤师（实验角色） #0
    const seats = [
      seat(0, "summoner"),
      seat(1, "snitch"),
      seat(2, "chef"),
      seat(3, "empath"),
    ];
    const n1 = await run("summoner", seats, { night: 1, phase: "firstNight" });
    expect(n1.info?.isFirstNightBluffs).toBe(true);

    const n3 = await run("summoner", seats, {
      night: 3,
      targets: [1],
      storytellerInput: { newRoleId: "leech" },
    });
    expect(n3.info?.summoned).toBe(true);
    expect(n3.seats[1].role.id).toBe("leech");

    // 无恶魔且召唤师被处决 ⇒ 善良直接获胜
    const day1Verdict = judge(
      seats.map((s) =>
        s.id === 0 ? { ...s, isDead: true, executedToday: true } : s
      ),
      "execution",
      0
    );
    expect(day1Verdict.isGameOver).toBe(true);
    expect(day1Verdict.winner).toBe("Good");
  });

  it("洗脑师#2：洗脑师给目标施加疯狂证明效果并入快照（醉酒时不落地）", async () => {
    // 官方范例: 洗脑师 #2
    const seats = [
      seat(0, "cerenovus"),
      seat(1, "flowergirl"),
      seat(2, "clockmaker"),
      seat(3, "imp"),
    ];
    const res = await run("cerenovus", seats, {
      night: 1,
      phase: "firstNight",
      targets: [1],
      storytellerInput: { madRoleId: "clockmaker", roleName: "钟表匠" },
    });
    expect(res.seats[1].isMad).toBe(true);
    expect(res.seats[1].cerenovusMadnessRole).toBe("钟表匠");

    const drunkRes = await run(
      "cerenovus",
      seats.map((s) => (s.id === 0 ? { ...s, isDrunk: true } : s)),
      {
        night: 1,
        phase: "firstNight",
        targets: [1],
        storytellerInput: { madRoleId: "clockmaker", roleName: "钟表匠" },
      }
    );
    expect(drunkRes.seats[1].isMad).toBeFalsy();
  });
});
