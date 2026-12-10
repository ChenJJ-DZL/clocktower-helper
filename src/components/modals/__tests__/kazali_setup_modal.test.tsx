// @vitest-environment jsdom
/**
 * 😈 卡扎力首夜批量配角面板（C-2）
 * ======================================================================
 * 官方：「[由你决定谁是什么爪牙]」——首夜必须能为**每名在场爪牙**
 * 指定角色，而不是只让说书人选一个击杀目标。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type KazaliSetupData, KazaliSetupModal } from "../KazaliSetupModal";

afterEach(cleanup);

const minionRoles = [
  { id: "poisoner", name: "投毒者", type: "minion" },
  { id: "witch", name: "女巫", type: "minion" },
  { id: "cerenovus", name: "洗脑师", type: "minion" },
] as any[];

function makeData(overrides: Partial<KazaliSetupData> = {}): KazaliSetupData {
  return {
    sourceId: 0,
    minionSeats: [
      { seatId: 1, currentRoleId: "poisoner" },
      { seatId: 2, currentRoleId: "witch" },
    ],
    minionRoles,
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
}

describe("卡扎力首夜批量配角面板", () => {
  it("为每名存活爪牙渲染一个角色选择器，并保留当前角色", () => {
    render(<KazaliSetupModal data={makeData()} />);
    expect(screen.getByText(/卡扎力首夜/)).toBeTruthy();
    expect(screen.getByLabelText("为 2 号选择爪牙角色")).toBeTruthy();
    expect(screen.getByLabelText("为 3 号选择爪牙角色")).toBeTruthy();
    expect(
      (screen.getByLabelText("为 2 号选择爪牙角色") as HTMLSelectElement).value
    ).toBe("poisoner");
  });

  it("提交时把每个座位的选择组装成 kazaliReplacements", () => {
    const onConfirm = vi.fn();
    render(<KazaliSetupModal data={makeData({ onConfirm })} />);
    fireEvent.change(screen.getByLabelText("为 2 号选择爪牙角色"), {
      target: { value: "cerenovus" },
    });
    fireEvent.change(screen.getByLabelText("为 3 号选择爪牙角色"), {
      target: { value: "poisoner" },
    });
    fireEvent.click(screen.getByText("确认爪牙配置"));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith([
      { minionSeatId: 1, targetDemonId: "cerenovus" },
      { minionSeatId: 2, targetDemonId: "poisoner" },
    ]);
  });

  it("场上没有爪牙时给出明确提示且可确认空配置", () => {
    const onConfirm = vi.fn();
    render(
      <KazaliSetupModal data={makeData({ minionSeats: [], onConfirm })} />
    );
    expect(screen.getByText(/场上没有存活爪牙/)).toBeTruthy();
    fireEvent.click(screen.getByText("确认爪牙配置"));
    expect(onConfirm).toHaveBeenCalledWith([]);
  });

  it("取消时只调用 onCancel，不提交配置", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<KazaliSetupModal data={makeData({ onConfirm, onCancel })} />);
    fireEvent.click(screen.getByText("撤销本次行动"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
