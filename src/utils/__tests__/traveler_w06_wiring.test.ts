/**
 * 黑帮 / 笑匠 / 侏儒（W0-6）宿主接线行为级单测
 * ==================================================================
 * 口径与 `twilight_vote_effects.test.ts` 一致：用**真实 reducer**，禁 mock 状态。
 *
 * 覆盖：
 *   · 黑帮：锚点 → 两侧最近存活邻座（跳过死者）；每白天一次闩锁
 *   · 笑匠：白天「不是我」免疫跨夜失效；第 2 夜起换角、每夜一次；换角保阵营
 *   · 侏儒：同伴仅可指定存活座位；提名流按「侏儒 → 法官 → 投票」顺序
 */
import { describe, expect, it } from "vitest";
import {
  gameActions,
  gameReducer,
  getInitialState,
} from "../../contexts/GameContext";
import type { GameState } from "../../contexts/GameContext";
import type { Role, Seat } from "../../../app/data";
import {
  nextNominationModal,
  nextNominationModalAfterGnome,
} from "../nominationFlow";
import { resolveGangsterAliveNeighbors } from "../travelerHooks";

const role = (id: string, name: string, type: string): Role =>
  ({ id, name, type }) as any;

const travelerSlot = (id: string, name: string): Role =>
  role(id, name, "traveler");

const seat = (id: number, overrides: Partial<Seat> = {}): Seat =>
  ({
    id,
    role: role("chef", "厨师", "townsfolk"),
    charadeRole: null,
    isDead: false,
    ...overrides,
  }) as Seat;

const base = (overrides: Partial<GameState> = {}): GameState => {
  const s = getInitialState();
  return {
    ...s,
    seats: [seat(0), seat(1), seat(2), seat(3), seat(4), seat(5)],
    nightCount: 2,
    gamePhase: "day",
    ...overrides,
  };
};

describe("🤝 黑帮：锚点邻座与每白天一次", () => {
  it("① 邻座跳过死者：0号锚点 ⇒ 顺时针 2号、逆时针 5号（1号已死）", () => {
    const seats = [
      seat(0),
      seat(1, { isDead: true }),
      seat(2),
      seat(3),
      seat(4),
      seat(5),
    ];
    expect(resolveGangsterAliveNeighbors(seats, 0)).toEqual({
      clockwiseId: 2,
      counterClockwiseId: 5,
    });
  });

  it("② 无黑帮在场 ⇒ 设置锚点被 reducer 拒绝", () => {
    const s = gameReducer(base(), gameActions.setGangsterAnchor(2));
    expect(s.travelerHookChoices.gangsterAnchorSeatId).toBeNull();
  });

  it("③ 黑帮在场 ⇒ 锚点可设置；同夜第二次击杀闩锁不覆盖", () => {
    let s = base({
      travelers: [travelerSlot("gangster", "黑帮"), null, null, null],
    });
    s = gameReducer(s, gameActions.setGangsterAnchor(2));
    expect(s.travelerHookChoices.gangsterAnchorSeatId).toBe(2);

    s = gameReducer(s, gameActions.markGangsterKilled(2));
    expect(s.travelerHookChoices.gangsterUsedNight).toBe(2);
    // 同一 nightCount 再标记 ⇒ 幂等（不改变）
    s = gameReducer(s, gameActions.markGangsterKilled(2));
    expect(s.travelerHookChoices.gangsterUsedNight).toBe(2);
    // 下一白天（nightCount+1）可再次使用
    s = gameReducer(s, gameActions.markGangsterKilled(3));
    expect(s.travelerHookChoices.gangsterUsedNight).toBe(3);
  });
});

describe("🤡 笑匠：免疫标记与换角", () => {
  const withCackle = (): GameState =>
    base({ travelers: [null, travelerSlot("cacklejack", "笑匠"), null, null] });

  it("① 首夜不可换角（nightCount=1）", () => {
    let s = withCackle();
    s = { ...s, nightCount: 1 };
    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(1, role("imp", "小恶魔", "demon"), 1)
    );
    expect(s.seats[1].role?.id).toBe("chef");
    expect(s.travelerHookChoices.cacklejackChangedNight).toBeNull();
  });

  it("② 第 2 夜可换角，且每夜只换一次", () => {
    let s = withCackle();
    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(1, role("imp", "小恶魔", "demon"), 2)
    );
    expect(s.seats[1].role?.id).toBe("imp");
    expect(s.travelerHookChoices.cacklejackChangedNight).toBe(2);

    // 同夜第二次换另一座 ⇒ 被拒
    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(2, role("poisoner", "投毒者", "minion"), 2)
    );
    expect(s.seats[2].role?.id).toBe("chef");
  });

  it("③ 「不是我」标记：该玩家当晚免疫换角", () => {
    let s = withCackle();
    s = gameReducer(s, gameActions.setCacklejackSafe(2, 2));
    expect(s.travelerHookChoices.cacklejackSafeSeatId).toBe(2);

    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(2, role("imp", "小恶魔", "demon"), 2)
    );
    expect(s.seats[2].role?.id).toBe("chef");

    // 跨夜自动失效（nightCount=3 时同座可被换）
    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(2, role("imp", "小恶魔", "demon"), 3)
    );
    expect(s.seats[2].role?.id).toBe("imp");
  });

  it("④ 换角保阵营：善良座位变成小恶魔后仍是善良（isGoodConverted）", () => {
    let s = withCackle();
    s = gameReducer(
      s,
      gameActions.replaceRoleByCacklejack(1, role("imp", "小恶魔", "demon"), 2)
    );
    expect((s.seats[1] as any).isGoodConverted).toBe(true);
    expect((s.seats[1] as any).isEvilConverted).toBe(false);
  });
});

describe("🧙 侏儒：同伴与提名流", () => {
  const withGnome = (): GameState =>
    base({ travelers: [null, null, travelerSlot("gnome", "侏儒"), null] });

  it("① 同伴只能指定存活座位", () => {
    let s = withGnome();
    s = gameReducer(s, gameActions.setGnomeAmigo(3));
    expect(s.travelerHookChoices.gnomeAmigoSeatId).toBe(3);

    s = gameReducer(s, gameActions.setGnomeAmigo(4));
    s = { ...s, seats: s.seats.map((x) => (x.id === 5 ? { ...x, isDead: true } : x)) };
    s = gameReducer(s, gameActions.setGnomeAmigo(5));
    expect(s.travelerHookChoices.gnomeAmigoSeatId).toBe(4);
  });

  it("② 无侏儒在场 ⇒ 指定同伴被拒绝", () => {
    const s = gameReducer(base(), gameActions.setGnomeAmigo(2));
    expect(s.travelerHookChoices.gnomeAmigoSeatId).toBeNull();
  });

  it("③ 提名流顺序：同伴被玩家提名 ⇒ 先问侏儒", () => {
    const travelers = [null, null, travelerSlot("gnome", "侏儒"), null];
    const modal = nextNominationModal({
      travelers,
      judgeUsedThisGame: false,
      gnomeAmigoSeatId: 3,
      nomineeId: 3,
      nominatorId: 1,
    });
    expect(modal?.type).toBe("TRAVELER_GNOME_CHOICE");
  });

  it("④ 非同阵营目标/说书人提名 ⇒ 不触发侏儒，回落到法官", () => {
    const travelers = [
      null,
      travelerSlot("gnome", "侏儒"),
      travelerSlot("judge", "法官"),
      null,
    ];
    const modal = nextNominationModal({
      travelers,
      judgeUsedThisGame: false,
      gnomeAmigoSeatId: 3,
      nomineeId: 2,
      nominatorId: 1,
    });
    expect(modal?.type).toBe("TRAVELER_JUDGE_CHOICE");

    // 法官已用 ⇒ 直接投票
    const vote = nextNominationModalAfterGnome({
      travelers,
      judgeUsedThisGame: true,
      gnomeAmigoSeatId: 3,
      nomineeId: 3,
      nominatorId: 1,
    });
    expect(vote?.type).toBe("VOTE_INPUT");
  });
});
