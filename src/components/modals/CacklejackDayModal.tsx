"use client";

import { useMemo, useState } from "react";
import { roles } from "../../../app/data";
import { useGameActions } from "../../contexts/GameActionsContext";
import { gameActions, useGameContext } from "../../contexts/GameContext";
import {
  canCacklejackReplaceTonight,
  isCacklejackProtectedSeat,
} from "../../utils/travelerHooks";
import { ModalWrapper } from "./ModalWrapper";

/**
 * CacklejackDayModal —— 笑匠（Cacklejack，官方实验旅行者）操作面板。
 *
 * 官方原文：
 *   ①「每个白天，你要选择一名玩家：一名其他玩家会在当晚改变角色。」
 *     —— 该玩家获得「不是我」标记，**当晚**免疫换角（跨夜自动失效）。
 *   ②「除首个夜晚外每个夜晚，说书人选择另一名玩家…将其角色替换为另一
 *     在场或不在场角色」—— 新角色以全新实例进场（若当晚有行动可入夜序）。
 *
 * 落地口径：
 *   · 换角走 `applyRoleKeepingAlignment`：**角色变、阵营不变**（官方通用规则）；
 *   · 判据全部来自 `travelerHooks.ts`（第 2 夜起 / 免疫座位 / 每夜一次由 reducer 闩锁）。
 */
export function CacklejackDayModal({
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
  const safeSeatId = choices?.cacklejackSafeSeatId ?? null;
  const safeNight = choices?.cacklejackSafeNight ?? null;
  const replacedThisNight = choices?.cacklejackChangedNight === nightCount;

  const [targetSeatId, setTargetSeatId] = useState<number | null>(null);
  const [roleId, setRoleId] = useState<string>("");

  const replacementPool = useMemo(
    () =>
      roles
        .filter((r) => r.type !== "fabled" && r.type !== "traveler")
        .slice()
        .sort((a, b) =>
          `${a.type}-${a.name}`.localeCompare(`${b.type}-${b.name}`)
        ),
    []
  );

  const canReplace = canCacklejackReplaceTonight(nightCount);

  return (
    <ModalWrapper
      title="🤡 笑匠 · 白天免疫与夜间换角"
      onClose={onClose}
      widthRatio={0.76}
      autoHeight
    >
      <div className="flex flex-col gap-5 p-5 text-white">
        <div className="rounded-xl border border-fuchsia-600/40 bg-fuchsia-900/20 px-4 py-3 text-sm leading-relaxed text-fuchsia-100">
          ① 每个白天选一名玩家贴「不是我」标记 —— 该玩家 <b>当晚</b> 免疫换角（跨夜自动失效）。
          <br />② 除首个夜晚外每个夜晚，说书人可选<b>另一名</b>玩家，把其角色替换为任意在场/不在场角色
          （角色变、<b>阵营不变</b>）。
        </div>

        <div>
          <div className="mb-2 text-xs font-bold text-slate-400">
            ① 白天「不是我」免疫标记（当前：{safeSeatId === null ? "无" : `${safeSeatId + 1}号`}
            {safeNight !== null && safeNight === nightCount ? "（本夜生效）" : ""}）
          </div>
          <div className="flex flex-wrap gap-2">
            {(state.seats ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() =>
                  dispatch(
                    gameActions.setCacklejackSafe(
                      safeSeatId === s.id ? null : s.id,
                      nightCount
                    )
                  )
                }
                className={`px-3 py-1.5 rounded-lg border text-sm font-bold transition-colors cursor-pointer ${
                  safeSeatId === s.id
                    ? "border-fuchsia-400 bg-fuchsia-500/25 text-fuchsia-100"
                    : "border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/60"
                }`}
                title="再次点击可清除标记"
              >
                {s.id + 1}号{s.isDead ? "（已死）" : ""}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-white/10 pt-4">
          <div className="mb-2 text-xs font-bold text-slate-400">
            ② 夜间换角（第 2 夜起 / 每夜一次）
            {replacedThisNight && (
              <span className="ml-2 text-rose-300">本夜已换过</span>
            )}
            {!canReplace && (
              <span className="ml-2 text-amber-300">
                当前第 {nightCount} 夜：首个夜晚不可换角
              </span>
            )}
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            {(state.seats ?? []).map((s) => {
              // 判据唯一收口：isCacklejackProtectedSeat（同夜 + 同座 ⇒ 免疫）
              const isProtected = isCacklejackProtectedSeat(
                safeSeatId,
                safeNight,
                s.id,
                nightCount
              );
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={isProtected || replacedThisNight || !canReplace}
                  onClick={() => setTargetSeatId(s.id)}
                  className={`px-3 py-1.5 rounded-lg border text-sm font-bold transition-colors ${
                    targetSeatId === s.id
                      ? "border-fuchsia-400 bg-fuchsia-500/25 text-fuchsia-100"
                      : "border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/60"
                  } ${isProtected ? "opacity-40 cursor-not-allowed line-through" : "cursor-pointer"}`}
                  title={isProtected ? "该玩家本夜被「不是我」标记，不可换角" : undefined}
                >
                  {s.id + 1}号{s.isDead ? "（已死）" : ""}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-sm text-slate-200 focus:outline-none focus:border-fuchsia-500"
            >
              <option value="">选择新角色…</option>
              {replacementPool.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}（{r.type}）
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={
                targetSeatId === null ||
                !roleId ||
                replacedThisNight ||
                !canReplace
              }
              onClick={() => {
                if (targetSeatId === null || !roleId) return;
                const role = replacementPool.find((r) => r.id === roleId);
                if (!role) return;
                dispatch(
                  gameActions.replaceRoleByCacklejack(
                    targetSeatId,
                    role,
                    nightCount
                  )
                );
                actions.addLog?.({
                  day: nightCount,
                  phase: state.gamePhase,
                  message: `🤡 笑匠：${targetSeatId + 1}号的角色被替换为【${role.name}】（阵营不变）`,
                } as any);
                setTargetSeatId(null);
                setRoleId("");
              }}
              className="px-5 py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              确认换角
            </button>
          </div>
        </div>
      </div>
    </ModalWrapper>
  );
}
