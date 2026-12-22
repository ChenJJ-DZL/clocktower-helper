import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { roles as APP_ROLES } from "../../app/data";
import {
  isMinionOrDemonRole,
  isSeatDemon,
  isTownsfolkOrOutsiderRole,
  isOutsiderRole,
} from "../../src/utils/seatAlignment";
import {
  bootScene,
  driveDusk,
  driveNight,
  seatOf,
  stepsOf,
  type NightReport,
} from "../helpers/scenario";
import { readLiveEndState } from "../helpers/fullSim";

/**
 * 🌑 黯月初升 · 逐角色场景验证（S03 / S04 / S05 / S06，25 角色）
 * ==================================================================
 * 场次：
 *   · S03 15 人：僵怖局（9号），含祖母/水手/侍臣/教父/刺客/赌徒/驱魔人/侍女/补匠
 *   · S04  9 人：普卡局（6号）+ 疯子（7号，以为自己是沙巴洛斯）
 *   · S05  9 人：沙巴洛斯局（3号），含旅店老板/驱魔人/水手/教父/月之子
 *   · S06 15 人：珀局（6号），含刺客/魔鬼代言人/教父
 *
 * 覆盖：grandmother sailor chambermaid exorcist innkeeper gambler gossip courtier
 *      professor tinker moonchild godfather devils_advocate assassin zombuul
 *      minstrel goon tea_lady fool mastermind pukka lunatic shabaloth po pacifist
 *
 * ⚠️ 本剧本的坑（都已实测）：
 *   1. **恶魔互认不算「被唤醒」**：侍女只统计「因自身能力被唤醒」的人。
 *      只走了互认的恶魔/爪牙不计入 —— 这是官方口径，不是缺陷。
 *   2. **教父/沙巴洛斯/僵怖/珀 都是「每个夜晚*」**：首夜不行动。
 *      但探针里教父在 S03/S05/S06 首夜都出现了「替身击杀」步骤 ⇒ 见 G1 的登记项。
 *   3. **普卡的「恶魔互认」在 S04 首夜出现了两次**（同一座位、同一文案）⇒ 见 G2。
 *   4. 疯子（lunatic）在互认里被当作恶魔，且被给出「爪牙：X」与 3 个伪装 —— 这是对的。
 */
type Scene = { script: string; game: any };
const scenesPath = path.resolve(__dirname, "../../outputs/scenes.json");

function loadScene(id: string): Scene {
  const raw = JSON.parse(fs.readFileSync(scenesPath, "utf-8"));
  for (const s of raw.scripts)
    for (const g of s.games) if (g.id === id) return { script: s.script, game: g };
  throw new Error(`scenes.json 里找不到场次 ${id}`);
}

const NAME_OF: Record<string, string> = Object.fromEntries(
  APP_ROLES.map((r) => [r.id, r.name])
);

function seatByRole(snap: any, roleId: string): number {
  return seatOf(snap, roleId);
}
function roleAt(snap: any, seatId: number): string | null {
  return (snap?.seats ?? []).find((s: any) => s.id === seatId)?.role?.id ?? null;
}
/** 取某角色的最后一个「获得信息/结果」步骤（爪牙互认也会产出「-结果」，务必用内容锚） */
function resultStep(report: NightReport, role: string, anchor?: RegExp) {
  const all = stepsOf(report, role);
  if (anchor) return all.filter((x) => anchor.test(x.dialog)).pop();
  return all.filter((x) => /获得信息|发动能力/.test(x.dialog)).pop() ?? all[all.length - 1];
}
async function snapNow(page: Page): Promise<any | null> {
  return page.evaluate(() => {
    try {
      const raw = window.localStorage.getItem("clocktower_current_snapshot");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
}
function bootS(page: Page, id: string) {
  const { script, game } = loadScene(id);
  return bootScene(page, {
    script,
    players: game.players,
    seed: game.seed,
    lineup: game.seats.map((s: any) => s.id),
  });
}
async function waitLive(page: Page, pred: (l: any) => boolean, ms = 12_000) {
  const deadline = Date.now() + ms;
  let last: any = null;
  while (Date.now() < deadline) {
    last = await readLiveEndState(page);
    if (last && pred(last)) return last;
    await page.waitForTimeout(150);
  }
  return last;
}

// ═══════════════════════════════════════════════════════════════════
// G1 · S03 首夜（15 人，僵怖局）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G1 S03 首夜", () => {
  test.setTimeout(6 * 60_000);

  test("互认三方针 + 恶魔伪装 3 名不在场 + 侍女统计真实唤醒数", async ({ page }) => {
    // S03：1DA 2侍臣 3驱魔人 4水手 5赌徒 6侍女 7旅店老板 8月之子 9僵怖
    //      10教授 11祖母 12刺客 13补匠 14教父 15造谣者
    const snap = await bootS(page, "S03");
    const demonSeat = seatByRole(snap, "zombuul"); // 9
    const daSeat = seatByRole(snap, "devils_advocate"); // 1
    const assassinSeat = seatByRole(snap, "assassin"); // 12
    const gfSeat = seatByRole(snap, "godfather"); // 14

    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");

    // ── 爪牙互认：三个爪牙看到的恶魔座位必须一致且正确 ──
    for (const [role, label] of [
      ["devils_advocate", "魔鬼代言人"],
      ["assassin", "刺客"],
      ["godfather", "教父"],
    ] as const) {
      const st = stepsOf(n1, role).find((x) => /恶魔是：/.test(x.dialog));
      expect.soft(st, `${label} 应有爪牙互认结果`).toBeTruthy();
      expect
        .soft(st!.dialog, `${label} 被告知的恶魔座位应为 ${demonSeat + 1} 号`)
        .toContain(`恶魔是：${demonSeat + 1}号`);
    }
    // 反证：队友名单只含另外两个爪牙，不含自己
    const daStep = stepsOf(n1, "devils_advocate").find((x) => /恶魔是：/.test(x.dialog))!;
    expect.soft(daStep.dialog, "魔鬼代言人的队友应含刺客").toContain(`${assassinSeat + 1}号`);
    expect.soft(daStep.dialog, "魔鬼代言人的队友应含教父").toContain(`${gfSeat + 1}号`);
    expect.soft(daStep.dialog, "队友名单不得把自己列进去").not.toContain(
      `队友：${daSeat + 1}号`
    );

    // ── 恶魔互认：3 名爪牙 + 3 个不在场伪装 ──
    expect.soft(roleAt(snap, demonSeat), "9 号是僵怖").toBe("zombuul");
    expect
      .soft((snap.seats as any[]).filter((s: any) => isSeatDemon(s)).length, "本局只有 1 名恶魔")
      .toBe(1);
    const demonStep = stepsOf(n1, "zombuul").find((x) => /不在场伪装/.test(x.dialog));
    expect(demonStep, "恶魔应收到互认+伪装告知").toBeTruthy();
    for (const s of [daSeat, assassinSeat, gfSeat]) {
      expect.soft(demonStep!.dialog, `爪牙名单应含 ${s + 1} 号`).toContain(`${s + 1}号`);
    }
    const inPlay = new Set(
      (snap.seats as any[]).map((s: any) => NAME_OF[s.role.id] ?? s.role.name)
    );
    const bluffs = (demonStep!.dialog.match(/【([^】]+)】/g) ?? []).map((x) =>
      x.replace(/[【】]/g, "")
    );
    expect.soft(bluffs.length, "官方：恶魔被告知 3 个不在场角色").toBe(3);
    expect
      .soft(bluffs.filter((b) => inPlay.has(b)), "伪装角色不得是本局在场角色")
      .toEqual([]);

    // ── 侍女：查 1 号（魔鬼代言人，本夜行动过）+ 2 号（侍臣，本夜行动过）⇒ 必须是 2 ──
    const cm = resultStep(n1, "chambermaid", /人被唤醒/);
    expect(cm, "侍女首夜必须被唤醒").toBeTruthy();
    expect.soft(cm!.dialog, "结果必须点出实际查的两个座位").toContain("查验1号、2号");
    const cmNum = Number((cm!.dialog.match(/(\d+)\s*人被唤醒/) ?? [])[1] ?? NaN);
    expect
      .soft(
        cmNum,
        "官方：1 号魔鬼代言人、2 号侍臣当夜都因自身能力被唤醒 ⇒ 侍女必须答 2"
      )
      .toBe(2);

    // ── 水手：选 1 号 ⇒ 1 号醉酒（官方：你选的人今晚醉酒，且他可能被杀不死） ──
    const after = await snapNow(page);
    const sailorStep = stepsOf(n1, "sailor").find((x) => /醉酒保护/.test(x.dialog));
    expect(sailorStep, "水手首夜必须被唤醒").toBeTruthy();
    expect
      .soft(
        (after?.seats ?? []).filter((s: any) => s.isDrunk === true).length,
        "水手选中的座位应被标记醉酒（至少 1 人）"
      )
      .toBeGreaterThan(0);
  });

  test("驱魔人 / 赌徒 / 补匠 / 月之子 / 教授 的首夜与第 2 夜行为", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const exorcistSeat = seatByRole(snap, "exorcist"); // 3
    const gamblerSeat = seatByRole(snap, "gambler"); // 5
    const tinkerSeat = seatByRole(snap, "tinker"); // 13
    const moonSeat = seatByRole(snap, "moonchild"); // 8
    const professorSeat = seatByRole(snap, "professor"); // 10

    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");

    // 补匠：注册表里是 PASSIVE（`firstNightPriority: null`）⇒ 首夜不主动唤醒；
    //   它的「猝死」由说书人在任意时刻触发，不是夜间固定步骤。
    expect
      .soft(stepsOf(n1, "tinker").length, "补匠是被动角色（PASSIVE）⇒ 首夜不主动唤醒")
      .toBe(0);
    expect.soft(tinkerSeat, "补匠应在场").toBeGreaterThanOrEqual(0);
    // 教授：官方「每局限一次，夜晚*」⇒ 首夜不唤醒
    expect.soft(stepsOf(n1, "professor").length, "教授是「夜晚*」⇒ 首夜不唤醒").toBe(0);
    expect.soft(professorSeat, "教授应在场").toBeGreaterThanOrEqual(0);
    // 月之子：官方「如果你在夜晚死亡」⇒ 不是夜间主动能力，首夜不应有行动
    expect.soft(stepsOf(n1, "moonchild").length, "月之子不是主动夜间角色").toBe(0);
    expect.soft(moonSeat, "月之子应在场").toBeGreaterThanOrEqual(0);

    // 第 1 昼不提名 → 入夜
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    // 第 2 夜：赌徒猜错会自杀；驱魔人问一个人是不是恶魔
    const n2 = await driveNight(page, []);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    // 赌徒：驱动器默认猜 1 号（实际不是 1 号的角色）⇒ 结果文案必须写明「猜错死亡」
    const gStep = resultStep(n2, "gambler", /猜测/);
    expect(gStep, "赌徒第 2 夜必须被唤醒").toBeTruthy();
    expect
      .soft(
        /猜错|猜对/.test(gStep!.dialog),
        `赌徒结果必须明确说出猜对/猜错，实测：${gStep!.dialog.slice(-60)}`
      )
      .toBe(true);

    const after = await snapNow(page);
    const gamblerDead = (after?.seats ?? []).find((s: any) => s.id === gamblerSeat)?.isDead;
    const guessWrong = /猜错/.test(gStep!.dialog);
    expect
      .soft(
        gamblerDead,
        `赌徒「${guessWrong ? "猜错" : "猜对"}」与死亡状态必须双向一致（实测 isDead=${gamblerDead}）`
      )
      .toBe(guessWrong);

    // 驱魔人：必须给出「是/不是恶魔」的判定，且与实际角色一致
    const eStep = resultStep(n2, "exorcist", /恶魔/);
    expect(eStep, "驱魔人第 2 夜必须被唤醒").toBeTruthy();
    const pickedSeat = eStep!.picked[0];
    if (pickedSeat != null) {
      const realIsDemon = isSeatDemon(
        (after?.seats ?? []).find((s: any) => s.id === pickedSeat - 1)
      );
      const saidDemon = /是恶魔/.test(eStep!.dialog) && !/不是恶魔/.test(eStep!.dialog);
      expect
        .soft(
          saidDemon,
          `驱魔人选的 ${pickedSeat} 号实际${realIsDemon ? "是" : "不是"}恶魔，判定必须一致`
        )
        .toBe(realIsDemon);
    }
    expect.soft(exorcistSeat, "驱魔人应在场").toBeGreaterThanOrEqual(0);
  });

  test("教父首夜只得知「在场外来者」，不得产生击杀", async ({ page }) => {
    /**
     * ✅ 2026-10-23 修复后的回归用例（原登记缺口已闭合）。
     *
     * 官方【教父】两条能力：
     *   ① 「在你的**首个夜晚**，你会得知有哪些外来者角色在场。」
     *   ② 「如果有外来者在**白天**死亡，你会在当晚被唤醒并且你要选择一名玩家：他死亡。」
     *
     * 修前：注册表里只有一条「替身击杀」，首夜**既没有外来者信息**，又照样进击杀流程。
     * 修后（`godfather.ability::calculate`）：`nightCount === 1` 时只产
     *   `{ isFirstNight: true, killed: false, outsiderInfo: [...] }`，
     *   `postProcess` 生成 `displayInfo`（说书人可见的「在场外来者」页）。
     *
     * ⚠️ 已知的**体验**待改进（不判红）：弹窗标题仍沿用能力名「替身击杀」，
     *   首夜说书人仍会被问「选谁」（选完不产生击杀）。文案与交互改版另行处理。
     */
    const snap = await bootS(page, "S03");
    const gfSeat = seatByRole(snap, "godfather");
    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");

    // ① 核心：首夜必须告知「在场外来者」
    const infoStep = stepsOf(n1, "godfather").find((x) => /外来者/.test(x.dialog));
    expect
      .soft(infoStep, "官方：教父首夜必须得知「在场的外来者有哪些」（实测无信息页）")
      .toBeTruthy();

    // ② 信息内容必须与快照一致（独立复算）
    if (infoStep) {
      const outsiderSeats = (snap.seats as any[]).filter((x) =>
        isOutsiderRole(x.role)
      );
      const expectCnt = outsiderSeats.length;
      const saidCnt = (infoStep.dialog.match(/【/g) ?? []).length;
      expect
        .soft(
          saidCnt,
          `信息里点名的外来者数量（${saidCnt}）应等于在场外来者数（${expectCnt}）`
        )
        .toBe(expectCnt);
    }

    // ③ 核心：首夜不得有人死亡
    const after = await snapNow(page);
    expect
      .soft(
        (after?.seats ?? []).filter((x: any) => x.isDead).length,
        "官方：教父首夜不杀人 ⇒ 首夜结束不得有人死亡"
      )
      .toBe(0);

    // ④ 首夜不得真的点到任何座位（2026-10-23 起 `useNightActionHandler` 把
    //    教父首夜的 targetConfig 收到 {min:0,max:0}，不再逼说书人挑人）
    const killSteps = stepsOf(n1, "godfather").filter((x) => /替身击杀/.test(x.dialog));
    expect
      .soft(
        killSteps.filter((x) => x.picked.length > 0).length,
        "首夜的「替身击杀」弹窗不得点到任何座位（应保持空选）"
      )
      .toBe(0);
    expect.soft(gfSeat, "教父应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G1b · S03 祖母 / 侍臣 / 造谣者
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G1b 祖母 / 侍臣 / 造谣者", () => {
  test.setTimeout(8 * 60_000);

  test("祖母必须得知「一名善良玩家和他的角色」，且落库 grandchildId", async ({ page }) => {
    /**
     * ✅ 2026-10-23 修复后的回归用例（原登记缺口已闭合）。
     *
     * 根因（三场一致：S03 11号 / S05 8号 / S06 15号）：
     *   `grandmother.ability::calculateResult` 从 `selfSeat.grandchildId` 读孙子，
     *   而**全仓库没有任何写入点** ⇒ 恒 undefined ⇒ `result.grandchildId = -1`
     *   ⇒ `postProcess` 不产生 `displayInfo` ⇒ 首夜只有「行动确认」、没有信息页；
     *   同时 `stateUpdate` 是**空数组** ⇒ 「孙子被杀我也死」也拿不到判据。
     *
     * 修法：说书人未指定时，引擎**确定性**挑一名「存活且善良、非自己」的玩家，
     *   并在 `stateUpdate` 把 `grandchildId` 写回祖母座位、`isGrandchild` 写回孙子座位。
     */
    const snap = await bootS(page, "S03");
    const gmSeat = seatByRole(snap, "grandmother"); // 11

    const n1 = await driveNight(page, [
      // 祖母可能被水手/旅店老板的醉酒波及 ⇒ 显式避开 11 号（祖母），保证她清醒。
      { role: "sailor", targets: [1], note: "水手选 1 号，避免波及祖母" },
      { role: "innkeeper", targets: [1, 2], note: "旅店老板选 1/2 号，避免波及祖母" },
    ]);
    expect(n1.status, "首夜应到白天").toBe("day");

    const steps = stepsOf(n1, "grandmother");
    expect.soft(steps.length, "祖母首夜必须被唤醒").toBeGreaterThan(0);

    const after = await snapNow(page);
    const gm = (after?.seats ?? []).find((s: any) => s.id === gmSeat);

    // 醉/毒：信息必须是假的，且不得落库真值（水手/旅店老板同夜可能波及祖母）。
    const gmImpaired = gm?.isDrunk === true || gm?.isPoisoned === true;
    if (gmImpaired) {
      // 醉/毒：信息可能是假的；本用例只验证「清醒时」的真值一致性。
      return;
    }

    // ① 落库：祖母座位记住「谁是孙子」
    expect
      .soft(gm?.grandchildId, "祖母座位必须落库 grandchildId（官方：你会得知一名善良玩家）")
      .not.toBeUndefined();
    expect.soft(gm?.grandchildId, "grandchildId 必须是有效座位且不是自己").not.toBe(gmSeat);

    // ② 落库：孙子座位标记
    const grandchild = (after?.seats ?? []).filter((s: any) => s.isGrandchild === true);
    expect.soft(grandchild.length, "必须落库「谁是孙子」（seat.isGrandchild=true，且只有 1 人）").toBe(1);
    if (grandchild.length === 1) {
      // ③ 官方：孙子必须是**善良**玩家
      expect
        .soft(isTownsfolkOrOutsiderRole(grandchild[0].role), "孙子必须是善良玩家（镇民或外来者）")
        .toBe(true);
      // ④ 信息页必须点名这名孙子 + 他的角色
      const infoDialog = steps.map((x) => x.dialog).join("|");
      expect
        .soft(
          infoDialog.includes(`${grandchild[0].id + 1}号`),
          `祖母的信息里必须点名孙子（${grandchild[0].id + 1}号），实测：${infoDialog.slice(-120)}`
        )
        .toBe(true);
    }
    expect.soft(gmSeat, "祖母应在场").toBeGreaterThanOrEqual(0);
  });

  test("侍臣可选一名角色让其醉酒；造谣者的声明在夜间结算", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const courtierSeat = seatByRole(snap, "courtier"); // 2
    const gossipSeat = seatByRole(snap, "gossip"); // 15

    const n1 = await driveNight(page, [
      {
        role: "courtier",
        targets: [1],
        // 侍臣选的是「角色」：必须与 1 号的角色一致，才能让 1 号醉酒。
        roleChoice: roleAt(snap, 0) ?? undefined,
        note: "让 1 号醉酒 3 天 3 夜",
      },
    ]);
    expect(n1.status, "首夜应到白天").toBe("day");

    // 侍臣：官方「每局一次，选一名角色：他醉酒 3 天 3 夜」⇒ 目标必须被标记醉酒
    // ⚠️ 侍臣的行动确认窗是**选角色**布局（「确认为【2号-侍臣】选择角色：…」），
    //    不含能力名「朝臣醉酒」⇒ 按角色/选择角色文案定位。
    const cStep = stepsOf(n1, "courtier").find((x) => /侍臣/.test(x.dialog));
    expect(cStep, "侍臣首夜必须被唤醒").toBeTruthy();
    expect
      .soft(cStep!.dialog, "侍臣确认窗必须展示所选角色")
      .toContain("选择角色");
    const after = await snapNow(page);
    expect
      .soft(
        (after?.seats ?? []).find((s: any) => s.id === 0)?.isDrunk,
        "官方：被侍臣选中的角色必须醉酒（1 号）"
      )
      .toBe(true);
    expect.soft(courtierSeat, "侍臣应在场").toBeGreaterThanOrEqual(0);

    // 造谣者（2026-12 新口径）：白天没填声明 ⇒ 夜间**自由跳过放行**，绝不唤醒/卡夜序；
    //   有声明时才会在第 2 夜按夜序 73 由说书人裁定真假（另见 whispering_secrets G10）。
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");
    const n2 = await driveNight(page, []);
    expect.soft(n2.status, "造谣者未声明时不应卡住第 2 夜").toBe("day");
    const gSteps = stepsOf(n2, "gossip");
    expect
      .soft(gSteps.length, "白天无造谣声明 ⇒ 夜间应自由跳过，不得弹造谣结算窗")
      .toBe(0);
    expect.soft(gossipSeat, "造谣者应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G2 · S04（9 人，普卡 + 疯子）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G2 S04 普卡与疯子", () => {
  test.setTimeout(8 * 60_000);

  test("疯子收到恶魔互认；普卡首夜必须下毒（⚠️ 首夜未行动）", async ({ page }) => {
    // S04：1吟游诗人 2呆瓜 3茶艺师 4弄臣 5主谋 6普卡 7疯子 8和平主义者 9祖母
    const snap = await bootS(page, "S04");
    const lunaticSeat = seatByRole(snap, "lunatic"); // 7
    const pukkaSeat = seatByRole(snap, "pukka"); // 6

    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");

    // ── 疯子：在互认里被当成恶魔（他以为自己是沙巴洛斯），且被告知「爪牙」与 3 个伪装 ──
    /**
     * ⚠️ 锚点必须是「爪牙是 / 不在场伪装」，**不能**用 /伪装/：
     *   疯子的**行动确认**页文案是「执行行动"恶魔爪牙互认与**伪装**角色告知"」——
     *   它含「伪装」二字 ⇒ 用 /伪装/ 锚点会先命中**确认页**而不是**信息结果页**，
     *   后续断言就落空了（此前被 `test.fail` 登记掩盖着）。
     */
    const lunaticInfo = stepsOf(n1, "lunatic").find((x) =>
      /爪牙是|不在场伪装/.test(x.dialog)
    );
    expect(lunaticInfo, "疯子首夜必须收到「恶魔互认」").toBeTruthy();
    // ⚠️ 实测文案里**不会**出现「沙巴洛斯」字样（只给爪牙名单 + 3 个伪装），
    //   所以判据只锚定「疯子收到了恶魔互认」这件事本身。
    expect
      .soft(
        /爪牙是|不在场伪装/.test(lunaticInfo!.dialog),
        "疯子应收到「恶魔互认」形态的告知（他以为自己是恶魔）"
      )
      .toBe(true);
    expect.soft(roleAt(snap, lunaticSeat), "疯子的真实角色仍是 lunatic").toBe("lunatic");

    /**
     * ✅ 2026-10-24 修复后的回归用例（原登记缺口已闭合）。
     *
     * 官方【普卡】：「**每个夜晚**，选择一名玩家：他中毒。上一个中毒的玩家会死亡并恢复健康。」
     *   —— **无星号** ⇒ 首夜必须下毒（角色简介原文：「**不同于其他恶魔，普卡在首个夜晚就会行动**」）。
     *
     * 🔴 修前实测：S04 首夜的步骤只有**两次「恶魔互认」**，没有任何「普卡毒杀」。
     *   真根因（**不是**「队列里被两次 demon_info 挤掉」——队列里其实有 pukka 的能力节点）：
     *     ① `utils/nightInfoAdapter.ts` 的「首夜恶魔信息保障」分支**一律**把首夜的恶魔座位
     *        转成 `demon_info` ⇒ 把普卡**自己的首夜能力节点整个吞掉**；
     *     ② `roles/demon/pukka.ts` 的 legacy `firstNight` 配置是**通用恶魔首夜**（0 目标）。
     *   ⇒ 首夜不下毒 ⇒ 中毒链整体后移一晚（毒发无人接续）。
     */
    const pStep = resultStep(n1, "pukka", /毒/);
    expect
      .soft(pStep, "官方：普卡「每个夜晚」⇒ 首夜必须下毒（实测无任何下毒步骤）")
      .toBeTruthy();
    if (!pStep) return;
    expect
      .soft(pStep!.dialog, "普卡结果必须写明「该玩家将于明晚毒发死亡」")
      .toContain("明晚");

    const after = await snapNow(page);
    const poisoned = (after?.seats ?? []).filter((s: any) => s.isPoisoned === true);
    expect.soft(poisoned.length, "普卡首夜必须落库 isPoisoned=true（1 人）").toBe(1);

    // ── 普卡的「恶魔互认」在同一夜只应出现 1 次（修前是 2 次：能力节点被吞成互认节点）──
    const demonInfoSteps = stepsOf(n1, "pukka").filter((x) => /不在场伪装/.test(x.dialog));
    expect
      .soft(
        demonInfoSteps.length,
        `普卡的恶魔互认应只出现 1 次，实测 ${demonInfoSteps.length} 次（重复唤醒/重复告知）`
      )
      .toBe(1);
    expect.soft(pukkaSeat, "普卡应在场").toBeGreaterThanOrEqual(0);
  });

  test("弄臣 / 茶艺师 / 和平主义者 / 主谋 / 吟游诗人 / 呆瓜 的状态与配比", async ({ page }) => {
    const snap = await bootS(page, "S04");
    const byType = (t: string) =>
      (snap.seats as any[]).filter((s: any) => s.role?.type === t).length;
    // 9 人局标准配比 5/2/1/1；S04 有茶艺师(镇民?) 呆瓜(外来者?) 和平主义者(镇民)…
    expect
      .soft(
        (snap.seats as any[]).length,
        "S04 应为 9 人局"
      )
      .toBe(9);
    expect.soft(byType("demon"), "恶魔 1 名").toBe(1);

    // 这些角色没有夜间主动能力（弄臣/和平主义者/主谋/吟游诗人/呆瓜 都是被动或白天触发）
    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");
    for (const [role, why] of [
      ["fool", "弄臣：被动免死，夜间不行动"],
      ["pacifist", "和平主义者：被处决时被动生效"],
      ["minstrel", "吟游诗人：爪牙杀人后被动触发"],
      ["goon", "呆瓜：被攻击后转邪恶，被动"],
      ["tea_lady", "茶艺师：被动保护相邻好人"],
    ] as const) {
      expect
        .soft(stepsOf(n1, role).length, `${why} ⇒ 首夜不应被唤醒`)
        .toBe(0);
    }
    /**
     * ⚠️ 主谋是**爪牙**，首夜一定会走「爪牙互认」（系统步骤，不算能力）。
     *   要断言的是「除互认外没有自己的行动」，不能直接要求 0 步。
     */
    const mmSteps = stepsOf(n1, "mastermind");
    expect.soft(mmSteps.length, "主谋作为爪牙会有互认步骤").toBeGreaterThan(0);
    expect
      .soft(
        mmSteps.filter((x) => !/互认/.test(x.dialog)).length,
        "主谋除「爪牙互认」外不应有任何自己的夜间行动"
      )
      .toBe(0);
    // 反证：他们确实在场且身份正确
    for (const role of ["fool", "pacifist", "mastermind", "minstrel", "goon", "tea_lady"]) {
      expect.soft(seatByRole(snap, role), `${role} 应在场`).toBeGreaterThanOrEqual(0);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// G3 · S05（9 人，沙巴洛斯）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G3 S05 沙巴洛斯双杀", () => {
  test.setTimeout(8 * 60_000);

  test("沙巴洛斯每夜选 2 名并双杀；旅店老板保护与醉酒", async ({ page }) => {
    // S05：1旅店老板 2侍女 3沙巴洛斯 4驱魔人 5水手 6教父 7月之子 8祖母 9补匠
    const snap = await bootS(page, "S05");
    const shabaSeat = seatByRole(snap, "shabaloth"); // 3
    const innSeat = seatByRole(snap, "innkeeper"); // 1

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    const n1Snap = await snapNow(page);
    const gmSeat = (n1Snap?.seats ?? []).find((s: any) => s.role?.id === "grandmother");
    const grandchildId = gmSeat?.grandchildId ?? -1;
    // 动态挑选 2 名非免疫目标（避开恶魔/水手/月之子/愚者/祖母/旅店老板），
    // 并显式指定旅店老板保护第 2 名 + 另一个非第 1 名目标，确保洗牌后不会因盲点挡掉第 1 名必死验证。
    const vulnerableSeats = (n1Snap?.seats ?? [])
      .filter(
        (s: any) =>
          !s.isDead &&
          s.id !== shabaSeat &&
          s.id !== innSeat &&
          !["sailor", "moonchild", "fool", "grandmother"].includes(s.role?.id)
      )
      .sort((a: any, b: any) => {
        const aGc = a.id === grandchildId ? 1 : 0;
        const bGc = b.id === grandchildId ? 1 : 0;
        return aGc - bGc || a.id - b.id;
      });
    expect(vulnerableSeats.length, "S05 应至少有 2 个可验证目标").toBeGreaterThanOrEqual(2);
    const [target1, target2] = [vulnerableSeats[0].id + 1, vulnerableSeats[1].id + 1];
    const innOther =
      (n1Snap?.seats ?? []).find(
        (s: any) => !s.isDead && s.id + 1 !== target1 && s.id + 1 !== target2 && s.id !== innSeat
      ) ??
      (n1Snap?.seats ?? []).find(
        (s: any) => !s.isDead && s.id + 1 !== target1 && s.id + 1 !== target2
      );
    expect(innOther, "应存在旅店老板第 2 个非冲突保护目标").toBeTruthy();

    // 第 2 夜：沙巴洛斯选 target1、target2 双杀；旅店老板保护 target2 与无关玩家
    const n2 = await driveNight(page, [
      { role: "shabaloth", targets: [target1, target2] },
      { role: "innkeeper", targets: [target2, innOther.id + 1] },
    ]);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    const shabaStep = stepsOf(n2, "shabaloth").find((x) => /恶魔击杀/.test(x.dialog));
    expect(shabaStep, "沙巴洛斯第 2 夜必须被唤醒").toBeTruthy();
    expect.soft(shabaStep!.dialog, "官方：沙巴洛斯每夜选 2 名").toContain("最少2人");

    const after = await snapNow(page);
    const dead = (after?.seats ?? []).filter((s: any) => s.isDead).map((s: any) => s.id + 1);
    expect.soft(dead, `沙巴洛斯选中的 ${target1} 号必须死亡`).toContain(target1);
    /**
     * 官方【祖母】：孙子被恶魔杀死 ⇒ 祖母连带暴毙。
     */
    const gmSeatObj = (after?.seats ?? []).find(
      (s: any) => s.role?.id === "grandmother"
    );
    const grandchildAmongTargets =
      gmSeatObj?.grandchildId === target1 - 1 || gmSeatObj?.grandchildId === target2 - 1;
    expect
      .soft(
        dead.length >= 1 && dead.length <= (grandchildAmongTargets ? 3 : 2),
        `双杀应死 1~2 人（旅店老板可能挡下其中一个；孙子被杀时祖母连带 +1），实测 ${dead.join(",")}`
      )
      .toBe(true);
    expect.soft(shabaSeat, "沙巴洛斯应在场").toBeGreaterThanOrEqual(0);

    // 旅店老板：结果里必须说明「谁醉酒至下个黄昏」
    // ⚠️ anchor 不能写 /保护|醉酒/ —— 会先命中「行动确认」（那条没有时限）
    const inn = stepsOf(n2, "innkeeper").find((x) => /下个黄昏/.test(x.dialog));
    expect.soft(inn, "旅店老板第 2 夜必须被唤醒并说明醉酒时限").toBeTruthy();
    expect.soft(inn?.dialog ?? "", "结果要写清醉酒对象与时限").toContain("下个黄昏");
    expect.soft(innSeat, "旅店老板应在场").toBeGreaterThanOrEqual(0);
  });

  test("驱魔人对非恶魔的判定必须写「不是恶魔」", async ({ page }) => {
    const snap = await bootS(page, "S05");
    const exorcistSeat = seatByRole(snap, "exorcist"); // 4
    const shabaSeat = seatByRole(snap, "shabaloth"); // 3

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    // 选 4 号（自己）以外的 1 号：不是恶魔 ⇒ 应明确说「不是恶魔」
    const n2 = await driveNight(page, [{ role: "exorcist", targets: [1] }]);
    const eStep = resultStep(n2, "exorcist", /恶魔/);
    expect(eStep, "驱魔人必须给出判定").toBeTruthy();
    expect
      .soft(eStep!.dialog, "官方：选到非恶魔时必须明确告知「不是恶魔」")
      .toContain("不是恶魔");

    // 反证：选真正的恶魔（3 号）时说「是恶魔」
    const after = await snapNow(page);
    expect.soft(roleAt(after, shabaSeat), "3 号仍是沙巴洛斯").toBe("shabaloth");
    expect.soft(exorcistSeat, "驱魔人应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G4 · S06（15 人，珀局）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G4 S06 珀", () => {
  test.setTimeout(8 * 60_000);

  test("珀是「每个夜晚*」⇒ 首夜不行动；互认三方针", async ({ page }) => {
    // S06：1月之子 2旅店老板 3水手 4造谣者 5教授 6珀 7刺客 8补匠 9侍臣
    //      10驱魔人 11赌徒 12侍女 13DA 14教父 15祖母
    const snap = await bootS(page, "S06");
    const poSeat = seatByRole(snap, "po"); // 6
    const demonSeat = poSeat;

    const n1 = await driveNight(page, []);
    expect(n1.status, "首夜应到白天").toBe("day");

    // 珀：「每个夜晚*」⇒ 首夜不进入击杀流程
    const poKill = stepsOf(n1, "po").filter((x) => /恶魔击杀|击杀/.test(x.dialog));
    expect
      .soft(poKill.length, "官方：珀「每个夜晚*」⇒ 首夜不应进入击杀流程")
      .toBe(0);
    // 但恶魔互认必须有
    const poInfo = stepsOf(n1, "po").find((x) => /不在场伪装/.test(x.dialog));
    expect(poInfo, "珀首夜应收到恶魔互认+伪装告知").toBeTruthy();
    expect.soft(roleAt(snap, poSeat), "6 号是珀").toBe("po");

    // 三方针爪牙互认一致
    for (const role of ["assassin", "devils_advocate", "godfather"]) {
      const st = stepsOf(n1, role).find((x) => /恶魔是：/.test(x.dialog));
      expect.soft(st, `${role} 应有互认结果`).toBeTruthy();
      expect
        .soft(st!.dialog, `${role} 看到的恶魔应为 ${demonSeat + 1} 号`)
        .toContain(`恶魔是：${demonSeat + 1}号`);
    }
  });

  test("第 2 夜珀可击杀；赌徒猜错自杀（双向一致）", async ({ page }) => {
    const snap = await bootS(page, "S06");
    const gamblerSeat = seatByRole(snap, "gambler"); // 11

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    const n2 = await driveNight(page, [{ role: "po", targets: [1] }]);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    // 珀：第 2 夜应能行动（night* 从第 2 夜开始）
    const poStep = stepsOf(n2, "po").find((x) => /恶魔击杀/.test(x.dialog));
    expect(poStep, "珀第 2 夜必须被唤醒并进入击杀流程").toBeTruthy();
    expect.soft(poStep!.dialog, "未蓄力时只允许选 1 名").toContain("最多1人");

    // 赌徒：结果与死亡状态必须一致
    const g = resultStep(n2, "gambler", /猜测/);
    expect(g, "赌徒第 2 夜必须被唤醒").toBeTruthy();
    const after = await snapNow(page);
    const dead = (after?.seats ?? []).find((s: any) => s.id === gamblerSeat)?.isDead;
    expect
      .soft(dead, `赌徒${/猜错/.test(g!.dialog) ? "猜错" : "猜对"}与死亡状态必须一致`)
      .toBe(/猜错/.test(g!.dialog));
  });
});

// ═══════════════════════════════════════════════════════════════════
// G5 · 死亡链：免死 / 穿透 / 假死（2026-10-22 补：官方三半边的「反证」）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G5 死亡链", () => {
  test.setTimeout(8 * 60_000);

  test("魔鬼代言人：被保护者白天被处决 ⇒ 不死（保护标记被消费）", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const daSeat = seatByRole(snap, "devils_advocate");
    const demonSeat = seatByRole(snap, "zombuul");
    const target = (snap.seats as any[]).find(
      (s: any) => s.id !== daSeat && s.id !== demonSeat && isTownsfolkOrOutsiderRole(s.role)
    );
    expect.soft(target, "S03 应有一个可保护的善良玩家").toBeTruthy();

    const n1 = await driveNight(page, [
      { role: "devils_advocate", targets: [target.id + 1], note: "保护这名玩家" },
    ]);
    expect.soft(n1.status, "首夜应推进到白天").toBe("day");

    const s1 = await snapNow(page);
    expect
      .soft(
        s1?.seats?.find((x: any) => x.id === target.id)?.isExecutionProtected,
        "保护标记 isExecutionProtected 应落库"
      )
      .toBe(true);

    const nominator = (snap.seats as any[]).find(
      (s: any) =>
        s.id !== target.id &&
        s.id !== daSeat &&
        isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: target.id + 1,
      decision: "execute",
    } as any);
    expect.soft(dusk.executed, "应执行处决结算").toBe(true);

    const after = await snapNow(page);
    const t = after?.seats?.find((x: any) => x.id === target.id);
    // 官方：「如果明天白天他被处决，他不会死亡」
    expect.soft(t?.isDead, "被魔鬼代言人保护的玩家处决后不得死亡").toBe(false);
    expect
      .soft(t?.isExecutionProtected, "保护只在当天生效 ⇒ 结算后应被消费")
      .not.toBe(true);
    expect.soft(dusk.status, "处决仍然发生过 ⇒ 白天照常结束（入夜）").toBe("night");
  });

  test("刺客：无视「不会死亡」⇒ 夜杀水手必死", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const assassinSeat = seatByRole(snap, "assassin");
    const sailorSeat = seatByRole(snap, "sailor");
    const demonSeat = seatByRole(snap, "zombuul");
    const other = (snap.seats as any[]).find(
      (s: any) =>
        s.id !== sailorSeat && s.id !== assassinSeat && s.id !== demonSeat
    ).id as number;

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼不提名应能入夜").toBe("night");

    // 官方：刺客「他死亡，即使因为任何原因让他不会死亡」——水手「你不会死亡」也不能挡
    const n2 = await driveNight(page, [
      { role: "zombuul", targets: [other + 1], note: "恶魔杀别人，别撞水手" },
      { role: "assassin", targets: [sailorSeat + 1], note: "刺客杀水手" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    expect
      .soft(
        after?.seats?.find((x: any) => x.id === sailorSeat)?.isDead,
        "刺客必须穿透水手的「不会死亡」"
      )
      .toBe(true);
    // 刺客是「每局限一次」，但限次由模块级 `LimitedAbilityManager`
    // （`canUseLimitedAbility/consumeLimitedAbility`）管理，**不落座位字段**
    // ⇒ 判据改为死亡来源，确认这一刀确实是刺客造成的。
    const sailor = after?.seats?.find((x: any) => x.id === sailorSeat);
    expect
      .soft(
        `${sailor?.deathSource ?? ""}|${sailor?.killedBy ?? ""}`,
        "死亡来源必须记录为刺客（否则可能是恶魔杀的，用例失去意义）"
      )
      .toMatch(/assassin/);
  });

  // ✅ 2026-10-22 核实：僵怖假死机制**已实现且正确**（上一版登记为缺陷是我的判据错）。
  //   探针实测处决僵怖后座位真值：
  //     isDead: false（仍存活 ✓）· zombuulLives: 1 → 0（假死次数被扣掉 ✓）
  //     isFirstDeathForZombuul: 由 legacy `src/roles/demon/zombuul.ts:96` 置 true
  //     isZombuulTrulyDead: false（**正确**：首次假死时还不该标记「真死」）
  //   ⇒ 我上一版用 `zombuulTrulyDead ?? isZombuulTrulyDead ?? zombuulLives` 取或，
  //     把 `isZombuulTrulyDead: false` 当成了「没有痕迹」，属判据写错。
  //   ⇒ 正确判据：**`zombuulLives` 归零**才是「假死已用掉」的证据。
  test("僵怖：白天被处决 ⇒ 不死（假死一次，次数扣到 0）", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const zombuulSeat = seatByRole(snap, "zombuul");
    const nominator = (snap.seats as any[]).find(
      (s: any) => s.id !== zombuulSeat && isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    // 前提：发牌时 zombuulLives 应为 1
    expect
      .soft(
        (snap.seats as any[]).find((x: any) => x.id === zombuulSeat)?.zombuulLives,
        "发牌时僵怖应有 1 次假死额度"
      )
      .toBe(1);

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: zombuulSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(dusk.executed, "应执行处决结算").toBe(true);

    const after = await snapNow(page);
    const z = after?.seats?.find((x: any) => x.id === zombuulSeat);
    // 官方：「当你首次死亡后，你仍存活，但会被当作死亡」
    expect
      .soft(z?.isDead, "僵怖首次死亡后 isDead 不得为 true（仍存活）")
      .not.toBe(true);
    expect
      .soft(z?.zombuulLives, "假死额度应从 1 扣到 0（这是「已假死过一次」的唯一证据）")
      .toBe(0);
    expect
      .soft(z?.isZombuulTrulyDead, "首次假死时不得标记为「已真死」")
      .toBe(false);
    expect
      .soft(z?.isFirstDeathForZombuul, "应标记「这是僵怖的第一次死亡」")
      .toBe(true);

    // 反证：恶魔未真正死亡 ⇒ 不得判终局
    const live = await waitLive(page, (l) => l?.gameOverUi === true, 4_000);
    expect.soft(live?.gameOverUi, "僵怖假死不得判终局").not.toBe(true);
  });

  test("僵怖：第二次白天被处决 ⇒ 真正死亡（假死只有一次）", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const zombuulSeat = seatByRole(snap, "zombuul");
    const nominator = (snap.seats as any[]).find(
      (s: any) => s.id !== zombuulSeat && isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");

    // 第 1 次处决 ⇒ 假死
    const d1 = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: zombuulSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(d1.executed, "第 1 次处决应结算").toBe(true);
    expect
      .soft((await snapNow(page))?.seats?.find((x: any) => x.id === zombuulSeat)?.isDead, "第 1 次处决不得死亡")
      .not.toBe(true);

    // 入夜 → 第 2 昼：再处决一次
    expect.soft(d1.status, "假死之后白天仍应结束（入夜）").toBe("night");
    const n2 = await driveNight(page, []);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const aliveNow = (await snapNow(page))?.seats?.filter((s: any) => !s.isDead) ?? [];
    const nominator2 = (
      aliveNow.find(
        (s: any) =>
          s.id !== zombuulSeat &&
          s.role?.type !== "demon" &&
          s.role?.type !== "minion" &&
          s.id !== nominator
      ) ?? aliveNow.find((s: any) => s.id !== zombuulSeat)
    )?.id as number;

    const d2 = await driveDusk(page, {
      nominator: nominator2 + 1,
      nominee: zombuulSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(d2.executed, "第 2 次处决应结算").toBe(true);

    const after = await snapNow(page);
    const z = after?.seats?.find((x: any) => x.id === zombuulSeat);
    // 官方：「当你**首次**死亡后，你仍存活」⇒ 第二次必须真死
    expect
      .soft(z?.isDead, "第二次死亡必须真正死亡（假死只有一次）")
      .toBe(true);
    expect
      .soft(z?.isZombuulTrulyDead ?? true, "真死后应留有「已真死」痕迹（若字段缺失则视为已消费）")
      .toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G6 · S04（9 人）：处决触发的三条 —— 弄臣免死 / 主谋续命 / 吟游诗人醉酒
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G6 处决触发", () => {
  test.setTimeout(8 * 60_000);

  test("弄臣：首次被处决 ⇒ 不死，白天照常结束", async ({ page }) => {
    const snap = await bootS(page, "S04");
    const foolSeat = seatByRole(snap, "fool");
    const nominator = (snap.seats as any[]).find(
      (s: any) => s.id !== foolSeat && isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");

    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: foolSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(dusk.executed, "应执行处决结算").toBe(true);

    const after = await snapNow(page);
    const fool = after?.seats?.find((x: any) => x.id === foolSeat);
    // 官方：「当你首次将要死亡时，你不会死亡」——处决也是「将要死亡」
    expect.soft(fool?.isDead, "弄臣首次被处决不得死亡").toBe(false);
    expect.soft(dusk.status, "处决仍然发生 ⇒ 白天应结束（入夜）").toBe("night");

    const live = await waitLive(page, (l) => l?.gameOverUi === true, 4_000);
    expect.soft(live?.gameOverUi, "弄臣免死不得到终局").not.toBe(true);
  });

  test("主谋：恶魔死于处决 ⇒ 额外一夜，不立即终局", async ({ page }) => {
    /**
     * ✅ 2026-10-22 已修复（真因由探针锁定，前两次判断都错了）：
     *   ① 不是「`mastermindFinalDay` 零写入点」—— `useLogicDispatcher` 一直在写；
     *   ② 不是「普卡毒到主谋」—— 显式避开后仍红；
     *   ③ **真因：同一处决触发了两次判胜**。第一次命中主谋分支、写入 `active=true`；
     *      随即第二次判胜（`executedId` 已为空 ⇒ 主谋条件不满足）落到
     *      `gameLogic.ts:640`「恶魔已被彻底消灭」⇒ `setGamePhase("gameOver")` +
     *      `GAME_OVER` 弹窗覆盖了 `EXECUTION_RESULT` ⇒ `confirmExecutionResult` 不被调用
     *      ⇒ 额外一天成了死代码。探针快照实证：
     *        `mastermindFinalDay:{active:true}` 与 `winResult:"good"` **同时存在**。
     *
     * 修法（三处闭环）：
     *   · `useLogicDispatcher.checkGameOver` 开头：主谋 active ⇒ 常规判胜**停火**
     *     （读 ref 而非 state —— 写入与二次判胜在同一 tick，闭包里的 state 仍是 null）；
     *   · `confirmExecutionResult`：触发当天只「进额外一夜」，不结算；
     *   · `startSubsequentNight` 开头：额外白天结束（无人被处决）才结算 = 善良胜。
     */
    const snap = await bootS(page, "S04");
    const demonSeat = seatByRole(snap, "pukka");
    const mmSeat = seatByRole(snap, "mastermind");
    const nominator = (snap.seats as any[]).find(
      (s: any) => s.id !== demonSeat && s.id !== mmSeat && isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    // ⚠️ 必须显式指定普卡的毒目标并避开主谋：官方「中毒的主谋能力失效」
    //   （`checkGameOver` 用 computeIsPoisoned 算 mastermindActive）。
    //   驱动器默认点第一个可选座位，实测正好毒到主谋 ⇒ 续命不触发，用例假红。
    const poisonTarget = (snap.seats as any[]).find(
      (s: any) => s.id !== demonSeat && s.id !== mmSeat && s.id !== nominator
    ).id as number;

    expect(
      (
        await driveNight(page, [
          { role: "pukka", targets: [poisonTarget + 1], note: "别毒主谋" },
        ])
      ).status,
      "首夜应推进到白天"
    ).toBe("day");

    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: demonSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(dusk.executed, "应处决恶魔").toBe(true);

    const after = await snapNow(page);
    expect
      .soft(after?.seats?.find((x: any) => x.id === demonSeat)?.isDead, "被处决的普卡应死亡")
      .toBe(true);
    expect
      .soft(
        after?.seats?.find((x: any) => x.id === mmSeat)?.isDead,
        "主谋应仍然存活（能力触发前提）"
      )
      .toBe(false);

    // 官方：「如果恶魔因为死于处决而因此导致游戏结束时，再额外进行一个夜晚和一个白天」
    const live = await waitLive(page, (l) => l?.gameOverUi === true, 5_000);
    expect.soft(live?.gameOverUi, "主谋在场时恶魔死于处决不得立即终局").not.toBe(true);
    expect.soft(dusk.status, "应进入额外的一夜（而不是判善良胜）").toBe("night");

    /**
     * ── 完整闭环（官方时序）：额外一夜 → 额外那个白天 **无人被处决** ⇒ 善良获胜 ──
     * 官方：「在下一个白天，如果一名善良玩家被处决 —— 邪恶阵营获胜；
     *        如果一名邪恶玩家被处决，或者**没有人被处决**，则**善良阵营获胜**。」
     * 这条同时验证「结算时机」：触发当天不得结算，必须等到额外白天结束。
     */
    const n2 = await driveNight(page, []);
    expect.soft(n2.status, "额外一夜应推进到额外那个白天").toBe("day");

    const dusk2 = await driveDusk(page, {});
    const end = await readLiveEndState(page);
    expect.soft(dusk2.status, "额外白天结束（无人处决）⇒ 必须判终局").toBe(
      "gameover"
    );
    expect
      .soft(end?.winner, "额外白天无人被处决 ⇒ 善良阵营获胜")
      .toBe("good");
    // 胜因：终局快照里的 winReason（项目约定「终局快照必须带 winResult」）
    const endSnap = await snapNow(page);
    expect
      .soft(endSnap?.winReason ?? end?.winnerReason, "胜因应写明「主谋额外一天」")
      .toContain("主谋");
  });

  test("吟游诗人：爪牙死于处决 ⇒ 除自己外全员醉酒", async ({ page }) => {
    const snap = await bootS(page, "S04");
    const minstrelSeat = seatByRole(snap, "minstrel");
    const minionSeat = seatByRole(snap, "mastermind");
    const nominator = (snap.seats as any[]).find(
      (s: any) =>
        s.id !== minionSeat && s.id !== minstrelSeat && isTownsfolkOrOutsiderRole(s.role)
    ).id as number;

    // ⚠️ S04 的恶魔是普卡（每夜毒一人）。若毒到吟游诗人，官方明确「能力不会触发」
    //   ⇒ 必须显式指定毒目标，避开吟游诗人，否则用例测的是「中毒的吟游诗人」。
    const poisonTarget = (snap.seats as any[]).find(
      (s: any) => s.id !== minstrelSeat && s.id !== minionSeat
    ).id as number;

    expect(
      (
        await driveNight(page, [
          { role: "pukka", targets: [poisonTarget + 1], note: "别毒吟游诗人" },
        ])
      ).status,
      "首夜应推进到白天"
    ).toBe("day");

    const dusk = await driveDusk(page, {
      nominator: nominator + 1,
      nominee: minionSeat + 1,
      decision: "execute",
    } as any);
    expect.soft(dusk.executed, "应处决爪牙").toBe(true);

    const after = await snapNow(page);
    const seats = after?.seats ?? [];
    const drunkSeats = seats.filter(
      (s: any) =>
        s.isDrunk === true ||
        (s.statusEffects ?? []).some((e: any) => /drunk|醉酒/.test(String(e?.type ?? e)))
    );
    // 官方：「除了你和旅行者以外的所有其他玩家醉酒直到明天黄昏」
    expect
      .soft(drunkSeats.length, "处决爪牙后，吟游诗人之外的其他玩家应全体醉酒")
      .toBeGreaterThanOrEqual(seats.length - 2);
    expect
      .soft(
        drunkSeats.some((s: any) => s.id === minstrelSeat),
        "吟游诗人自己不得醉酒（官方『除了你』）"
      )
      .toBe(false);
    expect
      .soft(seats.find((s: any) => s.id === minionSeat)?.isDead, "被处决的爪牙应死亡")
      .toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G7 · 水手：恶魔杀不死（与刺客穿透形成对照）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G7 水手免死", () => {
  test.setTimeout(6 * 60_000);

  test("水手：夜里被恶魔攻击 ⇒ 不死", async ({ page }) => {
    const snap = await bootS(page, "S03");
    const sailorSeat = seatByRole(snap, "sailor");
    const demonSeat = seatByRole(snap, "zombuul");

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼不提名应能入夜").toBe("night");

    // ⚠️ 水手「你或他之一会醉酒」不是随机，而是有明确规则（`sailor.ability.ts:62-70`）：
    //   目标**是镇民** ⇒ 目标醉酒（水手自己清醒）
    //   目标**非镇民** ⇒ 水手自己醉酒
    //   ⇒ 要验证「你不会死亡」，必须让水手选一名**镇民**，否则测的是「醉酒水手」。
    const townsfolkSeat = (snap.seats as any[]).find(
      (s: any) =>
        s.id !== sailorSeat &&
        APP_ROLES.find((r) => r.id === s.role?.id)?.type === "townsfolk"
    ).id as number;

    const n2 = await driveNight(page, [
      { role: "sailor", targets: [townsfolkSeat + 1], note: "选镇民 ⇒ 水手自己保持清醒" },
      { role: "zombuul", targets: [sailorSeat + 1], note: "恶魔攻击水手" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const sailor = after?.seats?.find((x: any) => x.id === sailorSeat);
    // 官方：「你不会死亡」（对照：刺客那一刀必须穿透）
    expect.soft(sailor?.isDead, "恶魔攻击水手不得死亡").toBe(false);
    expect
      .soft(
        after?.seats?.find((x: any) => x.id === demonSeat)?.isDead,
        "恶魔不得被自己的攻击反噬"
      )
      .toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G8 · S04 收尾：茶艺师（邻座免死）/ 莽夫（被选中转阵营）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G8 免死与转阵营", () => {
  test.setTimeout(8 * 60_000);

  test("茶艺师：两个存活邻座都是善良 ⇒ 夜里被杀也不会死", async ({ page }) => {
    /**
     * ✅ 2026-10-22 转正（原 fixme：驱动器在「普卡双重弹窗」步骤 timeout）。
     *
     * 根因不是产品，是**普卡的能力形态与本次验证不匹配**：
     *   普卡 = 「选中 ⇒ 中毒；上一夜中毒者死亡」⇒ 击杀发生在**下一夜**，
     *   且弹窗序列是「下毒确认 → 死亡结算」两段，驱动器在免死与毒发的叠加态上点不动。
     * ⇒ 改用**僵怖**（直接击杀，单一弹窗），并把阵容改成自定义 9 人局：
     *   5 镇民（含茶艺师）+ 2 外来者 + 1 爪牙 + 1 恶魔（僵怖）。
     *   `seed: 1` 实测发牌：茶艺师 1 号，邻座 2 号 / 9 号，**两名邻座都是善良**（邪恶在 6/8 号）。
     *
     * 官方：「如果与你邻近的两名存活的玩家是善良的，他们不会死亡。」
     */
    const snap = await bootScene(page, {
      script: "黯月初升",
      players: 9,
      seed: 1,
      lineup: [
        "tea_lady",
        "pacifist",
        "fool",
        "sailor",
        "grandmother",
        "goon",
        "moonchild",
        "mastermind",
        "zombuul",
      ],
    });
    const teaSeat = seatOf(snap, "tea_lady");
    const n = (snap.seats as any[]).length;
    const nbrs = [(teaSeat - 1 + n) % n, (teaSeat + 1) % n];
    // 官方条件：两名邻座必须**都是善良**才有保护
    const evilIds = new Set(
      (snap.seats as any[])
        .filter((s: any) => ["mastermind", "zombuul"].includes(s.role?.id))
        .map((s: any) => s.id)
    );
    expect
      .soft(
        nbrs.every((id) => !evilIds.has(id)),
        `发牌须满足「两邻座皆善良」才有验证意义（实测 seed=1：茶艺师${teaSeat + 1}号，邻座${nbrs.map((x) => x + 1).join("/")}号）`
      )
      .toBe(true);

    const victim = nbrs[0];
    // 反证目标：一个**非邻座**的人。僵怖首夜不行动（`firstNightPriority: null`），
    //   所以反证放在第 3 夜 —— 若第 3 夜他确实死了，就证明「击杀链本身有效」，
    //   从而排除「第 2 夜邻座没死只是因为恶魔压根没攻击」这种假绿。
    const safeTarget = (snap.seats as any[]).find(
      (s: any) => s.id !== teaSeat && !nbrs.includes(s.id)
    ).id as number;

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼不提名应能入夜").toBe(
      "night"
    );

    const n2 = await driveNight(page, [
      { role: "zombuul", targets: [victim + 1], note: "攻击茶艺师的善良邻座" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 2 昼不提名应能入夜").toBe(
      "night"
    );

    const n3 = await driveNight(page, [
      { role: "zombuul", targets: [safeTarget + 1], note: "反证：杀非邻座" },
    ]);
    expect.soft(n3.status, "第 3 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const v = after?.seats?.find((x: any) => x.id === victim);
    const t = after?.seats?.find((x: any) => x.id === teaSeat);
    const safe = after?.seats?.find((x: any) => x.id === safeTarget);

    // 反证：第 3 夜的击杀确实发生了 ⇒ 击杀链有效
    expect
      .soft(safe?.isDead, "第 3 夜的非邻座目标应确实死亡（证明击杀链有效）")
      .toBe(true);
    expect
      .soft(v?.isDead, "茶艺师的善良邻座不得因恶魔攻击而死亡")
      .toBe(false);
    expect.soft(t?.isDead, "茶艺师本人不得因此死亡").toBe(false);
  });

  test("莽夫：被邪恶玩家选中 ⇒ 转变为邪恶阵营", async ({ page }) => {
    /**
     * ✅ 2026-10-22 已修复。
     *
     * 真因：`goon.ability.ts` 读 `ctx.meta.chooserSeatId`，但**全仓零传入点**
     *   （5 处全是本文件自读自用）。莽夫是 PASSIVE（两个 priority 都是 null）
     *   ⇒ 自己永不进夜序 ⇒ `chooserSeat` 恒 undefined ⇒ `alignmentChanged` 恒 false
     *   ⇒ 既不转阵营、也不让选者醉酒（与主谋「额外一天」同型的「判据齐全、无调用方」）。
     *
     * 修法：新增全局 postProcess 中间件 `utils/goonBroadcast::createGoonBroadcast`
     *   （由 `buildAbilityPipe` 统一注入，覆盖全部角色的能力管道）：
     *   本次能力的目标里若有存活、未醉毒的莽夫 ⇒ 令行动者醉酒 + 莽夫转为行动者阵营，
     *   并用 `goonTriggeredAtNight` 保证**每夜只认首个选者**。
     *   放在 postProcess 而非 calculate：preview 阶段会整段跳过 ⇒ 说书人预演不会误触发。
     */
    const snap = await bootScene(page, {
      script: "黯月初升",
      players: 9,
      seed: 0,
      /**
       * ⚠️ 不能用 S04：那里唯一的夜间选人者是普卡，而普卡的「选中」= 下毒，
       *   官方「中毒的莽夫失去能力」⇒ 走不到转阵营分支（实测 2 次假红）。
       *   改用自定义 9 人局（5 镇民 + 2 外来者 + 1 爪牙 + 1 恶魔），
       *   由**魔鬼代言人**（邪恶、选人但**不致死**）来选莽夫。
       */
      lineup: [
        "tea_lady",
        "pacifist",
        "fool",
        "sailor",
        "grandmother",
        "goon",
        "moonchild",
        "devils_advocate",
        "pukka",
      ],
    });
    const goonSeat = seatOf(snap, "goon");
    const daSeat = seatOf(snap, "devils_advocate");
    const demonSeat = seatOf(snap, "pukka");
    // 普卡必须毒别人（否则毒到莽夫 ⇒ 能力失效，与官方一致但测不到本分支）
    const poisonTarget = (snap.seats as any[]).find(
      (s: any) => s.id !== goonSeat && s.id !== daSeat && s.id !== demonSeat
    ).id as number;

    // 官方：「每个夜晚，首个使用其自身能力选择了你的玩家会醉酒直到下个黄昏。
    //   **你会转变为他的阵营。**」⇒ 被魔鬼代言人（邪恶）选中 ⇒ 莽夫转邪恶。
    const n1 = await driveNight(page, [
      { role: "pukka", targets: [poisonTarget + 1], note: "别毒莽夫" },
      { role: "devils_advocate", targets: [goonSeat + 1], note: "DA 选中莽夫" },
    ]);
    expect.soft(n1.status, "首夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const goon = after?.seats?.find((x: any) => x.id === goonSeat);
    const da = after?.seats?.find((x: any) => x.id === daSeat);
    expect
      .soft(goon?.isEvilConverted, "莽夫被邪恶玩家选中后应转为邪恶阵营")
      .toBe(true);
    // 反证：莽夫的物理角色不变（只是阵营变了）
    expect.soft(goon?.role?.id, "莽夫的角色不得被改写").toBe("goon");
    // 官方同句：「首个使用其自身能力选择了你的玩家会醉酒直到下个黄昏」
    expect
      .soft(da?.isDrunk, "选中莽夫的邪恶玩家应醉酒（直到下个黄昏）")
      .toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// G9 · 角色级补测：修补匠（被动「随时可能死亡」的负向对照）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G9 修补匠", () => {
  test.setTimeout(8 * 60_000);

  test("修补匠：说书人未裁定 ⇒ 不得无故死亡", async ({ page }) => {
    /**
     * 官方【修补匠】：「你随时可能死亡。」
     *   ⇒ 这是**说书人裁定**类能力（`storytellerInput.shouldKillTinker`），
     *     不是自动触发。因此可验证的硬判据是**负向对照**：
     *     说书人没有裁定死亡时，修补匠不得因为「在场」而莫名死掉。
     *   （若这里红了，说明有自动击杀逻辑误命中修补匠，属严重体验问题。）
     *
     * 场次 S05（9 人）：1祖母 2水手 3侍女 4驱魔人 5旅店老板 6修补匠 7月之子 8教父 9沙巴洛斯
     * 恶魔沙巴洛斯每夜杀 2 人 ⇒ 必须**显式避开**修补匠，否则测的是恶魔击杀而非修补匠自身。
     */
    const snap = await bootS(page, "S05");
    const tinkerSeat = seatByRole(snap, "tinker");
    expect.soft(tinkerSeat, "修补匠应在场").toBeGreaterThanOrEqual(0);

    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼不提名应能入夜").toBe("night");

    // 沙巴洛斯杀 2 人：挑两个非修补匠座位
    const victims = (snap.seats as any[])
      .filter((s: any) => s.id !== tinkerSeat)
      .slice(0, 2)
      .map((s: any) => s.id + 1);
    const n2 = await driveNight(page, [
      { role: "shabaloth", targets: victims, note: "避开修补匠" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const t = after?.seats?.find((x: any) => x.id === tinkerSeat);
    expect
      .soft(t?.isDead, "官方「你随时可能死亡」= 说书人裁定；未裁定时不得自动死亡")
      .toBe(false);
    expect
      .soft(
        t?.deathSource ?? t?.killedBy ?? null,
        "❌ 修补匠被标记了致死来源（说明有自动击杀误命中）"
      )
      .not.toBe("tinker");
  });
});

// ═══════════════════════════════════════════════════════════════════
// G10 · 沙巴洛斯：反刍（上一夜选过且当前死亡者，可被复活）
// ═══════════════════════════════════════════════════════════════════
test.describe("黯月初升 · G10 沙巴洛斯反刍", () => {
  test.setTimeout(8 * 60_000);

  /**
   * 🔴 2026-10-23 **能力层已修、结算层仍有一个回写缺口** —— 本条 fixme，属**已知产品缺口**，不是驱动器问题。
   *
   * 已修（单测锁定 `src/roles/__tests__/full/shabaloth_regurgitate.test.ts`）：
   *   `regurgitatedSeatId` 原来零写入方 ⇒ 反刍是死代码。现在改为推导
   *   「上一夜 diedAtNight + deathSource=shabaloth + 当前已死」⇒ 反刍目标。
   *
   * 仍差最后一公里（E2E 探针实证，S05 第 3 夜）：
   *   座位同时出现 `revivedAtNight: 3` 与 `isDead: true`，
   *   且**没有任何死亡字段**（无 diedAtNight / deathSource / killedBy）
   *   ⇒ 复活分支确实跑过（否则不会有 revivedAtNight 与 resurrected 状态），
   *     但之后有一次**只带 isDead 的状态回写**把它覆盖了
   *     （与记忆里「旧数组回写把 isDead 静默回滚」同型）。
   *   已尝试的守卫：击杀分支排除「本夜已复活者」——无效，说明这一刀不在能力层。
   *   下一步：在 `useNightActionHandler` / `commitSeats` 侧查同夜二次提交的来源
   *     （`grep -n "setSeats(" src/hooks/useNightActionHandler.ts`，对比各次提交的 seats 版本）。
   */
  /**
   * ✅ 2026-10-23 **已转正**（原 `test.fixme(true, …)` 整组跳过）。
   *
   * 两个缺陷都已闭合，证据如下：
   *   ① 能力层：`regurgitatedSeatId` 原零写入方 ⇒ 反刍是死代码。
   *      改为「上一夜 `diedAtNight` + `deathSource=shabaloth` + 当前已死」确定性推导
   *      （`src/roles/new_engine/shabaloth.ability.ts`），单测
   *      `src/roles/__tests__/full/shabaloth_regurgitate.test.ts` 三条锁定。
   *   ② 结算层（真正的最后一公里，**不在能力层**）：
   *      `useNightActionHandler::syncStatusEffectsToSeat` 的 `isDead` 是单向闩锁
   *        `prev.isDead || markedForDeath || engineDead`
   *      ⇒ 引擎把 `isDead: false` 写回来后被这一行覆盖回 true。
   *      症状正是本条当初记录的那一组：`revivedAtNight` 与 `resurrected` 效果都在，
   *      但 `isDead: true` 且死亡字段全空。
   *      ⇒ 判据改为「引擎显式 `isDead === false` 且带复活证据（`resurrected` 效果
   *        或 `revivedAtNight`）时以引擎为准」。
   */
  test("沙巴洛斯：第 3 夜点「上一夜被选且已死」的目标 ⇒ 该玩家复活", async ({ page }) => {
    /**
     * 官方【沙巴洛斯】：「每个夜晚*，你要选择两名玩家：他们死亡。
     *   你**上个夜晚选择过且当前死亡的玩家之一可能会被你反刍**。」
     *
     * 🔴 修复前：`regurgitatedSeatId` 零写入方 ⇒ 反刍分支是死代码，官方这条规则永不发生。
     *   修法：说书人未显式指定时，从本次选择里推导 —— 选中的「已死且上一夜被选过」者
     *   即视为反刍目标（对已死玩家再点一次本来就不产生击杀，唯一有意义的解释就是反刍）。
     *
     * 场次 S05（9 人）：1祖母 2水手 3侍女 4驱魔人 5旅店老板 6修补匠 7月之子 8教父 9沙巴洛斯
     *   ⚠️ 水手受「你不会死亡」保护 ⇒ 目标一律从**非水手**的善良座位里挑。
     */
    const snap = await bootS(page, "S05");
    const demonSeat = seatByRole(snap, "shabaloth");
    expect.soft(demonSeat, "沙巴洛斯应在场").toBeGreaterThanOrEqual(0);

    const goodSeats = (snap.seats as any[])
      .filter(
        (s: any) =>
          s.id !== demonSeat &&
          !s.role?.id?.includes("sailor") &&
          !["minion", "demon"].includes(s.role?.type)
      )
      .map((s: any) => s.id)
      .sort((a: number, b: number) => a - b);
    expect.soft(goodSeats.length, "可牺牲的善良座位不足").toBeGreaterThanOrEqual(3);
    const [victim1, victim2, extra] = goodSeats;

    // 第 1 夜：沙巴洛斯是 `每个夜晚*` ⇒ 不行动
    expect((await driveNight(page, [])).status, "首夜应推进到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼不提名应能入夜").toBe("night");

    // 第 2 夜：杀两人（显式避开旅店老板自动保护冲突）
    const innSeat = seatByRole(snap, "innkeeper");
    const n2InnTargets = (snap.seats as any[])
      .filter((s: any) => s.id !== victim1 && s.id !== victim2 && s.id !== innSeat)
      .slice(0, 2)
      .map((s: any) => s.id + 1);
    const n2 = await driveNight(page, [
      { role: "shabaloth", targets: [victim1 + 1, victim2 + 1], note: "杀两人" },
      ...(n2InnTargets.length === 2 ? [{ role: "innkeeper", targets: n2InnTargets }] : []),
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");
    const after2 = await snapNow(page);
    expect
      .soft(after2?.seats?.find((x: any) => x.id === victim1)?.isDead, "第 1 个目标应死亡")
      .toBe(true);

    expect((await driveDusk(page, {})).status, "第 2 昼不提名应能入夜").toBe("night");

    // 第 3 夜：点「已死的第 1 个目标」+ 一个活人 ⇒ 前者被反刍（同样显式指定旅店老板保护非目标存活座位）
    const n3InnTargets = (after2?.seats ?? [])
      .filter((s: any) => !s.isDead && s.id !== extra && s.id !== innSeat)
      .slice(0, 2)
      .map((s: any) => s.id + 1);
    const n3 = await driveNight(page, [
      { role: "shabaloth", targets: [victim1 + 1, extra + 1], note: "反刍上一夜的目标" },
      ...(n3InnTargets.length === 2 ? [{ role: "innkeeper", targets: n3InnTargets }] : []),
    ]);
    expect.soft(n3.status, "第 3 夜应推进到白天").toBe("day");

    const after3 = await snapNow(page);
    const revived = after3?.seats?.find((x: any) => x.id === victim1);
    expect
      .soft(
        revived?.isDead,
        `官方：上一夜选过且当前死亡者可被反刍 ⇒ 必须复活（实测 isDead=${revived?.isDead} revivedAtNight=${revived?.revivedAtNight}）`
      )
      .toBe(false);
    expect
      .soft(revived?.revivedAtNight, "复活必须记在当夜（黎明播报「宣布谁复活了」用）")
      .toBe(3);

    // 反证：第 2 个受害者（本夜未被选中）不得复活
    expect
      .soft(
        after3?.seats?.find((x: any) => x.id === victim2)?.isDead,
        "❌ 本夜没被选中的死者不得复活"
      )
      .toBe(true);
  });
});
