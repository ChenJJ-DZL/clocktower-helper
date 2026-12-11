"use client";

import { useMemo } from "react";
import { useGameActions } from "../../contexts/GameActionsContext";
import { gameActions, useGameContext } from "../../contexts/GameContext";
import {
  isTravelerEvil,
  listAliveTravelerSlots,
  pickGnomeAmigoCandidates,
} from "../../utils/travelerHooks";
import { ModalWrapper } from "./ModalWrapper";

/**
 * GnomeAmigoModal —— 侏儒（Gnome，官方实验旅行者）入场同伴指定面板。
 *
 * 官方原文：「当你加入游戏时，所有玩家会得知一名与你阵营相同的玩家。
 *   每当他被提名时，你可以杀死提名者。」
 *
 * 落地口径：
 *   · 候选 = 与侏儒**同阵营**的存活座位（判据 `pickGnomeAmigoCandidates`，
 *     阵营读 `travelerAlignments` 的侏儒槽位，禁止走 seat 系判据）；
 *   · 确认后写日志公开宣布（官方：所有玩家会得知）；
 *   · 提名拦截在 `GameStage` 提名流里（判据 `shouldGnomeKillNominator`）。
 */
export function GnomeAmigoModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { state, dispatch } = useGameContext();
  const actions = useGameActions();

  const gnomeSlot = useMemo(
    () =>
      listAliveTravelerSlots(state.travelers).find(
        (t) => t.role.id === "gnome"
      ) ?? null,
    [state.travelers]
  );
  const gnomeIsEvil = gnomeSlot
    ? isTravelerEvil(state.travelerAlignments, gnomeSlot.index)
    : false;

  const candidates = useMemo(
    () => pickGnomeAmigoCandidates(state.seats ?? [], gnomeIsEvil),
    [state.seats, gnomeIsEvil]
  );

  const current = state.travelerHookChoices?.gnomeAmigoSeatId ?? null;

  if (!open) return null;

  return (
    <ModalWrapper
      title="🧙 侏儒 · 入场同伴指定"
      onClose={onClose}
      widthRatio={0.7}
      autoHeight
    >
      <div className="flex flex-col gap-4 p-5 text-white">
        <div className="rounded-xl border border-emerald-600/40 bg-emerald-900/20 px-4 py-3 text-sm leading-relaxed text-emerald-100">
          官方：当你加入游戏时，所有玩家会得知一名<b>与你阵营相同</b>的玩家。
          每当他被提名时，你可以杀死提名者（提名与投票照常继续）。
          <div className="mt-2 text-xs text-emerald-200/80">
            当前侏儒阵营：{gnomeIsEvil ? "邪恶" : "善良"} ｜ 同伴：
            {current === null ? "未指定" : ` ${current + 1}号`}
          </div>
        </div>

        <div>
          <div className="mb-2 text-xs font-bold text-slate-400">
            同阵营存活候选（点击指定；再次点击当前同伴可清除）
          </div>
          <div className="flex flex-wrap gap-2">
            {candidates.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (current === s.id) {
                    dispatch(gameActions.setGnomeAmigo(null));
                    actions.addLog?.({
                      day: state.nightCount ?? 0,
                      phase: state.gamePhase,
                      message: `🧙 侏儒同伴标记已清除（原 ${s.id + 1}号）`,
                    } as any);
                    return;
                  }
                  dispatch(gameActions.setGnomeAmigo(s.id));
                  actions.addLog?.({
                    day: state.nightCount ?? 0,
                    phase: state.gamePhase,
                    message: `🧙 【公告】侏儒与 ${s.id + 1}号玩家同阵营（同伴）`,
                  } as any);
                }}
                className={`px-4 py-2 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                  current === s.id
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                    : "border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/60"
                }`}
              >
                {s.id + 1}号{s.playerName ? `（${s.playerName}）` : ""}
              </button>
            ))}
          </div>
          {candidates.length === 0 && (
            <div className="text-sm text-slate-400">
              没有同阵营的存活玩家可选。
            </div>
          )}
        </div>
      </div>
    </ModalWrapper>
  );
}
