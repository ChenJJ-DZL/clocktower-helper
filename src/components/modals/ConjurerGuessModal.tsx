"use client";

import { useEffect, useMemo, useState } from "react";
import type { Seat } from "../../../app/data";
import { ModalWrapper } from "./ModalWrapper";

interface ConjurerGuessModalProps {
  seatId: number;
  seats: Seat[];
  onConfirm: (demonIds: number[], minionIds: number[]) => void;
  onCancel: () => void;
}

type GuessKind = "demon" | "minion";

/**
 * 戏法师（Alsaahir / conjurer）白天公开猜测面板。
 *
 * 官方：「每个白天，你可以公开进行一次谁是爪牙，谁是恶魔的猜测。
 *   如果你猜对，善良阵营获胜。」
 *
 * 规则口径：
 *   · 候选包含**已死亡**的非旅行者座位（官方提示：死亡玩家也需纳入猜测）；
 *   · 不需要猜中邪恶旅行者，故候选排除全部旅行者；
 *   · 每名玩家可标为「恶魔」或「爪牙」之一（两者互斥，再点一次取消）；
 *   · 判定与判胜唯一入口：`conjurer.ability` + `checkGameEnd(conjurerCorrectSeatId)`，
 *     本组件只负责收集玩家公开猜测，不自行判定。
 */
export function ConjurerGuessModal({
  seatId,
  seats,
  onConfirm,
  onCancel,
}: ConjurerGuessModalProps) {
  const candidates = useMemo(
    () =>
      seats
        .filter((s) => Boolean(s.role) && s.role?.type !== "traveler")
        .sort((a, b) => a.id - b.id),
    [seats]
  );

  const [guesses, setGuesses] = useState<Record<number, GuessKind>>({});

  useEffect(() => {
    setGuesses({});
  }, [seatId]);

  const toggle = (id: number, kind: GuessKind) => {
    setGuesses((prev) => {
      const next = { ...prev };
      if (next[id] === kind) {
        delete next[id];
      } else {
        next[id] = kind;
      }
      return next;
    });
  };

  const demonIds = Object.entries(guesses)
    .filter(([, k]) => k === "demon")
    .map(([id]) => Number(id));
  const minionIds = Object.entries(guesses)
    .filter(([, k]) => k === "minion")
    .map(([id]) => Number(id));
  const totalPicked = demonIds.length + minionIds.length;

  return (
    <ModalWrapper
      title="🎩 戏法师 · 公开猜测恶魔与爪牙"
      onClose={onCancel}
      widthRatio={0.94}
      footer={
        <div className="flex gap-4 w-full justify-center">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 max-w-xs py-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold transition"
          >
            取消
          </button>
          <button
            type="button"
            data-testid="conjurer-guess-confirm"
            disabled={totalPicked === 0}
            onClick={() => onConfirm(demonIds, minionIds)}
            className="flex-1 max-w-xs py-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black shadow-lg transition"
          >
            确认公开猜测（{totalPicked} 人）
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 w-full text-slate-100">
        <div className="text-sm text-slate-300 bg-slate-800/60 border border-white/5 rounded-xl p-3 leading-relaxed">
          {seatId + 1}
          号【戏法师】公开猜测：请为场上每名恶魔与爪牙指定对应身份（含已死亡及善良阵营恶魔/爪牙，不含邪恶镇民/外来者与旅行者）。
          一次性猜中全部恶魔与爪牙时善良阵营获胜。
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
          {candidates.map((s) => {
            const kind = guesses[s.id];
            return (
              <div
                key={s.id}
                data-testid={`conjurer-guess-row-${s.id}`}
                className={`rounded-xl border p-2.5 flex flex-col gap-2 ${
                  kind === "demon"
                    ? "border-red-400 bg-red-950/40"
                    : kind === "minion"
                      ? "border-amber-400 bg-amber-950/30"
                      : "border-slate-700 bg-slate-800/70"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-base text-white">
                    {s.id + 1}号
                  </span>
                  {s.isDead && (
                    <span className="text-xs text-slate-400">已死亡</span>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid={`conjurer-demon-${s.id}`}
                    onClick={() => toggle(s.id, "demon")}
                    className={`flex-1 py-1.5 rounded-lg text-sm font-bold transition ${
                      kind === "demon"
                        ? "bg-red-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                  >
                    恶魔
                  </button>
                  <button
                    type="button"
                    data-testid={`conjurer-minion-${s.id}`}
                    onClick={() => toggle(s.id, "minion")}
                    className={`flex-1 py-1.5 rounded-lg text-sm font-bold transition ${
                      kind === "minion"
                        ? "bg-amber-600 text-white"
                        : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                    }`}
                  >
                    爪牙
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ModalWrapper>
  );
}
