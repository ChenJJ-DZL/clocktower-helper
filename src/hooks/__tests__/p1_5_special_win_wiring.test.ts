/** @vitest-environment jsdom */

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Seat } from "../../../app/data";
import { hasOpeningDemonOrAtheist } from "../../utils/gameRules";
import {
  type SpecialWinRuntime,
  useLogicDispatcher,
} from "../useLogicDispatcher";

function mkSeat(
  id: number,
  roleId: string,
  type: Seat["role"] extends infer R ? any : never,
  extra: Partial<Seat> = {}
): Seat {
  return {
    id,
    playerName: `玩家 ${id + 1}`,
    role: { id: roleId, name: roleId, type } as any,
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
    voteCount: 0,
    isCandidate: false,
    ...extra,
  } as Seat;
}

function setupDispatcher(params: {
  seats: Seat[];
  gamePhase: any;
  nightCount: number;
  specialWin: SpecialWinRuntime;
}) {
  const seatsRef = { current: params.seats };
  const specialWinRef = { current: { ...params.specialWin } };
  const mastermindFinalDayRef = { current: null };
  const setSeats = vi.fn((next: any) => {
    seatsRef.current =
      typeof next === "function" ? next(seatsRef.current) : next;
  });
  const setGamePhase = vi.fn();
  const addLog = vi.fn();
  const setWinResult = vi.fn();
  const setWinReason = vi.fn();
  const setCurrentModal = vi.fn();
  const patchSpecialWin = vi.fn((patch: Partial<SpecialWinRuntime>) => {
    specialWinRef.current = { ...specialWinRef.current, ...patch };
  });

  const rendered = renderHook(
    (p: { gamePhase: any; nightCount: number; seats: Seat[] }) =>
      useLogicDispatcher(
        p.seats,
        setSeats as any,
        p.gamePhase,
        setGamePhase as any,
        addLog,
        setWinResult as any,
        setWinReason as any,
        setCurrentModal,
        vi.fn(),
        vi.fn(),
        vi.fn(),
        vi.fn(),
        false,
        vi.fn(),
        null,
        null,
        p.nightCount,
        vi.fn(),
        mastermindFinalDayRef,
        specialWinRef,
        patchSpecialWin,
        undefined,
        undefined,
        seatsRef
      ),
    {
      initialProps: {
        gamePhase: params.gamePhase,
        nightCount: params.nightCount,
        seats: params.seats,
      },
    }
  );

  return {
    ...rendered,
    seatsRef,
    specialWinRef,
    setWinResult,
    setWinReason,
    setGamePhase,
    patchSpecialWin,
  };
}

describe("P1-5 特殊判胜生产接线（恐惧之灵 / 利维坦 / 无神论者）", () => {
  it("恐惧之灵：非恐惧之灵本人提名并处决目标时不得判邪恶胜", () => {
    const seats = [
      mkSeat(0, "imp", "demon"),
      mkSeat(1, "fearmonger", "minion"),
      mkSeat(2, "butler", "outsider"),
      mkSeat(3, "chef", "townsfolk"),
      mkSeat(4, "monk", "townsfolk"),
    ];
    const h = setupDispatcher({
      seats,
      gamePhase: "dusk",
      nightCount: 2,
      specialWin: {
        goodExecutionsCount: 0,
        fearmongerTargetId: 2,
        fearmongerNominated: false, // 善良 3 号提名，恐惧之灵未提名
        storytellerExecuted: false,
      },
    });

    act(() => {
      h.result.current.logicDispatch({ type: "EXECUTE_PLAYER", targetId: 2 });
    });

    expect(h.setWinResult).not.toHaveBeenCalled();
    expect(h.specialWinRef.current.fearmongerNominated).toBe(false);
  });

  it("恐惧之灵：本人提名并处决善良目标 ⇒ 邪恶胜；处决邪恶目标 ⇒ 善良胜", () => {
    const goodTargetSeats = [
      mkSeat(0, "imp", "demon"),
      mkSeat(1, "fearmonger", "minion"),
      mkSeat(2, "butler", "outsider"),
      mkSeat(3, "chef", "townsfolk"),
      mkSeat(4, "monk", "townsfolk"),
    ];
    const h1 = setupDispatcher({
      seats: goodTargetSeats,
      gamePhase: "dusk",
      nightCount: 2,
      specialWin: {
        goodExecutionsCount: 0,
        fearmongerTargetId: 2,
        fearmongerNominated: true,
        storytellerExecuted: false,
      },
    });

    act(() => {
      h1.result.current.logicDispatch({ type: "EXECUTE_PLAYER", targetId: 2 });
    });
    expect(h1.setWinResult).toHaveBeenCalledWith("evil");

    const evilTargetSeats = [
      mkSeat(0, "imp", "demon"),
      mkSeat(1, "fearmonger", "minion"),
      mkSeat(2, "baron", "minion"),
      mkSeat(3, "chef", "townsfolk"),
      mkSeat(4, "monk", "townsfolk"),
    ];
    const h2 = setupDispatcher({
      seats: evilTargetSeats,
      gamePhase: "dusk",
      nightCount: 2,
      specialWin: {
        goodExecutionsCount: 0,
        fearmongerTargetId: 2,
        fearmongerNominated: true,
        storytellerExecuted: false,
      },
    });

    act(() => {
      h2.result.current.logicDispatch({ type: "EXECUTE_PLAYER", targetId: 2 });
    });
    expect(h2.setWinResult).toHaveBeenCalledWith("good");
  });

  it("利维坦：第 5 天白天/黄昏进行中不得提前判 LEVIATHAN_DAY5；进入第 6 夜后自动判邪恶胜", () => {
    const seats = [
      mkSeat(0, "leviathan", "demon"),
      mkSeat(1, "poisoner", "minion"),
      mkSeat(2, "chef", "townsfolk"),
      mkSeat(3, "monk", "townsfolk"),
      mkSeat(4, "empath", "townsfolk"),
    ];
    const h = setupDispatcher({
      seats,
      gamePhase: "dusk",
      nightCount: 5,
      specialWin: {
        goodExecutionsCount: 0,
        fearmongerTargetId: null,
        fearmongerNominated: false,
        storytellerExecuted: false,
      },
    });

    // 第 5 天黄昏途中检查胜负：第 5 天尚未结束 ⇒ 不得提前判负
    act(() => {
      h.result.current.checkGameOver(seats, null, false);
    });
    expect(h.setWinResult).not.toHaveBeenCalled();

    // 第 5 天结束、进入第 6 夜（nightCount = 6）⇒ 自动结算 LEVIATHAN_DAY5
    h.rerender({ gamePhase: "night", nightCount: 6, seats });
    expect(h.setWinResult).toHaveBeenCalledWith("evil");
    expect(h.setWinReason).toHaveBeenCalledWith("利维坦：第五个白天结束时存活");
  });

  it("利维坦：再次处决已死亡善良玩家（M-02）不得重复累加 goodExecutionsCount", () => {
    const seats = [
      mkSeat(0, "leviathan", "demon"),
      mkSeat(1, "chef", "townsfolk", { isDead: true }),
      mkSeat(2, "monk", "townsfolk"),
      mkSeat(3, "empath", "townsfolk"),
      mkSeat(4, "soldier", "townsfolk"),
    ];
    const h = setupDispatcher({
      seats,
      gamePhase: "dusk",
      nightCount: 3,
      specialWin: {
        goodExecutionsCount: 1,
        fearmongerTargetId: null,
        fearmongerNominated: false,
        storytellerExecuted: false,
      },
    });

    act(() => {
      h.result.current.logicDispatch({ type: "EXECUTE_PLAYER", targetId: 1 });
    });

    expect(h.specialWinRef.current.goodExecutionsCount).toBe(1);
    expect(h.setWinResult).not.toHaveBeenCalled();
  });

  it("无神论者：无恶魔但 atheist 在场时通过首夜开局门禁，零恶魔且无神论者不在场时拒绝", () => {
    const seatsWithAtheist = [
      mkSeat(0, "atheist", "townsfolk"),
      mkSeat(1, "chef", "townsfolk"),
      mkSeat(2, "empath", "townsfolk"),
      mkSeat(3, "monk", "townsfolk"),
      mkSeat(4, "butler", "outsider"),
    ];
    expect(hasOpeningDemonOrAtheist(seatsWithAtheist)).toBe(true);

    const seatsWithoutDemonOrAtheist = [
      mkSeat(0, "chef", "townsfolk"),
      mkSeat(1, "empath", "townsfolk"),
      mkSeat(2, "monk", "townsfolk"),
      mkSeat(3, "butler", "outsider"),
      mkSeat(4, "saint", "outsider"),
    ];
    expect(hasOpeningDemonOrAtheist(seatsWithoutDemonOrAtheist)).toBe(false);
  });
});
