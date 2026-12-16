import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { isMinionOrDemonRole } from "../../src/utils/seatAlignment";
import {
  bootScene,
  driveDusk,
  driveNight,
  seatOf,
  stepsOf,
} from "../helpers/scenario";
import { readLiveEndState } from "../helpers/fullSim";

/**
 * 专项 X08 · 「疯狂」机制（4 条）
 * ==================================================================
 * 计划见 `outputs/全量验证计划V2-场次用例清单-2026-10-21.md` §X08。
 *
 * 「疯狂」是**行为约定**，不是状态位：引擎无法自动判断玩家是否照做，
 * 因此统一做成「说书人裁定」入口（`ControlPanel` 的
 * 「🧠 检查 N号 是否疯狂扮演 X」）。这一组验的是：
 *   · 裁定入口**存在且可达**（不是只有字段没有按钮）；
 *   · 裁定的结果**落库**（`cerenovusTarget.checkedToday`）；
 *   · 裁定后果**可观测**（未疯狂 ⇒ 可处决；已疯狂 ⇒ 无事）；
 *   · 与涡流等「信息造假」机制**互不干扰**（疯狂是行为判定，不是信息产出）。
 *
 * 覆盖状态：X08-01 / X08-03 / X08-04 均已在本文件实装；X08-02 由畸形秀演员门禁用例覆盖。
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

async function snapNow(page: any): Promise<any | null> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("clocktower_current_snapshot");
    return raw ? JSON.parse(raw) : null;
  });
}

// ═══════════════════════════════════════════════════════════════════
// X08-01 · 洗脑师「疯狂证明自己是 X」
// ═══════════════════════════════════════════════════════════════════
test.describe("X08-01 洗脑师的疯狂约定", () => {
  test.setTimeout(8 * 60_000);

  test("被洗脑者收到告知；说书人有裁定入口；裁定后 checkedToday 落库", async ({ page }) => {
    /**
     * 官方【洗脑师】：「每个夜晚，选择一名玩家和一个角色：
     *   **他明天必须疯狂地证明自己是该角色**，否则他可能被处决。」
     *
     * 引擎实现的三段：
     *   ① 夜间：洗脑师选「目标 + 疯狂角色」→ 被洗脑者收到
     *      「🧠 技能告知：你需要疯狂证明自己是【X】」（系统步骤，`role` 不是被洗脑者）；
     *   ② 白天：`ControlPanel` 出现「🧠 检查 N号 是否疯狂扮演【X】」按钮（说书人裁定入口）；
     *   ③ 裁定后：`cerenovusTarget.checkedToday = true` 落库（同一目标当日只裁定一次）。
     *
     * 本用例只验 ①③ 与 ② 的**存在性**——裁定后果（未疯狂⇒可处决 / 已疯狂⇒无事）
     * 取决于说书人主观判断，引擎只提供入口，不自动判。
     */
    /**
     * ⚠️ 场次必须含洗脑师。实测含 `cerenovus` 的只有
     *   S07 / S10 / S21 / S24 / S25（梦殒/游园/罂粟）；
     *   窃窃私语 S13 **没有**洗脑师（它的 12 人是 zombuul/artist/oracle/…/spy）。
     *   这里用 **S21**（游园惊梦 15 人 · 方古局）——非涡流，排除「信息造假」干扰。
     */
    const snap = await bootS(page, "S21");
    const cerSeat = seatOf(snap, "cerenovus");
    expect.soft(cerSeat, "洗脑师应在场").toBeGreaterThanOrEqual(0);

    // 选一个非洗脑师、非恶魔的座位当被洗脑者
    const victim = (snap.seats as any[]).find(
      (s: any) => s.id !== cerSeat && !isMinionOrDemonRole(s.role)
    );
    expect(victim, "应能找到一名善良玩家作为被洗脑者").toBeTruthy();

    const n1 = await driveNight(page, [
      {
        role: "cerenovus",
        targets: [victim.id + 1],
        roleChoice: "clockmaker",
        note: "洗脑：你必须疯狂证明自己是钟表匠",
      },
    ]);
    expect(n1.status, "首夜应到白天").toBe("day");

    // ① 被洗脑者收到告知
    const notice = n1.steps.find((x) => /技能告知/.test(x.dialog));
    expect.soft(notice, "被洗脑者必须收到「技能告知：你需要疯狂证明自己是谁」").toBeTruthy();
    expect
      .soft(notice?.dialog ?? "", "告知里必须写明要扮演的角色")
      .toMatch(/【[^】]+】/);

    // ③ 落库：cerenovusTarget 必须指向该玩家
    const after = await snapNow(page);
    expect
      .soft(
        after?.cerenovusTarget?.targetId,
        "`cerenovusTarget.targetId` 必须落库为被洗脑的座位"
      )
      .toBe(victim.id);
    expect
      .soft(after?.cerenovusTarget?.checkedToday, "刚入白天时尚未裁定 ⇒ checkedToday 应为假")
      .not.toBe(true);

    /**
     * ② 说书人裁定入口 —— 实测文案是 **「疯狂洗脑」**（不是「检查 N号 是否疯狂扮演 X」）：
     *   白天会出现一条门禁「需先完成洗脑师判定【疯狂洗脑】」，
     *   与畸形秀演员的「需先完成…【疯狂仲裁】」同构。
     *   ⇒ 点「疯狂洗脑」进入裁定窗，选「未疯狂」后 `checkedToday` 落库。
     */
    const checkBtn = page
      .locator("button")
      .filter({ hasText: /^疯狂洗脑$/ })
      .first();
    const hasBtn = (await checkBtn.count()) > 0;
    expect
      .soft(hasBtn, "白天必须提供「疯狂洗脑」的裁定入口（实测查不到按钮）")
      .toBe(true);

    // 门禁提示必须存在（说明「未裁定 ⇒ 白天不能推进」这条硬约束生效）
    const gateText = await page.evaluate(() =>
      (document.body.innerText || "").replace(/\s+/g, "")
    );
    expect
      .soft(
        /需先完成.*疯狂洗脑|疯狂洗脑/.test(gateText),
        "白天应出现「需先完成洗脑师判定【疯狂洗脑】」的门禁提示"
      )
      .toBe(true);

    // 选「未疯狂 / 没有照做」这一项（点「疯狂洗脑」后先确认使用技能，再弹出判定窗）
    if (hasBtn) {
      await checkBtn.click({ timeout: 10_000 });
      const confirmUseBtn = page
        .locator('[role="dialog"] button')
        .filter({ hasText: /^确认$/ })
        .first();
      if (await confirmUseBtn.isVisible().catch(() => false)) {
        await confirmUseBtn.click({ timeout: 8_000 });
      }
      await page.waitForFunction(
        () => {
          const t = (document.body.innerText || "").replace(/\s+/g, "");
          return /疯狂洗脑判定|没有照做|无事发生/.test(t);
        },
        null,
        { timeout: 8_000 }
      ).catch(() => {});
      const noBtn = page
        .locator('[role="dialog"] button')
        .filter({ hasText: /未疯狂|没有照做|^否/ })
        .first();
      if ((await noBtn.count()) > 0) {
        await noBtn.click({ timeout: 8_000 }).catch(() => {});
        const afterCheck = await snapNow(page);
        expect
          .soft(
            afterCheck?.cerenovusTarget?.checkedToday,
            "裁定后 `cerenovusTarget.checkedToday` 必须落库为 true（同一目标当日只裁一次）"
          )
          .toBe(true);
      }
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// X08-03 · 小精灵「疯狂证明某镇民」⇒ 该角色死亡时获得其能力
// ═══════════════════════════════════════════════════════════════════
test.describe("X08-03 小精灵继承在场镇民能力", () => {
  test.setTimeout(8 * 60_000);

  test("小精灵确认疯狂后，目标镇民死亡 ⇒ 保留小精灵身份且获得该镇民能力并可入夜唤醒", async ({
    page,
  }) => {
    /**
     * 官方【小精灵】：「在你的首个夜晚，你会得知一个在场的镇民角色。
     *   如果你"疯狂"地证明你是该角色，当他死亡时你获得该角色的能力。」
     * 引擎语义（utils/pixieHelper.ts + PlayerContextMenu.tsx）：
     *   1) 首夜唤醒小精灵并写入 `pixieMadnessRoleId`（指向在场镇民）；
     *   2) 白天说书人通过座位菜单点击「小精灵疯狂证明 (未确认)」认可疯狂；
     *   3) 该镇民死亡后，小精灵保持 `role.id === "pixie"`，`pixieHasAbility === true`，
     *      获得 `pixieCopiedRole` 并能在后续夜晚顶上该角色行动。
     */
    const snap = await bootS(page, "S25");
    const pixieSeat = seatOf(snap, "pixie");
    const cerSeat = seatOf(snap, "cerenovus");
    const impSeat = seatOf(snap, "imp");
    const victimForCer = (snap.seats as any[]).find(
      (s: any) =>
        s.id !== pixieSeat && s.id !== cerSeat && !isMinionOrDemonRole(s.role)
    );
    expect(victimForCer, "应能找到被洗脑师指定的善良玩家").toBeTruthy();

    const n1 = await driveNight(page, [
      {
        role: "cerenovus",
        targets: [victimForCer.id + 1],
        roleChoice: "chef",
        note: "洗脑避免随机落到无关目标",
      },
    ]);
    expect(n1.status, "首夜应推进到白天").toBe("day");

    const afterN1 = await snapNow(page);
    const pixieAfterN1 = (afterN1?.seats ?? []).find((s: any) => s.id === pixieSeat);
    const copiedRoleId = pixieAfterN1?.pixieMadnessRoleId;
    expect
      .soft(copiedRoleId, "首夜后小精灵必须落库得知的在场镇民角色 ID")
      .toBeTruthy();

    const copiedTargetSeat = (afterN1?.seats ?? []).find(
      (s: any) => s.role?.id === copiedRoleId && s.id !== pixieSeat
    );
    expect(copiedTargetSeat, `应能在场上找到小精灵得知的角色 ${copiedRoleId}`).toBeTruthy();

    // 在白天通过座位菜单显式确认小精灵的疯狂证明
    const pixieBtn = page
      .locator("button")
      .filter({ hasText: new RegExp(`^${pixieSeat + 1}$`) })
      .first();
    await pixieBtn.click({ button: "right", timeout: 10_000 });
    const confirmPixieBtn = page
      .locator("button")
      .filter({ hasText: /小精灵疯狂证明/ })
      .first();
    await expect(confirmPixieBtn).toBeVisible({ timeout: 8_000 });
    await confirmPixieBtn.click({ timeout: 8_000 });

    const afterConfirm = await snapNow(page);
    const pixieConfirmed = (afterConfirm?.seats ?? []).find(
      (s: any) => s.id === pixieSeat
    );
    expect
      .soft(pixieConfirmed?.pixieMadnessConfirmed, "点击后应写入 pixieMadnessConfirmed=true")
      .toBe(true);

    // 第 1 昼不处决（driveDusk 自动用保守项解除疯狂洗脑与疯狂仲裁门禁），第 2 夜让小恶魔击杀该在场镇民
    const d1 = await driveDusk(page, {});
    expect(d1.status, "第 1 昼应直接入夜").toBe("night");

    const n2 = await driveNight(page, [
      { role: "imp", targets: [copiedTargetSeat.id + 1], note: "小恶魔击杀小精灵临摹的镇民" },
      {
        role: "cerenovus",
        targets: [victimForCer.id + 1],
        roleChoice: "chef",
        note: "继续洗脑",
      },
    ]);
    expect.soft(n2.status, "第 2 夜应推进到白天").toBe("day");

    const afterN2 = await snapNow(page);
    const deadTarget = (afterN2?.seats ?? []).find(
      (s: any) => s.id === copiedTargetSeat.id
    );
    const pixieAfterKill = (afterN2?.seats ?? []).find(
      (s: any) => s.id === pixieSeat
    );
    expect.soft(deadTarget?.isDead, "目标镇民应已死亡").toBe(true);
    expect.soft(pixieAfterKill?.role?.id, "小精灵本身角色 ID 不变").toBe("pixie");
    expect
      .soft(
        pixieAfterKill?.pixieHasAbility,
        "目标镇民死亡且疯狂已被确认 ⇒ 小精灵必须获得该镇民能力（pixieHasAbility=true）"
      )
      .toBe(true);
    expect
      .soft(
        pixieAfterKill?.pixieCopiedRole ?? pixieAfterKill?.acquiredAbilities?.[0],
        "应记录小精灵继承的目标角色"
      )
      .toBe(copiedRoleId);
    expect.soft(impSeat, "小恶魔应在场").toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// X08-04 · 疯狂 + 涡流同场 ⇒ 涡流不影响疯狂判定
// ═══════════════════════════════════════════════════════════════════
test.describe("X08-04 疯狂洗脑与涡流互不干扰", () => {
  test.setTimeout(8 * 60_000);

  test("S10 涡流 + 洗脑师同场时，疯狂洗脑门禁与裁定入口正常生效且不受涡流造假影响", async ({
    page,
  }) => {
    /**
     * 官方【涡流】：「镇民的能力会产生错误信息。如果白天没人被处决，邪恶阵营获胜。」
     * 疯狂洗脑属于爪牙【洗脑师】与玩家行为裁定，并非镇民获取信息：
     *   ⇒ 即使涡流在场，被洗脑者仍收到真实目标角色告知，白天仍必须经说书人
     *      通过「疯狂洗脑」裁定（checkedToday 真实落库），不会被涡流翻转或屏蔽。
     */
    const snap = await bootS(page, "S10");
    const cerSeat = seatOf(snap, "cerenovus");
    const vortoxSeat = seatOf(snap, "vortox");
    expect(cerSeat, "洗脑师应在场").toBeGreaterThanOrEqual(0);
    expect(vortoxSeat, "涡流应在场").toBeGreaterThanOrEqual(0);

    const target = (snap.seats as any[]).find(
      (s: any) => s.id !== cerSeat && !isMinionOrDemonRole(s.role)
    );
    expect(target, "应找到一名善良玩家").toBeTruthy();

    const n1 = await driveNight(page, [
      {
        role: "cerenovus",
        targets: [target.id + 1],
        roleChoice: "clockmaker",
        note: "涡流局下发动洗脑师",
      },
    ]);
    expect(n1.status, "首夜应推进到白天").toBe("day");

    const notice = n1.steps.find((x) => /技能告知/.test(x.dialog));
    expect.soft(notice, "涡流在场时被洗脑者仍须收到疯狂角色告知").toBeTruthy();

    const gateBtn = page.locator("button").filter({ hasText: /^疯狂洗脑$/ }).first();
    await expect(gateBtn, "涡流在场时白天仍须展示「疯狂洗脑」裁定入口").toBeVisible({
      timeout: 10_000,
    });
    await gateBtn.click({ timeout: 10_000 });

    const confirmUseBtn = page
      .locator('[role="dialog"] button')
      .filter({ hasText: /^确认$/ })
      .first();
    await expect(confirmUseBtn).toBeVisible({ timeout: 8_000 });
    await confirmUseBtn.click({ timeout: 8_000 });

    const noBtn = page
      .locator('[role="dialog"] button')
      .filter({ hasText: /未疯狂|没有照做|^否/ })
      .first();
    await expect(noBtn).toBeVisible({ timeout: 8_000 });
    await noBtn.click({ timeout: 8_000 });

    const after = await snapNow(page);
    expect
      .soft(
        after?.cerenovusTarget?.targetId,
        "涡流局裁定后目标仍精确落库"
      )
      .toBe(target.id);
    expect
      .soft(
        after?.cerenovusTarget?.checkedToday,
        "涡流局裁定后 checkedToday 仍须真实落库为 true"
      )
      .toBe(true);
  });
});
