/**
 * 官方范例可执行夹具 · 三剧本遗留边界 + 旅行者/传奇机制批次
 * ======================================================================
 * 严格使用真实引擎管道（`runAbility`）、真实判胜（`judge`）、
 * 真实状态归约器（`gameReducer`）与纯函数规则引擎验证官方范例。
 */
import { describe, expect, it } from "vitest";
import {
  gameActions,
  gameReducer,
  getInitialState,
} from "../../../src/contexts/GameContext";
import { getAbilityForRole } from "../../../src/roles/new_engine/abilityRegistry";
import { abilityPriorityCalculation } from "../../../src/utils/abilityPriorityMiddleware";
import { checkCannotCreate, checkMutualExclusion } from "../../../src/utils/antagonism";
import { computeIsPoisoned } from "../../../src/utils/gameRules";
import { getJinxesBetween } from "../../../src/utils/JinxManager";
import { resetLimitedAbilityUses } from "../../../src/utils/LimitedAbilityManager";
import { resolveMastermindExtraDay } from "../../../src/utils/mastermindRule";
import { hasPendingMutantMadnessCheck, listPendingMutantSeats } from "../../../src/utils/mutantGate";
import { actsOnNight } from "../../../src/utils/travelerDusk";
import {
  canCacklejackReplaceTonight,
  canGangsterUseToday,
  isCacklejackProtectedSeat,
  resolveGangsterAliveNeighbors,
  resolveGangsterKillTarget,
  shouldGnomeKillNominator,
  voudonAllowsVoter,
  voudonSkipsGhostVote,
  voudonThreshold,
} from "../../../src/utils/travelerHooks";
import { ctx, ensureAbilityRegistry, judge, role, runAbility, seat } from "./_harness";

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

function makeTravelerState(travelerRoleIds: string[], seats: any[]) {
  const base = getInitialState();
  return {
    ...base,
    seats,
    travelers: travelerRoleIds.map((id) => role(id)),
    nightCount: 2,
  };
}

describe("暗流/黯月/梦殒 补充边界官方范例", () => {
  it("侍女#0/#1 & 莽夫#2：准确统计本夜因自身能力唤醒人数；醉酒时必给错数", async () => {
    // 官方范例: 侍女 #0
    const seats = [
      seat(0, "chambermaid"),
      seat(1, "exorcist"),
      seat(2, "innkeeper"),
      seat(3, "shabaloth"),
      seat(4, "fool"),
    ];
    const wokenTwo = await run("chambermaid", seats, {
      night: 2,
      targets: [1, 2],
      snapshot: { wokenPlayerIds: [1, 2] },
    });
    expect(wokenTwo.info?.wokenCount).toBe(2);

    // 沙巴洛斯被驱魔人驱逐 → 仅算被动唤醒（不计入自身能力唤醒），计数 0
    const wokenZero = await run("chambermaid", seats, {
      night: 3,
      targets: [3, 4],
      snapshot: {
        wokenPlayerIds: [],
        _abilityResults: { exorcist: { targetId: 3, isTargetDemon: true } },
      },
    });
    expect(wokenZero.info?.wokenCount).toBe(0);

    // 官方范例: 侍女 #1
    // 官方范例: 莽夫 #2
    const goonSeats = [
      seat(0, "chambermaid", { isDrunk: true }),
      seat(1, "grandmother"),
      seat(2, "goon"),
      seat(3, "imp"),
    ];
    const drunkResult = await run("chambermaid", goonSeats, {
      night: 2,
      targets: [1, 2],
      snapshot: { wokenPlayerIds: [] }, // 真实值=0；醉酒时必≠0
    });
    expect(drunkResult.info?.isDrunk).toBe(true);
    expect(drunkResult.info?.wokenCount).not.toBe(0);
  });

  it("亡骨魔#2 & 涡流#2 & 修补匠#3 & 疯子#1", async () => {
    // 官方范例: 亡骨魔 #2
    const vigSeats = [
      seat(0, "vigormortis"),
      seat(1, "pit_hag"),
      seat(2, "chef"),
      seat(3, "empath"),
    ];
    const vigKillMinion = await run("vigormortis", vigSeats, {
      night: 2,
      targets: [1],
    });
    expect(vigKillMinion.seats[1].isDead).toBe(true);
    expect(vigKillMinion.snapshot.lastKill?.minionKeepsAbility).toBe(true);

    // 官方范例: 涡流 #2
    const dreamSeats = [
      seat(0, "dreamer"),
      seat(1, "savant"),
      seat(2, "vortox"),
    ];
    const drm = await run("dreamer", dreamSeats, {
      night: 2,
      targets: [1],
      snapshot: { isVortoxWorld: true },
    });
    expect(drm.meta.isCorrupted).toBe(true);

    // 官方范例: 修补匠 #3
    const tinkerProtected = [
      seat(0, "imp"),
      seat(1, "tinker", { isProtected: true }),
      seat(2, "innkeeper"),
      seat(3, "chef"),
    ];
    const saved = await run("imp", tinkerProtected, { night: 2, targets: [1] });
    expect(saved.seats[1].isDead).toBe(false);
    const exposed = await run(
      "imp",
      tinkerProtected.map((s) => (s.id === 1 ? { ...s, isProtected: false } : s)),
      { night: 2, targets: [1] }
    );
    expect(exposed.seats[1].markedForDeath).toBe(true);

    // 官方范例: 疯子 #1
    const lunaticSeats = [
      seat(0, "lunatic", { apparentDemonRole: role("zombuul") }),
      seat(1, "zombuul"),
      seat(2, "chef"),
      seat(3, "empath"),
    ];
    const lun = await run("lunatic", lunaticSeats, { night: 2, targets: [2] });
    expect(lun.info?.fakeKill).toBe(true);
    expect(lun.info?.realKill).toBe(false);
    expect(lun.seats[2].isDead).toBe(false);
  });

  it("主谋#0 & 政客#0：主谋额外白天结算；政客负最大责任时转变阵营同胜", async () => {
    // 官方范例: 主谋 #0
    const goodExec = resolveMastermindExtraDay(seat(1, "chef"));
    expect(goodExec.winner).toBe("evil");
    const evilExec = resolveMastermindExtraDay(seat(1, "scarlet_woman"));
    expect(evilExec.winner).toBe("good");
    const noExec = resolveMastermindExtraDay(null);
    expect(noExec.winner).toBe("good");

    // 官方范例: 政客 #0
    // 官方范例: 政客（实验角色） #0
    const polSeats = [
      seat(0, "politician"),
      seat(1, "imp"),
      seat(2, "chef"),
    ];
    const polWin = await run("politician", polSeats, {
      phase: "day",
      storytellerInput: { gameWinner: "evil", isMostResponsible: true },
    });
    expect(polWin.info?.politicianWon).toBe(true);
    expect(polWin.info?.convertedAlignment).toBe("evil");

    const polLose = await run("politician", polSeats, {
      phase: "day",
      storytellerInput: { gameWinner: "evil", isMostResponsible: false },
    });
    expect(polLose.info?.politicianWon).toBe(false);
  });
});

describe("旅行者与传奇角色 · 官方范例可执行夹具", () => {
  it("咖啡师#0/#1：clear 清除并免疫醉酒中毒且恢复能力；double 标记可行动两次", async () => {
    // 官方范例: 咖啡师 #0
    const seats = [
      seat(0, "sage", { isPoisoned: true, isDrunk: true }),
      seat(1, "witch"),
      seat(2, "imp"),
    ];
    let st = makeTravelerState(["barista"], seats);
    st = gameReducer(st, gameActions.setBaristaEffect(0, "clear"));
    expect(st.seats[0].isPoisoned).toBe(false);
    expect((st.seats[0] as any).baristaCleared).toBe(true);
    expect(computeIsPoisoned(st.seats[0], st.seats)).toBe(false);

    const mw = await abilityPriorityCalculation({
      snapshot: { nightCount: 2, seats: st.seats, statusEffects: {}, gamePhase: "night" },
      actionNode: {
        seatId: 0,
        roleId: "sage",
        roleName: "贤者",
        priority: 0,
        isFirstNightOnly: false,
        abilityId: "sage_ability",
        wakeMessage: "",
        firstNightPriority: null,
        otherNightPriority: null,
        targetIds: [],
        processed: false,
        success: false,
        meta: {},
      },
      targetIds: [],
      meta: {},
      aborted: false,
    });
    expect(mw.meta.abilityEffective).toBe(true);
    expect(mw.meta.prioritySource).toBe("barista");

    // 官方范例: 咖啡师 #1
    st = gameReducer(st, gameActions.setBaristaEffect(1, "double"));
    expect((st.seats[1] as any).baristaDouble).toBe(true);
    expect(st.travelerHookChoices.baristaEffect).toBe("double");
  });

  it("集骨者#0-#3：仅非首夜暮色行动；为死者恢复能力直至下个黄昏；每局限一次", () => {
    // 官方范例: 集骨者 #0
    // 官方范例: 集骨者 #1
    // 官方范例: 集骨者 #2
    // 官方范例: 集骨者 #3
    expect(actsOnNight("bone_collector", true)).toBe(false);
    expect(actsOnNight("bone_collector", false)).toBe(true);

    let st = makeTravelerState(
      ["bone_collector"],
      [seat(0, "flowergirl", { isDead: true }), seat(1, "chef"), seat(2, "imp")]
    );
    st = gameReducer(st, gameActions.boneCollectorBless(0));
    expect(st.seats[0].hasAbilityEvenDead).toBe(true);
    expect(st.travelerHookChoices.boneCollectorUsed).toBe(true);

    st = gameReducer(st, gameActions.clearBoneCollectorBlessing());
    expect(st.seats[0].hasAbilityEvenDead).toBe(false);
    // 每局限一次：不可再次祝福另一人
    st = gameReducer(st, gameActions.boneCollectorBless(1));
    expect(st.travelerHookChoices.boneCollectorTargetId).toBeNull();
  });

  it("巫毒师#1 & 乞丐#0/#1 & 摆渡人#0：投票/流放与幽灵票恢复", () => {
    // 官方范例: 巫毒师 #1
    expect(voudonAllowsVoter(true, false, true)).toBe(true);
    expect(voudonAllowsVoter(true, false, false)).toBe(false);
    expect(voudonAllowsVoter(true, true, false)).toBe(true);
    expect(voudonSkipsGhostVote(true)).toBe(true);
    expect(voudonThreshold(true, 4)).toBe(1);

    // 官方范例: 乞丐 #0
    // 官方范例: 乞丐 #1
    let st = makeTravelerState(
      ["beggar"],
      [seat(0, "chef", { isDead: true, hasGhostVote: true }), seat(1, "imp")]
    );
    st = gameReducer(st, gameActions.giveBeggarToken(0));
    expect(st.beggarState.tokens).toBe(1);
    expect(st.beggarState.donations[0]?.knownAlignment).toBe("good");
    expect(st.seats[0].hasGhostVote).toBe(false);
    st = gameReducer(st, gameActions.consumeBeggarToken());
    expect(st.beggarState.tokens).toBe(0);

    // 官方范例: 摆渡人 #0
    // 官方范例: 摆渡人（实验角色） #0
    st = {
      ...makeTravelerState(
        [],
        [
          seat(0, "chef", { isDead: true, hasGhostVote: false }),
          seat(1, "empath", { isDead: true, hasGhostVote: false }),
          seat(2, "imp"),
        ]
      ),
      activeFabled: [role("ferryman")],
    };
    st = gameReducer(st, gameActions.ferrymanLastDay());
    expect(st.seats[0].hasGhostVote).toBe(true);
    expect(st.seats[1].hasGhostVote).toBe(true);
  });

  it("黑帮#0 & 笑匠#0 & 侏儒#0 & 女舍监#0/#1 & 流莺#0/#1 & 学徒#0-#2", () => {
    // 官方范例: 黑帮 #0
    // 官方范例: 黑帮（实验角色） #0
    const gSeats = [
      seat(0, "saint"),
      seat(1, "chef", { isDead: true }),
      seat(2, "baron"),
      seat(3, "soldier"),
    ];
    const neighbors = resolveGangsterAliveNeighbors(gSeats, 1);
    expect(neighbors).toEqual({ clockwiseId: 2, counterClockwiseId: 0 });
    expect(resolveGangsterKillTarget(neighbors, "clockwise")).toBe(0);
    expect(canGangsterUseToday(null, 2)).toBe(true);
    expect(canGangsterUseToday(2, 2)).toBe(false);

    // 官方范例: 笑匠 #0
    // 官方范例: 笑匠（实验角色） #0
    expect(canCacklejackReplaceTonight(1)).toBe(false);
    expect(canCacklejackReplaceTonight(2)).toBe(true);
    expect(isCacklejackProtectedSeat(0, 2, 0, 2)).toBe(true);
    expect(isCacklejackProtectedSeat(0, 2, 1, 2)).toBe(false);

    // 官方范例: 侏儒 #0
    // 官方范例: 侏儒（实验角色） #0
    const trvGnome = [role("gnome")];
    expect(
      shouldGnomeKillNominator({
        travelers: trvGnome,
        amigoSeatId: 0,
        nomineeId: 0,
        nominatorId: 2,
        isExile: false,
      })
    ).toBe(true);
    expect(
      shouldGnomeKillNominator({
        travelers: trvGnome,
        amigoSeatId: 0,
        nomineeId: 0,
        nominatorId: 2,
        isExile: true,
      })
    ).toBe(false);

    // 官方范例: 女舍监 #0
    // 官方范例: 女舍监 #1
    let st = makeTravelerState(
      ["matron"],
      [seat(0, "chef"), seat(1, "tea_lady"), seat(2, "imp")]
    );
    st = gameReducer(st, gameActions.matronSwap(0, 1));
    expect(st.seats[0].role?.id).toBe("tea_lady");
    expect(st.seats[1].role?.id).toBe("chef");

    // 官方范例: 流莺 #0
    // 官方范例: 流莺 #1
    st = makeTravelerState(["harlot"], [seat(0, "philosopher"), seat(1, "imp")]);
    st = gameReducer(
      st,
      gameActions.setHarlotOutcome(0, { agreed: true, doomed: true })
    );
    expect(st.travelerHookChoices.harlotTargetId).toBe(0);
    expect(st.travelerHookChoices.harlotDoomed).toBe(true);

    // 官方范例: 学徒 #0
    // 官方范例: 学徒 #1
    // 官方范例: 学徒 #2
    st = makeTravelerState(["apprentice"], [seat(0, "chef"), seat(1, "imp")]);
    st = gameReducer(st, gameActions.setApprenticeGrantedRole("assassin"));
    expect(st.travelerHookChoices.apprenticeGrantedRoleId).toBe("assassin");
  });

  it("末日预言者#1 & 骗人精#0-#2 & 玩具匠#1", async () => {
    // 官方范例: 末日预言者 #1
    const doomRes = await run(
      "doomsayer",
      [seat(0, "scarlet_woman"), seat(1, "spy"), seat(2, "imp")],
      { night: 2, targets: [0], storytellerInput: { guessedRole: "scarlet_woman" } }
    );
    expect(doomRes.info?.isCorrect).toBe(true);
    expect(doomRes.info?.targetDies).toBe(true);

    // 官方范例: 骗人精 #0
    // 官方范例: 骗人精 #1
    // 官方范例: 骗人精 #2
    const fibFresh = await run("fibbin", [seat(0, "empath"), seat(1, "imp")], {
      snapshot: { fibbinUsed: false },
    });
    expect(fibFresh.info?.canUse).toBe(true);
    const fibSpent = await run("fibbin", [seat(0, "empath"), seat(1, "imp")], {
      snapshot: { fibbinUsed: true },
    });
    expect(fibSpent.info?.canUse).toBe(false);

    // 官方范例: 玩具匠 #1
    const toy = await run(
      "toymaker",
      [seat(0, "imp"), seat(1, "chef"), seat(2, "empath")],
      { night: 3, storytellerInput: { targetId: 0 } }
    );
    expect(toy.info?.toymakerActive).toBe(true);
    expect(toy.snapshot.toymakerTargets).toContain(0);
  });

  it("畸形秀演员#0-#3 & 灯神#0/#1 & 革命者#0/#1：疯狂仲裁门禁、相克规则与伪装映射", async () => {
    // 官方范例: 畸形秀演员 #0
    // 官方范例: 畸形秀演员 #1
    // 官方范例: 畸形秀演员 #2
    // 官方范例: 畸形秀演员 #3
    const mutantSeats = [
      seat(0, "mutant"),
      seat(1, "chef"),
      seat(2, "imp"),
    ];
    expect(hasPendingMutantMadnessCheck(mutantSeats)).toBe(true);
    expect(listPendingMutantSeats(mutantSeats)).toEqual([0]);
    const mutantChecked = mutantSeats.map((s) =>
      s.id === 0 ? { ...s, mutantMadnessCheckedToday: true } : s
    );
    expect(hasPendingMutantMadnessCheck(mutantChecked)).toBe(false);

    const mutantExec = await run("mutant", mutantSeats, {
      phase: "day",
      meta: { mutantRevealed: true },
    });
    expect(mutantExec.info?.canBeExecuted).toBe(true);

    // 官方范例: 灯神 #0
    // 官方范例: 灯神 #1
    const jinxCreate = checkCannotCreate({
      seats: [seat(0, "pit_hag"), seat(1, "chef"), seat(2, "imp")],
      creatorRoleId: "pit_hag",
      createdRoleId: "heretic",
    });
    expect(jinxCreate.allowed).toBe(false);
    expect(jinxCreate.blockedByRoleId).toBe("heretic");

    const jinxMutex = checkMutualExclusion({
      seats: [seat(0, "heretic"), seat(1, "chef")],
      enteringRoleId: "baron",
    });
    expect(jinxMutex.allowed).toBe(false);
    expect(getJinxesBetween("spy", "magician").length).toBeGreaterThan(0);

    // 官方范例: 革命者 #0
    // 官方范例: 革命者 #1
    const revSeats = [
      seat(0, "empath"),
      seat(1, "poisoner"),
      seat(2, "imp"),
      seat(3, "chef"),
    ];
    const empRaw = await run("empath", revSeats, { night: 2 });
    const empRawCount =
      typeof empRaw.info === "number"
        ? empRaw.info
        : (empRaw.info?.evilNeighbors ?? empRaw.info?.count);
    expect(empRawCount).toBe(1);

    const empWithDisguise = await run("empath", revSeats, {
      night: 2,
      snapshot: {
        fabledState: {
          revolutionaryPair: { a: 1, b: 3 },
          revolutionaryDisguiseUsed: true,
          revolutionaryDisguise: {
            seatId: 1,
            asRoleId: "monk",
            asAlignment: "good",
          },
        },
      },
    });
    const empCount =
      typeof empWithDisguise.info === "number"
        ? empWithDisguise.info
        : (empWithDisguise.info?.evilNeighbors ?? empWithDisguise.info?.count);
    expect(empCount).toBe(0);
  });
});
