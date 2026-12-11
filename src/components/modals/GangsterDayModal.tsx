"use client";

import { useMemo } from "react";
import { useGameActions } from "../../contexts/GameActionsContext";
import { gameActions, useGameContext } from "../../contexts/GameContext";
import { isSeatAlive } from "../../utils/seatAlive";
import {
  canGangsterUseToday,
  resolveGangsterAliveNeighbors,
} from "../../utils/travelerHooks";
import { ModalWrapper } from "./ModalWrapper";

/**
 * GangsterDayModal —— 黑帮（Gangster，官方实验旅行者）的白天裁定面板。
 *
 * 官方原文：「每个白天限一次，你可以杀死与你邻近的两名存活的玩家中的一名，
 *   但需要另一边那个存活的玩家同意。」
 *
 * 落地口径：
 *   · 旅行者**不占 seats** ⇒ 由说书人指定「物理锚点座位」，再用纯函数
 *     `resolveGangsterAliveNeighbors` 跳过死者取顺时针/逆时针最近存活玩家；
 *   · 双方意向四档：仅 A 同意（杀 B）/ 仅 B 同意（杀 A）/ 双方同意（黑帮二选一）/
 *     双方拒绝（不杀人，但仍**消耗当日次数** —— 官方「一旦征求意见，当日不可再次使用」）；
 *   · 死亡统一走 `killPlayer` 咽喉（保护/终局/红唇女郎继任全部生效）。
 */
export function GangsterDayModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { state, dispatch } = useGameContext();
  const actions = useGameActions();
  const nightCount = state.nightCount ?? 0;
  const choices = state.travelerHookChoices;
  const anchorSeatId = choices?.gangsterAnchorSeatId ?? null;
  const usedToday = !canGangsterUseToday(
    choices?.gangsterUsedNight,
    nightCount
  );

  const aliveSeats = useMemo(
    () => (state.seats ?? []).filter((s) => isSeatAlive(s)),
    [state.seats]
  );

  const neighbors = useMemo(
    () =>
      anchorSeatId === null
        ? null
        : resolveGangsterAliveNeighbors(state.seats ?? [], anchorSeatId),
    [state.seats, anchorSeatId]
  );

  const kill = (victimId: number | null, label: string) => {
    if (victimId === null || usedToday) return;
    dispatch(gameActions.markGangsterKilled(nightCount));
    actions.killPlayer(victimId, { source: "ability" });
    actions.addLog?.({
      day: nightCount,
      phase: state.gamePhase,
      message: `🤝 黑帮发动能力（${label}）：${victimId + 1}号死亡；本白天不可再次使用`,
    } as any);
    onClose();
  };

  const aLabel = neighbors ? `${neighbors.clockwiseId + 1}号` : "—";
  const bLabel = neighbors ? `${neighbors.counterClockwiseId + 1}号` : "—";

  return (
    <ModalWrapper
      title="🤝 黑帮 · 白天裁定（每个白天限一次）"
      onClose={onClose}
      widthRatio={0.72}
      autoHeight
    >
      <div className="flex flex-col gap-4 p-5 text-white">
        <div className="rounded-xl border border-amber-600/40 bg-amber-900/25 px-4 py-3 text-sm leading-relaxed text-amber-100">
          官方：每个白天限一次，你可以杀死与你邻近的两名存活玩家中的一名，但需要
          <b> 另一边那个存活的玩家同意</b>。旅行者不占座位，请先指定黑帮的物理锚点座位。
          {usedToday && (
            <div className="mt-2 font-bold text-amber-300">
              ⛔ 本白天已使用过（每白天一次）
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 text-xs font-bold text-slate-400">
            ① 锚点座位（黑帮所在位置）
          </div>
          <div className="flex flex-wrap gap-2">
            {aliveSeats.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={usedToday}
                onClick={() =>
                  dispatch(gameActions.setGangsterAnchor(s.id))
                }
                className={`px-3 py-1.5 rounded-lg border text-sm font-bold transition-colors ${
                  anchorSeatId === s.id
                    ? "border-amber-400 bg-amber-500/25 text-amber-100"
                    : "border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/60"
                } ${usedToday ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
              >
                {s.id + 1}号
              </button>
            ))}
          </div>
        </div>

        {neighbors ? (
          <div className="flex flex-col gap-3">
            <div className="text-sm text-slate-300">
              ② 两侧最近存活邻座：
              <b className="text-amber-200"> 顺时针 {aLabel}</b> ｜
              <b className="text-amber-200"> 逆时针 {bLabel}</b>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={usedToday}
                onClick={() =>
                  kill(
                    neighbors.counterClockwiseId,
                    `顺时针 ${aLabel} 同意 → 杀死逆时针 ${bLabel}`
                  )
                }
                className="px-4 py-3 rounded-xl border border-amber-500/50 bg-amber-600/20 text-amber-100 font-bold text-sm hover:bg-amber-600/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                仅 {aLabel} 同意 → 杀死 {bLabel}
              </button>
              <button
                type="button"
                disabled={usedToday}
                onClick={() =>
                  kill(
                    neighbors.clockwiseId,
                    `逆时针 ${bLabel} 同意 → 杀死顺时针 ${aLabel}`
                  )
                }
                className="px-4 py-3 rounded-xl border border-amber-500/50 bg-amber-600/20 text-amber-100 font-bold text-sm hover:bg-amber-600/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                仅 {bLabel} 同意 → 杀死 {aLabel}
              </button>
              <button
                type="button"
                disabled={usedToday}
                onClick={() =>
                  kill(neighbors.clockwiseId, `双方同意，黑帮选择杀死 ${aLabel}`)
                }
                className="px-4 py-3 rounded-xl border border-rose-400/50 bg-rose-600/20 text-rose-100 font-bold text-sm hover:bg-rose-600/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                双方同意 → 黑帮杀死 {aLabel}
              </button>
              <button
                type="button"
                disabled={usedToday}
                onClick={() =>
                  kill(
                    neighbors.counterClockwiseId,
                    `双方同意，黑帮选择杀死 ${bLabel}`
                  )
                }
                className="px-4 py-3 rounded-xl border border-rose-400/50 bg-rose-600/20 text-rose-100 font-bold text-sm hover:bg-rose-600/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                双方同意 → 黑帮杀死 {bLabel}
              </button>
            </div>
            <button
              type="button"
              disabled={usedToday}
              onClick={() => {
                if (usedToday) return;
                dispatch(gameActions.markGangsterKilled(nightCount));
                actions.addLog?.({
                  day: nightCount,
                  phase: state.gamePhase,
                  message:
                    "🤝 黑帮已征求意见但双方拒绝：本白天不杀人，且次数已消耗",
                } as any);
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl border border-white/20 bg-slate-800/70 text-slate-200 font-bold text-sm hover:bg-slate-700/70 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              双方拒绝（不杀人，当日次数同样消耗）
            </button>
          </div>
        ) : (
          <div className="text-sm text-slate-400">
            请选择锚点座位；场上至少需要 3 名存活玩家且锚点两侧各有 1 名存活邻座。
          </div>
        )}
      </div>
    </ModalWrapper>
  );
}
