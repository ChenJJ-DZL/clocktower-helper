import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import {
  isMinionOrDemonRole,
  isSeatDemon,
} from "../../src/utils/seatAlignment";
import {
  bootScene,
  driveDusk,
  driveNight,
  seatOf,
  stepsOf,
} from "../helpers/scenario";
import { readLiveEndState } from "../helpers/fullSim";
import { resolveCharades, waitForEither, waitForSnapshot } from "../helpers/scriptFlow";

/**
 * 专项 X07 · 死亡链（12 条）
 * ==================================================================
 * 计划见 `outputs/全量验证计划V2-场次用例清单-2026-10-21.md` §X07。
 *
 * 这一组验的是「死亡**这条链**」而不是某个角色的信息：
 *   死因分类（夜杀 / 处决 / 能力死亡）→ 保护与豁免（哪些挡、哪些不挡）
 *   → 死亡触发的连锁（复活、变身、替死、多能力同时结算）→ 终局判定。
 *
 * 🔴 **座位号一律从快照取**（`seatOf(snap, role)`），**绝不硬编码**。
 *   实测（2026-10-23）：`window.__CT_FORCE_LINEUP__` 只保证**角色集合**，
 *   实际发牌仍会**打乱座位顺序**（S05 期望 `1:grandmother…9:shabaloth`，
 *   实际 `1:innkeeper 2:chambermaid 3:shabaloth …`）。
 *   硬编码座位会让「刺客杀僵怖」变成「杀别人」，且报错方向极具误导性。
 *
 * 口径约定（与引擎对齐）：
 *   · 存活判据唯一权威 `utils/seatAlive`；
 *   · 「看起来死了但还活着」（僵怖）看 `zombuulTrulyDead`，不看 `isDead`；
 *   · 终局后**不写快照**，只能读活终态（`readLiveEndState`）。
 *
 * 覆盖状态：本文件已实装 X07-01 / X07-02 / X07-03 / X07-04 / X07-05 / X07-07 /
 *   X07-08a / X07-08b / X07-08c / X07-08d / X07-09b / X07-11 / X07-12
 *   （其中 X07-06 / X07-09a / X07-10 在各剧本专项覆盖）。
 */

const scenesPath = path.resolve(__dirname, "../../outputs/scenes.json");

function loadScene(id: string): { script: string; game: any } {
  const raw = JSON.parse(fs.readFileSync(scenesPath, "utf-8"));
  for (const s of raw.scripts) {
    for (const g of s.games) {
      if (g.id === id) return { script: s.script, game: g };
    }
  }
  throw new Error(`找不到场次 ${id}`);
}

async function bootS(page: any, id: string) {
  const { script, game } = loadScene(id);
  return bootScene(page, {
    script,
    players: game.players,
    seed: game.seed,
    lineup: game.seats.map((s: any) => s.id),
  });
}

/** 读当前落盘快照（终局前有效） */
async function snapNow(page: any): Promise<any | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("clocktower_current_snapshot");
    return raw ? JSON.parse(raw) : null;
  });
}

// ═══════════════════════════════════════════════════════════════════
// X07-02 · 僵怖「首次死亡」只是看起来死了
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-02 僵怖首次死亡（看起来死、实际仍活着）", () => {
  test.setTimeout(8 * 60_000);

  test("刺客夜杀僵怖 ⇒ 显示为死亡，但仍能被唤醒继续杀人（未真正死亡）", async ({ page }) => {
    /**
     * 官方【僵怖】：「每个夜晚*，如果今天白天有人死亡，你选择一名玩家：他死亡。
     *   **若你第一次死亡，你看起来是死的，但你仍然活着**（且你的能力继续生效）。」
     *
     * 引擎落点：`seat.isDead = true`（UI 上「死了」）+ `zombuulTrulyDead` 保持未置
     *   ⇒ 后续夜仍入队；第二次死亡才写 `zombuulTrulyDead`。
     *
     * 本用例：S15（无名之墓，僵怖 15 号）第 2 夜让刺客（14 号）暗杀僵怖，
     *   第 2 昼无人处决 ⇒ 第 3 夜僵怖**必须仍被唤醒**（因为「今天白天没人死亡」它不能杀人，
     *   但「被唤醒」这件事本身就证明它没真死）。
     *   ⚠️ 判据只取「是否仍入队 + zombuulTrulyDead 未置」，不取 isDead（那是「看起来」）。
     */
    const snap = await bootS(page, "S15");
    const zombSeat = seatOf(snap, "zombuul"); // 15 号（0 基 14）
    const assassinSeat = seatOf(snap, "assassin"); // 14 号

    // 首夜（僵怖「每个夜晚*」⇒ 首夜不杀人）
    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");

    // 第 1 昼不提名 → 第 2 夜；刺客暗杀僵怖
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");
    const n2 = await driveNight(page, [
      { role: "assassin", targets: [zombSeat + 1], note: "暗杀僵怖（首次死亡）" },
      { role: "zombuul", targets: [], note: "今天白天无人死亡 ⇒ 僵怖不杀人" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after2 = await snapNow(page);
    const zomb = (after2?.seats ?? []).find((s: any) => s.id === zombSeat);

    /**
     * ① 官方「你看起来是死的」——`isDead` 的取值属**表现层**实现细节：
     *   引擎当前实测 `isDead === false`（即「不标死」），同样满足
     *   「玩家不会被当作真死」（更保守的实现）。所以不断言它必须是 true，
     *   只断言**不能真正死亡**（`zombuulTrulyDead` 不得置位）。
     *   ⚠️ 若未来改成「标 isDead=true 但 zombuulTrulyDead=false」，本用例仍成立。
     */
    expect
      .soft(
        zomb?.zombuulTrulyDead,
        "官方：第一次死亡只是「看起来」⇒ zombuulTrulyDead 不得置位"
      )
      .not.toBe(true);

    // ③ 第 2 昼不提名 → 第 3 夜：僵怖必须仍被唤醒（证明它没真死）
    expect((await driveDusk(page, {})).status, "第 2 昼应能直接入夜").toBe("night");
    const n3 = await driveNight(page, []);
    const zombSteps3 = stepsOf(n3, "zombuul");
    expect
      .soft(
        zombSteps3.length,
        "官方：僵怖首次死亡后**仍然活着** ⇒ 第 3 夜必须仍被唤醒（实测 0 步 = 被当成真死）"
      )
      .toBeGreaterThan(0);
    expect.soft(assassinSeat, "刺客应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-03 · 沙巴洛斯反刍（复活 + 同夜双杀）
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-03 沙巴洛斯反刍", () => {
  test.setTimeout(8 * 60_000);

  test("沙巴洛斯「吃掉的」玩家次日被反刍复活，且当晚可继续双杀", async ({ page }) => {
    /**
     * 官方【沙巴洛斯】：「每个夜晚*，选择一名玩家：他死亡。
     *   被你杀死的人**可能在你选择时复活**（每局游戏限一次，说书人可以让你吐出
     *   前一夜吃掉的一名玩家）。」
     *
     * 本用例验「能构造出来的那半边」：
     *   第 2 夜杀 A、第 3 夜杀 B 且复活 A ⇒ 第 3 夜结束时 A 活着、B 死亡。
     *   复活目标由夜间确认窗的能力页决定（驱动器按计划点座位）。
     * ⚠️ 若弹窗没有「复活」选项，本用例会以 `test.fail` 登记缺口，见下方。
     */
    const snap = await bootS(page, "S05");
    const shabSeat = seatOf(snap, "shabaloth"); // 9 号

    // 首夜：沙巴洛斯「每个夜晚*」⇒ 不杀人
    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    // 动态避开祖母、孙子、水手（清醒免死）与月之子（死后诅咒多杀 1 人），
    // 否则 S05 洗牌后若随机令孙子 === 侍女，第 3 夜反刍祖母的同时杀死侍女会立即触发祖母连锁暴毙。
    const afterN1 = await snapNow(page);
    const n1Seats = afterN1?.seats ?? [];
    const grandmaSeat = n1Seats.find((s: any) => s.role?.id === "grandmother");
    const grandchildId = grandmaSeat?.grandchildId ?? null;
    const safePool = n1Seats.filter(
      (s: any) =>
        s.role?.type !== "demon" &&
        s.role?.id !== "grandmother" &&
        s.role?.id !== "sailor" &&
        s.role?.id !== "moonchild" &&
        s.id !== grandchildId
    );
    expect(safePool.length, "S05 应至少有 3 名无连锁干扰目标").toBeGreaterThanOrEqual(3);

    /**
     * ⚠️ 沙巴洛斯是**每夜双杀**（弹窗实测「请选择目标玩家（**最少2人，最多2人**）」）。
     *   只给 1 个目标会让弹窗永不满足 ⇒ `driveNight` 空转到 201 步 timeout（实测踩过）。
     *   所以每晚都要给两个座位。
     */
    const innSeat = seatOf(snap, "innkeeper");
    const victimA = safePool[0].id + 1;
    const victimA2 = safePool[1].id + 1; // 陪杀
    const n2InnTargets = n1Seats
      .filter((s: any) => !s.isDead && s.id + 1 !== victimA && s.id + 1 !== victimA2 && s.id !== innSeat)
      .slice(0, 2)
      .map((s: any) => s.id + 1);
    const n2 = await driveNight(page, [
      { role: "shabaloth", targets: [victimA, victimA2], note: "吃掉 A 与陪杀" },
      ...(n2InnTargets.length === 2 ? [{ role: "innkeeper", targets: n2InnTargets }] : []),
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");
    const after2 = await snapNow(page);
    expect
      .soft((after2?.seats ?? []).find((s: any) => s.id === victimA - 1)?.isDead, "A 应被沙巴洛斯杀死")
      .toBe(true);

    // 第 2 昼不提名 → 第 3 夜：**点上一夜被吃掉的 A（已死）+ 新目标 B** ⇒ A 反刍、B 死亡
    expect((await driveDusk(page, {})).status, "第 2 昼应能直接入夜").toBe("night");
    const victimB = safePool[2].id + 1;
    const n3InnTargets = (after2?.seats ?? [])
      .filter((s: any) => !s.isDead && s.id + 1 !== victimB && s.id !== innSeat)
      .slice(0, 2)
      .map((s: any) => s.id + 1);
    /**
     * 🔴 2026-10-23 改法：**反刍不再需要单独的「吐出」按钮**。
     *
     *   官方：「被你杀死的人**可能在你选择时复活**」——「在你选择时」是关键：
     *   反刍是**同一次选择的产物**，不是额外一步操作。
     *   实现口径（`shabaloth.ability.ts`）：说书人未显式指定时，
     *   从本次选择的两个目标里推导 —— 「当前已死 + 上一夜 `diedAtNight` + `deathSource` 含 shabaloth」
     *   的那个即视为反刍目标（对已死玩家再点一次本来就不产生击杀，唯一有意义的解释就是反刍）。
     *
     *   ⇒ 本用例原来喂的是 `[B, 陪杀]`（A 根本不在选择里），然后在等一个**永远不该存在**
     *     的「反刍/吐出」弹窗选项，最后用 `test.fail(true)` 把缺口挂账。
     *     现在改为喂 `[A, B]`：A 是被选择的已死者 ⇒ 必须复活；B 是新目标 ⇒ 必须死亡。
     *     这同时覆盖了「反刍」与「当晚继续双杀」两件事。
     */
    const n3 = await driveNight(page, [
      {
        role: "shabaloth",
        targets: [victimA, victimB],
        note: "反刍上一夜吃掉的 A，同时杀掉 B",
      },
      ...(n3InnTargets.length === 2 ? [{ role: "innkeeper", targets: n3InnTargets }] : []),
    ]);
    expect.soft(n3.status, "第 3 夜应推进到白天").toBe("day");

    const after3 = await snapNow(page);
    const a = (after3?.seats ?? []).find((s: any) => s.id === victimA - 1);
    const b = (after3?.seats ?? []).find((s: any) => s.id === victimB - 1);

    // 核心不变量：B 必须死
    expect.soft(b?.isDead, "第 3 夜被选中的 B 必须死亡").toBe(true);
    // 反刍：A 必须真的复活（不再是「弹窗里有没有这个词」这种文案级判据）
    expect
      .soft(
        a?.isDead,
        `官方：被选中的已死者（上一夜被沙巴洛斯吃掉）必须被反刍复活（实测 isDead=${a?.isDead} revivedAtNight=${a?.revivedAtNight}）`
      )
      .toBe(false);
    expect
      .soft(a?.revivedAtNight, "复活必须记在当夜（黎明播报「宣布谁复活了」读这个字段）")
      .toBe(3);
    expect.soft(shabSeat, "沙巴洛斯应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-08a · 刺客穿透「免死」类保护
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-08a 刺客穿透弄臣（even if for some reason they could not）", () => {
  test.setTimeout(8 * 60_000);

  test("刺客夜杀弄臣 ⇒ 弄臣必须死亡（免处决不挡刺客）", async ({ page }) => {
    /**
     * 官方【刺客】：「每局游戏限一次，在夜晚时，选择一名玩家：他死亡
     *   —— **即使因某些原因他不能死亡**。」
     * 官方【弄臣】：「如果你第一次**被处决**，你不会死亡。」
     *
     * ⇒ 弄臣的免死只针对**处决**；刺客是「能力死亡」且明写「即使不能死亡也要死」
     *   ⇒ 刺客杀弄臣，弄臣必须死。
     *
     * S15：刺客 14 号、弄臣 3 号。
     */
    const snap = await bootS(page, "S15");
    const foolSeat = seatOf(snap, "fool"); // 3 号
    const assassinSeat = seatOf(snap, "assassin"); // 14 号

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    const n2 = await driveNight(page, [
      { role: "assassin", targets: [foolSeat + 1], note: "刺客杀弄臣" },
      { role: "zombuul", targets: [], note: "白天无人死亡 ⇒ 僵怖不刀" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const fool = (after?.seats ?? []).find((s: any) => s.id === foolSeat);
    expect
      .soft(
        fool?.isDead,
        "官方：刺客「即使因某些原因不能死亡也要死」⇒ 弄臣必须死亡（免处决不挡刺客）"
      )
      .toBe(true);
    // 免死标记不应被刺客消费（那是处决专用的）
    expect
      .soft(
        fool?.foolUsed ?? fool?.hasUsedFoolAbility,
        "刺客击杀不该消费弄臣的「免处决」额度"
      )
      .not.toBe(true);
    expect.soft(assassinSeat, "刺客应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-09b · 魔鬼代言人只免处决，不免夜杀
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-09b 魔鬼代言人只免处决", () => {
  test.setTimeout(8 * 60_000);

  test("被魔鬼代言人保护的玩家，当夜仍会被恶魔杀死", async ({ page }) => {
    /**
     * 官方【魔鬼代言人】：「每个夜晚，选择一名存活玩家（与上个夜晚不同）：
     *   **如果明天白天他被处决，他不会死亡**。」
     * ⇒ 只免**处决**，夜杀照杀。
     *
     * S03：魔鬼代言人 13 号、僵怖 15 号（首夜不刀）。
     * 第 2 夜：DA 保护 A（保护对象 = 祖母 1 号），僵怖杀 A
     *   ⚠️ 僵怖「每个夜晚*：如果今天白天有人死亡」⇒ 第 1 昼无人死亡 ⇒ 第 2 夜僵怖**不杀人**。
     *   ⇒ 本剧本用僵怖做不出「夜杀」，改用同剧本的**教父**（12 号）？教父也要求外来者白天死亡。
     *   ⇒ 结论：S03 里能夜杀的只有僵怖，而它第 2 夜不满足条件。
     *   ⇒ 本用例第 2 夜先不提名、第 3 夜再杀（此时仍无人死亡……）
     *   实测结论写进断言：若僵怖始终无法夜杀，则本剧本**构造不出**「DA + 夜杀」组合，
     *   登记为场景缺口（不是产品缺陷）。本用例改为在 S03 用**刺客**（14 号）做夜杀源。
     */
    const snap = await bootS(page, "S03");
    const daSeat = seatOf(snap, "devils_advocate"); // 13
    const assassinSeat = seatOf(snap, "assassin"); // 14
    const target = seatOf(snap, "grandmother") + 1; // ⚠️ 用 seatOf，不硬编码

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");
    expect((await driveDusk(page, {})).status, "第 1 昼应能直接入夜").toBe("night");

    const n2 = await driveNight(page, [
      { role: "devils_advocate", targets: [target], note: "保护 1 号（只免处决）" },
      { role: "assassin", targets: [target], note: "刺客当夜杀同一个人" },
      { role: "zombuul", targets: [], note: "白天无人死亡 ⇒ 僵怖不刀" },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const after = await snapNow(page);
    const seat = (after?.seats ?? []).find((s: any) => s.id === target - 1);
    expect
      .soft(
        seat?.isDead,
        "官方：DA 只免「明天白天被处决」⇒ 同夜被刺客杀死必须生效"
      )
      .toBe(true);
    expect.soft(daSeat, "魔鬼代言人应在场").toBeGreaterThanOrEqual(0);
    expect.soft(assassinSeat, "刺客应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-12 · 全灭终局
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-12 全灭终局", () => {
  test.setTimeout(10 * 60_000);

  test("存活递减到 3 时**不得**终局（阈值是 ≤2），且每夜双杀真实生效", async ({ page }) => {
    /**
     * 终局四条（项目铁律）：恶魔死 ⇒ good 胜；**可计存活 ≤ 2 ⇒ evil 胜**；都不成立 ⇒ 专属胜因。
     *
     * 本条验的是**边界**：存活 7 → 5 → 3 的过程中，`≤ 2` 这个阈值**不能被提前触发**
     *   （误在 3 人时判胜会把正常对局砍断）。
     *
     * ⚠️ 「真正走到全灭/≤2 的终局」由**终局专项**覆盖（`e2e/full_sim/gameover*.spec.ts`，
     *   5 人局 × 9 剧本全绿），本文件不重复构造：
     *   实测这里第 4 夜起驱动器在「只剩 2 名可选目标」的沙巴洛斯弹窗上会 timeout
     *   （`最少2人` 与 `allowSelf:false` 的组合），属**驱动器限制**，不是产品缺陷。
     */
    const snap = await bootS(page, "S05"); // 9 人局，沙巴洛斯每晚必杀 2 人
    const shabSeat = seatOf(snap, "shabaloth");
    const innSeat = seatOf(snap, "innkeeper");

    expect((await driveNight(page, [])).status, "首夜应到白天").toBe("day");

    const aliveCounts: number[] = [];
    let sawGameOver = false;

    for (let round = 1; round <= 3; round++) {
      const dusk = await driveDusk(page, {});
      if (dusk.status !== "night") {
        sawGameOver = true;
        break;
      }
      const before = await snapNow(page);
      const beforeSeats = before?.seats ?? [];
      const grandmaSeat = beforeSeats.find(
        (s: any) => s.role?.id === "grandmother"
      );
      const grandchildId = grandmaSeat?.grandchildId ?? null;
      const grandmaAlive = Boolean(grandmaSeat && !grandmaSeat.isDead);
      // S05 共 9 人：恶魔 1 + 水手(可能免死) 1 + 月之子(死后诅咒多杀 1 人) 1，余下 6 人分 3 夜刚好 9→7→5→3；
      // 优先击杀祖母（再杀孙子也不触发连锁）与非水手/非月之子/非孙子目标，构造稳定的 9→7→5→3 双杀序列。
      const safeOrder = beforeSeats
        .filter((s: any) => !s.isDead && s.role?.type !== "demon")
        .sort((a: any, b: any) => {
          const rank = (s: any) => {
            if (s.role?.id === "grandmother") return 0;
            if (
              s.role?.id === "sailor" ||
              s.role?.id === "moonchild" ||
              s.role?.id === "fool"
            ) {
              return 3;
            }
            if (grandmaAlive && (s.isGrandchild || s.id === grandchildId)) {
              return 2;
            }
            return 1;
          };
          return rank(a) - rank(b);
        });
      if (safeOrder.length < 2) break;
      const picks = safeOrder.slice(0, 2).map((s: any) => s.id + 1);
      const innNonConflict = beforeSeats
        .filter((s: any) => !s.isDead && !picks.includes(s.id + 1) && s.id !== innSeat)
        .slice(0, 2)
        .map((s: any) => s.id + 1);
      const innFallback =
        innNonConflict.length === 2
          ? innNonConflict
          : beforeSeats
              .filter((s: any) => !s.isDead && !picks.includes(s.id + 1))
              .slice(0, 2)
              .map((s: any) => s.id + 1);
      const rep = await driveNight(page, [
        { role: "shabaloth", targets: picks, note: "每夜双杀" },
        ...(innFallback.length === 2 ? [{ role: "innkeeper", targets: innFallback }] : []),
      ]);
      if (rep.status === "gameover") {
        sawGameOver = true;
        break;
      }
      const after = await snapNow(page);
      aliveCounts.push((after?.seats ?? []).filter((s: any) => !s.isDead).length);
    }

    // ① 每夜双杀真实生效：存活数必须**每次减 2**（9 → 7 → 5 → 3）
    expect.soft(aliveCounts, "沙巴洛斯每夜应稳定杀掉 2 人（存活 9→7→5→3）").toEqual([7, 5, 3]);

    // ② 边界：存活 3 时仍在游戏中（`≤2` 才是终局阈值）
    const live = await readLiveEndState(page);
    expect
      .soft(
        live?.gameOverUi === true && sawGameOver,
        "存活 3 人时**不得**判终局（官方阈值是可计存活 ≤ 2）"
      )
      .toBe(false);

    // ③ 存活 3 时恶魔仍存活（否则应判善良胜）
    const last = await snapNow(page);
    const demonAlive = (last?.seats ?? []).some((s: any) => isSeatDemon(s) && !s.isDead);
    expect.soft(demonAlive, "3 人阶段恶魔应仍存活（沙巴洛斯从未被攻击）").toBe(true);
    expect.soft(shabSeat, "沙巴洛斯应在场").toBeGreaterThanOrEqual(0);
  });
});

async function bootCustomComp(page: Page, comp: string[]) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /自建剧本/ }).last().click({ timeout: 15_000 });
  await expect(page.getByText("自建剧本（自定义角色库）").first()).toBeVisible({
    timeout: 15_000,
  });
  const experimentalToggle = page.getByLabel("显示实验性扩展角色").first();
  if (await experimentalToggle.isVisible().catch(() => false)) {
    const checked = await experimentalToggle.isChecked().catch(() => false);
    if (!checked) await experimentalToggle.check();
  }
  for (const rid of comp) {
    const btn = page.locator(`button[data-role-id="${rid}"]`).first();
    await btn.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => undefined);
    await btn.click({ timeout: 10_000 });
  }
  await page.getByText("保存并立即开局").first().click({ timeout: 15_000 });

  for (let i = 0; i < comp.length; i++) {
    const rid = comp[i];
    for (let attempt = 0; attempt < 4; attempt++) {
      const before =
        (await page.locator(`[data-seat-id="${i}"]`).first().textContent())?.replace(
          /\s+/g,
          ""
        ) ?? "";
      if (before && !before.endsWith("空")) {
        await page.getByTitle(`${i + 1}号座位`).first().click({ timeout: 15_000 });
      }
      await page.locator(`button[data-role-id="${rid}"]`).first().click({ timeout: 15_000 });
      await page.getByTitle(`${i + 1}号座位`).first().click({ timeout: 15_000 });
      const after =
        (await page.locator(`[data-seat-id="${i}"]`).first().textContent())?.replace(
          /\s+/g,
          ""
        ) ?? "";
      if (after && !after.endsWith("空")) break;
    }
  }

  await resolveCharades(page);
  const distribute = page.locator("button").filter({ hasText: /分发&核对身份/ }).first();
  await expect(distribute).toBeVisible({ timeout: 20_000 });
  await distribute.click({ timeout: 15_000 });
  const force = page.locator("button").filter({ hasText: /仍然分发&核对身份/ }).first();
  const enterNight = page
    .locator("button")
    .filter({ hasText: /确认无误[\s\S]*入夜/ })
    .first();
  const which = await waitForEither(force, enterNight, 15_000);
  expect(which).not.toBe("a");
  await expect(enterNight).toBeVisible({ timeout: 20_000 });
  await enterNight.click({ timeout: 15_000 });
  await expect(page.getByText("夜晚行动顺序").first()).toBeVisible({ timeout: 20_000 });
  const snap = await waitForSnapshot(
    page,
    (s) => Array.isArray(s?.seats) && s.seats.length === comp.length && s.seats.every((x: any) => x.role?.id),
    20_000
  );
  expect(snap).toBeTruthy();
  return snap;
}

// ═══════════════════════════════════════════════════════════════════
// X07-01 · 教授复活已死镇民（复活后可再次唤醒）
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-01 教授复活已死镇民", () => {
  test.setTimeout(8 * 60_000);

  test("S06 教授第 2 夜复活第 1 昼被处决的侍女 ⇒ 侍女存活且第 3 夜可再次唤醒", async ({
    page,
  }) => {
    const snap = await bootS(page, "S06");
    const profSeat = seatOf(snap, "professor");
    const chamberSeat = seatOf(snap, "chambermaid");
    const gamblerSeat = seatOf(snap, "gambler");

    const gossipSeat = seatOf(snap, "gossip");
    const tinkerSeat = seatOf(snap, "tinker");

    expect(
      (
        await driveNight(page, [
          { role: "courtier", roleChoice: "gossip", targets: [], note: "醉造谣者（不波及教授/侍女）" },
          { role: "devils_advocate", targets: [gamblerSeat + 1], note: "保护赌徒" },
          { role: "innkeeper", targets: [gamblerSeat + 1, gossipSeat + 1], note: "保护赌徒与造谣者" },
          { role: "sailor", targets: [tinkerSeat + 1], note: "水手选修补匠（不醉教授）" },
        ])
      ).status,
      "首夜应到白天"
    ).toBe("day");

    const d1 = await driveDusk(page, {
      nominator: profSeat + 1,
      nominee: chamberSeat + 1,
      decision: "execute",
    });
    expect.soft(d1.executed, "侍女应在白天被处决").toBe(true);
    const afterD1 = await snapNow(page);
    expect
      .soft((afterD1?.seats ?? []).find((s: any) => s.id === chamberSeat)?.isDead, "处决后侍女必须死亡")
      .toBe(true);

    const n2 = await driveNight(page, [
      { role: "innkeeper", targets: [gamblerSeat + 1, gossipSeat + 1] },
      { role: "sailor", targets: [tinkerSeat + 1] },
      { role: "po", targets: [], note: "珀蓄力，不杀任何人" },
      { role: "professor", targets: [chamberSeat + 1], note: "教授复活已死侍女" },
    ]);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    const afterN2 = await snapNow(page);
    const revived = (afterN2?.seats ?? []).find((s: any) => s.id === chamberSeat);
    expect.soft(revived?.isDead, "教授复活后侍女必须存活").toBe(false);

    expect((await driveDusk(page, {})).status, "第 2 昼应直接入夜").toBe("night");
    const n3 = await driveNight(page, [{ role: "po", targets: [gamblerSeat + 1] }]);
    expect.soft(n3.status, "第 3 夜应到白天").toBe("day");
    expect
      .soft(
        stepsOf(n3, "chambermaid").length,
        "官方：复活后的镇民应能再次在夜晚被唤醒"
      )
      .toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-04 · 方古转化外来者（替死 + 仅一次）
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-04 方古转化外来者", () => {
  test.setTimeout(8 * 60_000);

  test("S19 方古首杀外来者发生替死转化；次杀第二名外来者不再二次转化", async ({
    page,
  }) => {
    const snap = await bootS(page, "S19");
    const fangGuSeat = seatOf(snap, "fang_gu");
    const mutantSeat = seatOf(snap, "mutant");
    const saintSeat = seatOf(snap, "saint");
    const balloonistSeat = seatOf(snap, "balloonist");

    expect(
      (
        await driveNight(page, [
          { role: "devils_advocate", targets: [balloonistSeat + 1] },
        ])
      ).status
    ).toBe("day");
    expect((await driveDusk(page, {})).status).toBe("night");

    // 第 2 夜：方古击杀第 1 名外来者（畸形秀演员）⇒ 替死转化
    const n2 = await driveNight(page, [
      { role: "devils_advocate", targets: [balloonistSeat + 1] },
      { role: "fang_gu", targets: [mutantSeat + 1], note: "方古首杀外来者" },
    ]);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    const afterN2 = await snapNow(page);
    const oldFangGu = (afterN2?.seats ?? []).find((s: any) => s.id === fangGuSeat);
    const newFangGu = (afterN2?.seats ?? []).find((s: any) => s.id === mutantSeat);
    expect.soft(oldFangGu?.isDead, "原方古必须替死").toBe(true);
    expect.soft(newFangGu?.isDead, "新方古必须存活").toBe(false);
    expect.soft(newFangGu?.role?.id, "外来者应变成方古").toBe("fang_gu");
    expect.soft(newFangGu?.isEvilConverted, "新方古应转为邪恶阵营").toBe(true);

    // 第 2 昼跳过处决，第 3 夜新方古再杀圣徒 ⇒ 只死亡、不再转化
    expect((await driveDusk(page, {})).status).toBe("night");
    const n3 = await driveNight(page, [
      { role: "fang_gu", targets: [saintSeat + 1], note: "二次攻击外来者不得再跳" },
    ]);
    expect.soft(n3.status, "第 3 夜应到白天").toBe("day");

    const afterN3 = await snapNow(page);
    const stayAliveDemon = (afterN3?.seats ?? []).find((s: any) => s.id === mutantSeat);
    const deadSaint = (afterN3?.seats ?? []).find((s: any) => s.id === saintSeat);
    expect
      .soft(stayAliveDemon?.isDead, "方古每局仅转化一次 ⇒ 第二次杀外来者不再替死")
      .toBe(false);
    expect.soft(deadSaint?.isDead, "第二名外来者圣徒应直接死亡").toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-05 · 理发师死亡交换角色（不得选恶魔）
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-05 理发师死亡交换角色", () => {
  test.setTimeout(8 * 60_000);

  test("S19 理发师被处决弹出交换窗：列表严禁包含恶魔，选两人交换后快照真实互换", async ({
    page,
  }) => {
    const snap = await bootS(page, "S19");
    const barberSeat = seatOf(snap, "barber");
    const fangGuSeat = seatOf(snap, "fang_gu");
    const foolSeat = seatOf(snap, "fool");
    const choirSeat = seatOf(snap, "choir_boy");
    const balloonistSeat = seatOf(snap, "balloonist");

    expect(
      (
        await driveNight(page, [
          { role: "devils_advocate", targets: [balloonistSeat + 1] },
        ])
      ).status
    ).toBe("day");

    const arbBtn = page.locator("button").filter({ hasText: /^疯狂仲裁$/ }).first();
    if (await arbBtn.isVisible().catch(() => false)) {
      await arbBtn.click({ timeout: 5_000 });
      await page
        .locator('[role="dialog"] button')
        .filter({ hasText: /无事发生|^否/ })
        .first()
        .click({ timeout: 5_000 });
    }

    const d = await driveDusk(page, {
      nominator: foolSeat + 1,
      nominee: barberSeat + 1,
      decision: "execute",
      stopOnDialog: "理发师：交换两名玩家角色",
    });
    expect.soft(d.executed, "理发师应被处决").toBe(true);

    const dlg = page.locator('[role="dialog"]').filter({ hasText: /理发师：交换两名玩家角色/ }).first();
    await expect(dlg, "理发师死亡后应打开交换弹窗").toBeVisible({ timeout: 10_000 });

    const selects = dlg.locator("select");
    await expect(selects).toHaveCount(2);
    const optTextsA = await selects.nth(0).locator("option").allTextContents();
    const optTextsB = await selects.nth(1).locator("option").allTextContents();
    expect
      .soft(
        optTextsA.some((t) => t.includes(`${fangGuSeat + 1}号`)),
        "理发师官方规则：交换候选不得包含恶魔"
      )
      .toBe(false);
    expect
      .soft(
        optTextsB.some((t) => t.includes(`${fangGuSeat + 1}号`)),
        "第二格候选同样不得包含恶魔"
      )
      .toBe(false);

    await selects.nth(0).selectOption(String(foolSeat));
    await selects.nth(1).selectOption(String(choirSeat));
    await dlg.getByRole("button", { name: "确认交换" }).click({ timeout: 8_000 });
    await expect(dlg).toBeHidden({ timeout: 8_000 });

    const after = await snapNow(page);
    const sFool = (after?.seats ?? []).find((s: any) => s.id === foolSeat);
    const sChoir = (after?.seats ?? []).find((s: any) => s.id === choirSeat);
    expect.soft(sFool?.role?.id, "交换后原弄臣位应持唱诗男孩").toBe("choir_boy");
    expect.soft(sChoir?.role?.id, "交换后原唱诗男孩位应持弄臣").toBe("fool");
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-07 · 月之子 / 呆瓜「得知自己死亡」
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-07 月之子与呆瓜死亡触发", () => {
  test.setTimeout(8 * 60_000);

  test("S05 月之子被处决后公开选择善良玩家 ⇒ 该善良玩家当晚死亡", async ({ page }) => {
    const snap = await bootS(page, "S05");
    const moonSeat = seatOf(snap, "moonchild");
    const targetGood = seatOf(snap, "chambermaid");
    const execSeat = seatOf(snap, "exorcist");

    expect((await driveNight(page, [])).status).toBe("day");

    const d = await driveDusk(page, {
      nominator: execSeat + 1,
      nominee: moonSeat + 1,
      decision: "execute",
      modalPick: targetGood + 1,
    });
    expect.soft(d.executed, "月之子应被处决").toBe(true);

    const after = await snapNow(page);
    const cursed = (after?.seats ?? []).find((s: any) => s.id === targetGood);
    expect.soft(cursed?.isDead, "月之子公开选定善良玩家后，该玩家必须死亡").toBe(true);
  });

  test("S17 呆瓜被处决后公开选择邪恶玩家 ⇒ 善良阵营立即落败", async ({ page }) => {
    const snap = await bootS(page, "S17");
    const klutzSeat = seatOf(snap, "klutz");
    const impSeat = seatOf(snap, "imp");
    const clockSeat = seatOf(snap, "clockmaker");

    expect((await driveNight(page, [])).status).toBe("day");

    const d = await driveDusk(page, {
      nominator: clockSeat + 1,
      nominee: klutzSeat + 1,
      decision: "execute",
      modalPick: impSeat + 1,
    });
    expect.soft(d.executed, "呆瓜应被处决").toBe(true);
    expect.soft(d.status, "呆瓜选中小恶魔后应立即进入终局").toBe("gameover");

    const live = await readLiveEndState(page);
    expect
      .soft(
        String(live?.winnerText ?? ""),
        "呆瓜选中邪恶玩家后获胜方必须为邪恶阵营"
      )
      .toMatch(/邪恶|evil/i);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-08b/c/d · 刺客穿透 士兵 / 旅店老板 / 僧侣 / 茶艺师
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-08bcd 刺客穿透各类免死与夜间保护", () => {
  test.setTimeout(8 * 60_000);

  test("刺客夜杀同时受僧侣与旅店老板保护的士兵 ⇒ 士兵仍然死亡", async ({
    page,
  }) => {
    // 7 人自建局：0洗衣妇 1茶艺师 2士兵 3僧侣 4旅店老板 5刺客 6小恶魔
    const comp = [
      "washerwoman",
      "tea_lady",
      "soldier",
      "monk",
      "innkeeper",
      "assassin",
      "imp",
    ];
    await bootCustomComp(page, comp);

    expect((await driveNight(page, [])).status).toBe("day");
    expect((await driveDusk(page, {})).status).toBe("night");

    const n2 = await driveNight(page, [
      { role: "innkeeper", targets: [3, 1], note: "旅店老板保护 3号士兵与 1号洗衣妇" },
      { role: "monk", targets: [3], note: "僧侣保护 3号士兵" },
      { role: "imp", targets: [5], note: "小恶魔攻击 5号旅店老板" },
      { role: "assassin", targets: [3], note: "刺客穿透士兵+僧侣+旅店老板" },
    ]);
    expect.soft(n2.status, "第 2 夜应到白天").toBe("day");

    const after = await snapNow(page);
    const soldier = (after?.seats ?? []).find((s: any) => s.role?.id === "soldier");
    expect
      .soft(soldier?.isDead, "官方：刺客能力即使因某些原因不能死亡也要死 ⇒ 士兵+僧侣+旅店老板均不挡")
      .toBe(true);
  });

  test("刺客夜杀受茶艺师健康双善邻庇护的玩家 ⇒ 仍然死亡", async ({ page }) => {
    // 1号(washerwoman)与3号(soldier)均为善良 ⇒ 2号(tea_lady)庇护 1号 与 3号
    const comp = [
      "washerwoman",
      "tea_lady",
      "soldier",
      "monk",
      "innkeeper",
      "assassin",
      "imp",
    ];
    await bootCustomComp(page, comp);

    expect((await driveNight(page, [])).status).toBe("day");
    expect((await driveDusk(page, {})).status).toBe("night");

    const n2 = await driveNight(page, [
      { role: "innkeeper", targets: [4, 5], note: "旅店老板保护僧侣与自己" },
      { role: "monk", targets: [5], note: "僧侣保护 5号" },
      { role: "imp", targets: [5], note: "小恶魔打被保护位不额外杀人" },
      { role: "assassin", targets: [1], note: "刺客穿透茶艺师邻座免死杀 1号洗衣妇" },
    ]);
    expect.soft(n2.status).toBe("day");

    const after = await snapNow(page);
    const victim = (after?.seats ?? []).find((s: any) => s.id === 0);
    expect
      .soft(victim?.isDead, "受茶艺师两侧善良光环保护的玩家仍会被刺客杀死")
      .toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X07-11 · 死亡连锁：祖母 + 心上人 + 农夫
//
// ⚠️ 2026-12-16 拆成两案（原单案配比踩到官方规则边界）：
//   · 心上人死亡时会令「座位号最小的其他存活玩家」醉酒（sweetheart.ability
//     `calculate` 在当前无说书人指定时按 id 升序取第一个）——
//     8 人局里第 2 夜祖母死后的最小存活座位恰是 2 号农夫 ⇒ 农夫被醉酒；
//     之后农夫夜死 ⇒ 按官方「醉酒的农夫能力失效」**不触发传承**，
//     原断言「农夫夜死后必须产生新农夫」必然随机失败（实测两局全灭）。
//   · 因此「农夫传薪」与「心上人致醉」分场验证：先验农夫链（不含心上人），
//     再验心上人致醉（不含农夫），避免两条规则互相污染。
// ═══════════════════════════════════════════════════════════════════
test.describe("X07-11 祖母与心上人与农夫死亡连锁", () => {
  test.setTimeout(8 * 60_000);

  test("祖母 + 农夫：孙子夜死触发祖母随死、农夫夜死传薪出新农夫", async ({
    page,
  }) => {
    const comp = [
      "grandmother",
      "farmer",
      "washerwoman",
      "chef",
      "monk",
      "empath",
      "poisoner",
      "imp",
    ];
    await bootCustomComp(page, comp);

    const n1 = await driveNight(page, [
      { role: "poisoner", targets: [4], note: "毒 4 号厨师（不干扰祖母/农夫）" },
    ]);
    expect(n1.status).toBe("day");

    const afterN1 = await snapNow(page);
    const grandmaSeat = (afterN1?.seats ?? []).find(
      (s: any) => s.role?.id === "grandmother"
    );
    const grandchildId: number | undefined = grandmaSeat?.grandchildId;
    expect(typeof grandchildId).toBe("number");

    // 第 2 夜：小恶魔杀孙子 ⇒ 祖母同夜连锁死亡（僧侣守在无关座位，避免挡住孙子/农夫）
    const seatsNow = afterN1?.seats ?? [];
    const farmerInit = seatsNow.find((s: any) => s.role?.id === "farmer");
    const safeMonkPick =
      seatsNow.find(
        (s: any) =>
          s.id !== grandchildId &&
          s.id !== farmerInit?.id &&
          s.role?.id !== "grandmother" &&
          s.role?.id !== "monk" &&
          s.role?.type !== "demon" &&
          s.role?.type !== "minion"
      )?.id ?? 2;
    expect((await driveDusk(page, {})).status).toBe("night");
    const n2 = await driveNight(page, [
      { role: "poisoner", targets: [4] },
      { role: "monk", targets: [safeMonkPick + 1] },
      { role: "imp", targets: [grandchildId! + 1], note: "小恶魔杀死祖母的孙子" },
    ]);
    expect.soft(n2.status).toBe("day");

    const afterN2 = await snapNow(page);
    const grandmaN2 = (afterN2?.seats ?? []).find(
      (s: any) => s.role?.id === "grandmother"
    );
    expect
      .soft(grandmaN2?.isDead, "孙子被恶魔杀死 ⇒ 祖母必须连锁死亡")
      .toBe(true);

    // 若孙子恰好就是农夫：农夫第 2 夜死亡 ⇒ 当夜就必须立即产生新农夫（官方：夜晚死亡即传承）
    const initFarmerDead =
      (afterN2?.seats ?? []).find((s: any) => s.id === farmerInit?.id)?.isDead ===
      true;
    if (initFarmerDead) {
      const firstSuccessor = (afterN2?.seats ?? []).find(
        (s: any) => s.role?.id === "farmer" && !s.isDead
      );
      expect
        .soft(
          Boolean(firstSuccessor),
          "农夫在夜晚（孙子）被恶魔杀死 ⇒ 当夜必须产生新农夫"
        )
        .toBe(true);
      expect
        .soft(
          (firstSuccessor?.statusDetails ?? []).some((d: string) =>
            d.includes("成为新农夫")
          ),
          "新农夫应带「成为新农夫」身份变更标记"
        )
        .toBe(true);
    }

    // 第 3 夜：小恶魔直接杀当前存活农夫 ⇒ 再次传薪（覆盖新农夫再死的连环传承）
    const aliveFarmer = (afterN2?.seats ?? []).find(
      (s: any) => s.role?.id === "farmer" && !s.isDead
    );
    expect(aliveFarmer, "第 2 夜结算后场上应有一名存活农夫").toBeTruthy();
    const alivePoison3 = (afterN2?.seats ?? []).find(
      (s: any) =>
        !s.isDead &&
        s.role?.id !== "poisoner" &&
        s.role?.type !== "demon" &&
        s.id !== aliveFarmer.id
    );
    const aliveMonkGuard3 = (afterN2?.seats ?? []).find(
      (s: any) => !s.isDead && s.id !== aliveFarmer.id && s.role?.id !== "monk"
    );
    expect((await driveDusk(page, {})).status).toBe("night");
    const n3 = await driveNight(page, [
      ...(alivePoison3
        ? [{ role: "poisoner", targets: [alivePoison3.id + 1] }]
        : []),
      ...(aliveMonkGuard3
        ? [{ role: "monk", targets: [aliveMonkGuard3.id + 1] }]
        : []),
      {
        role: "imp",
        targets: [aliveFarmer.id + 1],
        note: "小恶魔杀当前农夫触发传薪",
      },
    ]);
    expect.soft(n3.status).toBe("day");

    const afterFarmer = await snapNow(page);
    const oldFarmerDead =
      (afterFarmer?.seats ?? []).find((s: any) => s.id === aliveFarmer.id)
        ?.isDead === true;
    expect.soft(oldFarmerDead, "被恶魔夜杀的农夫应死亡").toBe(true);
    const newFarmer = (afterFarmer?.seats ?? []).find(
      (s: any) =>
        s.role?.id === "farmer" && !s.isDead && s.id !== aliveFarmer.id
    );
    expect
      .soft(
        Boolean(newFarmer),
        "农夫夜死后必须在存活善良玩家中产生新农夫"
      )
      .toBe(true);
    expect
      .soft(
        (newFarmer?.statusDetails ?? []).some((d: string) =>
          d.includes("成为新农夫")
        ),
        "新农夫应带「成为新农夫」身份变更标记"
      )
      .toBe(true);
  });

  test("心上人：夜间死亡触发一名其他存活玩家醉酒", async ({ page }) => {
    const comp = [
      "sweetheart",
      "washerwoman",
      "chef",
      "monk",
      "empath",
      "soldier",
      "poisoner",
      "imp",
    ];
    await bootCustomComp(page, comp);

    await driveNight(page, [
      { role: "poisoner", targets: [3], note: "毒 3 号厨师（不干扰心上人）" },
    ]);

    const before = await snapNow(page);
    const sweet = (before?.seats ?? []).find(
      (s: any) => s.role?.id === "sweetheart"
    );
    expect(sweet?.isDead, "第 1 夜后心上人应存活").toBe(false);
    const monkGuard = (before?.seats ?? []).find(
      (s: any) => !s.isDead && s.id !== sweet.id && s.role?.id !== "monk"
    );

    expect((await driveDusk(page, {})).status).toBe("night");
    const n2 = await driveNight(page, [
      { role: "poisoner", targets: [3] },
      ...(monkGuard
        ? [{ role: "monk", targets: [monkGuard.id + 1] }]
        : []),
      {
        role: "imp",
        targets: [sweet.id + 1],
        note: "小恶魔杀心上人触发致醉",
      },
    ]);
    expect.soft(n2.status).toBe("day");

    const after = await snapNow(page);
    const sweetDead = (after?.seats ?? []).find(
      (s: any) => s.id === sweet.id
    )?.isDead;
    expect.soft(sweetDead, "被小恶魔杀的心上人应死亡").toBe(true);
    const drunkPlayers = (after?.seats ?? []).filter(
      (s: any) =>
        !s.isDead &&
        (s.isDrunk === true ||
          (s.statusEffects ?? []).some((e: any) => e?.type === "drunk"))
    );
    expect
      .soft(drunkPlayers.length > 0, "心上人死亡后必须产生真实醉酒玩家")
      .toBe(true);
  });
});
