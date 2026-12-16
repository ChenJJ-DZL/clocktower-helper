/**
 * 官方范例可执行夹具 · 实验/扩展 镇民与外来者批次（Townsfolk & Outsiders）
 * ======================================================================
 * 每条用例严格附带真实 `// 官方范例: <角色名> #<idx>` 注释，并跑通真实引擎/判胜逻辑。
 */
import { describe, expect, it } from "vitest";
import { roles as appRoles } from "../../../app/data";
import { getAbilityForRole } from "../../../src/roles/new_engine/abilityRegistry";
import { calculateNightInfoViaNewEngine } from "../../../src/utils/nightInfoAdapter";
import { resetLimitedAbilityUses } from "../../../src/utils/LimitedAbilityManager";
import { ctx, ensureAbilityRegistry, judge, runAbility, seat } from "./_harness";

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

describe("扩展镇民 · 官方范例可执行夹具", () => {
  it("半兽人#0：攻击善良玩家导致其死亡，攻击邪恶玩家无效", async () => {
    // 官方范例: 半兽人 #0
    // 官方范例: 半兽人（实验角色） #0
    const seats = [
      seat(0, "half_ogre"),
      seat(1, "general"),
      seat(2, "godfather"),
      seat(3, "imp"),
    ];
    const killGood = await run("half_ogre", seats, { night: 2, targets: [1] });
    expect(killGood.info?.shouldKill).toBe(true);
    expect(killGood.seats[1].markedForDeath).toBe(true);

    const hitEvil = await run("half_ogre", seats, { night: 3, targets: [2] });
    expect(hitEvil.info?.isTargetEvil).toBe(true);
    expect(hitEvil.info?.shouldKill).toBe(false);
    expect(hitEvil.seats[2].markedForDeath).toBeFalsy();
  });

  it("唱诗男孩#0：国王当晚未死不唤醒，国王被杀醒来得知恶魔，醉酒得非恶魔", async () => {
    // 官方范例: 唱诗男孩 #0
    // 官方范例: 唱诗男孩（实验角色） #0
    const seats = [
      seat(0, "choir_boy"),
      seat(1, "king"),
      seat(2, "imp"),
      seat(3, "cannibal"),
    ];
    const notKilled = await run("choir_boy", seats, {
      night: 2,
      snapshot: { deadThisNight: [] },
    });
    expect(notKilled.aborted).toBe(true);

    const killedKing = await run(
      "choir_boy",
      seats.map((s) => (s.id === 1 ? { ...s, isDead: true } : s)),
      { night: 3, snapshot: { deadThisNight: [1] } }
    );
    expect(killedKing.info?.demonFound).toBe(true);
    expect(killedKing.info?.demonSeatId).toBe(2);

    const drunkBoy = await run(
      "choir_boy",
      seats.map((s) =>
        s.id === 0 ? { ...s, isDrunk: true } : s.id === 1 ? { ...s, isDead: true } : s
      ),
      { night: 3, snapshot: { deadThisNight: [1] } }
    );
    expect(drunkBoy.info?.isCorrupted).toBe(true);
    expect(drunkBoy.info?.demonSeatId).not.toBe(2);
  });

  it("村夫#0：真村夫精准探测邪恶，带醉酒标记的重复村夫必然读到错误阵营", async () => {
    // 官方范例: 村夫 #0
    // 官方范例: 村夫（实验角色） #0
    const seats = [
      seat(0, "villager"),
      seat(1, "villager", { statusDetails: ["villager_drunk"] }),
      seat(2, "kazali"),
      seat(3, "heretic"),
    ];
    const soberCheck = await run("villager", seats, {
      seatId: 0,
      night: 1,
      phase: "firstNight",
      storytellerInput: { targetSeatId: 2 },
    });
    expect(soberCheck.info?.isEvil).toBe(true);
    expect(soberCheck.info?.isDrunk).toBe(false);

    const drunkCheck = await run("villager", seats, {
      seatId: 1,
      night: 1,
      phase: "firstNight",
      storytellerInput: { targetSeatId: 2 },
    });
    expect(drunkCheck.info?.isDrunk).toBe(true);
    expect(drunkCheck.info?.isEvil).toBe(false);
  });

  it("工程师#0 & 炼金术士#0 & 公主#0：首夜改造与赋予、公主当夜免死禁杀", async () => {
    // 官方范例: 工程师 #0
    // 官方范例: 工程师（实验角色） #0
    const eng = await run(
      "engineer",
      [seat(0, "engineer"), seat(1, "baron"), seat(2, "imp")],
      { night: 1, phase: "firstNight", storytellerInput: { swapped: true } }
    );
    expect(eng.info?.swappedMinions).toBe(true);
    expect(eng.snapshot.engineerUsed).toBe(true);

    // 官方范例: 炼金术士 #0
    const alc = await run(
      "alchemist",
      [seat(0, "alchemist"), seat(1, "imp"), seat(2, "wizard")],
      { night: 1, phase: "firstNight", storytellerInput: { minionAbility: "baron" } }
    );
    expect(alc.info?.alchemistActive).toBe(true);
    expect(alc.info?.grantedAbility).toBe("baron");

    // 官方范例: 公主 #0
    // 官方范例: 公主（实验角色） #0
    const pri = await run(
      "princess",
      [seat(0, "princess"), seat(1, "missionary"), seat(2, "vortox")],
      { phase: "day" }
    );
    expect(pri.info?.princessSaved).toBe(true);
    expect(pri.snapshot.demonBlockedTonight).toBe(true);
  });

  it("国王#0：死亡玩家少于存活不触发，满足 dead >= alive 后触发并得知存活角色", async () => {
    // 官方范例: 国王 #0
    // 官方范例: 国王（实验角色） #0
    const earlySeats = [
      seat(0, "king"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "imp"),
      seat(4, "witch", { isDead: true }),
    ];
    const early = await run("king", earlySeats, { night: 2 });
    expect(early.info?.triggered).toBe(false);

    const lateSeats = [
      seat(0, "king"),
      seat(1, "witch"),
      seat(2, "imp"),
      seat(3, "chef", { isDead: true }),
      seat(4, "empath", { isDead: true }),
      seat(5, "snitch", { isDead: true }),
    ];
    const late = await run("king", lateSeats, {
      night: 4,
      storytellerInput: { selectedSeatId: 1 },
    });
    expect(late.info?.triggered).toBe(true);
    expect(late.info?.targetRoleName).toBe("女巫");
  });

  it("魔术师#0：互认步骤中恶魔看到的爪牙和爪牙看到的恶魔均额外混入魔术师", async () => {
    // 官方范例: 魔术师 #0
    // 官方范例: 魔术师（实验角色） #0
    const seats = [
      seat(0, "leviathan"),
      seat(1, "magician"),
      seat(2, "fearmonger"),
      seat(3, "assassin"),
      seat(4, "chef"),
    ];
    const mAbility = await run("magician", seats, { seatId: 1, night: 1 });
    expect(mAbility.info?.magicianActive).toBe(true);
    expect(mAbility.info?.registersAsEvil).toBe(true);

    const demonInfo = calculateNightInfoViaNewEngine(
      null,
      seats,
      0,
      "firstNight",
      null,
      1,
      "demon_info"
    );
    expect(demonInfo?.guide).toContain("3号");
    expect(demonInfo?.guide).toContain("4号");
    expect(demonInfo?.guide).toContain("2号");

    const minionInfo = calculateNightInfoViaNewEngine(
      null,
      seats,
      2,
      "firstNight",
      null,
      1,
      "minion_info"
    );
    expect(minionInfo?.guide).toContain("1号");
    expect(minionInfo?.guide).toContain("2号");
  });

  it("女祭司#0 & 修行者#0 & 失忆者#0/#1/#2：指引与方向检测", async () => {
    // 官方范例: 女祭司 #0
    // 官方范例: 女祭司（实验角色） #0
    const hp = await run(
      "high_priestess",
      [seat(0, "high_priestess"), seat(1, "chef"), seat(2, "goblin"), seat(3, "imp")],
      { night: 1, phase: "firstNight", storytellerInput: { targetId: 1 } }
    );
    expect(hp.info?.targetId).toBe(1);

    // 官方范例: 修行者 #0
    const pil = await run(
      "pilgrim",
      [seat(0, "chef"), seat(1, "pilgrim"), seat(2, "organ_grinder"), seat(3, "imp")],
      { seatId: 1, night: 1, phase: "firstNight" }
    );
    expect(pil.info?.direction).toBe("右方");

    // 官方范例: 失忆者 #0
    // 官方范例: 失忆者 #1
    // 官方范例: 失忆者 #2
    const amn = await run(
      "amnesiac",
      [seat(0, "amnesiac"), seat(1, "chef"), seat(2, "imp")],
      {
        night: 1,
        phase: "firstNight",
        storytellerInput: { secretAbility: { description: "邻近存活镇民数量" } },
      }
    );
    expect(amn.info?.amnesiacActive).toBe(true);
    expect(amn.info?.secretAbility?.description).toContain("镇民");
  });

  it("守夜人#0：清醒通知目标我是守夜人；醉酒不通知；涡流世界给出错误座位", async () => {
    // 官方范例: 守夜人 #0
    // 官方范例: 守夜人（实验角色） #0
    const seats = [
      seat(0, "night_watchman"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "imp"),
    ];
    const sober = await run("night_watchman", seats, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(sober.info?.targetNotified).toBe(true);
    expect(sober.info?.revealedWatchmanId).toBe(0);

    const drunk = await run(
      "night_watchman",
      seats.map((s) => (s.id === 0 ? { ...s, isDrunk: true } : s)),
      { night: 1, phase: "firstNight", targets: [1] }
    );
    expect(drunk.info?.targetNotified).toBe(false);

    const vortoxSeats = [
      seat(0, "night_watchman"),
      seat(1, "chef"),
      seat(2, "empath"),
      seat(3, "vortox"),
    ];
    const underVortox = await run("night_watchman", vortoxSeats, {
      night: 1,
      phase: "firstNight",
      targets: [1],
      snapshot: { isVortoxWorld: true },
    });
    expect(underVortox.info?.targetNotified).toBe(true);
    expect(underVortox.info?.revealedWatchmanId).not.toBe(0);
  });

  it("食人族#0 & 戏法师#0 & 异教领袖#0 & 杂技演员#0", async () => {
    // 官方范例: 食人族 #0
    // 官方范例: 食人族（实验角色） #0
    const canSeats = [
      seat(0, "cannibal"),
      seat(1, "clockmaker", { isDead: true }),
      seat(2, "imp"),
    ];
    const canRes = await run("cannibal", canSeats, {
      night: 2,
      snapshot: { executedToday: 1 },
    });
    expect(canRes.info?.gainedRoleId).toBe("clockmaker");

    // 官方范例: 戏法师 #0
    // 官方范例: 戏法师（实验角色） #0
    const conSeats = [
      seat(0, "conjurer"),
      seat(1, "imp"),
      seat(2, "poisoner"),
      seat(3, "baron"),
      seat(4, "chef"),
    ];
    const wrong = await run("conjurer", conSeats, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [4], guessedMinionIds: [] },
    });
    expect(wrong.info?.goodWinTriggered).toBe(false);

    const right = await run("conjurer", conSeats, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [1], guessedMinionIds: [2, 3] },
    });
    expect(right.info?.goodWinTriggered).toBe(true);

    const drunkRight = await run(
      "conjurer",
      conSeats.map((s) => (s.id === 0 ? { ...s, isDrunk: true } : s)),
      {
        phase: "day",
        storytellerInput: { guessedDemonIds: [1], guessedMinionIds: [2, 3] },
      }
    );
    expect(drunkRight.info?.goodWinTriggered).toBe(false);

    // 官方范例: 异教领袖 #0
    const clSeats = [
      seat(0, "cult_leader"),
      seat(1, "town_crier"),
      seat(2, "goblin"),
      seat(3, "no_dashii"),
    ];
    const poisonedCult = await run(
      "cult_leader",
      [seat(0, "no_dashii"), seat(1, "cult_leader"), seat(2, "goblin"), seat(3, "chef")],
      { seatId: 1, night: 2 }
    );
    expect(poisonedCult.seats[1].isEvilConverted).toBeFalsy();
    const soberCult = await run("cult_leader", clSeats, { seatId: 0, night: 2 });
    expect(soberCult.info?.evilNeighborCount).toBe(1);

    // 官方范例: 杂技演员 #0
    const acrSeats = [
      seat(0, "acrobat"),
      seat(1, "sailor", { isDrunk: true }),
      seat(2, "tinker"),
      seat(3, "imp"),
    ];
    const dieAcrobat = await run("acrobat", acrSeats, { night: 2, targets: [1] });
    expect(dieAcrobat.info?.acrobatDies).toBe(true);
    const liveAcrobat = await run("acrobat", acrSeats, { night: 2, targets: [2] });
    expect(liveAcrobat.info?.acrobatDies).toBe(false);
  });
});

describe("扩展外来者 · 官方范例可执行夹具", () => {
  it("告密者#0 & 解谜大师#0 & 狂热者#0 & 帽匠#0/#1/#2", async () => {
    // 官方范例: 告密者 #0
    // 官方范例: 告密者（实验角色） #0
    const snSeats = [
      seat(0, "snitch"),
      seat(1, "poisoner"),
      seat(2, "imp"),
      seat(3, "chef"),
    ];
    const snRes = await run("snitch", snSeats, {
      night: 1,
      phase: "firstNight",
      snapshot: { scriptRoles: appRoles },
    });
    expect(Array.isArray(snRes.info?.absentRoles)).toBe(true);
    expect(snRes.info.absentRoles.length).toBe(3);

    // 官方范例: 解谜大师 #0
    // 官方范例: 解谜大师（实验角色） #0
    const pzSeats = [
      seat(0, "puzzlemaster"),
      seat(1, "empath", { statusEffects: [{ type: "drunk", source: "puzzlemaster" }] }),
      seat(2, "imp"),
      seat(3, "chef"),
    ];
    const pzHit = await run("puzzlemaster", pzSeats, {
      phase: "day",
      storytellerInput: { guessSeatId: 1 },
    });
    expect(pzHit.info?.correct).toBe(true);
    expect(pzHit.info?.revealedDemonSeatId).toBe(2);

    const pzMiss = await run("puzzlemaster", pzSeats, {
      phase: "day",
      storytellerInput: { guessSeatId: 3 },
    });
    expect(pzMiss.info?.correct).toBe(false);
    expect(pzMiss.info?.revealedDemonSeatId).not.toBe(2);

    // 官方范例: 狂热者 #0
    // 官方范例: 狂热者（实验角色） #0
    const zea = await run(
      "zealot",
      [seat(0, "zealot"), seat(1, "imp"), seat(2, "chef")],
      { phase: "day", meta: { zealotVoted: false } }
    );
    expect(zea.info?.mustVote).toBe(true);
    expect(zea.info?.diesIfNotVoted).toBe(true);

    // 官方范例: 帽匠 #0
    // 官方范例: 帽匠 #1
    // 官方范例: 帽匠 #2
    const hatSeats = [
      seat(0, "hatter", { isDead: true }),
      seat(1, "imp"),
      seat(2, "assassin"),
      seat(3, "chef"),
    ];
    const hat = await run("hatter", hatSeats, { night: 2 });
    expect(hat.info?.swapEnabled).toBe(true);
    expect(hat.snapshot.hatterDied).toBe(true);
  });

  it("魔像#0 & 食人魔#0 & 瘟疫医生#0 & 异端分子#0 & 隐士#0", async () => {
    // 官方范例: 魔像 #0
    // 官方范例: 魔像（实验角色） #0
    const golemSeats = [
      seat(0, "golem"),
      seat(1, "poppy_grower"),
      seat(2, "recluse", { registerAsDemon: true }),
      seat(3, "imp"),
    ];
    const hitPoppy = await run("golem", golemSeats, { phase: "day", targets: [1] });
    expect(hitPoppy.info?.targetDies).toBe(true);
    expect(hitPoppy.seats[1].isDead).toBe(true);

    const hitRecluse = await run("golem", golemSeats, { phase: "day", targets: [2] });
    expect(hitRecluse.info?.isDemon).toBe(true);
    expect(hitRecluse.info?.targetDies).toBe(false);

    // 官方范例: 食人魔 #0
    // 官方范例: 食人魔（实验角色） #0
    const ogreEvil = await run(
      "ogre",
      [seat(0, "ogre"), seat(1, "summoner"), seat(2, "imp")],
      { night: 1, phase: "firstNight", targets: [1] }
    );
    expect(ogreEvil.info?.becomesEvil).toBe(true);
    expect(ogreEvil.seats[0].isEvilConverted).toBe(true);

    const ogreGood = await run(
      "ogre",
      [seat(0, "ogre"), seat(1, "banshee"), seat(2, "imp")],
      { night: 1, phase: "firstNight", targets: [1] }
    );
    expect(ogreGood.info?.becomesEvil).toBe(false);
    expect(ogreGood.seats[0].isEvilConverted).toBeFalsy();

    // 官方范例: 瘟疫医生 #0
    // 官方范例: 瘟疫医生（实验角色） #0
    const pd = await run(
      "plague_doctor",
      [seat(0, "plague_doctor", { isDead: true }), seat(1, "chef"), seat(2, "imp")],
      { night: 2, storytellerInput: { minionRole: "poisoner" } }
    );
    expect(pd.info?.storytellerAcquired).toBe(true);
    expect(pd.snapshot.storytellerAbilities?.[0]?.roleId).toBe("poisoner");

    // 官方范例: 异端分子 #0
    // 官方范例: 异端分子（实验角色） #0
    // 恶魔自杀 ⇒ 原判善良胜被异端分子反转 ⇒ 邪恶胜
    const hereticImpSelfKill = judge(
      [
        seat(0, "heretic"),
        seat(1, "imp", { isDead: true }),
        seat(2, "chef"),
        seat(3, "empath"),
      ],
      "night_death"
    );
    expect(hereticImpSelfKill.winner).toBe("Evil");
    expect(hereticImpSelfKill.reasonCode).toBe("HERETIC_SWAP_EVIL_WIN");

    // 死去的异端分子依然反转：圣徒被处决 ⇒ 善良胜
    const deadHereticSaint = judge(
      [
        seat(0, "heretic", { isDead: true }),
        seat(1, "saint", { isDead: true, executedToday: true }),
        seat(2, "imp"),
      ],
      "execution",
      1
    );
    expect(deadHereticSaint.winner).toBe("Good");
    expect(deadHereticSaint.reasonCode).toBe("HERETIC_SWAP_GOOD_WIN");

    // 中毒的异端分子不反转：恶魔死 ⇒ 善良正常获胜
    const poisonedHereticImpDead = judge(
      [
        seat(0, "heretic", { isPoisoned: true }),
        seat(1, "imp", { isDead: true }),
        seat(2, "chef"),
      ],
      "night_death"
    );
    expect(poisonedHereticImpDead.winner).toBe("Good");
    expect(poisonedHereticImpDead.reasonCode).toBe("DEMON_ALL_DEAD");

    // 官方范例: 隐士 #0
    // 官方范例: 隐士（实验角色） #0
    const her = await run(
      "hermit",
      [seat(0, "hermit"), seat(1, "imp"), seat(2, "chef")],
      { phase: "day" }
    );
    expect(her.info?.hermitActive).toBe(true);
    expect(her.info?.grantsAllOutsiderAbilities).toBe(true);
  });
});
