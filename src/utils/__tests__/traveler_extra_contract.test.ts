/**
 * W0-5 · 官方实验旅行者（黑帮 / 笑匠 / 侏儒）纯函数契约
 * ======================================================================
 * 这 3 个旅行者的宿主 UI 尚未全量接线，但规则判据必须先可单测，
 * 避免后续接线时各自内联一份“看起来差不多”的规则。
 */
import { describe, expect, it } from "vitest";
import type { Role } from "../../../app/data";
import {
  canCacklejackReplaceTonight,
  canGangsterUseToday,
  isCacklejackProtectedSeat,
  pickGnomeAmigoCandidates,
  resolveGangsterAliveNeighbors,
  resolveGangsterKillTarget,
  shouldGnomeKillNominator,
} from "../travelerHooks";

function seat(
  id: number,
  roleId: string,
  type: string,
  extra: Record<string, any> = {}
): any {
  return {
    id,
    role: { id: roleId, name: roleId, type } as Role,
    roleId,
    roleType: type,
    isDead: false,
    ...extra,
  };
}

describe("黑帮（Gangster）", () => {
  it("跳过死亡邻座，分别取顺/逆时针最近存活玩家", () => {
    const seats = [
      seat(0, "gangster", "traveler"),
      seat(1, "chef", "townsfolk", { isDead: true }),
      seat(2, "empath", "townsfolk"),
      seat(3, "imp", "demon", { isDead: true }),
      seat(4, "poisoner", "minion"),
    ];
    expect(resolveGangsterAliveNeighbors(seats, 0)).toEqual({
      clockwiseId: 2,
      counterClockwiseId: 4,
    });
  });

  it("场上不足 3 人 / 锚点非法 ⇒ 无合法邻座", () => {
    expect(
      resolveGangsterAliveNeighbors([seat(0, "gangster", "traveler")], 0)
    ).toBeNull();
    expect(resolveGangsterAliveNeighbors([], 0)).toBeNull();
  });

  it("三种裁定：一侧同意杀另一侧；双方同意由黑帮二选一；双方拒绝不杀", () => {
    const n = { clockwiseId: 2, counterClockwiseId: 4 };
    expect(resolveGangsterKillTarget(n, "clockwise")).toBe(4);
    expect(resolveGangsterKillTarget(n, "counterclockwise")).toBe(2);
    expect(resolveGangsterKillTarget(n, "both", "clockwise")).toBe(4);
    expect(resolveGangsterKillTarget(n, "both", "counterclockwise")).toBe(2);
    expect(resolveGangsterKillTarget(n, "none")).toBeNull();
    expect(resolveGangsterKillTarget(n, "both")).toBeNull();
  });

  it("每个白天限一次：同一 nightCount 已用 ⇒ false，换日恢复", () => {
    expect(canGangsterUseToday(null, 2)).toBe(true);
    expect(canGangsterUseToday(2, 2)).toBe(false);
    expect(canGangsterUseToday(2, 3)).toBe(true);
  });
});

describe("笑匠（Cacklejack）", () => {
  it("首夜不换角，第 2 夜起才可换", () => {
    expect(canCacklejackReplaceTonight(1)).toBe(false);
    expect(canCacklejackReplaceTonight(2)).toBe(true);
  });

  it("“不是我”标记只保护同一夜的指定座位", () => {
    expect(isCacklejackProtectedSeat(3, 2, 3, 2)).toBe(true);
    expect(isCacklejackProtectedSeat(3, 2, 3, 3)).toBe(false);
    expect(isCacklejackProtectedSeat(3, 2, 4, 2)).toBe(false);
    expect(isCacklejackProtectedSeat(null, null, 3, 2)).toBe(false);
  });
});

describe("侏儒（Gnome）", () => {
  it("同伴候选只取同阵营的存活座位", () => {
    const seats = [
      seat(0, "chef", "townsfolk"),
      seat(1, "imp", "demon"),
      seat(2, "empath", "townsfolk", { isDead: true }),
      seat(3, "poisoner", "minion"),
    ];
    expect(pickGnomeAmigoCandidates(seats, true).map((s) => s.id)).toEqual([
      1, 3,
    ]);
    expect(pickGnomeAmigoCandidates(seats, false).map((s) => s.id)).toEqual([
      0,
    ]);
  });

  it("同伴被玩家提名才触发；流放 / 说书人提名 / 非同伴不触发", () => {
    const travelers = [null, { id: "gnome" } as Role, null, null];
    const base = {
      travelers,
      amigoSeatId: 3,
      nomineeId: 3,
      nominatorId: 5,
    };
    expect(shouldGnomeKillNominator(base)).toBe(true);
    expect(shouldGnomeKillNominator({ ...base, isExile: true })).toBe(false);
    expect(shouldGnomeKillNominator({ ...base, nominatorId: -1 })).toBe(false);
    expect(shouldGnomeKillNominator({ ...base, nomineeId: 4 })).toBe(false);
    expect(
      shouldGnomeKillNominator({ ...base, travelers: [null, null, null, null] })
    ).toBe(false);
  });
});
