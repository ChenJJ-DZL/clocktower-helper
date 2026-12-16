/**
 * W12.16 P1 & P2 缺陷直接修复回归测试
 *
 * 覆盖：
 * - P1-1: lleechAbility / leechAbility 单一真实来源 + 毒醉门控 + 宿主共生判据
 * - P1-2: lil_monsta 死亡占位（含存活照看者 vs 无存活照看者）+ I2/I3 + 动态队列
 * - P1-3: conjurer（戏法师 / Alsaahir）只匹配非旅行者恶魔与爪牙（含善良转化，不含邪恶镇民/外来者）
 * - P2-1: app/data.ts 移除「详见官方《黯月初升》扩展说明」与「占位」文案
 * - P2-3: inn_attendant / qiongqi / taotie / taowu / zhen 醉酒/中毒门控
 */
import { beforeAll, describe, expect, it } from "vitest";
import { roles as APP_ROLES } from "../../../app/data";
import { checkGameEnd, processGameEvent } from "../../../app/gameLogic";
import { abilityPriorityCalculation } from "../../utils/abilityPriorityMiddleware";
import { generateDynamicNightQueue } from "../../utils/dynamicQueueGenerator";
import {
  cleanupDeadSourcePoisons,
  computeIsPoisoned,
} from "../../utils/gameRules";
import {
  buildAbilityMap,
  buildFullNightOrder,
  I1DeathMarkersConsistent,
  I2QueueLegality,
  I3DeadPlayerAbilityBlocked,
} from "../../utils/invariantTesting";
import { settleDawn } from "../../utils/invariantTesting/simulator";
import {
  isProtectedByAliveLeechHost,
  resolveLeechChainDeaths,
} from "../../utils/leechHostRule";
import { generateNightInfo } from "../../utils/nightInfoGenerator";
import { availableRolesForRoleSelection } from "../../utils/roleSelectionPool";
import {
  getAbilityForRole,
  initializeAbilityRegistry,
} from "../new_engine/abilityRegistry";
import { acrobatAbility } from "../new_engine/acrobat.ability";
import { conjurerAbility } from "../new_engine/conjurer.ability";
import { engineerAbility } from "../new_engine/engineer.ability";
import { hatterAbility } from "../new_engine/hatter.ability";
import { inn_attendantAbility } from "../new_engine/inn_attendant.ability";
import { leechAbility } from "../new_engine/leech.ability";
import { lil_monstaAbility } from "../new_engine/lil_monsta.ability";
import { lizAbility } from "../new_engine/liz.ability";
import { lleechAbility } from "../new_engine/lleech.ability";
import { missionaryAbility } from "../new_engine/missionary.ability";
import { ojoAbility } from "../new_engine/ojo.ability";
import { plagueDoctorAbility } from "../new_engine/plague_doctor.ability";
import { poisonerAbility } from "../new_engine/poisoner.ability";
import { preacherAbility } from "../new_engine/preacher.ability";
import { qiongqiAbility } from "../new_engine/qiongqi.ability";
import { taotieAbility } from "../new_engine/taotie.ability";
import { taowuAbility } from "../new_engine/taowu.ability";
import { widowAbility } from "../new_engine/widow.ability";
import { zhenAbility } from "../new_engine/zhen.ability";
import { applyHereticVictoryFlip, hasEffectiveHeretic } from "../../utils/actorVictory";
import { isSeatProtected, isImmuneToDemonKill, resolveMayorDemonKill } from "../../utils/soldierImmunity";
import { applyXaanDoomPoison, resolveXaanNightPoison } from "../../utils/xaanRule";
import { alHadikhiaAbility } from "../new_engine/al_hadikhia.ability";
import { bansheeAbility } from "../new_engine/banshee.ability";
import { dreamerAbility } from "../new_engine/dreamer.ability";
import { hadesiaAbility } from "../new_engine/hadesia.ability";
import { legionAbility } from "../new_engine/legion.ability";
import { lord_of_typhonAbility } from "../new_engine/lord_of_typhon.ability";
import { organ_grinderAbility } from "../new_engine/organ_grinder.ability";
import { shamanAbility } from "../new_engine/shaman.ability";
import { slayerAbility } from "../new_engine/slayer.ability";
import { vortoxAbility } from "../new_engine/vortox.ability";
import { xaanAbility } from "../new_engine/xaan.ability";
import { yaggababbleAbility } from "../new_engine/yaggababble.ability";
import { board, runRole } from "./_tbHarness";

const poisonSeat = (seats: any[], id = 0) =>
  seats.map((s) =>
    s.id === id
      ? { ...s, isPoisoned: true, statusEffects: [{ type: "poisoned" }] }
      : s
  );

describe("W12.16 P1-3 · 戏法师（conjurer）严格匹配恶魔与爪牙", () => {
  it("忽略邪恶镇民（如赏金猎人转化），且必须猜中善良阵营恶魔/爪牙，忽略邪恶旅行者", async () => {
    const seats = board(["conjurer", "chef", "poisoner", "imp", "scapegoat"]);
    // 1号 厨师转为邪恶（非爪牙非恶魔）；2号 投毒者转为善良（仍为爪牙）；4号 替罪羊为邪恶旅行者
    seats[1] = { ...seats[1], isEvilConverted: true };
    seats[2] = { ...seats[2], isGoodConverted: true };
    seats[4] = { ...seats[4], isEvilConverted: true };

    const rightGuess = await runRole(conjurerAbility, seats, 0, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [3], guessedMinionIds: [2] },
    });
    expect(rightGuess.meta.abilityResult.goodWinTriggered).toBe(true);
    expect((rightGuess.snapshot as any).goodWins).toBe(true);

    const wrongIncludeTownsfolk = await runRole(conjurerAbility, seats, 0, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [3], guessedMinionIds: [1, 2] },
    });
    expect(wrongIncludeTownsfolk.meta.abilityResult.goodWinTriggered).toBe(
      false
    );
  });

  it("军团（Legion）按恶魔计算，小怪宝仅照看者按恶魔计算", async () => {
    const legionSeats = board(["conjurer", "chef", "legion", "baron"]);
    const okLegion = await runRole(conjurerAbility, legionSeats, 0, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [2], guessedMinionIds: [3] },
    });
    expect(okLegion.meta.abilityResult.goodWinTriggered).toBe(true);

    const badLegion = await runRole(conjurerAbility, legionSeats, 0, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [], guessedMinionIds: [2, 3] },
    });
    expect(badLegion.meta.abilityResult.goodWinTriggered).toBe(false);

    const lilSeats = board(["conjurer", "chef", "lil_monsta", "poisoner"]);
    lilSeats[3] = { ...lilSeats[3], isLilMonstaHolder: true };
    const okLil = await runRole(conjurerAbility, lilSeats, 0, {
      phase: "day",
      storytellerInput: { guessedDemonIds: [3], guessedMinionIds: [] },
    });
    expect(okLil.meta.abilityResult.goodWinTriggered).toBe(true);
  });
});

describe("W12.16 P1-2 · 小怪宝死亡占位与 I2/I3 不变量一致性", () => {
  it("原占位死亡且无存活照看者时 preCheck 中止且 I3 无违例；有存活照看者时允许行动与入队", async () => {
    initializeAbilityRegistry();
    const abilityMap = buildAbilityMap();
    const order = buildFullNightOrder();

    // 场景 A：原占位 0 号已死，且无任何存活照看者
    const deadSolo = board(["lil_monsta", "chef", "empath", "butler"]);
    deadSolo[0] = { ...deadSolo[0], isDead: true };
    const abortRes = await runRole(lil_monstaAbility, deadSolo, 0, {
      night: 2,
    });
    expect(abortRes.aborted).toBe(true);

    const queueA = generateDynamicNightQueue(
      order,
      { nightCount: 2, seats: deadSolo } as any,
      { isFirstNight: false }
    );
    expect(queueA.some((n) => n.roleId === "lil_monsta")).toBe(false);

    const i3A = await I3DeadPlayerAbilityBlocked(
      {
        nightCount: 2,
        isFirstNight: false,
        queue: [],
        initialSnapshot: { nightCount: 2, seats: deadSolo } as any,
        finalSnapshot: { nightCount: 2, seats: deadSolo } as any,
        actions: [],
      },
      abilityMap
    );
    expect(i3A).toEqual([]);

    // 场景 B：原占位 0 号已死，但存活爪牙 1 号正在照看小怪宝
    const withHolder = board(["lil_monsta", "poisoner", "chef", "empath"]);
    withHolder[0] = { ...withHolder[0], isDead: true };
    withHolder[1] = {
      ...withHolder[1],
      isLilMonstaHolder: true,
      statusDetails: ["is_lil_monsta"],
    };
    const activeRes = await runRole(lil_monstaAbility, withHolder, 0, {
      night: 2,
      storytellerInput: { lilMonstaHolder: 1 },
    });
    expect(activeRes.aborted).toBe(false);

    const queueB = generateDynamicNightQueue(
      order,
      { nightCount: 2, seats: withHolder } as any,
      { isFirstNight: false }
    );
    expect(queueB.some((n) => n.roleId === "lil_monsta")).toBe(true);
    expect(
      I2QueueLegality(
        {
          nightCount: 2,
          isFirstNight: false,
          queue: queueB,
          initialSnapshot: { nightCount: 2, seats: withHolder } as any,
          finalSnapshot: { nightCount: 2, seats: withHolder } as any,
          actions: [],
        },
        abilityMap
      )
    ).toEqual([]);
    const i3B = await I3DeadPlayerAbilityBlocked(
      {
        nightCount: 2,
        isFirstNight: false,
        queue: queueB,
        initialSnapshot: { nightCount: 2, seats: withHolder } as any,
        finalSnapshot: { nightCount: 2, seats: withHolder } as any,
        actions: [],
      },
      abilityMap
    );
    expect(i3B).toEqual([]);
  });
});

describe("W12.16 P1-1 · 痢蛭（lleech / leech）注册统一、毒醉门控与宿主共生", () => {
  beforeAll(() => {
    initializeAbilityRegistry();
  });

  it("abilityRegistry 与 leechAbility 指向同一实现，首夜中毒不绑定宿主，健康首夜绑定、次夜击杀", async () => {
    expect(getAbilityForRole("leech")).toBe(lleechAbility);
    expect(leechAbility).toBe(lleechAbility);

    // 首夜中毒：不落 leech_host / poisoned / lleechHost
    const pFirst = poisonSeat(board(["leech", "chef", "empath"]), 0);
    const pFirstRes = await runRole(lleechAbility, pFirst, 0, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(pFirstRes.meta.abilityResult.applied).toBe(false);
    expect(pFirstRes.snapshot.lleechHost).toBeUndefined();
    expect(
      (pFirstRes.snapshot.seats[1].statusEffects ?? []).some(
        (e: any) => e.type === "leech_host" || e.type === "poisoned"
      )
    ).toBe(false);

    // 首夜健康：绑定 1 号为宿主并使其永久中毒
    const healthy = board(["leech", "chef", "empath"]);
    const hostRes = await runRole(lleechAbility, healthy, 0, {
      night: 1,
      phase: "firstNight",
      targets: [1],
    });
    expect(hostRes.meta.abilityResult.applied).toBe(true);
    expect(hostRes.snapshot.lleechHost).toBe(1);
    expect(hostRes.snapshot.seats[1].isPoisoned).toBe(true);
    expect(
      hostRes.snapshot.seats[1].statusEffects.some(
        (e: any) => e.type === "leech_host"
      )
    ).toBe(true);

    // 次夜健康：击杀 2 号
    const killRes = await runRole(lleechAbility, hostRes.snapshot.seats, 0, {
      night: 2,
      targets: [2],
    });
    expect(killRes.meta.abilityResult.killed).toBe(true);
    expect(killRes.snapshot.seats[2].markedForDeath).toBe(true);

    // 宿主共生规则：宿主存活时清醒痢蛭免疫死亡；中毒痢蛭不免疫；宿主死亡时连带死亡（主谋相克除外）
    expect(
      isProtectedByAliveLeechHost(
        hostRes.snapshot.seats,
        hostRes.snapshot.seats[0]
      )
    ).toBe(true);
    const drunkLeech = poisonSeat(hostRes.snapshot.seats, 0);
    expect(isProtectedByAliveLeechHost(drunkLeech, drunkLeech[0])).toBe(false);

    const hostDeadSeats = hostRes.snapshot.seats.map((s: any) =>
      s.id === 1 ? { ...s, isDead: true } : s
    );
    expect(resolveLeechChainDeaths(hostDeadSeats, 1)).toEqual([0]);

    const mastermindSeats = [
      ...hostDeadSeats,
      {
        id: 3,
        role: { id: "mastermind", name: "主谋", type: "minion" },
        isDead: false,
        statusEffects: [],
      },
    ];
    expect(
      resolveLeechChainDeaths(mastermindSeats, 1, { isExecution: true })
    ).toEqual([]);
  });
});

describe("W12.16 P2-1 & P2-3 · 文案占位清理与五角色醉酒/中毒门控", () => {
  it("app/data.ts 中不再存在扩展占位说明与「占位」文案", () => {
    const placeholders = APP_ROLES.filter(
      (r) =>
        (r.ability ?? "").includes("详见官方") ||
        (r.ability ?? "").includes("（占位") ||
        (r.fullDescription ?? "").includes("（占位")
    );
    expect(placeholders.map((r) => r.id)).toEqual([]);
  });

  it("inn_attendant / qiongqi / taotie / taowu / zhen 在中毒时均不落地效果", async () => {
    const innSeats = poisonSeat(board(["inn_attendant", "chef", "imp"]), 0);
    const innRes = await runRole(inn_attendantAbility, innSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(innRes.meta.abilityResult.applied).toBe(false);
    expect(
      (innRes.snapshot.seats[1].statusEffects ?? []).some(
        (e: any) => e.type === "protected"
      )
    ).toBe(false);

    const qSeats = poisonSeat(
      board(["qiongqi", "butler", "chef", "empath"]),
      0
    );
    const qRes = await runRole(qiongqiAbility, qSeats, 0, {
      night: 2,
      targets: [2],
      snapshot: { outsiderDiedToday: true },
    });
    expect(qRes.snapshot.seats[2].isDead).toBe(false);
    expect(qRes.snapshot.seats[2].markedForDeath).not.toBe(true);

    const tSeats = poisonSeat(
      board(["taotie", "chef", "butler", "poisoner"]),
      0
    );
    const tRes = await runRole(taotieAbility, tSeats, 0, {
      night: 2,
      targets: [1, 2, 3],
    });
    expect(tRes.snapshot.seats.some((s: any) => s.markedForDeath)).toBe(false);

    const twSeats = poisonSeat(board(["taowu", "chef", "empath"]), 0);
    const twRes = await runRole(taowuAbility, twSeats, 0, {
      night: 2,
      targets: [1],
    });
    expect(twRes.snapshot.seats[1].markedForDeath).not.toBe(true);

    const zSeats = poisonSeat(board(["zhen", "chef", "empath"]), 0);
    const zRes = await runRole(zhenAbility, zSeats, 0, {
      night: 2,
      storytellerInput: { roleId: "chef" },
    });
    expect(zRes.snapshot.seats[1].isDead).toBe(false);
    expect(zRes.snapshot.seats[1].isPoisoned).toBe(false);
  });
});

describe("W12.16 二轮深扫补充修复回归", () => {
  it("Fix A: 杂技演员（acrobat）首夜中止、次夜真实自杀落地、自身醉酒/中毒失效", async () => {
    const seats = board(["acrobat", "chef", "imp"]);

    const n1 = await runRole(acrobatAbility, seats, 0, {
      night: 1,
      targets: [1],
      snapshot: { isFirstNight: true },
    });
    expect(n1.aborted).toBe(true);

    // 自身中毒时，即使目标中毒也不自杀
    const selfPoisoned = poisonSeat(poisonSeat(seats, 0), 1);
    const corruptedRes = await runRole(acrobatAbility, selfPoisoned, 0, {
      night: 2,
      targets: [1],
    });
    expect(corruptedRes.meta.abilityEffective).toBe(false);
    expect(corruptedRes.meta.abilityResult.acrobatDies).toBe(false);
    expect(corruptedRes.meta.abilityResult.killed).toBe(false);
    expect(corruptedRes.snapshot.seats[0].markedForDeath).not.toBe(true);

    // 自身正常 + 目标中毒 → 真实标记自杀，黎明结算 isDead=true 且通过 I1
    const healthyVsPoison = poisonSeat(seats, 1);
    const killRes = await runRole(acrobatAbility, healthyVsPoison, 0, {
      night: 2,
      targets: [1],
    });
    expect(killRes.meta.abilityResult.acrobatDies).toBe(true);
    expect(killRes.meta.abilityResult.killed).toBe(true);
    expect(killRes.snapshot.seats[0].markedForDeath).toBe(true);
    expect(killRes.snapshot.seats[0].deathSource).toBe("acrobat_detect");

    const dawn = settleDawn(killRes.snapshot);
    expect(dawn.seats[0].isDead).toBe(true);
    expect(
      I1DeathMarkersConsistent({ finalSnapshot: dawn } as any, {})
    ).toEqual([]);
  });

  it("Fix B: app/gameLogic 戏法师/异教领袖遵守诺-达邻座中毒、咖啡师豁免与涡流免疫", () => {
    // 0 号 诺-达 邻接 1 号 戏法师（中毒失效） + 3 号 非镇民（小怪宝照看）
    const seatsNoDashii = board([
      "no_dashii",
      "conjurer",
      "baron",
      "saint",
      "butler",
    ]);
    const blocked = checkGameEnd(seatsNoDashii, "check_phase", null, {
      conjurerCorrectSeatId: 1,
    });
    expect(blocked.isGameOver).toBe(false);

    // 咖啡师清醒豁免后允许获胜
    const baristaSeats = seatsNoDashii.map((s: any, idx: number) =>
      idx === 1 ? { ...s, baristaCleared: true } : s
    );
    const allowed = checkGameEnd(baristaSeats, "check_phase", null, {
      conjurerCorrectSeatId: 1,
    });
    expect(allowed.isGameOver).toBe(true);
    expect(allowed.winner).toBe("Good");

    // 涡流在场不干扰非信息类镇民戏法师
    const vortoxSeats = board(["vortox", "chef", "conjurer", "baron", "saint"]);
    const vortoxAllowed = checkGameEnd(vortoxSeats, "check_phase", null, {
      conjurerCorrectSeatId: 2,
    });
    expect(vortoxAllowed.isGameOver).toBe(true);
    expect(vortoxAllowed.winner).toBe("Good");

    // 异教领袖同样受诺-达邻座压制与咖啡师豁免
    const clSeats = board(["no_dashii", "cult_leader", "chef", "imp", "saint"]);
    expect(
      checkGameEnd(clSeats, "check_phase", null, {
        cultLeaderUnanimousSeatId: 1,
      }).isGameOver
    ).toBe(false);
    const clBarista = clSeats.map((s: any, idx: number) =>
      idx === 1 ? { ...s, baristaCleared: true } : s
    );
    expect(
      checkGameEnd(clBarista, "check_phase", null, {
        cultLeaderUnanimousSeatId: 1,
      }).isGameOver
    ).toBe(true);
  });

  it("Fix C: 寡妇/痢蛭毒源死亡/失能动态失活，且 simulator.settleDawn 对齐宿主免死/连带死亡/毒清理", async () => {
    const seats = board(["chef", "empath", "imp", "widow"]);
    const wRes = await runRole(widowAbility, seats, 3, {
      night: 1,
      targets: [0],
    });
    const afterWidow = wRes.snapshot.seats as any[];
    expect(computeIsPoisoned(afterWidow[0], afterWidow)).toBe(true);

    // 寡妇临时中毒/醉酒期间，中毒效果暂停；恢复清醒后恢复
    const drunkWidow = afterWidow.map((s, idx) =>
      idx === 3 ? { ...s, isDrunk: true } : s
    );
    expect(computeIsPoisoned(drunkWidow[0], drunkWidow)).toBe(false);
    const mwRes = await abilityPriorityCalculation({
      snapshot: { seats: drunkWidow } as any,
      actionNode: { seatId: 0, roleId: "chef" } as any,
      targetIds: [],
      meta: {},
      aborted: false,
    });
    expect(mwRes.meta.abilityEffective).toBe(true);

    // 寡妇死亡后，清理残留毒标记；若目标同时被投毒者下毒则保留后者
    const deadWidow = afterWidow.map((s, idx) =>
      idx === 3 ? { ...s, isDead: true } : s
    );
    expect(computeIsPoisoned(deadWidow[0], deadWidow)).toBe(false);
    const cleaned = cleanupDeadSourcePoisons(deadWidow);
    expect(cleaned[0].isPoisoned).toBe(false);

    // 黎明结算：痢蛭宿主存活时免疫 markedForDeath 夜间击杀；宿主死亡时痢蛭连带死亡且通过 I1
    const leechSeats = board(["leech", "chef", "monk", "poisoner", "imp"]);
    const hosted = await runRole(lleechAbility, leechSeats, 0, {
      night: 1,
      targets: [1],
      snapshot: { isFirstNight: true },
    });
    const attemptKillLeech = hosted.snapshot.seats.map((s: any, idx: number) =>
      idx === 0
        ? {
            ...s,
            markedForDeath: true,
            diedAtNight: 2,
            killedBy: "assassin",
            deathSource: "assassin",
          }
        : s
    );
    const dawnSaved = settleDawn({
      ...hosted.snapshot,
      nightCount: 2,
      seats: attemptKillLeech,
    } as any);
    expect(dawnSaved.seats[0].isDead).toBe(false);
    expect(
      I1DeathMarkersConsistent({ finalSnapshot: dawnSaved } as any, {})
    ).toEqual([]);

    const killHost = hosted.snapshot.seats.map((s: any, idx: number) =>
      idx === 1
        ? {
            ...s,
            markedForDeath: true,
            diedAtNight: 2,
            killedBy: "imp",
            deathSource: "imp_kill",
          }
        : s
    );
    const dawnChain = settleDawn({
      ...hosted.snapshot,
      nightCount: 2,
      seats: killHost,
    } as any);
    expect(dawnChain.seats[1].isDead).toBe(true);
    expect(dawnChain.seats[0].isDead).toBe(true);
    expect((dawnChain.seats[0] as any).deathSource).toBe("leech_host_death");
  });

  it("Fix D & E: leech/acrobat/missionary/qutler/ranger 目标配置与首/次夜提示及 zhen 镇民候选池", () => {
    initializeAbilityRegistry();
    const seats = board([
      "leech",
      "acrobat",
      "missionary",
      "qutler",
      "ranger",
      "chef",
    ]);

    const leechN1 = generateNightInfo(null, seats, 0, "firstNight", null, 1);
    const leechN2 = generateNightInfo(null, seats, 0, "night", null, 2);
    expect(leechN1?.guide).toContain("宿主");
    expect(leechN2?.guide).toContain("他死亡");
    expect(leechN1?.targetLimit).toEqual({ min: 1, max: 1 });
    expect(leechN2?.validTargetIds?.length ?? 0).toBeGreaterThan(0);
    expect(leechN2?.interaction?.type).toBe("choose_player");

    const acrobatInfo = generateNightInfo(null, seats, 1, "night", null, 2);
    expect(acrobatInfo?.targetLimit).toEqual({ min: 1, max: 1 });
    expect(acrobatInfo?.canSelectSelf).toBe(true);
    expect(acrobatInfo?.validTargetIds).toContain(1);

    const missionaryInfo = generateNightInfo(
      null,
      seats,
      2,
      "firstNight",
      null,
      1
    );
    expect(missionaryInfo?.targetLimit).toEqual({ min: 1, max: 1 });
    expect(missionaryInfo?.canSelectSelf).toBe(false);

    const qutlerInfo = generateNightInfo(null, seats, 3, "night", null, 2);
    expect(qutlerInfo?.targetLimit).toEqual({ min: 1, max: 1 });
    expect(qutlerInfo?.canSelectSelf).toBe(false);

    const rangerInfo = generateNightInfo(null, seats, 4, "night", null, 2);
    expect(rangerInfo?.targetLimit).toEqual({ min: 0, max: 1 });
    expect(rangerInfo?.validTargetIds?.length ?? 0).toBeGreaterThan(0);

    const zhenPool = availableRolesForRoleSelection("zhen", APP_ROLES);
    expect(zhenPool.length).toBeGreaterThan(0);
    expect(zhenPool.every((r) => r.type === "townsfolk")).toBe(true);
  });

  it("Fix F: 奥乔(ojo) 与利兹(liz) 遵循毒醉门控及奥乔保护/免疫校验", async () => {
    const ojoPoisoned = poisonSeat(board(["ojo", "chef", "soldier", "imp"]), 0);
    const pRes = await runRole(ojoAbility, ojoPoisoned, 0, {
      night: 2,
      storytellerInput: { targetRoleId: "chef" },
    });
    expect(pRes.meta.abilityEffective).toBe(false);
    expect(pRes.meta.abilityResult.killed).toBe(false);
    expect(pRes.snapshot.seats[1].isDead).toBe(false);

    const ojoSeats = board(["ojo", "soldier", "chef", "imp"]);
    ojoSeats[2] = { ...ojoSeats[2], isProtected: true };
    const soldierRes = await runRole(ojoAbility, ojoSeats, 0, {
      night: 2,
      storytellerInput: { targetRoleId: "soldier" },
    });
    expect(soldierRes.meta.abilityResult.killed).toBe(false);
    expect(soldierRes.snapshot.seats[1].isDead).toBe(false);

    const protectedRes = await runRole(ojoAbility, ojoSeats, 0, {
      night: 2,
      storytellerInput: { targetRoleId: "chef" },
    });
    expect(protectedRes.meta.abilityResult.killed).toBe(false);
    expect(protectedRes.snapshot.seats[2].isDead).toBe(false);

    const lizPoisoned = poisonSeat(
      board(["liz", "poisoner", "chef", "empath"]),
      0
    );
    const lizRes = await runRole(lizAbility, lizPoisoned, 0, {
      night: 2,
      storytellerInput: { lizDies: true },
    });
    expect(lizRes.meta.abilityResult.lizDies).toBe(false);
    expect(lizRes.snapshot.seats[0].isDead).toBe(false);
    expect(lizRes.snapshot.seats[1].role.id).toBe("poisoner");
  });

  it("Fix G: 传教士(preacher/missionary) 封禁爪牙能力并在来源死亡后自动恢复；missionary 受毒醉门控", async () => {
    const seats = board(["preacher", "poisoner", "chef", "imp"]);
    const preachRes = await runRole(preacherAbility, seats, 0, {
      night: 1,
      targets: [1],
    });
    const preachedSeats = preachRes.snapshot.seats as any[];
    expect(preachedSeats[1].preached).toBe(true);

    const pBlocked = await runRole(poisonerAbility, preachedSeats, 1, {
      night: 2,
      targets: [2],
    });
    expect(pBlocked.meta.abilityEffective).toBe(false);
    expect(pBlocked.snapshot.seats[2].isPoisoned).toBeFalsy();

    const seatsPreacherDead = preachedSeats.map((s, i) =>
      i === 0 ? { ...s, isDead: true } : s
    );
    const pRestored = await runRole(poisonerAbility, seatsPreacherDead, 1, {
      night: 2,
      targets: [2],
    });
    expect(pRestored.meta.abilityEffective).toBe(true);

    const missPoisoned = poisonSeat(
      board(["missionary", "poisoner", "chef", "imp"]),
      0
    );
    const mRes = await runRole(missionaryAbility, missPoisoned, 0, {
      night: 1,
      targets: [1],
    });
    expect(mRes.meta.abilityResult.isBlocked).toBe(false);
    expect(mRes.snapshot.seats[1].preached).not.toBe(true);
  });

  it("Fix H: engineer/plague_doctor/hatter 毒醉门控 + gameLogic 镇长/理发师状态检查", async () => {
    const engRes = await runRole(
      engineerAbility,
      poisonSeat(board(["engineer", "poisoner", "imp"]), 0),
      0,
      { night: 1, storytellerInput: { swapped: true } }
    );
    expect(engRes.meta.abilityResult.swappedMinions).toBe(false);
    expect((engRes.snapshot as any).engineerUsed).toBeUndefined();

    const pdRes = await runRole(
      plagueDoctorAbility,
      poisonSeat(board(["plague_doctor", "chef", "imp"]), 0).map((s, i) =>
        i === 0 ? { ...s, isDead: true } : s
      ),
      0,
      { night: 2, storytellerInput: { minionRole: "poisoner" } }
    );
    expect(pdRes.meta.abilityResult.storytellerAcquired).toBe(false);
    expect((pdRes.snapshot as any).storytellerAbilities ?? []).toHaveLength(0);

    const hRes = await runRole(
      hatterAbility,
      poisonSeat(board(["hatter", "poisoner", "imp"]), 0).map((s, i) =>
        i === 0 ? { ...s, isDead: true } : s
      ),
      0,
      { night: 2 }
    );
    expect(hRes.meta.abilityResult.swapEnabled).toBe(false);
    expect((hRes.snapshot as any).hatterDied).toBeUndefined();

    const ndMayorSeats = board(["no_dashii", "mayor", "chef"]);
    const ndMayorEnd = checkGameEnd(ndMayorSeats, "check_phase", null);
    expect(ndMayorEnd.winner).not.toBe("Good");

    const poisonedBarber = poisonSeat(board(["barber", "chef", "imp"]), 0);
    const barberEvt = processGameEvent(poisonedBarber as any, "day" as any, {
      type: "EXECUTE_PLAYER",
      targetId: 0,
    });
    expect(barberEvt.nextActionHint).not.toBe("BARBER_SWAP_NEEDED");
  });

  it("Fix I: 异端分子(heretic) 死亡仍生效、醉酒/中毒失效、咖啡师免疫恢复且 checkGameEnd 反转胜负并带 reasonCode", () => {
    const deadHereticGoodWin = board(["heretic", "chef", "imp"]).map((s, i) =>
      i === 0 || i === 2 ? { ...s, isDead: true } : s
    );
    expect(hasEffectiveHeretic(deadHereticGoodWin)).toBe(true);
    expect(applyHereticVictoryFlip("good", deadHereticGoodWin)).toBe("evil");
    const endDeadHeretic = checkGameEnd(deadHereticGoodWin, "execution", 2);
    expect(endDeadHeretic.winner).toBe("Evil");
    expect((endDeadHeretic as any).reasonCode).toBe("HERETIC_SWAP_EVIL_WIN");

    const poisonedHeretic = poisonSeat(board(["heretic", "chef", "imp"]), 0).map(
      (s, i) => (i === 2 ? { ...s, isDead: true } : s)
    );
    expect(hasEffectiveHeretic(poisonedHeretic)).toBe(false);
    expect(applyHereticVictoryFlip("good", poisonedHeretic)).toBe("good");
    const endPoisoned = checkGameEnd(poisonedHeretic, "execution", 2);
    expect(endPoisoned.winner).toBe("Good");
    expect((endPoisoned as any).reasonCode).toBe("DEMON_ALL_DEAD");

    const baristaHeretic = poisonedHeretic.map((s, i) =>
      i === 0 ? { ...s, baristaCleared: true } : s
    );
    expect(hasEffectiveHeretic(baristaHeretic)).toBe(true);
    const endBarista = checkGameEnd(baristaHeretic, "execution", 2);
    expect(endBarista.winner).toBe("Evil");
    expect((endBarista as any).reasonCode).toBe("HERETIC_SWAP_EVIL_WIN");
  });

  it("Fix J: 猎手/筑梦师/报丧女妖/风琴手/灵言师/哈迪寂亚 遵循毒醉门控与首夜守卫", async () => {
    const poisonedSlayer = poisonSeat(board(["slayer", "imp", "chef"]), 0);
    const slayerBlocked = await runRole(slayerAbility, poisonedSlayer, 0, {
      night: 2,
      phase: "day",
      targets: [1],
    });
    expect(slayerBlocked.meta.abilityEffective).toBe(false);
    expect(slayerBlocked.meta.abilityResult?.killed).toBe(false);
    expect(slayerBlocked.snapshot.seats[1].isDead).toBe(false);

    const healthySlayer = board(["slayer", "imp", "chef"]);
    const slayerHit = await runRole(slayerAbility, healthySlayer, 0, {
      night: 2,
      phase: "day",
      targets: [1],
    });
    expect(slayerHit.meta.abilityResult?.killed).toBe(true);
    expect(slayerHit.snapshot.seats[1].isDead).toBe(true);

    const poisonedDreamer = poisonSeat(
      board(["dreamer", "chef", "imp", "poisoner"]),
      0
    );
    const dRes = await runRole(dreamerAbility, poisonedDreamer, 0, {
      night: 2,
      targets: [1],
    });
    expect(dRes.meta.abilityEffective).toBe(false);
    expect(dRes.meta.isCorrupted).toBe(true);

    const bansheePoisoned = poisonSeat(
      board(["banshee", "imp", "chef"]),
      0
    ).map((s, i) => (i === 0 ? { ...s, isDead: true, diedAtNight: 2 } : s));
    const bRes = await runRole(bansheeAbility, bansheePoisoned, 0, {
      night: 2,
      meta: { killedByDemon: true },
    });
    expect(bRes.meta.abilityEffective).toBe(false);
    expect(bRes.meta.abilityResult?.bansheeAwakened).toBe(false);
    expect((bRes.snapshot as any).bansheeAwakened).not.toBe(true);

    const ogPoisoned = poisonSeat(
      board(["organ_grinder", "chef", "imp"]),
      0
    );
    const ogRes = await runRole(organ_grinderAbility, ogPoisoned, 0, {
      night: 2,
    });
    expect(ogRes.meta.abilityResult?.organGrinderActive).toBe(false);
    expect((ogRes.snapshot as any).organGrinderActive).toBe(false);

    const shamanPoisoned = poisonSeat(board(["shaman", "chef", "imp"]), 0);
    const shRes = await runRole(shamanAbility, shamanPoisoned, 0, {
      night: 1,
      phase: "firstNight",
    });
    expect(shRes.meta.abilityResult?.keyword).toBeNull();
    expect(shRes.meta.abilityResult?.isCorrupted).toBe(true);

    const hadN1 = await runRole(
      hadesiaAbility,
      board(["hadesia", "chef", "empath", "imp"]),
      0,
      { night: 1, phase: "firstNight", targets: [1, 2, 3] }
    );
    expect(hadN1.aborted).toBe(true);

    const alPoisoned = poisonSeat(
      board(["al_hadikhia", "chef", "empath", "saint"]),
      0
    );
    const alRes = await runRole(alHadikhiaAbility, alPoisoned, 0, {
      night: 2,
      targets: [1, 2, 3],
    });
    expect(alRes.meta.abilityEffective).toBe(false);
    expect((alRes.snapshot as any).alHadikhiaTargets).toBeUndefined();
    expect(alRes.meta.pendingModal).toBeUndefined();
  });

  it("Fix K: soldierImmunity(poison别名/咖啡师) 与 恶魔保护/士兵/梼杌防护一致性", async () => {
    const soldierPoisonAlias = {
      id: 0,
      role: APP_ROLES.find((r) => r.id === "soldier"),
      statusEffects: [{ type: "poison" }],
    };
    expect(isImmuneToDemonKill(soldierPoisonAlias as any)).toBe(false);
    expect(
      isImmuneToDemonKill({ ...soldierPoisonAlias, baristaCleared: true } as any)
    ).toBe(true);
    expect(isSeatProtected({ isProtected: true } as any)).toBe(true);
    const mayorSeats = board(["imp", "mayor", "chef"]);
    const drunkMayor = { ...mayorSeats[1], isDrunk: true };
    expect(resolveMayorDemonKill(mayorSeats, drunkMayor, 3, 0.1).reason).toBe(
      "disabled_by_status"
    );
    expect(
      resolveMayorDemonKill(
        mayorSeats,
        { ...drunkMayor, baristaCleared: true },
        3,
        0.1
      ).substituted
    ).toBe(true);

    const typhonN1 = await runRole(
      lord_of_typhonAbility,
      board(["lord_of_typhon", "chef", "imp"]),
      0,
      { night: 1, phase: "firstNight", targets: [1] }
    );
    expect(typhonN1.meta.abilityResult?.isFirstNightSetup).toBe(true);
    expect(typhonN1.meta.abilityResult?.killed).toBe(false);
    expect(typhonN1.snapshot.seats[1].isDead).toBe(false);
    expect(lord_of_typhonAbility.targetConfig?.min).toBe(1);

    const typhonVsSoldier = await runRole(
      lord_of_typhonAbility,
      board(["lord_of_typhon", "soldier", "chef"]),
      0,
      { night: 2, targets: [1] }
    );
    expect(typhonVsSoldier.meta.abilityResult?.killed).toBe(false);
    expect(typhonVsSoldier.snapshot.seats[1].isDead).toBe(false);

    const taowuBoards = (demonId: string) =>
      board([demonId, "imp", "poisoner", "chef"]).map((s, i) =>
        i === 1
          ? {
              ...s,
              role: { id: "taowu", name: "梼杌", type: "demon" },
            }
          : s
      );

    const typhonVsTaowu = await runRole(
      lord_of_typhonAbility,
      taowuBoards("lord_of_typhon"),
      0,
      { night: 2, targets: [1] }
    );
    expect(typhonVsTaowu.meta.abilityResult?.taowuSubstituted).toBe(true);
    expect(typhonVsTaowu.snapshot.seats[1].isDead).toBe(false);
    expect(
      (typhonVsTaowu.snapshot.seats[2].statusEffects ?? []).some(
        (e: any) => e.type === "lost_ability"
      )
    ).toBe(true);

    const protectedChef = board([
      "yaggababble",
      "chef",
      "soldier",
      "imp",
    ]).map((s, i) => (i === 1 ? { ...s, isProtected: true } : s));
    const yagProtected = await runRole(yaggababbleAbility, protectedChef, 0, {
      night: 2,
      targets: [1],
      storytellerInput: { curseSpoken: true, spokenCount: 1 },
    });
    expect(yagProtected.meta.abilityResult?.killedIds).toEqual([]);
    expect(yagProtected.snapshot.seats[1].isDead).toBe(false);

    const lilVsSoldier = await runRole(
      lil_monstaAbility,
      board(["lil_monsta", "poisoner", "soldier", "chef"]),
      0,
      {
        night: 2,
        targets: [2],
        snapshot: { lilMonstaHolder: 1 },
      }
    );
    expect(lilVsSoldier.snapshot.seats[2].isDead).toBe(false);

    const legVsProtected = await runRole(
      legionAbility,
      board(["legion", "chef", "empath"]).map((s, i) =>
        i === 1 ? { ...s, isProtected: true } : s
      ),
      0,
      { night: 2, targets: [1] }
    );
    expect(legVsProtected.meta.abilityResult?.killedPlayerId).toBeNull();
    expect(legVsProtected.meta.abilityResult?.isBlocked).toBe(true);
    expect(legVsProtected.snapshot.seats[1].isDead).toBe(false);

    const vortoxVsTaowu = await runRole(
      vortoxAbility,
      taowuBoards("vortox"),
      0,
      { night: 2, targets: [1] }
    );
    expect(vortoxVsTaowu.snapshot.seats[1].isDead).toBe(false);
    expect(
      (vortoxVsTaowu.snapshot.seats[2].statusEffects ?? []).some(
        (e: any) => e.type === "lost_ability"
      )
    ).toBe(true);
  });

  it("Fix L: 限(xaan) 等同于初始外来者数量的夜晚使全部镇民中毒至下个黄昏，死亡/中毒即解除", async () => {
    const initialSeats = board(["xaan", "chef", "empath", "butler", "saint", "imp"]);
    // 初始 2 名外来者（butler + saint），中途就算外来者变化，仍以第 2 夜为准
    const currentSeats = board(["xaan", "chef", "empath", "butler", "baron", "imp"]);

    const n1 = resolveXaanNightPoison({
      seats: currentSeats,
      initialSeats,
      nightCount: 1,
    });
    expect(n1.triggered).toBe(false);
    expect(n1.initialOutsiderCount).toBe(2);

    const n2Run = await runRole(xaanAbility, currentSeats, 0, {
      night: 2,
      snapshot: { initialSeats },
    });
    expect(n2Run.meta.abilityResult?.triggered).toBe(true);
    expect(n2Run.meta.abilityResult?.targetTownsfolkIds).toEqual([1, 2]);
    const n2Seats = n2Run.snapshot.seats as any[];
    expect(computeIsPoisoned(n2Seats[1], n2Seats)).toBe(true);
    expect(computeIsPoisoned(n2Seats[2], n2Seats)).toBe(true);
    expect(computeIsPoisoned(n2Seats[3], n2Seats)).toBe(false); // 外来者不中毒
    expect(computeIsPoisoned(n2Seats[5], n2Seats)).toBe(false); // 恶魔不中毒

    // 限死亡后，源自限的中毒立即失效（SOURCE_DEPENDENT_POISON_SOURCES）
    const afterXaanDead = n2Seats.map((s, i) =>
      i === 0 ? { ...s, isDead: true } : s
    );
    expect(computeIsPoisoned(afterXaanDead[1], afterXaanDead)).toBe(false);
    expect(computeIsPoisoned(afterXaanDead[2], afterXaanDead)).toBe(false);

    // 限中毒时同样立即失效
    const afterXaanPoisoned = poisonSeat(n2Seats, 0);
    expect(computeIsPoisoned(afterXaanPoisoned[1], afterXaanPoisoned)).toBe(
      false
    );

    // 第 3 夜不再触发；0 外来者永不触发；咖啡师免疫的镇民不中限毒
    const n3 = applyXaanDoomPoison(currentSeats, initialSeats, 3);
    expect(n3.resolution.triggered).toBe(false);
    const zeroOutsider = applyXaanDoomPoison(
      board(["xaan", "chef", "imp"]),
      board(["xaan", "chef", "imp"]),
      1
    );
    expect(zeroOutsider.resolution.triggered).toBe(false);

    const baristaTown = currentSeats.map((s, i) =>
      i === 1 ? { ...s, baristaCleared: true } : s
    );
    const n2Barista = applyXaanDoomPoison(baristaTown, initialSeats, 2);
    expect(n2Barista.resolution.targetTownsfolkIds).toEqual([2]);
    expect(computeIsPoisoned(n2Barista.seats[1] as any, n2Barista.seats as any[])).toBe(
      false
    );
  });
});
