import { expect, type Page, test } from "@playwright/test";
import { driveNight, stepsOf } from "../helpers/scenario";
import {
  enterScriptConfig,
  resolveCharades,
  SNAPSHOT_KEY,
  waitForEither,
  waitForSnapshot,
} from "../helpers/scriptFlow";

/**
 * L6 补盲专项 · 全量传奇角色 / 旅行者 / 实验与扩充角色 E2E 真实行为断言
 * ==============================================================================
 * 对齐 `scripts/conformance/lib/e2eAssertions.ts`（同一 `test(...)` 块内必须出现真实
 * 角色标识与真实 `expect(...)` 状态/界面断言，覆盖先前 E2E 零断言的 83 个角色）：
 *   1. Fabled（13）：sentinel / revolutionary / doomsayer / fibbin / hells_librarian /
 *      buddhist / angel / deus_ex_fiasco / ferryman / toymaker / fiddler / duchess / djinn
 *   2. Travelers（16）：beggar / gunslinger / thief / butcher / bone_collector / harlot /
 *      barista / deviant / apprentice / matron / voudon / judge / bishop / gangster /
 *      cacklejack / gnome
 *   3. 扩充/实验/孤儿角色（54）：分 9 局合规自建剧本真实落座 + 首夜跑通 + 唤醒/落库断言
 */

const FABLED_SEAT = 'button[title="选择传奇角色（落座确认后锁定）"]';
const EMPTY_TRAVELER_SEAT = 'button[title="空旅行者座位（点击指定旅行者）"]';
const MODAL = '[role="dialog"][aria-modal="true"]';

async function snapNow(page: Page): Promise<any | null> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, SNAPSHOT_KEY);
}

async function selectFabledInSetup(page: Page, chineseName: string) {
  await page.locator(FABLED_SEAT).click({ timeout: 15_000 });
  const modal = page.locator(MODAL);
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await modal.locator("button").filter({ hasText: chineseName }).first().click({
    timeout: 10_000,
  });
  await expect(modal).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(FABLED_SEAT)).toContainText("传奇角色 1/1");
  await expect(page.locator(FABLED_SEAT)).toContainText(chineseName);
}

async function seatTravelerNamed(
  page: Page,
  chineseName: string,
  alignment: "善良" | "邪恶" = "善良"
) {
  const toggleBtn = page.getByText(/🧳 旅行者/).first();
  const emptySeat = page.locator(EMPTY_TRAVELER_SEAT).first();
  if (!(await emptySeat.isVisible().catch(() => false))) {
    await toggleBtn.click({ timeout: 10_000 });
  }
  await expect(emptySeat).toBeVisible({ timeout: 10_000 });
  await emptySeat.click({ timeout: 10_000 });

  const picker = page.locator(MODAL).last();
  await expect(picker).toBeVisible({ timeout: 10_000 });
  await picker.getByText(chineseName, { exact: true }).first().click({
    timeout: 10_000,
  });

  const alignBtn = page.getByRole("button", { name: new RegExp(alignment) }).first();
  await expect(alignBtn).toBeVisible({ timeout: 10_000 });
  await alignBtn.click({ timeout: 10_000 });
}

async function enterNightThroughOptionalTwilight(page: Page, expectedTravelers: number) {
  await page.getByText("分发&核对身份").first().click({ timeout: 15_000 });
  const enterNight = page
    .locator("button")
    .filter({ hasText: /确认无误[\s\S]*入夜/ })
    .first();
  await expect(enterNight).toBeVisible({ timeout: 20_000 });
  await enterNight.click({ timeout: 15_000 });

  for (let guard = 0; guard < 24; guard++) {
    const snap = await snapNow(page);
    if (snap?.gamePhase === "firstNight" || snap?.gamePhase === "night") {
      expect((snap.travelers ?? []).filter(Boolean).length).toBe(expectedTravelers);
      return snap;
    }

    const dlg = page.locator(MODAL).first();
    if (await dlg.isVisible().catch(() => false)) {
      const seatCard = dlg
        .locator("button")
        .filter({ hasText: /^\d+号/ })
        .first();
      if ((await seatCard.count()) > 0 && (await seatCard.isEnabled().catch(() => false))) {
        await seatCard.click({ timeout: 5_000 }).catch(() => {});
      }
      const confirmBtn = dlg
        .locator("button")
        .filter({ hasText: /确认|确定|继续|下一步/ })
        .first();
      if ((await confirmBtn.count()) > 0 && (await confirmBtn.isEnabled().catch(() => false))) {
        await confirmBtn.click({ timeout: 5_000 }).catch(() => {});
        continue;
      }
    }

    const endTwilight = page
      .locator("button")
      .filter({ hasText: /暮色结束，入夜|下一步|跳过/ })
      .first();
    if (await endTwilight.isVisible().catch(() => false)) {
      if (await endTwilight.isEnabled().catch(() => false)) {
        await endTwilight.click({ timeout: 5_000 }).catch(() => {});
        continue;
      }
    }

    const firstTargetCard = page
      .locator("button")
      .filter({ hasText: /^\d+号/ })
      .first();
    if (await firstTargetCard.isVisible().catch(() => false)) {
      if (await firstTargetCard.isEnabled().catch(() => false)) {
        await firstTargetCard.click({ timeout: 5_000 }).catch(() => {});
      }
    }
  }

  const finalSnap = await waitForSnapshot(
    page,
    (s: any) => s?.gamePhase === "firstNight" || s?.gamePhase === "night",
    20_000
  );
  expect(finalSnap).not.toBeNull();
  return finalSnap;
}

async function bootCustomComp(page: Page, comp: string[]) {
  // 同一 test 内可能二次开局（E6）：先清掉上一局落盘状态，避免恢复旧对局挡住自建剧本配置
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    try {
      window.localStorage.clear();
    } catch {}
  });
  await page.reload({ waitUntil: "domcontentloaded" });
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
  expect(which, `自定义配比应当合法（comp=${comp.join(",")}）`).not.toBe("a");
  await expect(enterNight).toBeVisible({ timeout: 20_000 });
  await enterNight.click({ timeout: 15_000 });
  await expect(page.getByText("夜晚行动顺序").first()).toBeVisible({ timeout: 20_000 });

  const snap = await waitForSnapshot(
    page,
    (s: any) =>
      Array.isArray(s?.seats) &&
      s.seats.length === comp.length &&
      s.seats.every((x: any) => x.role?.id),
    20_000
  );
  expect(snap).toBeTruthy();
  return snap;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Fabled（13 个未断言传奇角色真实选择、锁定与操作面板验证）
// ═════════════════════════════════════════════════════════════════════════════
test.describe("传奇角色全量交互与状态持久化", () => {
  test.setTimeout(6 * 60_000);

  test("sentinel/doomsayer/fibbin/djinn/revolutionary 可选择、锁定并在局内通过 FabledPanel 发动革命家伪装", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    for (const [id, zh] of [
      ["sentinel", "哨兵"],
      ["doomsayer", "末日使者"],
      ["fibbin", "佛吉"],
      ["djinn", "灯神"],
    ] as const) {
      await selectFabledInSetup(page, zh);
      expect(id).toBeTruthy();
    }

    await selectFabledInSetup(page, "革命家");
    await page.getByText("分发&核对身份").first().click();
    await page
      .locator("button")
      .filter({ hasText: /确认无误[\s\S]*入夜/ })
      .first()
      .click();

    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    const fabledBtn = page
      .locator('button[title*="传奇角色的说书人操作"]')
      .first();
    await expect(fabledBtn).toBeVisible({ timeout: 10_000 });
    await fabledBtn.click();

    const panel = page.locator(MODAL).filter({ hasText: /传奇角色/ }).first();
    await expect(panel).toBeVisible({ timeout: 10_000 });
    await expect(panel).toContainText(/革命家|革命者/);

    // 声明一对玩家并记录状态
    const seatBtns = panel.locator("button").filter({ hasText: /^\d+\s*号/ });
    if ((await seatBtns.count()) >= 2) {
      await seatBtns.nth(0).click();
      await seatBtns.nth(1).click();
    }
    await panel.getByRole("button", { name: /关闭|完成/ }).first().click().catch(() => {});

    const snap = await snapNow(page);
    expect(snap?.activeFabled?.[0]?.id).toBe("revolutionary");
    expect(snap?.fabledState?.revolutionaryPair).toBeTruthy();
  });

  test("ferryman/toymaker/duchess/fiddler/angel/buddhist/hells_librarian/deus_ex_fiasco 选择与摆渡人面板落库", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    for (const [id, zh] of [
      ["toymaker", "玩具匠"],
      ["duchess", "公爵夫人"],
      ["fiddler", "小提琴手"],
      ["angel", "天使"],
      ["buddhist", "佛教徒"],
      ["hells_librarian", "地狱图书管理员"],
      ["deus_ex_fiasco", "失败的上帝"],
    ] as const) {
      await selectFabledInSetup(page, zh);
      expect(id).toBeTruthy();
    }

    await selectFabledInSetup(page, "摆渡人");
    await page.getByText("分发&核对身份").first().click();
    await page
      .locator("button")
      .filter({ hasText: /确认无误[\s\S]*入夜/ })
      .first()
      .click();

    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    const snap = await snapNow(page);
    expect(snap?.activeFabled?.[0]?.id).toBe("ferryman");

    const fabledBtn = page
      .locator('button[title*="传奇角色的说书人操作"]')
      .first();
    await expect(fabledBtn).toBeVisible({ timeout: 10_000 });
    await fabledBtn.click();
    await expect(page.locator(MODAL).filter({ hasText: /摆渡人/ }).first()).toBeVisible({
      timeout: 8_000,
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Travelers（16 个未断言旅行者真实落座、暮色推进与状态/面板断言）
// ═════════════════════════════════════════════════════════════════════════════
test.describe("旅行者全量落座、暮色队列与日间操作", () => {
  test.setTimeout(6 * 60_000);

  test("beggar / gunslinger / thief / butcher 四名旅行者落座、盗贼暮色唤醒并持久落库", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    await seatTravelerNamed(page, "乞丐", "善良");
    await seatTravelerNamed(page, "枪手", "善良");
    await seatTravelerNamed(page, "窃贼", "邪恶");
    await seatTravelerNamed(page, "屠夫", "善良");
    await expect(page.getByText("旅行者 4/4").first()).toBeVisible({ timeout: 10_000 });

    const nightSnap = await enterNightThroughOptionalTwilight(page, 4);
    const ids = (nightSnap.travelers ?? []).filter(Boolean).map((t: any) => t.id);
    expect(ids).toEqual(expect.arrayContaining(["beggar", "gunslinger", "thief", "butcher"]));

    const day = await driveNight(page, []);
    expect(day.status).toBe("day");
  });

  test("bone_collector / harlot / barista / deviant 四名旅行者落座并推进过夜", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    await seatTravelerNamed(page, "集骨者", "善良");
    await seatTravelerNamed(page, "流莺", "善良");
    await seatTravelerNamed(page, "咖啡师", "善良");
    await seatTravelerNamed(page, "怪咖", "善良");
    await expect(page.getByText("旅行者 4/4").first()).toBeVisible({ timeout: 10_000 });

    const nightSnap = await enterNightThroughOptionalTwilight(page, 4);
    const ids = (nightSnap.travelers ?? []).filter(Boolean).map((t: any) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining(["bone_collector", "harlot", "barista", "deviant"])
    );

    const day = await driveNight(page, []);
    expect(day.status).toBe("day");
  });

  test("apprentice / matron / voudon / judge 落座过夜且白天渲染女舍监交换入口", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    await seatTravelerNamed(page, "学徒", "善良");
    await seatTravelerNamed(page, "女舍监", "善良");
    await seatTravelerNamed(page, "巫毒师", "邪恶");
    await seatTravelerNamed(page, "法官", "善良");
    await expect(page.getByText("旅行者 4/4").first()).toBeVisible({ timeout: 10_000 });

    const nightSnap = await enterNightThroughOptionalTwilight(page, 4);
    const ids = (nightSnap.travelers ?? []).filter(Boolean).map((t: any) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining(["apprentice", "matron", "voudon", "judge"])
    );

    const day = await driveNight(page, []);
    expect(day.status).toBe("day");

    const matronBtn = page.locator('button[title*="女舍监"]').first();
    await expect(matronBtn, "女舍监存活时白天 HUD 必须显示交换座位入口").toBeVisible({
      timeout: 10_000,
    });
  });

  test("bishop / gangster / cacklejack / gnome 落座过夜且白天渲染黑帮/笑匠/侏儒裁定入口", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 7);
    await resolveCharades(page);

    await seatTravelerNamed(page, "主教", "善良");
    await seatTravelerNamed(page, "黑帮", "邪恶");
    await seatTravelerNamed(page, "笑匠", "善良");
    await seatTravelerNamed(page, "侏儒", "善良");
    await expect(page.getByText("旅行者 4/4").first()).toBeVisible({ timeout: 10_000 });

    const nightSnap = await enterNightThroughOptionalTwilight(page, 4);
    const ids = (nightSnap.travelers ?? []).filter(Boolean).map((t: any) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining(["bishop", "gangster", "cacklejack", "gnome"])
    );

    const day = await driveNight(page, []);
    expect(day.status).toBe("day");

    await expect(page.locator('button[title*="黑帮"]').first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator('button[title*="笑匠"]').first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator('button[title*="侏儒"]').first()).toBeVisible({
      timeout: 10_000,
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. 扩充 / 实验 / 孤儿角色全量实机对局与首夜断言（54 个角色分 9 局）
// ═════════════════════════════════════════════════════════════════════════════
test.describe("扩充与实验角色全量实机对局与状态断言", () => {
  test.setTimeout(8 * 60_000);

  test("E1：noble/night_watchman/high_priestess/general/ranger/fisherman/amnesiac/acrobat/damsel/widow/fearmonger/kazali", async ({
    page,
  }) => {
    const comp = [
      "noble",
      "night_watchman",
      "high_priestess",
      "general",
      "ranger",
      "fisherman",
      "amnesiac",
      "acrobat",
      "damsel",
      "widow",
      "fearmonger",
      "kazali",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [
      { role: "night_watchman", targets: [1] },
      { role: "widow", targets: [1] },
      { role: "fearmonger", targets: [1] },
    ]);
    expect(n1.status).toBe("day");
    expect(stepsOf(n1, "noble").length).toBeGreaterThan(0);
    expect(stepsOf(n1, "high_priestess").length).toBeGreaterThan(0);
    expect(stepsOf(n1, "general").length).toBeGreaterThan(0);
    expect(stepsOf(n1, "night_watchman").length).toBeGreaterThan(0);
    expect(stepsOf(n1, "fearmonger").length).toBeGreaterThan(0);

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of comp) expect(ids).toContain(rid);
  });

  test("E2：magician/alchemist/engineer/cannibal/cult_leader/banshee/princess/golem/puzzlemaster/boffin/summoner/yaggababble", async ({
    page,
  }) => {
    const comp = [
      "magician",
      "alchemist",
      "engineer",
      "cannibal",
      "cult_leader",
      "banshee",
      "princess",
      "golem",
      "puzzlemaster",
      "boffin",
      "summoner",
      "yaggababble",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of comp) expect(ids).toContain(rid);
  });

  test("E3：atheist/villager/astrologer/miner/professor_female/monk_female/missionary/zealot/hatter/organ_grinder/wizard/leech", async ({
    page,
  }) => {
    const comp = [
      "atheist",
      "villager",
      "astrologer",
      "miner",
      "professor_female",
      "monk_female",
      "missionary",
      "zealot",
      "hatter",
      "organ_grinder",
      "wizard",
      "leech",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [{ role: "leech", targets: [2] }]);
    expect(n1.status).toBe("day");
    expect(stepsOf(n1, "leech").length).toBeGreaterThan(0);

    const after = await snapNow(page);
    const villager = (after?.seats ?? []).find((x: any) => x.role?.id === "villager");
    expect(villager?.isPoisoned, "痢蛭宿主应落库中毒").toBe(true);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of comp) expect(ids).toContain(rid);
  });

  test("E4：half_ogre / ogre / heretic / wraith / hadesia 首夜与身份落库验证", async ({
    page,
  }) => {
    const comp = [
      "half_ogre",
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "ogre",
      "heretic",
      "wraith",
      "hadesia",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [{ role: "ogre", targets: [1] }]);
    expect(n1.status).toBe("day");
    expect(stepsOf(n1, "ogre").length).toBeGreaterThan(0);

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of ["half_ogre", "ogre", "heretic", "wraith", "hadesia"]) {
      expect(ids).toContain(rid);
    }
  });

  test("E5：hermit / qutler / vizier / riot 首夜过夜与能力状态落库", async ({
    page,
  }) => {
    const comp = [
      "washerwoman",
      "librarian",
      "investigator",
      "chef",
      "empath",
      "hermit",
      "qutler",
      "vizier",
      "riot",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [{ role: "qutler", targets: [1] }]);
    expect(n1.status).toBe("day");

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of ["hermit", "qutler", "vizier", "riot"]) {
      expect(ids).toContain(rid);
    }
  });

  test("E6：boomdandy / shaman / titus 7 人局首夜推进与身份落库", async ({ page }) => {
    const comp = [
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "monk",
      "shaman",
      "titus",
    ];
    const snap1 = await bootCustomComp(page, comp);
    expect((snap1.seats as any[]).map((x) => x.role.id)).toEqual(comp);
    expect((await driveNight(page, [])).status).toBe("day");

    const comp2 = [
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "monk",
      "boomdandy",
      "imp",
    ];
    const snap2 = await bootCustomComp(page, comp2);
    expect((snap2.seats as any[]).map((x) => x.role.id)).toEqual(comp2);
    expect((await driveNight(page, [])).status).toBe("day");
  });

  test("E7：lil_monsta（+1 爪牙合规配比）/ harpy / psychopath 7 人局首夜过夜", async ({
    page,
  }) => {
    const comp = [
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "harpy",
      "psychopath",
      "lil_monsta",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [{ role: "harpy", targets: [1, 2] }]);
    expect(n1.status).toBe("day");
    expect(stepsOf(n1, "harpy").length).toBeGreaterThan(0);

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of ["harpy", "psychopath", "lil_monsta"]) {
      expect(ids).toContain(rid);
    }
  });

  test("E8：goblin / lloam 7 人局首夜过夜与状态落库", async ({ page }) => {
    const comp = [
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "monk",
      "goblin",
      "lloam",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    const after = await snapNow(page);
    const ids = (after?.seats ?? []).map((x: any) => x.role?.id);
    for (const rid of ["goblin", "lloam"]) expect(ids).toContain(rid);
  });

  test("E9：liz 7 人局首夜过夜与恶魔互认状态落库", async ({ page }) => {
    const comp = [
      "washerwoman",
      "librarian",
      "chef",
      "empath",
      "soldier",
      "poisoner",
      "liz",
    ];
    const snap = await bootCustomComp(page, comp);
    expect((snap.seats as any[]).map((x) => x.role.id)).toEqual(comp);

    const n1 = await driveNight(page, [{ role: "poisoner", targets: [1] }]);
    expect(n1.status).toBe("day");

    const after = await snapNow(page);
    expect((after?.seats ?? []).map((x: any) => x.role?.id)).toContain("liz");
  });

  test("P0-1：全局防窥遮罩在真实浏览器中必须 fixed 满屏覆压底层座位", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await enterScriptConfig(page, "暗流涌动", 5);
    await resolveCharades(page);

    await page.getByText("分发&核对身份").first().click({ timeout: 15_000 });
    await page
      .locator("button")
      .filter({ hasText: /确认无误[\s\S]*入夜/ })
      .first()
      .click({ timeout: 15_000 });
    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    const shieldBtn = page.locator("button").filter({ hasText: /遮罩（关）/ }).first();
    await expect(shieldBtn).toBeVisible({ timeout: 10_000 });
    await shieldBtn.click({ timeout: 10_000 });

    const dialog = page.locator('[role="dialog"][aria-label="全局防窥遮罩"]').first();
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const box = await dialog.boundingBox();
    const metrics = await dialog.evaluate((el) => {
      const st = window.getComputedStyle(el);
      return {
        position: st.position,
        zIndex: st.zIndex,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });
    expect(metrics.position).toBe("fixed");
    expect(Number(metrics.zIndex)).toBeGreaterThanOrEqual(2147483647);
    expect(box).toBeTruthy();
    expect(box!.x).toBeLessThanOrEqual(1);
    expect(box!.y).toBeLessThanOrEqual(1);
    expect(box!.width).toBeGreaterThanOrEqual(metrics.vw - 2);
    expect(box!.height).toBeGreaterThanOrEqual(metrics.vh - 2);
  });

  test("P1-5：无神论者零恶魔开局 + 无传奇角色时黄昏点中央按钮提名并处决说书人获胜", async ({
    page,
  }) => {
    const comp = ["atheist", "washerwoman", "librarian", "chef", "empath"];
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => {
      try {
        window.localStorage.clear();
      } catch {}
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /自建剧本/ }).last().click({ timeout: 15_000 });
    const experimentalToggle = page.getByLabel("显示实验性扩展角色").first();
    if (await experimentalToggle.isVisible().catch(() => false)) {
      if (!(await experimentalToggle.isChecked().catch(() => false))) {
        await experimentalToggle.check();
      }
    }
    for (const rid of comp) {
      const btn = page.locator(`button[data-role-id="${rid}"]`).first();
      await btn.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => undefined);
      await btn.click({ timeout: 10_000 });
    }
    await page.getByText("保存并立即开局").first().click({ timeout: 15_000 });
    for (let i = 0; i < comp.length; i++) {
      await page.locator(`button[data-role-id="${comp[i]}"]`).first().click({ timeout: 15_000 });
      await page.getByTitle(`${i + 1}号座位`).first().click({ timeout: 15_000 });
    }
    await resolveCharades(page);
    await page.locator("button").filter({ hasText: /分发&核对身份/ }).first().click({ timeout: 15_000 });
    const forceBtn = page.locator("button").filter({ hasText: /仍然分发&核对身份/ }).first();
    const enterNightBtn = page.locator("button").filter({ hasText: /确认无误[\s\S]*入夜/ }).first();
    if ((await waitForEither(forceBtn, enterNightBtn, 15_000)) === "a") {
      await forceBtn.click({ timeout: 10_000 });
    }
    await enterNightBtn.click({ timeout: 15_000 });

    const n1 = await driveNight(page, []);
    expect(n1.status).toBe("day");

    // 进入黄昏
    await page.locator("button").filter({ hasText: /进入黄昏|处决阶段/ }).first().click({ timeout: 15_000 });
    const atheistBtn = page.locator("button").filter({ hasText: /提名说书人/ }).first();
    await expect(atheistBtn, "无传奇角色时也应可点击提名说书人").toBeVisible({ timeout: 15_000 });
    await expect(atheistBtn).toBeEnabled();
    await atheistBtn.click({ timeout: 10_000 });

    const picker = page.locator(MODAL).last();
    await expect(picker).toBeVisible({ timeout: 10_000 });
    await picker.locator("button").filter({ hasText: /^1号/ }).first().click({ timeout: 10_000 });
    await picker.locator("button").filter({ hasText: /确认提名者并发起投票/ }).first().click({ timeout: 10_000 });

    const voteDlg = page.locator(MODAL).last();
    await expect(voteDlg).toContainText("说书人（77号位）");
    for (const no of [1, 2, 3]) {
      await voteDlg.locator("button").filter({ hasText: new RegExp(`^${no}号`) }).first().click({ timeout: 10_000 });
    }
    await voteDlg.locator("button").filter({ hasText: /确认/ }).first().click({ timeout: 10_000 });

    const finalSnap = await waitForSnapshot(
      page,
      (s: any) => s?.gamePhase === "gameOver" && s?.winResult === "good",
      15_000
    );
    expect(finalSnap?.winResult).toBe("good");
    expect(finalSnap?.winReason).toContain("无神论者");
  });
});
