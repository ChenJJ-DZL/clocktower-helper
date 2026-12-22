import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
} from "react";
import type { GamePhase, Role, Seat } from "@/app/data";
import type { GameAction } from "@/app/gameLogic";
import { processGameEvent } from "@/app/gameLogic";
import { isPlayerEvil } from "../../app/gameLogic";
import { applyActorVictoryFlip } from "../utils/actorVictory";
import { FABLED_SEAT_ID } from "../utils/fabledLock";
import {
  computeIsPoisoned,
  hasExecutionProof,
  hasTeaLadyProtection,
  isBaristaCleared,
} from "../utils/gameRules";
import { getScriptSpecialRules } from "../utils/scriptSpecialRules";
import { isSeatDead } from "../utils/seatAlive";
import { isSeatDisabled } from "../utils/seatDisabled";
import type { TravelerAlignments } from "../utils/travelerSlots";

export interface SpecialWinRuntime {
  goodExecutionsCount: number;
  fearmongerTargetId: number | null;
  fearmongerNominated: boolean;
  storytellerExecuted: boolean;
}

export function useLogicDispatcher(
  seats: Seat[],
  // 需支持函数式更新：checkGameOver 内用 setSeats((prev) => ...) 读取最新座位判定胜负
  setSeats: Dispatch<SetStateAction<Seat[]>>,
  gamePhase: GamePhase,
  setGamePhase: (p: GamePhase) => void,
  addLog: (msg: string | { message: string; summary?: string }) => void,
  setWinResult: (r: "good" | "evil" | null) => void,
  setWinReason: (reason: string) => void,
  setCurrentModal: (m: any) => void,
  setExecutedPlayerId: (id: number | null) => void,
  setTodayExecutedId: (id: number | null) => void,
  setCurrentDuskExecution: (id: number | null) => void,
  setHasExecutedThisDay: (b: boolean) => void,
  isVortoxWorld: boolean,
  setVictorySnapshot: (seats: Seat[]) => void,
  evilTwinPair?: { evilId: number; goodId: number } | null,
  /**
   * ⭐ 2026-09-22 新增：剧本级特殊规则判据所需的两项输入
   *   （「游园惊梦」的"固定天数后自动获胜"，见 `utils/scriptSpecialRules.ts`）。
   */
  selectedScript?: { specialRules?: unknown } | null,
  nightCount?: number,
  /**
   * ⭐ 2026-10-21：主谋「额外一夜一昼」状态写入口。
   *
   * 🔴 修复的缺陷：`mastermindFinalDay` 此前**只有 `setMastermindFinalDay(null)`**，
   *   从来没有任何地方把它设为 `{active:true}` ⇒ 额外一天永远不被标记，
   *   「那个白天有人被处决则其阵营落败」这条官方规则完全没生效。
   *
   * 可选参数：不传则退化为旧行为（不标记），避免影响其他调用方/测试。
   */
  setMastermindFinalDay?: (v: { active: boolean; triggeredAtNight: number } | null) => void,
  /**
   * 🧠 2026-10-22：主谋「额外一夜一昼」状态的**读取镜像**（必需，不是可选）。
   *
   * 🔴 为什么必须读（探针实锤，S04 处决普卡）：
   *   同一动作里判胜被触发**两次**——
   *     ① `logicDispatch` 处理 `EXECUTE_PLAYER` 时，`checkGameEnd` 拿到
   *        `executedId` = 恶魔、`lastAction="execution"`，但**调用方没传**
   *        `isMastermindActive` ⇒ 主谋分支不命中 ⇒ 直接判「恶魔已被彻底消灭」；
   *     ② `checkGameOver` 再判时已经晚了（相位已切 gameOver、弹窗被覆盖）。
   *   实测快照：`mastermindFinalDay:{active:true}` 与 `winResult:"good"` **同时存在**。
   *
   * 必须用 ref 而不是 state：写入与后续判胜在**同一 tick**，`useCallback` 闭包里的
   *   `mastermindFinalDay` 仍是 `null` ⇒ 守卫失效（第一版守卫无效的真因）。
   *
   * ⚠️ 位置固定在 `sharedSeatsRef` **之前**：`status_details_contract` 棘轮要求
   *   「调 useLogicDispatcher 时最后一个实参必须是共享 seatsRef」，别调换。
   */
  mastermindFinalDayRef?: { current: { active: boolean; triggeredAtNight?: number } | null },
  /**
   * 🐋👁️🛐 P1-5 特殊判胜状态（利维坦 / 恐惧之灵 / 无神论者）：
   *   ref 保证同一 tick 内的写入能立刻被判胜读取；patch 负责同步落库到 GameState。
   */
  specialWinRef?: { current: SpecialWinRuntime },
  patchSpecialWin?: (patch: Partial<SpecialWinRuntime>) => void,
  travelers?: (Role | null)[] | null,
  travelerAlignments?: TravelerAlignments,
  /**
   * 🔴 2026-10-21：**共享座位镜像**（可选）。
   *
   * 为什么需要（真实缺陷，贞洁者 E2E 实测抓到）：
   *   本 hook 曾自己维护一份 `seatsRef`，在**渲染期**同步 `seats` prop。
   *   而 `useDayActions` 是先 `commitSeats(updatedSeats)`（控制器那一份 ref 立刻更新），
   *   紧接着调用 `checkGameOver(...)`。此时本 hook 的 ref 仍是**上一帧**的座位
   *   ⇒ `checkGameOver` 按旧座位判定后 `commitSeats(snapshot.seats)` 把**旧数组写回**
   *   ⇒ 刚刚落库的「贞洁者处决提名者」被抹掉：
   *     · 座位 `isDead` 从 true 变回 false（死亡丢失）；
   *     · `hasUsedVirginAbility` 也被回滚（技能可重复触发）；
   *     · 只有 `executedPlayerId / todayExecutedId` 这两个标量活下来。
   *   这类「两份 ref 各自同步」必然分叉 —— 修法是**只留一份**：由调用方把
   *   `useGameController` 的 `seatsRef` 传进来，两边读写同一对象。
   */
  sharedSeatsRef?: { current: Seat[] }
) {
  const victoryRef = useRef<{ winner: "good" | "evil"; reason: string } | null>(
    null
  );
  const executedTodayRef = useRef<number | null>(null);

  /** 组装所有判胜入口共用的外部上下文（P1-5） */
  const buildSpecialWinContext = (
    seatsForCheck: Seat[],
    nightCountForCheck: number
  ) => {
    const runtime = specialWinRef?.current ?? {
      goodExecutionsCount: 0,
      fearmongerTargetId: null,
      fearmongerNominated: false,
      storytellerExecuted: false,
    };
    // 利维坦：第 N 个白天**结束并进入第 N+1 夜**后才完成第 N 天（nightCount - 1）。
    // 白天/黄昏进行中（如第 5 天仍处于 day/dusk 且 nightCount=5）尚未结束当天，不得提前判负。
    const leviathanDay = Math.max(0, nightCountForCheck - 1);
    return {
      isVortoxWorld,
      evilTwinPair,
      scriptSpecialRules: getScriptSpecialRules(selectedScript),
      nightCount: nightCountForCheck,
      leviathanDay,
      goodExecutionsCount: runtime.goodExecutionsCount,
      fearmongerTargetId: runtime.fearmongerTargetId,
      fearmongerNominated: runtime.fearmongerNominated,
      storytellerExecuted: runtime.storytellerExecuted,
      atheistPresent: seatsForCheck.some((s) => s.role?.id === "atheist"),
      travelers: travelers ?? null,
      travelerAlignments: travelerAlignments ?? null,
    };
  };

  useEffect(() => {
    if (gamePhase === "day" || gamePhase === "firstNight") {
      executedTodayRef.current = null;
    }
  }, [gamePhase]);

  /**
   * 🔴 2026-10-21：座位真值的**同步镜像** —— 把「副作用」从 `setSeats(updater)` 里救出来。
   *
   * 背景（实测证据，游园惊梦 5 人局 seed=91008）：
   *   旧实现把 `addLog / setWinResult / setGamePhase("gameOver") / setCurrentModal`
   *   **全部写在 `setSeats(prev => { ... })` 的 updater 内部**。updater 属于 React
   *   的**渲染期**执行路径，React 允许它被**多次调用或整体丢弃**（并发渲染 / 紧急更新
   *   打断），因此在里面 dispatch 其它状态是未定义行为。
   *
   *   症状：第 3 个白天「存活 ≤ 2」判出邪恶胜 ⇒ `setWinResult("evil")` 生效了，
   *   但同一批的 `setGamePhase("gameOver")` 被丢弃 ⇒ 状态机成了
   *   「已有胜负 + 阶段仍是 day」的诡异中间态：
   *     · HUD 显示「第 4 天」而不是「邪恶阵营胜利」；
   *     · 快照保存 effect 的 `!winResult` 门禁把写入整段掐断（快照冻结在第 3 夜）；
   *     · 剧本级自动获胜 effect 被 `victoryRef` 挡住 ⇒ 永不触发。
   *
   * 修法：用 `seatsRef` 同步镜像最新座位，`processGameEvent` 与胜负判定都在
   *   **普通函数体**里算完，副作用按常规 dispatch 发出，最后才把座位一次性写入。
   *   同一 tick 内连续 dispatch 也能看到彼此的写入（commitSeats 会同步更新 ref），
   *   语义不比原来的函数式更新弱。
   */
  const localSeatsRef = useRef<Seat[]>(seats);
  // 兼容旧调用方（未传共享镜像）：本 hook 在渲染期自同步；
  // 传了共享镜像时，同步责任在 useGameController（同一份 ref，勿重复写）。
  if (!sharedSeatsRef) localSeatsRef.current = seats;
  const seatsRef = sharedSeatsRef ?? localSeatsRef;
  const commitSeats = useCallback(
    (next: Seat[]) => {
      seatsRef.current = next;
      setSeats(next);
    },
    [setSeats]
  );

  const logicDispatch = useCallback(
    (action: GameAction) => {
      if (victoryRef.current && action.type !== "CHECK_GAME_OVER") {
        console.warn("Game already over. Ignoring action:", action.type);
        return;
      }

      // ⚠️ 不在 updater 里做任何副作用（见 seatsRef 注释）
      const preSeats = seatsRef.current;
      // P1-5：处决路径的判胜上下文（EXECUTE_PLAYER 分支此前完全没有 externalContext）
      const preCtx = buildSpecialWinContext(preSeats, nightCount ?? 0);
      let pendingWinPatch: Partial<SpecialWinRuntime> | null = null;
      if (action.type === "EXECUTE_PLAYER") {
        const target = preSeats.find((s) => s.id === action.targetId);
        // 🐋 利维坦：已死玩家（M-02 再次处决）不重复计数；利维坦自身醉毒时不计数。
        const leviathanSeat = preSeats.find((s) => s.role?.id === "leviathan");
        const leviathanSober =
          !leviathanSeat ||
          (!leviathanSeat.isDead &&
            (isBaristaCleared(leviathanSeat) ||
              !isSeatDisabled(leviathanSeat, preSeats)));
        if (
          leviathanSober &&
          target &&
          target.isDead !== true &&
          !isPlayerEvil(target) &&
          !hasExecutionProof(target) &&
          !hasTeaLadyProtection(target, preSeats)
        ) {
          preCtx.goodExecutionsCount += 1;
          pendingWinPatch = {
            goodExecutionsCount: preCtx.goodExecutionsCount,
          };
        }
        // 👁️ 恐惧之灵：fearmongerNominated 必须仅在「恐惧之灵本人提名了其恐惧目标」时由提名阶段置位，
        // 不得在任意玩家处决时无条件写 true（避免善良提名目标时误判邪恶胜）。
      }
      const externalContext = {
        ...preCtx,
        ...(action.type === "EXECUTE_PLAYER"
          ? { todayHasExecution: true }
          : {}),
      };
      const snapshot = processGameEvent(
        preSeats,
        gamePhase,
        action,
        externalContext
      );
      // 同步特殊计数的落库（ref 已在 build 阶段用新值；patch 更新 state）
      if (pendingWinPatch) {
        patchSpecialWin?.(pendingWinPatch);
        if (specialWinRef) {
          specialWinRef.current = {
            ...specialWinRef.current,
            ...pendingWinPatch,
          };
        }
      }
      if (action.type === "EXECUTE_PLAYER") {
        const target = preSeats.find((s) => s.id === action.targetId);
        // 说书人（77 号位）被处决：记录用于无神论者判胜
        if (
          action.targetId === FABLED_SEAT_ID &&
          !specialWinRef?.current?.storytellerExecuted
        ) {
          patchSpecialWin?.({ storytellerExecuted: true });
          if (specialWinRef) {
            specialWinRef.current = {
              ...specialWinRef.current,
              storytellerExecuted: true,
            };
          }
        }
      }
      commitSeats(snapshot.seats);

      if (snapshot.logs.length > 0) {
        for (const msg of snapshot.logs) {
          addLog(msg);
        }
      }

      /**
       * 🧠 主谋「额外一夜一昼」—— **第二条判胜路径的守卫**（2026-10-22 真凶）。
       *
       * `checkGameOver`（另一处）早就在 235 行写过 `mastermindFinalDay.active`，
       * 但**本函数是完全独立的判胜入口**：它直接 `if (snapshot.winner)` 就落终局，
       * 既不看 `nextActionHint`，也不看主谋标记。
       *
       * 探针实证（S04 处决普卡）：
       *   · `checkGameOver` 只被调用 **1 次**，`hint=MASTERMIND_EXTRA_DAY`、`winner=null`
       *     ⇒ 它这一侧是干净的；
       *   · 终局却照样出现、`winReason="恶魔已被彻底消灭"`（`gameLogic.ts:640`）
       *     ⇒ 唯一可能是**这里**把同一次判胜的 winner 落了库。
       *
       * 修法两条：
       *   ① 命中 `MASTERMIND_EXTRA_DAY` ⇒ 先写激活标记（本路径也必须写，不能只靠 checkGameOver）；
       *   ② 只要标记已激活或本条 hint 命中 ⇒ **不判胜**，让 `EXECUTION_RESULT` 弹窗存活，
       *      由 `confirmExecutionResult` / `startSubsequentNight` 按官方时序结算。
       */
      if (
        snapshot.nextActionHint === "MASTERMIND_EXTRA_DAY" &&
        setMastermindFinalDay
      ) {
        setMastermindFinalDay({
          active: true,
          triggeredAtNight: nightCount ?? 0,
        });
      }
      const skipVictoryForMastermind =
        snapshot.nextActionHint === "MASTERMIND_EXTRA_DAY" ||
        mastermindFinalDayRef?.current?.active === true;

      if (snapshot.winner && !skipVictoryForMastermind) {
        const w = snapshot.winner === "Good" ? "good" : "evil";
        const reason = snapshot.winReason || "未知原因";
        victoryRef.current = { winner: w, reason };
        setWinResult(w);
        setWinReason(reason);
        setGamePhase("gameOver");
        // 冻结此时的座位状态作为复盘快照（只保留有角色的座位）
        setVictorySnapshot(snapshot.seats.filter((s) => s.role));
        setCurrentModal({ type: "GAME_OVER", data: null });
      }

      if (!victoryRef.current) {
        if (snapshot.nextActionHint === "BARBER_SWAP_NEEDED") {
          const demon = snapshot.seats.find(
            (s) =>
              (s.role?.type === "demon" || s.isDemonSuccessor) && !s.isDead
          );
          if (demon) {
            setCurrentModal({
              type: "BARBER_SWAP",
              data: { demonId: demon.id, firstId: null, secondId: null },
            });
          }
        }
      }

      if (action.type === "EXECUTE_PLAYER") {
        executedTodayRef.current = action.targetId;
        setExecutedPlayerId(action.targetId);
        setTodayExecutedId(action.targetId);
        setCurrentDuskExecution(action.targetId);
        setHasExecutedThisDay(true);
      }
    },
    [
      gamePhase,
      addLog,
      commitSeats,
      setWinResult,
      setWinReason,
      setCurrentModal,
      setExecutedPlayerId,
      setTodayExecutedId,
      setCurrentDuskExecution,
      setHasExecutedThisDay,
      setVictorySnapshot,
      setGamePhase,
      travelers,
      travelerAlignments,
    ]
  );

  const checkGameOver = useCallback(
    (
      _updatedSeats: Seat[],
      executedPlayerId: number | null = null,
      _isEndOfDay: boolean = false,
      damselGuessed: boolean = false,
      klutzGuessedEvil: boolean = false,
      /**
       * ⭐ 2026-09-22：显式传入 `nightCount`。
       * 剧本级「固定天数后自动获胜」的判据需要**新的**夜序数，而本闭包在同一 tick 内
       * 拿到的是**旧值**（`startSubsequentNight` 刚 dispatch 了 `nightCount + 1`）。
       */
      nightCountOverride?: number
    ) => {
      // 关键：基于 `seatsRef` 里的**最新座位**判定胜负，避免用外部传入的陈旧快照
      // 覆盖并发的击杀/状态变更（例如 executePlayer 先 killPlayer 再 checkGameOver）。
      // ⚠️ 副作用不得写进 setSeats updater（见文件内 seatsRef 的长注释）。
      const seatsForCheck = seatsRef.current;

      {
        // 🎯 官方规则：场上所有玩家均已死亡 → 对局必须立即结束，不能继续昼夜循环。
        const aliveSeats = seatsForCheck.filter(
          (s) => s.role && !isSeatDead(s)
        );
        if (seatsForCheck.some((s) => s.role) && aliveSeats.length === 0) {
          const demonAlive = aliveSeats.some((s) => s.role?.type === "demon");
          const w: "good" | "evil" = demonAlive ? "evil" : "good";
          const reason = "场上所有玩家均已死亡，对局立即结束";
          victoryRef.current = { winner: w, reason };
          addLog(
            "☠️ " + reason + "：" + (w === "good" ? "善良" : "邪恶") + "阵营获胜！"
          );
          setWinResult(w);
          setWinReason(reason);
          setGamePhase("gameOver");
          setVictorySnapshot(seatsForCheck.filter((s) => s.role));
          setCurrentModal({ type: "GAME_OVER", data: null });
          return;
        }
        /**
         * 🧠 主谋「额外一夜一昼」进行中 ⇒ 常规判胜全部停火。
         *
         * 官方：「如果恶魔因为死于处决而因此导致游戏结束时，再额外进行一个夜晚和一个白天。」
         * ⇒ 从触发那一刻起，到额外那个白天结束之前，**任何**常规判胜都不成立。
         *   额外那天的胜负由 `confirmExecutionResult`（有人被处决）或
         *   `startSubsequentNight` 开头（无人被处决）用
         *   `utils/mastermindRule::resolveMastermindExtraDay` 单独结算。
         *
         * 🔴 没有这道守卫的实测症状（S04）：标记写对了、但被同 tick 的第二次判胜覆盖
         *   ⇒ 处决普卡后直接 gameOver，`EXECUTION_RESULT` 弹窗被 GAME_OVER 顶掉。
         */
        if (mastermindFinalDayRef?.current?.active) {
          return;
        }

        const mastermind = seatsForCheck.find(
          (s) =>
            s.role?.id === "mastermind" &&
            !s.isDead &&
            // P1-4（M-16）：覆盖醉酒主谋 —— 用统一失能判据（中毒或醉酒），咖啡师免疫除外
            (isBaristaCleared(s) || !isSeatDisabled(s, seatsForCheck))
        );
        const isMastermindActive = !!mastermind;

        const isExecution =
          typeof executedPlayerId === "number" && !Number.isNaN(executedPlayerId);
        const todayHasExecution =
          isExecution ||
          executedTodayRef.current !== null ||
          seatsForCheck.some((s: any) => s.executedToday === true);

        const action: GameAction = {
          type: "CHECK_GAME_OVER",
          executedId: isExecution ? executedPlayerId : undefined,
          lastAction: isExecution ? "execution" : "check_phase",
          context: {
            ...buildSpecialWinContext(
              seatsForCheck,
              nightCountOverride ?? nightCount ?? 0
            ),
            damselGuessed,
            klutzGuessedEvil,
            isVortoxWorld,
            isMastermindActive,
            evilTwinPair,
            // ⭐ 剧本级特殊规则（判据在 utils/scriptSpecialRules，本处只透传）
            scriptSpecialRules: getScriptSpecialRules(selectedScript),
            todayHasExecution,
          },
        };
        const snapshot = processGameEvent(seatsForCheck, gamePhase, action);


        // 🧠 主谋：恶魔死于处决 ⇒ 进入「额外一夜一昼」，激活状态标记
        if (
          (snapshot as any).nextActionHint === "MASTERMIND_EXTRA_DAY" &&
          setMastermindFinalDay
        ) {
          setMastermindFinalDay({
            active: true,
            triggeredAtNight: nightCountOverride ?? nightCount ?? 0,
          });
        }

        if (snapshot.logs.length > 0) {
          for (const msg of snapshot.logs) {
            addLog(msg);
          }
        }

        /**
         * 🧠 主谋：`processGameEvent` 在「恶魔死于处决 + 主谋存活未失能」时，
         * 会**同时**返回 `nextActionHint: "MASTERMIND_EXTRA_DAY"` 与 `winner`。
         *
         * 官方：「如果恶魔因为**死于处决**而因此导致游戏结束时，
         *   **再额外进行一个夜晚和一个白天**。」
         * ⇒ 此时**不得**进入终局；上面 235 行已把 `mastermindFinalDay` 置 active，
         *   由 `confirmExecutionResult` 的额外一天结算收尾。
         *
         * 🔴 2026-10-22 实测缺陷：此前这里无条件判胜 ⇒ 主谋标记虽然写了，
         *   但胜利弹窗立刻覆盖 ⇒ 表现为「处决普卡直接 gameover」。
         */
        const isMastermindExtraDayHint =
          (snapshot as any).nextActionHint === "MASTERMIND_EXTRA_DAY";

        if (snapshot.winner && !isMastermindExtraDayHint) {
          // 🎭 戏子（Actor）：只要有戏子在场（不论死活/数量），胜负结果对调
          let w: "good" | "evil" = snapshot.winner === "Good" ? "good" : "evil";
          const flipped = applyActorVictoryFlip(w, seatsForCheck);
          if (flipped && flipped !== w) {
            addLog(
              `🎭 戏子在场，胜负结果对调：${flipped === "good" ? "善良" : "邪恶"}阵营获胜！`
            );
            w = flipped;
          }
          const reason = snapshot.winReason || "未知原因";
          victoryRef.current = { winner: w, reason };
          setWinResult(w);
          setWinReason(reason);
          setGamePhase("gameOver");
          setVictorySnapshot(snapshot.seats.filter((s) => s.role));
          setCurrentModal({ type: "GAME_OVER", data: null });
        }
        // 座位写回放在**所有副作用之后**，且是纯写入（不再有 updater 内副作用）
        commitSeats(snapshot.seats);
      }
    },
    [
      gamePhase,
      addLog,
      commitSeats,
      setWinResult,
      setWinReason,
      setGamePhase,
      setVictorySnapshot,
      setCurrentModal,
      isVortoxWorld,
      evilTwinPair,
      travelers,
      travelerAlignments,
    ]
  );

  /**
   * ⭐ 2026-09-22 剧本级特殊规则触发点：「固定天数后自动获胜」
   * ------------------------------------------------------------------
   * 官方（游园惊梦）简介逐字：「……**恶魔不会在夜晚攻击，但是会在固定的天数后自动获胜**。」
   *   该剧本的官方 wiki 只有简介、无规则细节 ⇒ 天数与判定时点由**用户裁定**（2026-09-22）：
   *   **进入第 N+1 个夜晚时**（= 第 N 个白天结束 / 黄昏结束）判定。
   *
   * ⚠️ 为什么用 effect 而不在 `startSubsequentNight` 里直接调：
   *   进入夜晚是 `baseDispatch(updateState({ nightCount: nightCount + 1 }))` 之后**同一 tick**
   *   发生的，`checkGameOver` 闭包捕获的 `nightCount` 还是**旧值** ⇒ 直接调会**漏判**。
   *   effect 在**本次渲染提交后**执行 ⇒ 拿到的是**新值** ✓
   *
   * 幂等：`scriptRuleFiredRef` 每夜只判一次；`checkGameOver` 内另有 `victoryRef` 守卫。
   * 只对**声明了本规则**的剧本生效 ⇒ 不影响其它剧本，也不给涡流等既有分支引入新调用点。
   */
  const scriptRuleFiredRef = useRef<number | null>(null);
  useEffect(() => {
    if (gamePhase !== "night") return;
    if (victoryRef.current) return;
    const rules = getScriptSpecialRules(selectedScript);
    const hasLeviathanDay5 =
      (nightCount ?? 0) >= 6 &&
      seats.some((s) => s.role?.id === "leviathan" && !s.isDead);
    if (!rules.evilAutoWinOnEnteringNight && !hasLeviathanDay5) return;
    if (scriptRuleFiredRef.current === nightCount) return;
    scriptRuleFiredRef.current = nightCount ?? -1;
    checkGameOver(seats, null, false, false, false, nightCount);
  }, [gamePhase, nightCount, selectedScript, checkGameOver, seats]);

  /**
   * 🛟 存活阈值兜底（2026-10-21）：进入白天时若「可计存活 ≤ 2」而还没有胜负，
   *   立刻补判一次终局。
   *
   *   为什么需要：夜杀有多条路径（新引擎 markedForDeath、旧 killPlayer、
   *   角色专属钩子如方古/军团/对局外来源），只要有一条漏了 `checkGameOver`，
   *   游戏就会带着 1 个活人继续跑夜晚 —— 实测 5 人局跑到「只有恶魔存活」仍在
   *   唤醒方古选目标，而场上已无人可杀（夜间驱动器直接超时）。
   *   幂等：`thresholdFiredRef` 记录 (阶段+夜数)，`checkGameOver` 内另有 victoryRef 守卫。
   */
  const thresholdFiredRef = useRef<string | null>(null);
  useEffect(() => {
    // 官方「仅剩 2 名玩家存活 ⇒ 邪恶胜」不分昼夜：任何阶段切换都要兜一次
    if (
      gamePhase !== "day" &&
      gamePhase !== "dawnReport" &&
      gamePhase !== "dusk" &&
      gamePhase !== "twilight" &&
      gamePhase !== "night" &&
      gamePhase !== "firstNight"
    )
      return;
    if (victoryRef.current) return;
    const alive = seats.filter((s) => s.role && !isSeatDead(s));
    if (alive.length > 2) return;
    const key = `${gamePhase}:${nightCount}:${alive.length}`;
    if (thresholdFiredRef.current === key) return;
    thresholdFiredRef.current = key;
    checkGameOver(seats, null, false, false, false, nightCount);
  }, [gamePhase, nightCount, seats, checkGameOver]);

  const declareMayorImmediateWin = useCallback(() => {
    // 🎭 戏子在场：镇长宣布的善良胜利被对调为邪恶胜利
    const flipped = applyActorVictoryFlip("good", seats);
    const winner = flipped ?? "good";
    const reason = flipped === "good" ? "镇长能力发动" : "戏子在场，胜负对调";
    addLog(
      flipped === "good"
        ? "镇长发动能力：宣布善良阵营获胜！"
        : "🎭 戏子在场，镇长宣布的善良胜利被对调：邪恶阵营获胜！"
    );
    /**
     * ⚠️ 2026-10-21（seed 94013 的同型缺陷）：终局**必须**同时置位 `victoryRef`。
     *   `victoryRef` 是「本局已终局」的**唯一**权威标记（推进夜序、终局兜底判据、
     *   重复判定都靠它门禁）。此前镇长路径只改相位/弹窗、不置 `victoryRef`
     *   ⇒ 相位可以被后续流程覆盖，且兜底判据会**再次**判胜负（判出相反胜方）。
     */
    victoryRef.current = { winner, reason };
    setWinResult(winner);
    setWinReason(reason);
    setGamePhase("gameOver");
    setVictorySnapshot(seats.filter((s) => s.role));
    setCurrentModal({ type: "GAME_OVER", data: null });
  }, [
    addLog,
    setWinResult,
    setWinReason,
    setGamePhase,
    setVictorySnapshot,
    seats,
    setCurrentModal,
  ]);

  return {
    victoryRef,
    logicDispatch,
    checkGameOver,
    declareMayorImmediateWin,
  };
}
