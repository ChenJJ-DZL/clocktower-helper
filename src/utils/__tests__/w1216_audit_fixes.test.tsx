/** @vitest-environment jsdom */
/**
 * W12.16 复测缺陷回归与核心契约测试
 *
 * 覆盖条目：
 * - H-03 验证：Fool（弄臣）官方归属为 townsfolk（非 outsider），黯月初升保持 13/4/4/4
 * - B1：魔鬼代言人处决保护恶魔时，processGameEvent / hasExecutionProof / executePlayer 尊重保护且不触发善良胜
 * - B2：驱魔人选中恶魔后，夜间仿真与 UI 队列（useNightSnapshot / executeViaNewEngine）跳过/阻断恶魔当晚行动
 * - M-01：首夜洗脑师指向无首夜自行动能力的恶魔后，cerenovus_notice 步返回洗脑告知而非重复 demon_info
 * - R-02 & R-05：旅行者槽位在镇长三人胜与全邪恶判定中的生产接线与计数一致
 * - R-03：无神论者在场时零恶魔仅跳过恶魔全灭善良胜，不短路两人阈值与圣徒等通用终局
 * - R-04：中毒/醉酒涡流不再激活涡流世界（含咖啡师清障恢复）
 * - R-06 & R-15：快速开始抽中教父不再恒 0、男爵/池钳制告警返回并传播
 * - R-07 / M-02：非黯月初升剧本的 DayActionModal 提名窗同样可选中已死亡玩家
 * - R-09：verifyTerminalOutcome 对有明确阵营归属的专属胜因拒绝错误胜方
 * - R-10：贞洁者处决计入利维坦善良处决计数；僵怖假死处决仍推进恐惧之灵检查
 * - R-11：醉酒/中毒的真实镇民提名清醒健康贞洁者仍立即处决提名者
 * - R-13：nightLogic 在 selectedScript 缺省时由在场角色推导剧本角色池，不泄漏剧外角色
 */
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { roles, scripts, type Seat } from "../../../app/data";
import { checkGameEnd, processGameEvent } from "../../../app/gameLogic";
import { DayActionModal } from "../../components/modals/DayActionModal";
import { GameActionsProvider } from "../../contexts/GameActionsContext";
import { useDayActions } from "../../hooks/useDayActions";
import { useExecutionHandlers } from "../../hooks/useExecutionHandlers";
import {
  type SpecialWinRuntime,
  useLogicDispatcher,
} from "../../hooks/useLogicDispatcher";
import { executeViaNewEngine } from "../../hooks/useNightActionHandler";
import { useNightSnapshot } from "../../hooks/useNightSnapshot";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { APP_VERSION } from "../../constants/version";
import { sweetheartAbility } from "../../roles/new_engine/sweetheart.ability";
import { isSeatBlockedByExorcist } from "../bmrMechanics";
import { CERENOVUS_NOTICE_STEP_ID } from "../cerenovusNotice";
import { LEGION_MUTUAL_RECOGNITION_ID } from "../../roles/demon/demonFirstNightHelper";
import { EVIL_CONVERTED_NOTICE_ID } from "../nightStepIds";
import { computeSetupComposition } from "../setupComposition";
import { setDealRng } from "../dealRng";
import { hasExecutionProof } from "../gameRules";
import {
  buildAbilityMap,
  buildFullNightOrder,
} from "../invariantTesting/engineConfig";
import { simulateNight } from "../invariantTesting/simulator";
import { resolveMayorDuskWin } from "../mayorRule";
import { calculateNightInfoViaNewEngine } from "../nightInfoAdapter";
import { generateNightInfo } from "../nightInfoGenerator";
import { calculateNightInfo } from "../nightLogic";
import { generateAndSortQuickStartLineup } from "../quickStartGenerator";
import { getStorytellerTips } from "../storytellerTips";
import { verifyTerminalOutcome } from "../terminalRules";
import {
  isVortoxDuskWinActive,
  isVortoxWorldActive,
} from "../vortoxWorld";

const roleById = (id: string) => roles.find((r) => r.id === id)!;

function mkSeat(
  id: number,
  roleId: string,
  extra: Record<string, any> = {}
): Seat {
  const def = roleById(roleId);
  return {
    id,
    playerName: `玩家 ${id + 1}`,
    role: { id: def.id, name: def.name, type: def.type } as any,
    charadeRole: null,
    isDead: false,
    isDrunk: false,
    isPoisoned: false,
    isProtected: false,
    protectedBy: null,
    isRedHerring: false,
    isFortuneTellerRedHerring: false,
    isSentenced: false,
    masterId: null,
    hasUsedSlayerAbility: false,
    hasUsedVirginAbility: false,
    isDemonSuccessor: false,
    hasAbilityEvenDead: false,
    statusDetails: [],
    statuses: [],
    statusEffects: [],
    voteCount: 0,
    isCandidate: false,
    grandchildId: null,
    isGrandchild: false,
    ...extra,
  } as Seat;
}

beforeAll(() => {
  (globalThis as any).ResizeObserver =
    (globalThis as any).ResizeObserver ||
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
});

afterEach(() => {
  setDealRng(null);
});

describe("H-03 弄臣官方类型核验", () => {
  it("fool 官方属于 townsfolk，且黯月初升保持 13 镇民 / 4 外来者 / 4 爪牙 / 4 恶魔", () => {
    const foolDef = roleById("fool");
    expect(foolDef.type).toBe("townsfolk");

    const bmr = scripts.find((s) => s.id === "bad_moon_rising")!;
    const counts = (bmr.roleIds ?? []).reduce(
      (acc, id) => {
        const t = roleById(id).type;
        acc[t] = (acc[t] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );
    expect(counts).toEqual({
      townsfolk: 13,
      outsider: 4,
      minion: 4,
      demon: 4,
    });
  });
});

describe("B1 魔鬼代言人处决保护与终局一致性", () => {
  it("hasExecutionProof 与 processGameEvent 尊重魔鬼代言人保护，恶魔未死时不判善良胜", () => {
    const protectedDemon = mkSeat(0, "pukka", {
      isExecutionProtected: true,
      statusEffects: [{ type: "execution_protected", source: "devils_advocate" }],
    });
    const seats = [
      protectedDemon,
      mkSeat(1, "devils_advocate"),
      mkSeat(2, "chambermaid"),
      mkSeat(3, "sailor"),
      mkSeat(4, "exorcist"),
    ];

    expect(hasExecutionProof(protectedDemon)).toBe(true);

    const snap = processGameEvent(seats, "dusk", {
      type: "EXECUTE_PLAYER",
      targetId: 0,
    });
    expect(snap.winner).toBeNull();
    expect(snap.nextActionHint).toBe("EXECUTION_BLOCKED");
    expect(snap.seats.find((s) => s.id === 0)?.isDead).toBe(false);
  });

  it("executePlayer 完整链路执行受魔鬼代言人保护的恶魔：消费保护、恶魔存活、日志不报『被处决死亡』且不判终局", () => {
    const protectedDemon = mkSeat(0, "vortox", {
      isExecutionProtected: true,
      statusEffects: [{ type: "execution_protected", source: "devils_advocate" }],
    });
    const seatsRef: { current: Seat[] } = {
      current: [
        protectedDemon,
        mkSeat(1, "devils_advocate"),
        mkSeat(2, "clockmaker"),
        mkSeat(3, "dreamer"),
        mkSeat(4, "seamstress"),
      ],
    };
    const logs: string[] = [];
    const setSeats = vi.fn((next: any) => {
      seatsRef.current =
        typeof next === "function" ? next(seatsRef.current) : next;
    });
    const dispatch = vi.fn((action: any) => {
      if (action?.type === "EXECUTE_PLAYER") {
        const res = processGameEvent(seatsRef.current, "dusk", action);
        seatsRef.current = res.seats;
      }
    });
    const killPlayer = vi.fn((targetId: number) => {
      seatsRef.current = seatsRef.current.map((s) =>
        s.id === targetId
          ? {
              ...s,
              isDead: false,
              isExecutionProtected: false,
              statusEffects: (s.statusEffects ?? []).filter(
                (e: any) => e?.source !== "devils_advocate"
              ),
            }
          : s
      );
    });
    const checkGameOver = vi.fn((checkSeats: Seat[], execId?: number | null) =>
      checkGameEnd(checkSeats, "execution", execId ?? null)
    );
    const victoryRef = { current: null };
    const noop: any = vi.fn();

    const { result } = renderHook(() =>
      useExecutionHandlers({
        seats: seatsRef.current,
        roles,
        nightInfo: null,
        currentModal: null,
        gamePhase: "dusk",
        nightCount: 2,
        nominationMap: { 0: 2 },
        initialSeats: seatsRef.current,
        voteRecords: [],
        isVortoxWorld: true,
        todayExecutedId: null,
        hasExecutedThisDay: false,
        mastermindFinalDay: null,
        winResult: null,
        winReason: null,
        setCurrentModal: noop,
        setSeats: setSeats as any,
        setSelectedActionTargets: noop,
        setOutsiderDiedToday: noop,
        setWakeQueueIds: noop,
        setDeadThisNight: noop,
        setTodayDemonVoted: noop,
        setTodayExecutedId: noop,
        setHasExecutedThisDay: noop,
        setVotedThisRound: noop,
        setNominationRecords: noop,
        setNominationMap: noop,
        setWinReason: noop,
        setWinResult: noop,
        setGamePhase: noop,
        setMastermindFinalDay: noop,
        setVoteInputValue: noop,
        setShowVoteErrorToast: noop,
        baseDispatch: noop,
        addLog: (m) => logs.push(typeof m === "string" ? m : m.message),
        addLogWithDeduplication: noop,
        killPlayer,
        continueToNextAction: noop,
        checkGameOver,
        isActorDisabledByPoisonOrDrunk: () => false,
        getRegistrationCached: () => ({}),
        saveHistory: noop,
        hasUsedAbility: () => false,
        markAbilityUsed: noop,
        dispatch,
        getRandom: (arr: any[]) => arr[0],
        getAliveNeighbors: () => [],
        isGoodAlignment: () => true,
        addPoisonMark: noop,
        computeIsPoisoned: () => false,
        handleNightAction: noop,
        executePoisonActionFn: noop,
        enqueueDeathTriggeredIfNeeded: noop,
        nightLogic: {
          processDemonKill: () => "resolved",
          startNight: noop,
        },
        getMisinformation: {},
        findNearestAliveNeighbor: () => null,
        processingRef: { current: false },
        onEnterNextNight: noop,
        moonchildChainPendingRef: { current: false },
        victoryRef,
        reviveSeat: noop,
        insertIntoWakeQueueAfterCurrent: noop,
      })
    );

    act(() => {
      result.current.executePlayer(0);
    });

    const finalDemon = seatsRef.current.find((s) => s.id === 0)!;
    expect(finalDemon.isDead).toBe(false);
    expect((finalDemon as any).isExecutionProtected).toBe(false);
    expect(logs.some((l) => l.includes("被处决死亡"))).toBe(false);
    expect(logs.some((l) => l.includes("免于死亡"))).toBe(true);
    const passedSeats = checkGameOver.mock.calls[0][0] as Seat[];
    expect(passedSeats.find((s) => s.id === 0)?.isDead).toBe(false);
    expect(checkGameEnd(passedSeats, "execution", 0).winner).toBeNull();
  });
});

describe("B2 驱魔人封锁恶魔当晚行动", () => {
  it("simulateNight 中驱魔人选中恶魔后，恶魔当晚行动被中止且不得杀人", async () => {
    const order = buildFullNightOrder();
    const abilityMap = buildAbilityMap();
    const initialSnapshot: any = {
      nightCount: 2,
      hasCompletedFirstNight: true,
      gamePhase: "night",
      seats: [
        mkSeat(0, "exorcist"),
        mkSeat(1, "po"),
        mkSeat(2, "chambermaid"),
        mkSeat(3, "gossip"),
        mkSeat(4, "tinker"),
      ],
      statusEffects: {},
      deadThisNight: [],
    };

    const sim = await simulateNight(initialSnapshot, {
      nightCount: 2,
      fullNightOrder: order,
      abilityMap,
      pickTargets: (node: any) => {
        if (node.roleId === "exorcist") return [1];
        if (node.roleId === "po") return [3];
        if (node.roleId === "chambermaid") return [0, 3];
        return [];
      },
    });

    const poAction = sim.actions.find((a) => a.node.roleId === "po");
    expect(poAction).toBeTruthy();
    expect(poAction!.aborted).toBe(true);
    expect(poAction!.abortReason).toContain("驱魔人");
    expect(sim.finalSnapshot.seats.find((s) => s.id === 3)?.isDead).toBe(
      false
    );
  });

  it("useNightSnapshot.continueToNextAction 跳过带有驱魔人封锁标记的恶魔步骤，且 executeViaNewEngine 二次拦截", async () => {
    const seatsRef = {
      current: [
        mkSeat(0, "exorcist", { lastExorcistTarget: 1 }),
        mkSeat(1, "imp", {
          statusEffects: [
            {
              type: "exorcist_blocked",
              source: "exorcist",
              sourceSeatId: 0,
              appliedAtNight: 2,
              expiresAtNight: 3,
              expiresAtDusk: true,
              duration: "until_dusk",
            },
          ],
        }),
        mkSeat(2, "chef"),
        mkSeat(3, "monk"),
        mkSeat(4, "baron"),
      ],
    };
    expect(isSeatBlockedByExorcist(seatsRef.current[1], 2)).toBe(true);
    expect(isSeatBlockedByExorcist(seatsRef.current[1], 3)).toBe(false);

    const logs: string[] = [];
    const setPhase = vi.fn();
    const setWakeIdx = vi.fn();
    const setModal = vi.fn();
    const { result } = renderHook(() =>
      useNightSnapshot(
        seatsRef.current,
        scripts[0],
        "night",
        setPhase,
        2,
        new Map(),
        null,
        () => false,
        false,
        false,
        "default",
        0.5,
        [],
        {},
        new Map(),
        false,
        false,
        false,
        null,
        () => false,
        [],
        false,
        [0, 1],
        0,
        setWakeIdx,
        (m) => logs.push(typeof m === "string" ? m : m.message),
        setModal,
        { current: [0, 1] },
        seatsRef
      )
    );

    act(() => {
      result.current.continueToNextAction(seatsRef.current);
    });

    expect(setPhase).toHaveBeenCalledWith("dawnReport");
    expect(logs.some((l) => l.includes("驱魔人封锁生效"))).toBe(true);

    const continueNext = vi.fn();
    const handled = await executeViaNewEngine(
      {
        nightInfo: {
          seat: seatsRef.current[1],
          effectiveRole: seatsRef.current[1].role as any,
          action: "attack",
        } as any,
        seats: seatsRef.current,
        selectedTargets: [2],
        gamePhase: "night",
        nightCount: 2,
        roles,
        vortoxWorld: false,
        getRegistration: () => ({}),
        getMisinformation: {},
        findNearestAliveNeighbor: () => null,
        setSeats: vi.fn(),
        setSelectedActionTargets: vi.fn(),
        addLog: (m) => logs.push(typeof m === "string" ? m : m.message),
        continueToNextAction: continueNext,
        setCurrentModal: setModal,
        markAbilityUsed: vi.fn(),
        hasUsedAbility: () => false,
        reviveSeat: vi.fn(),
        insertIntoWakeQueueAfterCurrent: vi.fn(),
        preview: true,
      },
      "imp"
    );
    expect(handled).toBe(true);
    expect(continueNext).toHaveBeenCalledTimes(1);
    expect(seatsRef.current[2].isDead).toBe(false);
  });
});

describe("M-01 首夜洗脑师指向无首夜行动恶魔不重复 demon_info", () => {
  it("vortox 被洗脑后，cerenovus_notice 步返回洗脑告知而非第二次 demon_info", () => {
    const seats = [
      mkSeat(0, "vortox", {
        cerenovusMadnessRole: "哲学家",
        cerenovusNoticeNight: 1,
      }),
      mkSeat(1, "cerenovus"),
      mkSeat(2, "clockmaker"),
      mkSeat(3, "dreamer"),
      mkSeat(4, "mutant"),
    ];
    const snv = scripts.find((s) => s.id === "sects_and_violets")!;

    const demonStep = calculateNightInfoViaNewEngine(
      snv,
      seats,
      0,
      "firstNight",
      null,
      1,
      "demon_info"
    );
    expect(demonStep?.guide).toContain("爪牙");

    const noticeStep = calculateNightInfoViaNewEngine(
      snv,
      seats,
      0,
      "firstNight",
      null,
      1,
      CERENOVUS_NOTICE_STEP_ID
    );
    expect(noticeStep).not.toBeNull();
    expect(noticeStep?.effectiveRole?.id).toBe(CERENOVUS_NOTICE_STEP_ID);
    expect(noticeStep?.playerFacingGuide).toContain("哲学家");
    expect(noticeStep?.guide).not.toContain("爪牙是");
  });
});

describe("R-02 & R-05 旅行者槽位接入镇长三人胜与全邪恶判定", () => {
  it("resolveMayorDuskWin 纳入 state.travelers 槽位计数（2 核心 + 1 旅行者 = 3 触发；3+1=4 不触发）", () => {
    const scapegoat = roleById("scapegoat");
    const win3 = resolveMayorDuskWin(
      [mkSeat(0, "mayor"), mkSeat(1, "imp")],
      false,
      [scapegoat, null, null, null]
    );
    expect(win3?.winner).toBe("good");

    const noWin4 = resolveMayorDuskWin(
      [mkSeat(0, "mayor"), mkSeat(1, "empath"), mkSeat(2, "imp")],
      false,
      [scapegoat, null, null, null]
    );
    expect(noWin4).toBeNull();
  });

  it("checkGameEnd 与 useLogicDispatcher 在有善良旅行者存活时不提前判 ONLY_EVIL_ALIVE", () => {
    const scapegoat = roleById("scapegoat");
    const seatsRef = {
      current: [
        mkSeat(0, "imp"),
        mkSeat(1, "poisoner"),
        mkSeat(2, "baron"),
        mkSeat(3, "empath", { isDead: true }),
        mkSeat(4, "monk", { isDead: true }),
      ],
    };

    const keepPlaying = checkGameEnd(seatsRef.current, "check_phase", null, {
      travelers: [scapegoat, null, null, null],
      travelerAlignments: { 0: "good" },
    });
    expect(keepPlaying.isGameOver).toBe(false);

    const allEvil = checkGameEnd(seatsRef.current, "check_phase", null, {
      travelers: [scapegoat, null, null, null],
      travelerAlignments: { 0: "evil" },
    });
    expect(allEvil.isGameOver).toBe(true);
    expect(allEvil.reasonCode).toBe("ONLY_EVIL_ALIVE");

    const setWinResult = vi.fn();
    const hook = renderHook(
      (p: {
        travelers: (any | null)[];
        alignments: Record<number, "good" | "evil">;
      }) =>
        useLogicDispatcher(
          seatsRef.current,
          vi.fn() as any,
          "dusk",
          vi.fn(),
          vi.fn(),
          setWinResult,
          vi.fn(),
          vi.fn(),
          vi.fn(),
          vi.fn(),
          vi.fn(),
          vi.fn(),
          false,
          vi.fn(),
          null,
          null,
          2,
          undefined,
          undefined,
          undefined,
          undefined,
          p.travelers,
          p.alignments,
          seatsRef
        ),
      {
        initialProps: {
          travelers: [scapegoat, null, null, null],
          alignments: { 0: "good" } as Record<number, "good" | "evil">,
        },
      }
    );

    act(() => {
      hook.result.current.checkGameOver(seatsRef.current);
    });
    expect(setWinResult).not.toHaveBeenCalled();

    hook.rerender({
      travelers: [scapegoat, null, null, null],
      alignments: { 0: "evil" },
    });
    act(() => {
      hook.result.current.checkGameOver(seatsRef.current);
    });
    expect(setWinResult).toHaveBeenCalledWith("evil");
  });
});

describe("R-03 无神论者在场不短路通用终局", () => {
  it("无神论者在场时：4 活继续；剩 2 活判邪恶 TWO_ALIVE；处决圣徒判邪恶；处决说书人判善良", () => {
    const fourAlive = [
      mkSeat(0, "atheist"),
      mkSeat(1, "empath"),
      mkSeat(2, "monk"),
      mkSeat(3, "chef"),
    ];
    expect(
      checkGameEnd(fourAlive, "check_phase", null, {
        atheistPresent: true,
        storytellerExecuted: false,
      }).isGameOver
    ).toBe(false);

    const twoAlive = [
      mkSeat(0, "atheist"),
      mkSeat(1, "empath"),
      mkSeat(2, "monk", { isDead: true }),
      mkSeat(3, "chef", { isDead: true }),
    ];
    const twoRes = checkGameEnd(twoAlive, "execution", 3, {
      atheistPresent: true,
      storytellerExecuted: false,
    });
    expect(twoRes.isGameOver).toBe(true);
    expect(twoRes.winner).toBe("Evil");
    expect(twoRes.reasonCode).toBe("TWO_ALIVE");

    const saintBoard = [
      mkSeat(0, "atheist"),
      mkSeat(1, "saint", { isDead: true }),
      mkSeat(2, "monk"),
      mkSeat(3, "chef"),
    ];
    const saintRes = checkGameEnd(saintBoard, "execution", 1, {
      atheistPresent: true,
      storytellerExecuted: false,
    });
    expect(saintRes.winner).toBe("Evil");
    expect(saintRes.reasonCode).toBe("SAINT_EXECUTED");

    const stRes = checkGameEnd(fourAlive, "execution", null, {
      atheistPresent: true,
      storytellerExecuted: true,
    });
    expect(stRes.winner).toBe("Good");
    expect(stRes.reasonCode).toBe("ATHEIST_STORYTELLER_EXECUTED");
  });
});

describe("R-04 中毒/醉酒涡流失效（含咖啡师清除）", () => {
  it("涡流中毒或醉酒时不激活涡流世界；获咖啡师免疫时恢复生效", () => {
    const poisoned = [
      mkSeat(0, "vortox", { isPoisoned: true }),
      mkSeat(1, "empath"),
    ];
    const drunk = [mkSeat(0, "vortox", { isDrunk: true }), mkSeat(1, "empath")];
    const baristaCleared = [
      mkSeat(0, "vortox", {
        isPoisoned: true,
        baristaCleared: true,
      }),
      mkSeat(1, "empath"),
    ];

    expect(isVortoxWorldActive(poisoned)).toBe(false);
    expect(isVortoxDuskWinActive(poisoned, false)).toBe(false);
    expect(isVortoxWorldActive(drunk)).toBe(false);
    expect(isVortoxWorldActive(baristaCleared)).toBe(true);
  });
});

describe("R-06 & R-15 快速开始教父修正与钳制告警", () => {
  it("随机抽取教父且未传锁定偏移时不得恒为 0；男爵在外来者池不足时返回 warnings", () => {
    let seed = 20261221;
    setDealRng(() => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    });
    const bmr = scripts.find((s) => s.id === "bad_moon_rising")!;
    let gfSeen = 0;
    for (let i = 0; i < 30; i++) {
      const res = generateAndSortQuickStartLineup(bmr, roles, 12);
      if (res.sortedRoles.some((r) => r.id === "godfather")) {
        gfSeen++;
        expect([1, 3]).toContain(res.composition.outsider);
      }
    }
    expect(gfSeen).toBeGreaterThan(0);

    const hp = scripts.find((s) => s.id === "high_pleasure")!;
    let warnCount = 0;
    for (let i = 0; i < 20; i++) {
      const res = generateAndSortQuickStartLineup(hp, roles, 8);
      if (res.hasBaron && res.warnings.length > 0) {
        warnCount++;
      }
    }
    expect(warnCount).toBeGreaterThan(0);
  });
});

describe("R-07 / M-02 非 BMR 剧本同样支持提名已死亡玩家", () => {
  it("暗流涌动剧本的 DayActionModal(nominate) 展示已死亡玩家并允许点击", () => {
    const tb = scripts.find((s) => s.id === "trouble_brewing")!;
    const handleDayAction = vi.fn();
    const deadEmpath = mkSeat(1, "empath", { isDead: true });
    const fakeController: any = {
      seats: [mkSeat(0, "washerwoman"), deadEmpath, mkSeat(2, "imp")],
      selectedScript: tb,
      nominationRecords: { nominators: new Set(), nominees: new Set() },
      setCurrentModal: vi.fn(),
      setVirginGuideInfo: vi.fn(),
      setVfxTrigger: vi.fn(),
      handleDayAction,
    };

    render(
      <GameActionsProvider controller={fakeController}>
        <DayActionModal modal={{ type: "nominate", sourceId: 0 }} />
      </GameActionsProvider>
    );

    const deadBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("共情者")
    );
    expect(deadBtn).toBeTruthy();
    expect(deadBtn?.textContent).toContain("已死亡");
    act(() => {
      deadBtn!.click();
    });
    expect(handleDayAction).toHaveBeenCalledWith(1);
  });
});

describe("R-09 verifyTerminalOutcome 不短路明显判反的专属胜因", () => {
  it("圣徒被处决却显示善良胜（无异端/戏子）必须报 ok=false；无神论者显示邪恶胜亦报 ok=false", () => {
    const r1 = verifyTerminalOutcome({
      seats: [
        mkSeat(0, "imp"),
        mkSeat(1, "saint", { isDead: true }),
        mkSeat(2, "chef"),
      ],
      winner: "good",
      winReason: "圣徒被处决",
    });
    expect(r1.ok).toBe(false);

    const r2 = verifyTerminalOutcome({
      seats: [mkSeat(0, "atheist"), mkSeat(1, "chef"), mkSeat(2, "monk")],
      winner: "evil",
      winReason: "无神论者：说书人被处决，善良阵营获胜",
    });
    expect(r2.ok).toBe(false);

    const r3 = verifyTerminalOutcome({
      seats: [
        mkSeat(0, "imp"),
        mkSeat(1, "saint", { isDead: true }),
        mkSeat(2, "heretic"),
      ],
      winner: "good",
      winReason: "圣徒被处决",
    });
    expect(r3.ok).toBe(true);
  });
});

describe("R-10 & R-11 贞洁者处决（含醉毒镇民提名+利维坦）与僵怖假死恐惧之灵", () => {
  it("醉酒镇民提名清醒贞洁者仍触发立即处决，并经 logicDispatch 计入利维坦善良处决计数", () => {
    const seatsRef: { current: Seat[] } = {
      current: [
        mkSeat(0, "leviathan"),
        mkSeat(1, "virgin"),
        mkSeat(2, "chef", { isDrunk: true }),
        mkSeat(3, "monk"),
        mkSeat(4, "empath"),
      ],
    };
    const specialWinRef = {
      current: {
        goodExecutionsCount: 0,
        fearmongerTargetId: null,
        fearmongerNominated: false,
        storytellerExecuted: false,
      } as SpecialWinRuntime,
    };
    const setSeats = vi.fn((next: any) => {
      seatsRef.current =
        typeof next === "function" ? next(seatsRef.current) : next;
    });
    const setWinResult = vi.fn();
    const noop: any = vi.fn();

    const { result } = renderHook(() => {
      const dispatcher = useLogicDispatcher(
        seatsRef.current,
        setSeats as any,
        "dusk",
        noop,
        noop,
        setWinResult,
        noop,
        noop,
        noop,
        noop,
        noop,
        noop,
        false,
        noop,
        null,
        null,
        2,
        undefined,
        undefined,
        specialWinRef,
        (patch) => {
          specialWinRef.current = { ...specialWinRef.current, ...patch };
        },
        undefined,
        undefined,
        seatsRef
      );
      const dayActions = useDayActions({
        seats: seatsRef.current,
        roles,
        currentModal: null,
        gamePhase: "dusk",
        nightCount: 2,
        nominationMap: {},
        nominationRecords: { nominators: new Set(), nominees: new Set() },
        witchActive: false,
        witchCursedId: null,
        travelers: [],
        virginGuideInfo: null,
        dayAbilityForm: {},
        cerenovusTarget: null,
        setCerenovusTarget: noop,
        setCurrentModal: noop,
        setSeats: setSeats as any,
        setNominationMap: noop,
        setNominationRecords: noop,
        setTodayMinionNominated: noop,
        setVirginGuideInfo: noop,
        setWitchCursedId: noop,
        setWitchActive: noop,
        setVoteInputValue: noop,
        setShowVoteErrorToast: noop,
        setExecutedPlayerId: noop,
        setTodayExecutedId: noop,
        setHasExecutedThisDay: noop,
        setCurrentDuskExecution: noop,
        setVfxTrigger: noop,
        setWinResult,
        setWinReason: noop,
        setGamePhase: noop,
        setDayAbilityForm: noop,
        setVotedThisRound: noop,
        addLog: noop,
        killPlayer: noop,
        checkGameOver: dispatcher.checkGameOver,
        isActorDisabledByPoisonOrDrunk: () => false,
        getRegistrationCached: () => ({}),
        saveHistory: noop,
        hasUsedAbility: () => false,
        hasUsedDailyAbility: () => false,
        markAbilityUsed: noop,
        markDailyAbilityUsed: noop,
        continueToNextAction: noop,
        proceedToFirstNight: noop,
        changeRole: noop,
        dispatch: dispatcher.logicDispatch,
        victoryRef: dispatcher.victoryRef as any,
      });
      return { dayActions, dispatcher };
    });

    let nomResult: any;
    act(() => {
      nomResult = result.current.dayActions.executeNomination(2, 1);
    });

    expect(nomResult?.virginHandled).toBe(true);
    expect(seatsRef.current.find((s) => s.id === 2)?.isDead).toBe(true);
    expect(specialWinRef.current.goodExecutionsCount).toBe(1);
    expect(setWinResult).not.toHaveBeenCalled();
  });

  it("恐惧之灵提名并处决僵怖导致假死时，executePlayer 仍记录 todayExecutedId 并调用 checkGameOver", () => {
    const seatsRef: { current: Seat[] } = {
      current: [
        mkSeat(0, "zombuul", { zombuulLives: 1 }),
        mkSeat(1, "fearmonger"),
        mkSeat(2, "monk"),
        mkSeat(3, "chef"),
        mkSeat(4, "empath"),
      ],
    };
    const setSeats = vi.fn((next: any) => {
      seatsRef.current =
        typeof next === "function" ? next(seatsRef.current) : next;
    });
    const setTodayExecutedId = vi.fn();
    const checkGameOver = vi.fn();
    const noop: any = vi.fn();

    const { result } = renderHook(() =>
      useExecutionHandlers({
        seats: seatsRef.current,
        roles,
        nightInfo: null,
        currentModal: null,
        gamePhase: "dusk",
        nightCount: 2,
        nominationMap: { 0: 1 },
        initialSeats: seatsRef.current,
        voteRecords: [],
        isVortoxWorld: false,
        todayExecutedId: null,
        hasExecutedThisDay: false,
        mastermindFinalDay: null,
        winResult: null,
        winReason: null,
        setCurrentModal: noop,
        setSeats: setSeats as any,
        setSelectedActionTargets: noop,
        setOutsiderDiedToday: noop,
        setWakeQueueIds: noop,
        setDeadThisNight: noop,
        setTodayDemonVoted: noop,
        setTodayExecutedId,
        setHasExecutedThisDay: noop,
        setVotedThisRound: noop,
        setNominationRecords: noop,
        setNominationMap: noop,
        setWinReason: noop,
        setWinResult: noop,
        setGamePhase: noop,
        setMastermindFinalDay: noop,
        setVoteInputValue: noop,
        setShowVoteErrorToast: noop,
        baseDispatch: noop,
        addLog: noop,
        addLogWithDeduplication: noop,
        killPlayer: noop,
        continueToNextAction: noop,
        checkGameOver,
        isActorDisabledByPoisonOrDrunk: () => false,
        getRegistrationCached: () => ({}),
        saveHistory: noop,
        hasUsedAbility: () => false,
        markAbilityUsed: noop,
        dispatch: noop,
        getRandom: (arr: any[]) => arr[0],
        getAliveNeighbors: () => [],
        isGoodAlignment: () => true,
        addPoisonMark: noop,
        computeIsPoisoned: () => false,
        handleNightAction: noop,
        executePoisonActionFn: noop,
        enqueueDeathTriggeredIfNeeded: noop,
        nightLogic: { processDemonKill: () => "resolved", startNight: noop },
        getMisinformation: {},
        findNearestAliveNeighbor: () => null,
        processingRef: { current: false },
        onEnterNextNight: noop,
        moonchildChainPendingRef: { current: false },
        victoryRef: { current: null },
        reviveSeat: noop,
        insertIntoWakeQueueAfterCurrent: noop,
      })
    );

    act(() => {
      result.current.executePlayer(0);
    });

    expect(setTodayExecutedId).toHaveBeenCalledWith(0);
    expect(checkGameOver).toHaveBeenCalledWith(expect.any(Array), 0, false);
  });
});

describe("R-13 nightLogic 在缺失 selectedScript 时不泄漏跨剧本角色", () => {
  it("暗流涌动座位传 selectedScript=null 时，酒鬼图书管理员的假外来者不泄漏剧外角色", () => {
    const tb = scripts.find((s) => s.id === "trouble_brewing")!;
    const tbOutsiderNames = new Set(
      (tb.roleIds ?? [])
        .map((id) => roleById(id))
        .filter((r) => r.type === "outsider")
        .map((r) => r.name)
    );
    const tbSeats = [
      mkSeat(0, "drunk", { charadeRole: roleById("librarian") }),
      mkSeat(1, "empath"),
      mkSeat(2, "monk"),
      mkSeat(3, "poisoner"),
      mkSeat(4, "imp"),
    ];

    for (let i = 0; i < 15; i++) {
      const info = calculateNightInfo(
        null,
        tbSeats,
        0,
        "firstNight",
        null,
        1
      );
      if (info?.guide && !info.guide.includes("没有外来者")) {
        const mentionedOutside = Array.from(tbOutsiderNames).some((name) =>
          info.guide.includes(name)
        );
        const allOtherOutsiders = roles
          .filter((r) => r.type === "outsider" && !tbOutsiderNames.has(r.name))
          .some((r) => info.guide.includes(r.name));
        expect(allOtherOutsiders).toBe(false);
        expect(mentionedOutside || info.guide.length > 0).toBe(true);
      }
    }

    const genInfo = generateNightInfo(null, tbSeats, 0, "firstNight", null, 1);
    expect(genInfo).not.toBeNull();
    if (genInfo?.guide && !genInfo.guide.includes("没有外来者")) {
      const leakedOther = roles
        .filter((r) => r.type === "outsider" && !tbOutsiderNames.has(r.name))
        .some((r) => genInfo.guide.includes(r.name));
      expect(leakedOther).toBe(false);
    }
  });
});

describe("B5 & M-13 & R-01 核心字段与版本同步", () => {
  it("心上人能力注册标准唤醒模板 role.sweetheart.wake", () => {
    expect(sweetheartAbility.wakePromptId).toBe("role.sweetheart.wake");
  });

  it("说书人提示覆盖系统步骤与 BMR/S&V 关键角色", () => {
    const sampleSeats = [mkSeat(0, "exorcist"), mkSeat(1, "vortox")];
    for (const roleId of [
      "demon_info",
      "minion_info",
      LEGION_MUTUAL_RECOGNITION_ID,
      "good_twin_info",
      EVIL_CONVERTED_NOTICE_ID,
      CERENOVUS_NOTICE_STEP_ID,
      "exorcist",
      "vortox",
    ]) {
      const tips = getStorytellerTips({
        gamePhase: "night",
        seats: sampleSeats,
        nightCount: 2,
        currentRoleId: roleId,
      });
      expect(tips.length).toBeGreaterThan(0);
      expect(tips[0].length).toBeGreaterThan(5);
    }
  });

  it("APP_VERSION 与 package.json 版本号同步为 W12.16", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), "package.json"), "utf8")
    ) as { version: string };
    expect(APP_VERSION).toBe("W12.16");
    expect(pkg.version).toBe("W12.16");
  });
});

describe("W12.16 增量核对：僵怖保护/真死与快速开始配比同步", () => {
  const mkExecDeps = (overrides: Record<string, any> = {}) => {
    const noop: any = vi.fn();
    const seatsArg = overrides.seats ?? [];
    return {
      seats: seatsArg,
      roles,
      nightInfo: null,
      currentModal: null,
      gamePhase: "dusk",
      nightCount: 2,
      nominationMap: {},
      initialSeats: seatsArg,
      voteRecords: [],
      isVortoxWorld: false,
      todayExecutedId: null,
      hasExecutedThisDay: false,
      mastermindFinalDay: null,
      winResult: null,
      winReason: null,
      setCurrentModal: noop,
      setSeats: noop,
      setSelectedActionTargets: noop,
      setOutsiderDiedToday: noop,
      setWakeQueueIds: noop,
      setDeadThisNight: noop,
      setTodayDemonVoted: noop,
      setTodayExecutedId: noop,
      setHasExecutedThisDay: noop,
      setVotedThisRound: noop,
      setNominationRecords: noop,
      setNominationMap: noop,
      setWinReason: noop,
      setWinResult: noop,
      setGamePhase: noop,
      setMastermindFinalDay: noop,
      setVoteInputValue: noop,
      setShowVoteErrorToast: noop,
      baseDispatch: noop,
      addLog: noop,
      addLogWithDeduplication: noop,
      killPlayer: noop,
      continueToNextAction: noop,
      checkGameOver: noop,
      isActorDisabledByPoisonOrDrunk: () => false,
      getRegistrationCached: () => ({}),
      saveHistory: noop,
      hasUsedAbility: () => false,
      markAbilityUsed: noop,
      dispatch: noop,
      getRandom: (arr: any[]) => arr[0],
      getAliveNeighbors: () => [],
      isGoodAlignment: () => true,
      addPoisonMark: noop,
      computeIsPoisoned: () => false,
      handleNightAction: noop,
      executePoisonActionFn: noop,
      enqueueDeathTriggeredIfNeeded: noop,
      nightLogic: { processDemonKill: () => "resolved", startNight: noop },
      getMisinformation: {},
      findNearestAliveNeighbor: () => null,
      processingRef: { current: false },
      onEnterNextNight: noop,
      moonchildChainPendingRef: { current: false },
      victoryRef: { current: false },
      reviveSeat: noop,
      insertIntoWakeQueueAfterCurrent: noop,
      ...overrides,
    } as any;
  };

  it("魔鬼代言人保护下的僵怖被处决时保持存活且不消耗假死生命", () => {
    let currentSeats: Seat[] = [
      mkSeat(0, "zombuul", {
        zombuulLives: 1,
        isFirstDeathForZombuul: false,
        isZombuulTrulyDead: false,
        isExecutionProtected: true,
        statusEffects: [{ type: "execution_protected", source: "devils_advocate" }],
      }),
      mkSeat(1, "devils_advocate"),
      mkSeat(2, "sailor"),
      mkSeat(3, "grandmother"),
      mkSeat(4, "chambermaid"),
    ];
    const setSeats = vi.fn((updater: any) => {
      currentSeats =
        typeof updater === "function" ? updater(currentSeats) : updater;
    });
    const killPlayer = vi.fn(() => {
      currentSeats = currentSeats.map((s) =>
        s.id === 0
          ? {
              ...s,
              isDead: false,
              isExecutionProtected: false,
              statusEffects: [],
            }
          : s
      );
    });
    const checkGameOver = vi.fn();

    const { result } = renderHook(() =>
      useExecutionHandlers(
        mkExecDeps({
          seats: currentSeats,
          setSeats,
          killPlayer,
          checkGameOver,
        })
      )
    );

    act(() => {
      result.current.executePlayer(0);
    });

    const zom = currentSeats.find((s) => s.id === 0)!;
    expect(zom.isDead).toBe(false);
    expect((zom as any).zombuulLives).toBe(1);
    expect((zom as any).isFirstDeathForZombuul).toBe(false);
    expect((zom as any).isZombuulTrulyDead).toBe(false);
    expect(checkGameOver).toHaveBeenCalled();
  });

  it("假死状态僵怖再次被处决时同步写入 isZombuulTrulyDead 并触发善良终局", () => {
    const fakeDeadZombuul = mkSeat(0, "zombuul", {
      isDead: true,
      zombuulLives: 0,
      isFirstDeathForZombuul: true,
      isZombuulTrulyDead: false,
    });
    const initialSeats: Seat[] = [
      fakeDeadZombuul,
      mkSeat(1, "sailor"),
      mkSeat(2, "grandmother"),
      mkSeat(3, "chambermaid"),
      mkSeat(4, "exorcist"),
    ];
    let currentSeats = initialSeats;
    const setSeats = vi.fn((updater: any) => {
      currentSeats =
        typeof updater === "function" ? updater(currentSeats) : updater;
    });
    const checkGameOver = vi.fn();

    const snap = processGameEvent(initialSeats, "dusk", {
      type: "EXECUTE_PLAYER",
      targetId: 0,
    } as any);
    const snapZom = snap.seats.find((s) => s.id === 0) as any;
    expect(snapZom.isDead).toBe(true);
    expect(snapZom.isZombuulTrulyDead).toBe(true);

    const { result } = renderHook(() =>
      useExecutionHandlers(
        mkExecDeps({
          seats: initialSeats,
          nightCount: 4,
          setSeats,
          checkGameOver,
        })
      )
    );

    act(() => {
      result.current.executePlayer(0);
    });

    const passedSeats = checkGameOver.mock.calls.at(-1)?.[0] as Seat[];
    const passedZom = passedSeats.find((s) => s.id === 0) as any;
    expect(passedZom.isZombuulTrulyDead).toBe(true);

    const aliveGoodWin = verifyTerminalOutcome({
      seats: passedSeats.map((s: any) => ({
        id: s.id,
        isDead: s.isDead,
        isZombuulTrulyDead: s.isZombuulTrulyDead,
        role: s.role,
      })),
      winner: "good",
      winReason: "恶魔已死亡",
    });
    expect(aliveGoodWin.ok).toBe(true);

    const fakeAliveCheck = verifyTerminalOutcome({
      seats: [
        { id: 0, isDead: true, isZombuulTrulyDead: false, role: { id: "zombuul", type: "demon" } },
        { id: 1, isDead: false, role: { id: "sailor", type: "townsfolk" } },
        { id: 2, isDead: true, role: { id: "grandmother", type: "townsfolk" } },
        { id: 3, isDead: true, role: { id: "chambermaid", type: "townsfolk" } },
        { id: 4, isDead: true, role: { id: "exorcist", type: "townsfolk" } },
      ],
      winner: "evil",
      winReason: "仅剩2名存活玩家（含假死僵怖）",
    });
    expect(fakeAliveCheck.ok).toBe(true);
  });

  it("QuickStart appliedAdjustments 写入后与 GameSetup 配比校验完全一致", () => {
    let rngState = 91002;
    setDealRng(() => {
      rngState = (rngState * 1664525 + 1013904223) >>> 0;
      return rngState / 4294967296;
    });
    try {
      const bmr = scripts.find((s) => s.id === "bad_moon_rising")!;
      const res = generateAndSortQuickStartLineup(bmr, roles, 5);
      const comp = computeSetupComposition(5, {
        baronInPlay: res.hasBaron,
        inPlayRoleIds: res.sortedRoles.map((r) => r.id),
        godfatherAdjustment: res.appliedAdjustments?.godfatherAdjustment ?? 0,
        balloonistAdjustment: res.appliedAdjustments?.balloonistAdjustment ?? 0,
      });
      expect(res.composition.outsider).toBe(comp.counts.outsider);
      expect(res.composition.townsfolk).toBe(comp.counts.townsfolk);
      expect(res.composition.minion).toBe(comp.counts.minion);
      expect(res.composition.demon).toBe(comp.counts.demon);
    } finally {
      setDealRng(null);
    }
  });

  it("恶魔已死但镜像双子与对立善良双子共存仅剩 2 人时，verifyTerminalOutcome 判 evil 合法", () => {
    const check = verifyTerminalOutcome({
      seats: [
        { id: 0, isDead: true, role: { id: "no_dashii", type: "demon" } },
        { id: 1, isDead: true, role: { id: "snake_charmer", type: "townsfolk" } },
        { id: 2, isDead: false, isGoodTwin: true, role: { id: "savant", type: "townsfolk" } },
        { id: 3, isDead: false, role: { id: "evil_twin", type: "minion" } },
        { id: 4, isDead: true, role: { id: "oracle", type: "townsfolk" } },
      ],
      winner: "evil",
      winReason: "存活人数仅剩 2 人",
      evilTwinPair: { evilId: 3, goodId: 2 },
    });
    expect(check.ok).toBe(true);
    expect(check.expected).toBe("evil");
  });
});
