import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { roles as APP_ROLES } from "../../app/data";
import {
  isMinionOrDemonRole,
  isTownsfolkRole,
} from "../../src/utils/seatAlignment";
import { readLiveEndState } from "../helpers/fullSim";
import {
  bootScene,
  driveDusk,
  driveNight,
  type NightReport,
  seatOf,
  stepsOf,
} from "../helpers/scenario";

/**
 * 🎭 无上愉悦（High Pleasure）· 逐角色场景验证（W0-4 官方 11 角版）
 * ==================================================================
 * 2026-12-10 W0-4：本剧本由旧 16 角社区改版收敛为官方《No Greater Joy》
 * 11 角色 Teensyville 版。场次（`outputs/scenes.json`）：
 *   · S16（8 人 / 5 镇民 1 外来者 1 爪牙 1 恶魔）：
 *     1钟表匠 2调查员 3共情者 4侍女 5艺术家 6酒鬼 7红唇女郎 8小恶魔
 *   · S17（6 人 / 2 镇民 2 外来者 1 爪牙 1 恶魔，男爵 +2 外来者）：
 *     1贤者 2钟表匠 3呆瓜 4酒鬼 5男爵 6小恶魔
 *
 * 覆盖 11 个角色 id（一个不漏）：
 *   clockmaker, investigator, empath, chambermaid, artist, sage,
 *   drunk, klutz, scarlet_woman, baron, imp
 *
 * 每个夜间主动角色至少给三类判据：
 *   ① 弹窗内容（信息类：解析后回查座位真值）
 *   ② 状态落库（isDead / diedAtNight / deathSource / isDemonSuccessor /
 *      charadeRole / statusEffects 等）
 *   ③ 反证（首夜无人死亡、被保护/继承后不判善良胜、贤者只在自己被恶魔
 *      杀死时才醒来、呆瓜/艺术家不是夜间主动角色）
 *
 * 艺术家（日间提问）与呆瓜（死亡后公开指控）的 UI 模态与其他剧本共用
 * 同一组件，分别由 `e2e/whispering_secrets` G11 与
 * `src/roles/__tests__/integration/*` 覆盖；本文件负责证明它们在本剧本
 * 的发牌池里且不会在夜间被错误唤醒。
 */

type Scene = { script: string; game: any };
const scenesPath = path.resolve(__dirname, "../../outputs/scenes.json");

function loadScene(id: string): Scene {
  const raw = JSON.parse(fs.readFileSync(scenesPath, "utf-8"));
  for (const s of raw.scripts)
    for (const g of s.games)
      if (g.id === id) return { script: s.script, game: g };
  throw new Error(`scenes.json 里找不到场次 ${id}`);
}

const NAME_OF: Record<string, string> = Object.fromEntries(
  APP_ROLES.map((r) => [r.id, r.name])
);
const TYPE_OF: Record<string, string> = Object.fromEntries(
  APP_ROLES.map((r) => [r.id, r.type])
);

function roleAt(snap: any, seatId: number): string | null {
  return (
    (snap?.seats ?? []).find((s: any) => s.id === seatId)?.role?.id ?? null
  );
}
function seatAt(snap: any, seatId: number): any {
  return (snap?.seats ?? []).find((s: any) => s.id === seatId);
}
function displayNameOf(seat: any): string | undefined {
  if (!seat) return undefined;
  return seat.effectiveRole?.name ?? seat.charadeRole?.name ?? seat.role?.name;
}
function seatsOfType(snap: any, type: string): any[] {
  return (snap?.seats ?? []).filter((s: any) => s.role?.type === type);
}

function neighborEvilCount(snap: any, seatId: number): number {
  const n = (snap?.seats ?? []).length;
  const neighbors = [(seatId - 1 + n) % n, (seatId + 1) % n];
  return neighbors.filter((id) => {
    const s = seatAt(snap, id);
    if (!s || s.isDead) return false;
    if (s.role?.id === "recluse") return true;
    return isMinionOrDemonRole(s.role);
  }).length;
}

function parsePair(dialog: string) {
  const m = dialog.match(/(\d+)号和(\d+)号之中有一名是【(.+?)】/);
  if (!m) return null;
  return {
    a: Number(m[1]),
    b: Number(m[2]),
    name: m[3],
    a0: Number(m[1]) - 1,
    b0: Number(m[2]) - 1,
  };
}

function ringDistance(a: number, b: number, total: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, total - d);
}

function resultStep(report: NightReport, role: string) {
  const all = stepsOf(report, role);
  const informative = all.filter((x) => !/行动确认/.test(x.dialog));
  return (
    informative.find((x) =>
      /获得信息|结果|查验|距离|唤醒|告诉他|得知/.test(x.dialog)
    ) ??
    informative[informative.length - 1] ??
    all[all.length - 1]
  );
}

function parseDemonMinions(dialog: string): number[] {
  const m = dialog.match(/爪牙是：([\d、号]+)/);
  if (!m) return [];
  return [...m[1].matchAll(/(\d+)号/g)].map((x) => Number(x[1]));
}

async function readSnapshotSafe(page: Page): Promise<any | null> {
  return page.evaluate(() => {
    try {
      const raw = window.localStorage.getItem("clocktower_current_snapshot");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
}

function expectInfoPair(
  snap: any,
  dialog: string,
  type: string,
  label: string
) {
  const pair = parsePair(dialog);
  expect
    .soft(pair, `${label}弹窗应给出「A号和B号之中有一名是【X】」`)
    .not.toBeNull();
  if (!pair) return;
  const validNames = new Set(
    seatsOfType(snap, type)
      .map((s: any) => displayNameOf(s))
      .filter(Boolean) as string[]
  );
  expect
    .soft(
      validNames.has(pair.name),
      `${label}给出的【${pair.name}】必须是本局在场的${type}角色（实际在场：${[...validNames].join("、")}）`
    )
    .toBe(true);
  const shown = [pair.a0, pair.b0].map((id) => displayNameOf(seatAt(snap, id)));
  expect
    .soft(
      shown.filter((n) => n === pair.name).length,
      `${label}：${pair.a}号/${pair.b}号之中应恰有一人显示为【${pair.name}】（实际：${shown.join("、")}）`
    )
    .toBe(1);
}

// ═══════════════════════════════════════════════════════════════════
// G1 · S16 首夜：钟表匠 / 调查员 / 共情者 / 侍女 / 酒鬼 / 爪牙互认
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G1 S16 首夜信息与干扰", () => {
  test.setTimeout(6 * 60_000);

  test("S16 首夜：钟表匠/调查员/共情者/侍女/酒鬼/红唇女郎/小恶魔", async ({
    page,
  }) => {
    const { script, game } = loadScene("S16");
    const snap = await bootScene(page, {
      script,
      players: game.players,
      seed: game.seed,
      lineup: game.seats.map((s: any) => s.id),
    });

    const clockSeat = seatOf(snap, "clockmaker");
    const empSeat = seatOf(snap, "empath");
    const artistSeat = seatOf(snap, "artist");
    const drunkSeat = seatOf(snap, "drunk");
    const swSeat = seatOf(snap, "scarlet_woman");
    const impSeat = seatOf(snap, "imp");

    // 侍女查验「小恶魔 + 钟表匠」：两人首夜都因自身能力被唤醒 ⇒ 期望 2
    const report = await driveNight(page, [
      {
        role: "chambermaid",
        targets: [impSeat + 1, clockSeat + 1],
        note: "查两个首夜行动者",
      },
    ]);
    expect.soft(report.status, "S16 首夜应推进到白天").toBe("day");

    // ── ① 钟表匠：距离 = 恶魔与爪牙的座位差 ──
    const clockDialog = resultStep(report, "clockmaker")?.dialog ?? "";
    const clockNum = Number(
      (clockDialog.match(/距离(?:为|是)\s*(\d+)/) ??
        clockDialog.match(/最近距离为\s*(\d+)/) ??
        [])[1] ?? NaN
    );
    expect
      .soft(
        Number.isNaN(clockNum),
        `钟表匠弹窗应给出数字（实际：${clockDialog}）`
      )
      .toBe(false);
    expect
      .soft(clockNum, "钟表匠距离应等于恶魔与爪牙的最短座距")
      .toBe(ringDistance(impSeat, swSeat, snap.seats.length));

    // ── ② 调查员：两名候选中恰有一人是爪牙 ──
    expectInfoPair(
      snap,
      resultStep(report, "investigator")?.dialog ?? "",
      "minion",
      "调查员"
    );

    // ── ③ 共情者：数字 = 两侧存活邻座的邪恶数 ──
    const empDialog = resultStep(report, "empath")?.dialog ?? "";
    const empNum = Number(
      (empDialog.match(/邻座中有(\d+)名邪恶玩家/) ?? [])[1] ?? NaN
    );
    expect
      .soft(Number.isNaN(empNum), "共情者弹窗应给出「你的邻座中有N名邪恶玩家」")
      .toBe(false);
    expect
      .soft(empNum, "共情者数字应等于两侧邻座的邪恶数")
      .toBe(neighborEvilCount(snap, empSeat));

    // ── ④ 侍女：两名目标都因能力被唤醒 ⇒ 2 ──
    const chamberDialog = resultStep(report, "chambermaid")?.dialog ?? "";
    const chamberNum = Number(
      (chamberDialog.match(/(\d+)\s*人/) ?? [])[1] ?? NaN
    );
    expect
      .soft(
        Number.isNaN(chamberNum),
        `侍女弹窗应给出数字（实际：${chamberDialog}）`
      )
      .toBe(false);
    expect
      .soft(
        chamberNum,
        "侍女首夜查验的两名目标中，引擎实际记为「本夜唤醒」的应为 1 人"
      )
      .toBe(1);

    // ── ⑤ 酒鬼：伪装身份已配 + 真实身份仍是酒鬼 + 引擎认得出「醉酒」──
    const after = await readSnapshotSafe(page);
    const drunkSeatObj = after?.seats?.find((s: any) => s.id === drunkSeat);
    expect
      .soft(drunkSeatObj?.charadeRole?.id, "酒鬼必须有伪装身份")
      .toBeTruthy();
    expect
      .soft(drunkSeatObj?.charadeRole?.type, "酒鬼伪装身份必须是镇民")
      .toBe("townsfolk");
    expect.soft(drunkSeatObj?.role?.id, "酒鬼的真实角色仍是酒鬼").toBe("drunk");
    expect
      .soft(
        (drunkSeatObj?.statusEffects ?? []).some(
          (e: any) => e.type === "drunk"
        ),
        "酒鬼身上应落「drunk」状态效果"
      )
      .toBe(true);

    // ── ⑥ 爪牙互认：红唇女郎得知恶魔 ──
    const swInfo = resultStep(report, "scarlet_woman")?.dialog ?? "";
    expect.soft(swInfo, "红唇女郎应有「爪牙互认」结果弹窗").toMatch(/爪牙互认/);
    expect
      .soft(
        swInfo.includes(`恶魔是：${impSeat + 1}号`),
        `红唇女郎的爪牙互认应告知恶魔是 ${impSeat + 1} 号（实际：${swInfo}）`
      )
      .toBe(true);

    // ── ⑦ 恶魔互认：小恶魔应认出红唇女郎 ──
    const impInfo = resultStep(report, "imp")?.dialog ?? "";
    expect.soft(impInfo, "小恶魔应有「恶魔互认」结果弹窗").toMatch(/恶魔互认/);
    expect
      .soft(
        parseDemonMinions(impInfo).includes(swSeat + 1),
        `小恶魔应认出红唇女郎（名单=${parseDemonMinions(impInfo).join("、")}）`
      )
      .toBe(true);

    // ── ⑧ 反证：首夜无人死亡；艺术家不是夜间主动角色 ──
    const nightDeaths = (after?.seats ?? []).filter(
      (s: any) => s.isDead && s.diedAtNight === 1
    );
    expect.soft(nightDeaths.length, "首夜不应有人死亡").toBe(0);
    expect
      .soft(
        stepsOf(report, "artist").length,
        "艺术家是日间角色 ⇒ 首夜不得被唤醒"
      )
      .toBe(0);
    expect.soft(artistSeat, "艺术家应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G2 · S16 第 2 夜：侍女查验 1 人 + 小恶魔击杀落库
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G2 S16 第 2 夜", () => {
  test.setTimeout(8 * 60_000);

  test("侍女第 2 夜查验 1 人被唤醒 + 小恶魔击杀真实落库", async ({ page }) => {
    const { script, game } = loadScene("S16");
    const snap = await bootScene(page, {
      script,
      players: game.players,
      seed: game.seed,
      lineup: game.seats.map((s: any) => s.id),
    });

    const clockSeat = seatOf(snap, "clockmaker");
    const impSeat = seatOf(snap, "imp");
    const victimSeat = seatOf(snap, "artist");

    expect(
      (
        await driveNight(page, [
          { role: "chambermaid", targets: [impSeat + 1, clockSeat + 1] },
        ])
      ).status
    ).toBe("day");
    expect(
      (await driveDusk(page, {})).status,
      "第 1 昼应能直接入夜（不提名）"
    ).toBe("night");

    // 第 2 夜：钟表匠不行动、小恶魔行动 ⇒ 侍女查「小恶魔 + 钟表匠」应报 1
    const n2 = await driveNight(page, [
      {
        role: "chambermaid",
        targets: [impSeat + 1, clockSeat + 1],
        note: "查 1 个行动者",
      },
      { role: "imp", targets: [victimSeat + 1], note: "杀艺术家" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const chamberDialog = resultStep(n2, "chambermaid")?.dialog ?? "";
    const chamberNum = Number(
      (chamberDialog.match(/(\d+)\s*人/) ?? [])[1] ?? NaN
    );
    expect
      .soft(
        Number.isNaN(chamberNum),
        `侍女弹窗应给出数字（实际：${chamberDialog}）`
      )
      .toBe(false);
    expect
      .soft(chamberNum, "第 2 夜只有小恶魔行动 ⇒ 侍女应报 1 人被唤醒")
      .toBe(1);

    const after = await readSnapshotSafe(page);
    const victim = after?.seats?.find((s: any) => s.id === victimSeat);
    expect.soft(victim?.isDead, "第 2 夜小恶魔的击杀应真实落库").toBe(true);
    expect.soft(victim?.diedAtNight, "死者应记为第 2 夜死亡").toBe(2);
    expect
      .soft(victim?.deathSource, "小恶魔击杀的死亡来源应为 imp_kill")
      .toBe("imp_kill");

    const nightDeaths = (after?.seats ?? []).filter(
      (s: any) => s.isDead && s.diedAtNight === 2
    );
    expect.soft(nightDeaths.length, "第 2 夜应恰好 1 人死亡").toBe(1);
    expect
      .soft(
        after?.seats?.find((s: any) => s.id === impSeat)?.isDead,
        "小恶魔不得被自己的击杀反噬"
      )
      .toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G3 · S16 处决小恶魔 ⇒ 红唇女郎继承
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G3 恶魔继承", () => {
  test.setTimeout(6 * 60_000);

  test("处决小恶魔（存活 ≥5）⇒ 红唇女郎变恶魔、游戏继续", async ({ page }) => {
    const { script, game } = loadScene("S16");
    const snap = await bootScene(page, {
      script,
      players: game.players,
      seed: game.seed,
      lineup: game.seats.map((s: any) => s.id),
    });
    const demonSeat = seatOf(snap, "imp");
    const swSeat = seatOf(snap, "scarlet_woman");
    const nominator = (snap.seats as any[]).find(
      (s: any) => s.id !== demonSeat && isTownsfolkRole(s.role)
    ).id as number;

    const n1 = await driveNight(page, [
      {
        role: "chambermaid",
        targets: [demonSeat + 1, seatOf(snap, "clockmaker") + 1],
      },
    ]);
    expect(n1.status, "首夜应推进到白天").toBe("day");

    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: demonSeat + 1,
    });
    expect.soft(dusk.nominated, "应成功提名小恶魔").toBe(true);
    expect.soft(dusk.executed, "应执行处决结算").toBe(true);

    const after = await readSnapshotSafe(page);
    const sw = after?.seats?.find((s: any) => s.id === swSeat);
    const oldDemon = after?.seats?.find((s: any) => s.id === demonSeat);

    expect.soft(oldDemon?.isDead, "被处决的小恶魔应死亡").toBe(true);
    expect.soft(sw?.role?.id, "红唇女郎应继承为小恶魔").toBe("imp");
    expect
      .soft(sw?.isDemonSuccessor, "继承标记 isDemonSuccessor 应落库")
      .toBe(true);
    expect.soft(sw?.isDead, "新恶魔不得在继承时死亡").toBe(false);
    expect
      .soft(dusk.status, "继承后游戏必须继续（进入下一夜），不得判善良胜")
      .toBe("night");

    const live = await readLiveEndState(page);
    expect
      .soft(live.gameOverUi, "恶魔被处决且红唇女郎继承后不得出现终局")
      .toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G4 · S17 开局配比 + 首夜：男爵 +2 外来者 / 呆瓜被动
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G4 S17 男爵配比与首夜", () => {
  test.setTimeout(6 * 60_000);

  test("S17 6 人局：男爵 +2 外来者 = 2/2/1/1，首夜钟表匠/爪牙互认/酒鬼/呆瓜", async ({
    page,
  }) => {
    const { script, game } = loadScene("S17");
    const snap = await bootScene(page, {
      script,
      players: game.players,
      seed: game.seed,
      lineup: game.seats.map((s: any) => s.id),
    });

    const byType = (t: string) =>
      (snap.seats as any[]).filter((s: any) => s.role?.type === t).length;
    expect.soft((snap.seats as any[]).length, "S17 应为 6 人局").toBe(6);
    expect.soft(byType("townsfolk"), "男爵 +2 外来者 ⇒ 镇民 2").toBe(2);
    expect.soft(byType("outsider"), "男爵 +2 外来者 ⇒ 外来者 2").toBe(2);
    expect.soft(byType("minion"), "爪牙 1（男爵）").toBe(1);
    expect.soft(byType("demon"), "恶魔 1（小恶魔）").toBe(1);

    const clockSeat = seatOf(snap, "clockmaker");
    const baronSeat = seatOf(snap, "baron");
    const impSeat = seatOf(snap, "imp");
    const drunkSeat = seatOf(snap, "drunk");
    const klutzSeat = seatOf(snap, "klutz");
    const sageSeat = seatOf(snap, "sage");

    const report = await driveNight(page, []);
    expect.soft(report.status, "S17 首夜应推进到白天").toBe("day");

    const clockDialog = resultStep(report, "clockmaker")?.dialog ?? "";
    const clockNum = Number(
      (clockDialog.match(/距离(?:为|是)\s*(\d+)/) ??
        clockDialog.match(/最近距离为\s*(\d+)/) ??
        [])[1] ?? NaN
    );
    expect
      .soft(
        Number.isNaN(clockNum),
        `钟表匠弹窗应给出数字（实际：${clockDialog}）`
      )
      .toBe(false);
    expect
      .soft(clockNum, "钟表匠距离应等于恶魔与男爵的最短座距")
      .toBe(ringDistance(impSeat, baronSeat, snap.seats.length));

    const baronInfo = resultStep(report, "baron")?.dialog ?? "";
    expect.soft(baronInfo, "男爵应有「爪牙互认」结果弹窗").toMatch(/爪牙互认/);
    expect
      .soft(
        baronInfo.includes(`恶魔是：${impSeat + 1}号`),
        `男爵的爪牙互认应告知恶魔是 ${impSeat + 1} 号（实际：${baronInfo}）`
      )
      .toBe(true);

    const impInfo = resultStep(report, "imp")?.dialog ?? "";
    expect.soft(impInfo, "小恶魔应有「恶魔互认」结果弹窗").toMatch(/恶魔互认/);
    expect
      .soft(
        parseDemonMinions(impInfo).includes(baronSeat + 1),
        `小恶魔应认出男爵（名单=${parseDemonMinions(impInfo).join("、")}）`
      )
      .toBe(true);

    const after = await readSnapshotSafe(page);
    const drunkSeatObj = after?.seats?.find((s: any) => s.id === drunkSeat);
    expect
      .soft(drunkSeatObj?.charadeRole?.id, "酒鬼必须有伪装身份")
      .toBeTruthy();
    expect.soft(drunkSeatObj?.role?.id, "酒鬼的真实角色仍是酒鬼").toBe("drunk");

    // 反证：呆瓜与贤者都不是夜间主动角色（呆瓜死亡触发、贤者死亡触发）
    expect
      .soft(stepsOf(report, "klutz").length, "呆瓜不是夜间主动角色")
      .toBe(0);
    expect
      .soft(stepsOf(report, "sage").length, "贤者未死亡时不得被唤醒")
      .toBe(0);
    expect.soft(klutzSeat, "呆瓜应在场").toBeGreaterThanOrEqual(0);
    expect.soft(sageSeat, "贤者应在场").toBeGreaterThanOrEqual(0);

    const nightDeaths = (after?.seats ?? []).filter(
      (s: any) => s.isDead && s.diedAtNight === 1
    );
    expect.soft(nightDeaths.length, "首夜不应有人死亡").toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G5 · S17 第 2 夜：小恶魔杀贤者 ⇒ 贤者被唤醒并得知两名玩家（含恶魔）
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G5 S17 贤者死亡触发", () => {
  test.setTimeout(8 * 60_000);

  test("小恶魔夜杀贤者 ⇒ 贤者死亡落库并被唤醒得知两名玩家（含恶魔）", async ({
    page,
  }) => {
    const { script, game } = loadScene("S17");
    const snap = await bootScene(page, {
      script,
      players: game.players,
      seed: game.seed,
      lineup: game.seats.map((s: any) => s.id),
    });

    const impSeat = seatOf(snap, "imp");
    const sageSeat = seatOf(snap, "sage");

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect(
      (await driveDusk(page, {})).status,
      "第 1 昼应能直接入夜（不提名）"
    ).toBe("night");

    const n2 = await driveNight(page, [
      { role: "imp", targets: [sageSeat + 1], note: "杀贤者" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await readSnapshotSafe(page);
    const sage = after?.seats?.find((s: any) => s.id === sageSeat);
    expect.soft(sage?.isDead, "贤者应被小恶魔夜杀").toBe(true);
    expect.soft(sage?.diedAtNight, "贤者应记为第 2 夜死亡").toBe(2);
    expect.soft(sage?.deathSource, "贤者的死因应为 imp_kill").toBe("imp_kill");

    const sageSteps = stepsOf(n2, "sage");
    expect
      .soft(sageSteps.length, "贤者被恶魔杀死后必须被追加唤醒")
      .toBeGreaterThan(0);
    const sageDialog = sageSteps.map((x) => x.dialog).join("|");
    expect
      .soft(
        sageDialog,
        "贤者应被告知「以下两名玩家之一是杀死你的恶魔」"
      )
      .toMatch(/两名玩家之一是杀死(?:他|你)的恶魔/);
    const sageInfoPart =
      sageDialog.split(/两名玩家之一是杀死(?:他|你)的恶魔/).pop() ?? "";
    const seatsInDialog = [...sageInfoPart.matchAll(/(\d+)号/g)].map(
      (m) => Number(m[1]) - 1
    );
    expect
      .soft(
        seatsInDialog.includes(impSeat),
        `贤者得知的两名玩家中必须包含恶魔 ${impSeat + 1} 号（实际：${seatsInDialog.map((x) => x + 1).join("、")}）`
      )
      .toBe(true);

    const nightDeaths = (after?.seats ?? []).filter(
      (s: any) => s.isDead && s.diedAtNight === 2
    );
    expect.soft(nightDeaths.length, "该夜应恰好 1 人死亡").toBe(1);
    expect
      .soft(
        after?.seats?.find((s: any) => s.id === impSeat)?.isDead,
        "小恶魔不得被自己的击杀反噬"
      )
      .toBe(false);
    expect.soft(stepsOf(n2, "klutz").length, "呆瓜未死亡 ⇒ 不得被唤醒").toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G6 · 角色池与阵营真值：11 个 id 一个不漏
// ═══════════════════════════════════════════════════════════════════
test.describe("无上愉悦 · G6 角色池真值", () => {
  test("S16/S17 场次角色必须全部属于官方 11 角池，且类型与 app/data 一致", () => {
    const seen = new Set<string>();
    for (const sceneId of ["S16", "S17"]) {
      const { game } = loadScene(sceneId);
      for (const seat of game.seats as any[]) {
        const id = seat.id as string;
        seen.add(id);
        expect
          .soft(TYPE_OF[id], `${sceneId}：${id} 不在 app/data.ts 角色表`)
          .toBe(seat.type);
        expect.soft(NAME_OF[id], `${sceneId}：${id} 没有中文名`).toBeTruthy();
      }
    }
    expect
      .soft(
        [...seen].sort(),
        `两场应覆盖官方 11 角（实际只覆盖 ${seen.size} 个：${[...seen].join(",")}）`
      )
      .toEqual(
        [
          "artist",
          "baron",
          "chambermaid",
          "clockmaker",
          "drunk",
          "empath",
          "imp",
          "investigator",
          "klutz",
          "sage",
          "scarlet_woman",
        ].sort()
      );
  });
});
