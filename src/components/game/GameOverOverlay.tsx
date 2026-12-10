import { useCallback, useEffect, useState } from "react";
import { useGameActions } from "../../contexts/GameActionsContext";
import { useGameState } from "../../hooks/useGameState";
import { inferWinnerFromReason } from "../../utils/winReasonInference";
import { ModalWrapper } from "../modals/ModalWrapper";

export function GameOverOverlay() {
  const gameState = useGameState();
  const actions = useGameActions();

  const { gamePhase, winResult, winReason, selectedScript, currentModal } =
    gameState;
  const effectiveWinResult =
    winResult ??
    (gamePhase === "gameOver"
      ? inferWinnerFromReason(winReason)
      : null);

  const [exporting, setExporting] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // 当游戏阶段新变为 gameOver 或显式打开 GAME_OVER 弹窗时，重置 dismissed
  useEffect(() => {
    if (currentModal?.type === "GAME_OVER") {
      setDismissed(false);
    }
    if (gamePhase !== "gameOver") {
      setDismissed(false);
    }
  }, [gamePhase, currentModal]);

  const handleClose = useCallback(() => {
    setDismissed(true);
    if (currentModal?.type === "GAME_OVER") {
      actions.setCurrentModal(null);
    }
  }, [currentModal, actions]);

  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const { exportReviewAsImage } = await import("../../utils/exportReview");
      // 捕获复盘弹窗内容（先打开复盘弹窗再导出）
      actions.setCurrentModal({ type: "REVIEW", data: null });
      // 等待 ReviewModal 挂载到 DOM（避免固定延迟竞态）
      let el: HTMLElement | null = null;
      for (let i = 0; i < 30; i++) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve())
        );
        el =
          (document.querySelector('[data-review-export="true"]') as HTMLElement) ||
          (document.querySelector('[role="dialog"]') as HTMLElement);
        if (el) break;
      }
      if (el) {
        await exportReviewAsImage({
          targetElement: el,
          scriptName: selectedScript?.name || "对局复盘",
          winResult: effectiveWinResult,
          scale: window.devicePixelRatio > 1 ? 2 : 1,
        });
      }
    } catch (e) {
      console.error("导出失败:", e);
    } finally {
      setExporting(false);
    }
  }, [actions, selectedScript, winResult]);

  const isVisible =
    currentModal?.type === "GAME_OVER" ||
    (gamePhase === "gameOver" && !dismissed);

  if (!isVisible) return null;

  const isGood = effectiveWinResult?.toLowerCase() === "good";
  const isEvil = effectiveWinResult?.toLowerCase() === "evil";

  const winTitle = isGood
    ? "🏆 游戏结束 · 善良阵营获胜！"
    : isEvil
      ? "👿 游戏结束 · 邪恶阵营获胜！"
      : "👑 游戏结束";

  return (
    <ModalWrapper
      title={winTitle}
      onClose={handleClose}
      className="max-w-2xl"
      footer={
        <div className="flex flex-col sm:flex-row gap-3.5 w-full justify-between items-center">
          <button
            type="button"
            onClick={handleClose}
            className="w-full sm:w-auto px-6 py-3.5 rounded-2xl border border-white/20 text-slate-200 hover:text-white hover:bg-white/10 text-base sm:text-lg font-bold transition cursor-pointer active:scale-95"
          >
            返回查看棋盘
          </button>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="px-6 py-3.5 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-black text-base sm:text-lg transition shadow-lg shadow-amber-600/30 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-95"
            >
              <span>{exporting ? "⏳" : "📸"}</span>
              <span>{exporting ? "导出中..." : "导出长图"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                actions.setCurrentModal({ type: "REVIEW", data: null });
              }}
              className="px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-base sm:text-lg transition shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 cursor-pointer active:scale-95"
            >
              <span>📊</span>
              <span>本局复盘</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                if (actions.handleNewGame) {
                  actions.handleNewGame();
                } else if (actions.handleRestart) {
                  actions.handleRestart();
                }
              }}
              className="px-8 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-base sm:text-lg transition shadow-lg shadow-emerald-500/30 flex items-center justify-center gap-2 cursor-pointer active:scale-95"
            >
              <span>🔄</span>
              <span>再来一局</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6 py-4 text-center my-auto w-full">
        {/* 获胜主徽章与图标 */}
        <div className="flex flex-col items-center justify-center space-y-4">
          <div className="text-7xl sm:text-8xl md:text-9xl animate-bounce">
            {isGood ? "🏆" : isEvil ? "👿" : "👑"}
          </div>
          <div
            className={`text-3xl sm:text-5xl md:text-6xl font-black ${
              isGood
                ? "text-blue-400 drop-shadow-[0_0_25px_rgba(59,130,246,0.7)]"
                : isEvil
                  ? "text-red-400 drop-shadow-[0_0_25px_rgba(239,68,68,0.7)]"
                  : "text-amber-300"
            }`}
          >
            {isGood
              ? "善良阵营取得最终胜利！"
              : isEvil
                ? "邪恶阵营取得最终胜利！"
                : "本局游戏已结束"}
          </div>
        </div>
        {/* 胜利依据卡片 */}
        <div className="p-5 sm:p-6 rounded-2xl bg-slate-800/80 border border-white/10 space-y-3 text-left max-w-3xl mx-auto shadow-xl">
          <div className="flex items-center gap-2 text-base sm:text-lg font-bold text-slate-300">
            <span>⚖️</span>
            <span>胜利依据</span>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-slate-100 pl-6 leading-relaxed">
            {winReason ||
              (isGood
                ? "所有恶魔已被消灭"
                : isEvil
                  ? "邪恶阵营达成了胜利条件"
                  : "对局已结束")}
          </p>
          {/**
           * ⚠️ 2026-10-23 修复「弹窗自相矛盾地宣告阵营胜负」（本项目第 5 次踩同一坑）：
           *   原判据只有 `winReason?.includes("猎手")`，文案却**恒定**写
           *   「…游戏立即结束并由善良阵营获胜」。两种情形会立刻打脸：
           *     ① 镜像双子双方存活时，即使恶魔被猎手击杀，**游戏也会继续**
           *        （`app/gameLogic.ts` 有该阻挡，本页标题此时也不会是善良获胜）；
           *     ② 上方的 `winReason` 由 `terminalRules` 判定，可能与这句话指向不同阵营
           *        ⇒ 同一张卡片里「胜利依据」与「💡提示」互相矛盾。
           *   修法与 X02 批 3a 对 `SHOOT_RESULT` 的处理一致：**只陈述能力结果**
           *   （猎手击杀了恶魔），阵营胜负一律以本页标题/主徽章（`isGood`）为准，
           *   且加 `isGood` 门控 —— 邪恶获胜时绝不显示这句。
           */}
          {isGood && winReason?.includes("猎手") && (
            <p className="text-sm sm:text-base text-amber-300/90 pl-6 font-medium">
              💡 猎手成功击杀了恶魔（胜负以上方结算为准）。
            </p>
          )}
        </div>
      </div>
    </ModalWrapper>
  );
}
