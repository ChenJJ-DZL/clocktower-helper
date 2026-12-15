// @vitest-environment jsdom
/**
 * W12.15.226 批次二契约回归（2026-12-15）
 * - 能力文件裸 `.isDead` 收敛为 isSeatAlive/isSeatDead（棘轮：0）
 * - 瘟疫医生：说书人代使爪牙能力执行器 + 控制台入口按钮 + 目标选择弹窗
 * - 女祭司（实验角色 high_priestess）：app/data 开放 + 新引擎能力受干扰给假指引
 */
import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { roles as ALL_ROLES } from "../../../app/data";
import { PlagueDoctorMinionModal } from "../../components/modals/PlagueDoctorMinionModal";
import { GameConsole } from "../../components/game/console/GameConsole";
import { getRoleDefinition } from "../../roles";
import { board, runRole } from "../../roles/__tests__/_tbHarness";
import { executePlagueDoctorMinionAbility } from "../plagueDoctorMinion";

afterEach(() => cleanup());

describe("P2 · 能力文件裸 isDead 收敛棘轮", () => {
  it("src/roles/new_engine/*.ability.ts 非注释代码不得出现 `.isDead` 直接访问", () => {
    const dir = path.resolve(__dirname, "../../roles/new_engine");
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".ability.ts"));
    const violations: string[] = [];
    for (const f of files) {
      const raw = fs.readFileSync(path.join(dir, f), "utf-8");
      const stripped = raw
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
        .replace(/(^|\s)\/\/.*$/gm, "$1");
      const lines = stripped.split("\n");
      lines.forEach((line, idx) => {
        if (/\.isDead\b/.test(line)) {
          violations.push(`${f}:${idx + 1}: ${line.trim().slice(0, 100)}`);
        }
      });
    }
    expect(violations, `仍存在裸 .isDead：\n${violations.join("\n")}`).toEqual(
      []
    );
  });
});

describe("P2 · 瘟疫医生说书人代使爪牙能力", () => {
  it("执行器：毒师代行给目标下毒，保留瘟疫医生死亡状态", async () => {
    const base = board(["plague_doctor", "poisoner", "chef", "imp", "empath"]);
    const seats = base.map((s: any) =>
      s.id === 0
        ? {
            ...s,
            isDead: true,
            storytellerGrantedMinion: "poisoner",
            storytellerGrantedMinionName: "投毒者",
          }
        : s
    );
    const res = await executePlagueDoctorMinionAbility({
      seats: seats as any,
      roles: ALL_ROLES as any,
      sourceSeatId: 0,
      minionRoleId: "poisoner",
      targetIds: [2],
      gamePhase: "day",
      nightCount: 2,
    });
    expect(res.success, res.abortReason).toBe(true);
    expect(res.seats[0].isDead).toBe(true);
    const target = res.seats[2] as any;
    expect(
      (target.statusEffects ?? []).some((e: any) => e.type === "poisoned") ||
        target.isPoisoned === true
    ).toBe(true);
    expect(String(res.abilityLog ?? "")).not.toContain("[object Object]");
  });

  it("执行器：目标缺失能力角色返回失败且座位不变", async () => {
    const base = board(["plague_doctor", "chef", "imp"]);
    const res = await executePlagueDoctorMinionAbility({
      seats: base as any,
      roles: ALL_ROLES as any,
      sourceSeatId: 0,
      minionRoleId: "not_a_minion_role",
      targetIds: [1],
      gamePhase: "day",
      nightCount: 2,
    });
    expect(res.success).toBe(false);
    expect(res.seats).toBe(base);
  });

  it("控制台：已获爪牙能力时显示横幅与「使用」按钮并可触发回调", () => {
    cleanup();
    const seats = [
      ...board(["plague_doctor", "chef", "imp"]),
    ].map((s: any) =>
      s.id === 0
        ? {
            ...s,
            isDead: true,
            storytellerGrantedMinion: "poisoner",
            storytellerGrantedMinionName: "投毒者",
          }
        : s
    );
    let clickedSource: number | null = null;
    render(
      <GameConsole
        gamePhase={"day" as any}
        nightCount={2}
        seats={seats as any}
        onUsePlagueDoctorMinion={(id) => {
          clickedSource = id;
        }}
      />
    );
    const btn = document.querySelector(
      '[data-testid="plague-doctor-use-granted-minion"]'
    ) as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    expect(btn?.textContent).toContain("投毒者");
    fireEvent.click(btn!);
    expect(clickedSource).toBe(0);
  });

  it("目标选择弹窗：单目标改选并确认返回所选座位", () => {
    cleanup();
    const seats = board(["plague_doctor", "poisoner", "chef", "imp"]);
    let got: number[] | null = null;
    render(
      <PlagueDoctorMinionModal
        sourceSeatId={0}
        minionRoleId="poisoner"
        minionRoleName="投毒者"
        seats={seats as any}
        minTargets={1}
        maxTargets={1}
        allowDead={false}
        onConfirm={(ids) => {
          got = ids;
        }}
        onCancel={() => {}}
      />
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="plague-doctor-target-1"]'
      ) as HTMLButtonElement
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="plague-doctor-target-2"]'
      ) as HTMLButtonElement
    );
    fireEvent.click(
      document.querySelector(
        '[data-testid="plague-doctor-minion-confirm"]'
      ) as HTMLButtonElement
    );
    expect(got).toEqual([2]);
  });
});

describe("P3 · 女祭司（实验角色）公开", () => {
  it("app/data 与角色定义均已开放 high_priestess", () => {
    const role = (ALL_ROLES as any[]).find((r) => r.id === "high_priestess");
    expect(role).toBeTruthy();
    expect(role?.name).toContain("女祭司");
    expect(role?.ability).toContain("交流");
    const def = getRoleDefinition("high_priestess");
    expect(def?.id).toBe("high_priestess");
  });

  it("新引擎能力：正常给真实指引；中毒给与真值不同的错误指引", async () => {
    const seats = board(["high_priestess", "chef", "empath", "imp"]);
    const normal = await runRole(
      (await import("../../roles/new_engine/high_priestess.ability"))
        .high_priestessAbility,
      seats,
      0,
      { night: 2, storytellerInput: { targetId: 1 } }
    );
    expect(normal.meta.abilityResult.targetId).toBe(1);
    expect(normal.meta.isCorrupted).toBe(false);

    const poisoned = seats.map((s: any) =>
      s.id === 0 ? { ...s, isPoisoned: true } : s
    );
    const bad = await runRole(
      (await import("../../roles/new_engine/high_priestess.ability"))
        .high_priestessAbility,
      poisoned,
      0,
      { night: 2, storytellerInput: { targetId: 1 } }
    );
    expect(bad.meta.isCorrupted).toBe(true);
    expect(bad.meta.abilityResult.targetId).not.toBe(1);
  });
});
