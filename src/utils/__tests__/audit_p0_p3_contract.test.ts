/**
 * 2026-12-18 双报告审计修复 · 契约回归（P0–P3）
 * 覆盖：状态过期协议 / 剧本角色池 / 军团旅行者票 / 僵怖假死终局 /
 *       异端对调 / 罂粟互认已消费 / 军队终局不再提前判负。
 */
import { describe, expect, it } from "vitest";
import { checkGameEnd } from "../../../app/gameLogic";
import { generateDynamicNightQueue } from "../dynamicQueueGenerator";
import { buildFullNightOrder } from "../invariantTesting/engineConfig";
import { shouldZeroLegionVote } from "../legionVoteRule";
import { getScriptRoleNamesForType } from "../scriptRolePool";
import { DUSK_EXPIRING_DURATIONS, isDuskExpiringEffect } from "../statusExpiry";
import { verifyTerminalOutcome } from "../terminalRules";

const seat = (id: number, roleId: string, extra: any = {}) => ({
  id,
  role: { id: roleId, name: roleId, type: extra.type ?? "townsfolk" },
  isDead: false,
  isDrunk: false,
  isPoisoned: false,
  statusDetails: [],
  statusEffects: [],
  ...extra,
});

describe("P0-2 状态过期协议", () => {
  it("黄昏字面量 / until_dusk / expiresAtDusk 全部视为黄昏过期", () => {
    for (const d of ["黄昏", "until_dusk", "下个黄昏", "次日黄昏"]) {
      expect(DUSK_EXPIRING_DURATIONS.has(d)).toBe(true);
      expect(isDuskExpiringEffect({ type: "drunk", duration: d })).toBe(true);
    }
    expect(isDuskExpiringEffect({ type: "drunk", expiresAtDusk: true })).toBe(
      true
    );
    expect(
      isDuskExpiringEffect({ type: "drunk", permanent: true, duration: "永久" })
    ).toBe(false);
  });
});

describe("P1-1 跨剧本假信息池", () => {
  it("scriptRoleIds 限定后不返回剧本外角色", () => {
    const names = getScriptRoleNamesForType(
      ["poisoner", "washerwoman"],
      "minion",
      []
    );
    expect(names).toContain("投毒者");
    expect(names).not.toContain("维齐尔");
  });
});

describe("P1-4 军团投票含旅行者", () => {
  const seats: any[] = [
    { id: 0, role: { id: "legion", type: "demon" } },
    { id: 1, role: { id: "empath", type: "townsfolk" } },
  ];
  it("负数旅行者插槽按 travelerAlignments 判邪恶", () => {
    const travelers: any[] = [
      { id: "scapegoat", name: "替罪羊" },
      null,
      null,
      null,
    ];
    expect(
      shouldZeroLegionVote(seats, [-1], () => false, travelers, { 0: "evil" })
    ).toBe(true);
    expect(
      shouldZeroLegionVote(seats, [-1], () => false, travelers, { 0: "good" })
    ).toBe(false);
  });
});

describe("P1-4 M-15 军团终局", () => {
  it("4 人存活且有 1 名善良 → 不再因『善良仅剩 1 人』提前判负", () => {
    const s: any[] = [
      seat(0, "legion", { type: "demon" }),
      seat(1, "legion", { type: "demon" }),
      seat(2, "legion", { type: "demon" }),
      seat(3, "mayor"),
      seat(4, "chef", { isDead: true }),
    ];
    const r = checkGameEnd(s, "check_phase");
    expect(r.isGameOver).toBe(false);
  });
});

describe("P3 终局核验器：僵怖假死 / 异端分子 / 专属胜因", () => {
  it("假死僵怖仍计入存活与恶魔存活", () => {
    const r = verifyTerminalOutcome({
      seats: [
        seat(0, "zombuul", {
          type: "demon",
          isDead: true,
          isZombuulTrulyDead: false,
        }),
        seat(1, "chef"),
        seat(2, "monk", { isDead: true }),
      ] as any,
      winner: "evil",
      winReason: "存活人数仅剩 2 人",
    });
    expect(r.expected).toBe("evil");
    expect(r.ok).toBe(true);
  });

  it("异端分子在场时终局胜方对调", () => {
    const r = verifyTerminalOutcome({
      seats: [
        seat(0, "imp", { type: "demon", isDead: true }),
        seat(1, "heretic"),
        seat(2, "chef"),
      ] as any,
      winner: "evil",
      winReason: "异端分子对调胜负",
    });
    expect(r.special).toBe(true);
    expect(r.ok).toBe(true);
  });

  it("镜像双子专属胜因压过通用四条（恶魔已死 + 存活 2 人仍可判邪恶）", () => {
    const r = verifyTerminalOutcome({
      seats: [
        seat(0, "no_dashii", { type: "demon", isDead: true }),
        seat(1, "savant"),
        seat(2, "oracle", { isDead: true }),
        seat(3, "evil_twin", { type: "minion" }),
      ] as any,
      winner: "evil",
      winReason: "善良双子被处决（镜像双子胜利）",
    });
    expect(r.special).toBe(true);
    expect(r.ok).toBe(true);
  });

  it("主谋 / 全为邪恶 / 异教领袖 / 戏法师 等专属胜因均被识别", () => {
    for (const why of [
      "主谋：额外一天",
      "存活玩家全为邪恶",
      "异教领袖：入教",
      "戏法师：猜中",
    ]) {
      const r = verifyTerminalOutcome({
        seats: [
          seat(0, "imp", { type: "demon" }),
          seat(1, "chef"),
          seat(2, "monk"),
        ] as any,
        winner: "evil",
        winReason: why,
      });
      expect(r.special).toBe(true);
      expect(r.ok).toBe(true);
    }
  });
});

describe("P0-3 罂粟互认已消费", () => {
  it("poppyGrowerRecognized=true 时即使罂粟已死也不再注入互认步骤", () => {
    const order = buildFullNightOrder();
    const snap: any = {
      nightCount: 3,
      hasCompletedFirstNight: true,
      seats: [
        seat(0, "imp", { type: "demon" }),
        seat(1, "poisoner", { type: "minion" }),
        seat(2, "poppy_grower", { isDead: true }),
      ],
      poppyGrowerDead: true,
      poppyGrowerRecognized: true,
    };
    const q = generateDynamicNightQueue(order, snap, { isFirstNight: false });
    expect(q.some((n) => n.roleId === "minion_info")).toBe(false);
    expect(q.some((n) => n.roleId === "demon_info")).toBe(false);
  });
});

describe("P1-5 恐惧之灵处决邪恶目标", () => {
  it("恐惧之灵提名并处决邪恶目标 ⇒ 善良阵营获胜", () => {
    const seats: any[] = [
      seat(0, "imp", { type: "demon" }),
      seat(1, "fearmonger", { type: "minion" }),
      seat(2, "baron", { type: "minion", isDead: true }),
      seat(3, "chef"),
      seat(4, "monk"),
    ];
    const r = checkGameEnd(seats, "execution", 2, {
      fearmongerTargetId: 2,
      fearmongerNominated: true,
    });
    expect(r.isGameOver).toBe(true);
    expect(r.winner).toBe("Good");
    expect(r.reasonCode).toBe("FEARMONGER_EVIL_TARGET_EXECUTED");
  });
});
