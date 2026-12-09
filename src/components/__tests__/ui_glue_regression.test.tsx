// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Role, Seat } from "../../../app/data";
import { getInitialState } from "../../contexts/GameContext";
import {
  buildRestoreUpdatesFromSnapshot,
  createSnapshotFromState,
} from "../../utils/persistence";
import { GlobalPrivacyShield } from "../game/GlobalPrivacyShield";
import { InfoResultModal } from "../modals/InfoResultModal";
import { ModalWrapper } from "../modals/ModalWrapper";
import { NightActionConfirmModal } from "../modals/NightActionConfirmModal";
import { StorytellerDeathModal } from "../modals/StorytellerDeathModal";
import { VoteInputModalContent } from "../modals/VoteInputModal";

function mkSeat(
  id: number,
  role: Role,
  extra: Partial<Seat> & { masterId?: number } = {}
): Seat {
  return {
    id,
    role,
    charadeRole: null,
    isDead: false,
    isDrunk: false,
    isPoisoned: false,
    isProtected: false,
    protectedBy: null,
    isRedHerring: false,
    isFortuneTellerRedHerring: false,
    isSentenced: false,
    masterId: null,
    hasUsedSlayerAbility: false,
    hasUsedVirginAbility: false,
    isDemonSuccessor: false,
    hasGhostVote: true,
    isEvilConverted: false,
    statusDetails: [],
    statuses: [],
    voteCount: 0,
    isCandidate: false,
    ...extra,
  } as Seat;
}

function makeSeats(): Seat[] {
  return [
    mkSeat(0, { id: "chef", name: "厨师", type: "townsfolk" } as Role),
    mkSeat(1, { id: "butler", name: "管家", type: "outsider" } as Role, {
      masterId: 0,
    }),
    mkSeat(2, { id: "monk", name: "僧侣", type: "townsfolk" } as Role, {
      // 曾经是管家但后来变成僧侣且残留 masterId：不应误触发管家弃票逻辑
      masterId: 0,
    }),
    mkSeat(3, { id: "imp", name: "小恶魔", type: "demon" } as Role),
  ];
}

describe("UI-Glue 交互链路回归测试（覆盖弹窗链路/端口/防窥/状态持久化）", () => {
  afterEach(() => {
    cleanup();
  });

  it("1. VoteInputModal 确认计票不得提前清空 currentModal（防止覆盖枪手/维齐尔连环弹窗）", () => {
    const submitVotes = vi.fn();
    const setCurrentModal = vi.fn();
    const seats = makeSeats();

    render(
      <VoteInputModalContent
        voterId={3}
        seats={seats}
        submitVotes={submitVotes}
        setCurrentModal={setCurrentModal}
      />
    );

    // 勾选 3号（含残留 masterId 的僧侣，已非管家）计 1 票
    fireEvent.click(screen.getByText(/3号/));
    const confirmBtn = screen.getByRole("button", { name: /确认/ });
    fireEvent.click(confirmBtn);

    expect(submitVotes).toHaveBeenCalledTimes(1);
    expect(submitVotes).toHaveBeenCalledWith(1, [2]);
    // 关键断言：VoteInputModal 不得自行调用 setCurrentModal(null)，弹窗关闭由 submitVotes 统一编排
    expect(setCurrentModal).not.toHaveBeenCalled();
  });

  it("2. StorytellerDeathModal 取消/无人死亡返回 null（绝不能被 ?? 0 吞成击杀 1号），选 1号 返回 0", () => {
    const onConfirm = vi.fn();
    const seats = makeSeats();

    render(
      <StorytellerDeathModal
        isOpen={true}
        sourceId={3}
        seats={seats}
        onConfirm={onConfirm}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /本晚无人死亡/ }));
    expect(onConfirm).toHaveBeenLastCalledWith(null);

    fireEvent.click(screen.getByText("1号"));
    expect(onConfirm).toHaveBeenLastCalledWith(0);
  });

  it("3. GlobalPrivacyShield Portal 挂载至 document.body 且拒绝遮罩点击与 Spacebar 误解", () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <div style={{ transform: "scale(0.5)" }}>
        <GlobalPrivacyShield
          isActive={true}
          onDismiss={onDismiss}
          isNightPhase={true}
        />
      </div>
    );

    // Portal 目标是 document.body，不受祖先 scale container 限制
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.parentElement).toBe(document.body);
    expect(dialog?.getAttribute("aria-modal")).toBe("true");

    // 点击遮罩或按 Space 键都不能解除隐私遮罩
    fireEvent.click(dialog!);
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("4. InfoResultModal 渲染安全（无原始 Markdown 星号）且 hideClose/防误触生效", () => {
    const onConfirm = vi.fn();
    render(
      <InfoResultModal
        roleName="1号-厨师"
        resultText="邻座邪恶玩家对数：1"
        onConfirm={onConfirm}
        onModify={() => {}}
        storytellerFacing={true}
      />
    );

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    // 禁止出现裸 Markdown 语法
    expect(dialog?.textContent).not.toContain("**说书人专用**");
    expect(dialog?.textContent).toContain("说书人专用");
    // Escape 和右上角关闭均禁用，只有点击“确认结果”能推进
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "确认结果" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("5. NightActionConfirmModal 钩子顺序在 null ↔ 角色选择器 ↔ 目标选择 切换时不崩溃", () => {
    const seats = makeSeats();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const roleList = seats.map((s) => s.role!) as Role[];

    const { rerender } = render(
      <NightActionConfirmModal
        data={null}
        seats={seats}
        availableRoles={roleList}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    // 切换到洗脑师选角色态
    rerender(
      <NightActionConfirmModal
        data={{
          roleId: "cerenovus",
          roleName: "洗脑师",
          actionDescription: "选择一名玩家与疯狂角色",
          requiresRoleSelection: true,
          targetLimit: { min: 1, max: 1 },
          availableRoles: roleList,
          onConfirm,
          onCancel,
        }}
        seats={seats}
        availableRoles={roleList}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    expect(screen.getByText(/洗脑师 - 行动确认/)).toBeTruthy();

    // 切换回无需选目标的信息确认态
    rerender(
      <NightActionConfirmModal
        data={{
          roleId: "chef",
          roleName: "厨师",
          actionDescription: "展示昨晚邪恶邻居信息",
          targetLimit: { min: 0, max: 0 },
          onConfirm,
          onCancel,
        }}
        seats={seats}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    expect(screen.getByRole("button", { name: "确认执行" })).toBeTruthy();
  });

  it("6. ModalWrapper 单一 role=dialog 且 Escape 在允许关闭时正常触发", () => {
    const onClose = vi.fn();
    render(
      <ModalWrapper title="测试弹窗" onClose={onClose}>
        <div>弹窗正文</div>
      </ModalWrapper>
    );

    const dialogs = document.body.querySelectorAll('[role="dialog"]');
    expect(dialogs.length).toBe(1);
    expect(dialogs[0].getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("7. 快照保存与恢复（createSnapshotFromState -> buildRestoreUpdatesFromSnapshot）完整保留 Set/对象/日志并关闭弹窗", () => {
    const initial = getInitialState();
    const state = {
      ...initial,
      gamePhase: "day" as const,
      nightCount: 2,
      seats: makeSeats(),
      nominationRecords: {
        nominators: new Set<number>([0, 2]),
        nominees: new Set<number>([1]),
      },
      poChargeState: { 3: true },
      exileProposedToday: true,
      gameLogs: [
        { day: 1, phase: "firstNight" as const, message: "首夜日志", seq: 1, ts: 100 },
      ],
    };

    const snap = createSnapshotFromState(state as any, { maxHistory: 5 });
    const roundTripped = JSON.parse(JSON.stringify(snap));
    const updates = buildRestoreUpdatesFromSnapshot(
      {
        id: "rec_ui_glue",
        scriptName: "暗流涌动",
        playerCount: 4,
        startTime: 1000,
        duration: 120,
        status: "ongoing",
        snapshot: roundTripped,
        gameLogs: roundTripped.gameLogs,
      } as any,
      []
    );

    expect(updates).not.toBeNull();
    expect(updates?.nominationRecords?.nominators).toBeInstanceOf(Set);
    expect(Array.from(updates?.nominationRecords?.nominators ?? [])).toEqual([0, 2]);
    expect(Array.from(updates?.nominationRecords?.nominees ?? [])).toEqual([1]);
    expect(updates?.poChargeState).toEqual({ 3: true });
    expect(updates?.exileProposedToday).toBe(true);
    expect(updates?.fabledState).toBeDefined();
    expect(updates?.currentModal).toBeNull();
    expect(updates?.gameLogs).toHaveLength(1);
  });
});
