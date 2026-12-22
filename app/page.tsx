/* eslint-disable react-hooks/exhaustive-deps */
"use client";

import { isVortoxWorldActive } from "../src/utils/vortoxWorld";

import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import {
  ensureMarionetteAdjacency,
  generateAndSortQuickStartLineup,
} from "@/src/utils/quickStartGenerator";
import { ErrorBoundary } from "../src/components/common/ErrorBoundary";
import { GameStage } from "../src/components/game/GameStage";
import { ScaleLayout } from "../src/components/layout/ScaleLayout";
import PortraitLock from "../src/components/PortraitLock";
import { GameActionsProvider } from "../src/contexts/GameActionsContext";
import { applyBountyHunterEvilConversion } from "@/src/utils/bountyHunterSetup";
import { gameActions, useGameContext } from "../src/contexts/GameContext";
import { useGameController } from "../src/hooks/useGameController";
import { useGameState } from "../src/hooks/useGameState";
import type { GameRecord, NightHintState } from "../src/types/game";
import { buildRestoreUpdatesFromSnapshot } from "../src/utils/persistence";
import { type Role, roles, type Seat, scripts, typeColors } from "./data";

// getSeatRoleId is now imported from useGameController

// cleanseSeatStatuses is now imported from useGameController

// isActionAbility, isActorDisabledByPoisonOrDrunk, addDrunkMark, isEvilForWinCondition,
// getDisplayRoleType, hasTeaLadyProtection, hasExecutionProof are now imported from useGameController

import { RoundTable } from "@/src/components/game/board/RoundTable";
import { GameLayout } from "@/src/components/game/GameLayout";
// --- 核心计算逻辑 ---
// calculateNightInfo 已迁移到 src/utils/nightLogic.ts
import { GameModals } from "@/src/components/game/GameModals";
import { GlobalNavBar } from "@/src/components/game/GlobalNavBar";
import { PlayerContextMenu } from "@/src/components/game/PlayerContextMenu";
import GameSetup from "@/src/components/game/setup/GameSetup";
import ScriptSelection from "@/src/components/game/setup/ScriptSelection";
import { CharadeConfigModal } from "@/src/components/modals/CharadeConfigModal";
import { GrimoireTooltipProvider } from "@/src/components/tooltip/GrimoireTooltip";
import { useAudio } from "@/src/hooks/useAudio";

// ======================================================================
//  暗流涌动 / 暗流涌动剧本 / 游戏的第一部分
//  - 当前组件中除加载动画showIntroLoading / triggerIntroLoading 及对JSX)
//    之外的所有状态逻辑与界面均属于暗流涌动剧本游戏的第一部分的实现
//  - 未来若新增其他剧本可通过拆分/复用这里的结构作为参考
// ======================================================================
export default function Home() {
  // ===========================
  //      使用 useGameController Hook 获取所有状态和逻辑
  // ===========================
  const controller = useGameController();
  const gameState = useGameState();
  const { dispatch } = useGameContext();
  const { playSound } = useAudio();
  // 仅解构本文件直接使用的变量；其余通过 controller={controller} 传递给 GameActionsProvider
  const {
    // 基础状态 & UI
    mounted,
    setMounted,
    showIntroLoading,
    setIsPortrait,
    gamePhase,
    setGamePhase,
    seats,
    setGameLogs,
    selectedScript,
    setSelectedScript,
    nightCount,
    deadThisNight,
    gameLogs,
    // Modal & Setup
    baronSetupCheck,
    setBaronSetupCheck,
    ignoreBaronSetup,
    setIgnoreBaronSetup,
    compositionError,
    setCompositionError,
    currentModal,
    setCurrentModal,
    contextMenu,
    setContextMenu,
    setShowMenu,
    selectedRole,
    setSelectedRole,
    // 夜晚行动
    wakeQueueIds,
    setWakeQueueIds,
    currentWakeIndex,
    setCurrentWakeIndex,
    selectedActionTargets,
    setSelectedActionTargets,
    setInspectionResult,
    currentHint,
    setCurrentHint,
    // 白天事件（仅 effect 中引用的变量）
    spyDisguiseMode,
    spyDisguiseProbability,
    fangGuConverted,
    jugglerGuesses,
    evilTwinPair,
    usedOnceAbilities,
    witchActive,
    cerenovusTarget,
    witchCursedId,
    todayExecutedId,
    setIsVortoxWorld,
    setBalloonistKnownTypes,
    setTimer,
  } = gameState;

  // 调试UI渲染问题 - 已清理（仅在需要时临时启用）

  const {
    nightInfo,
    // Refs
    introTimeoutRef,
    hintCacheRef,
    fakeInspectionResultRef,
    consoleContentRef,
    currentActionTextRef,
    longPressTimerRef,
    longPressTriggeredRef,
    checkLongPressTimerRef,
    seatRefs,
    // Helper functions
    resetRegistrationCache,
    addLogWithDeduplication,
    continueToNextAction,
    saveHistory,
    onSeatClick,
    handleBaronAutoRebalance,
    handlePreStartNight,
    proceedToCheckPhase,
    filteredGroupedRoles,
    getCompositionStatus,
    getBaronStatus,
    validateCompositionSetup,
    validateBaronSetup,
    getDisplayRoleForSeat,
    setRedNemesisTarget,
  } = controller;

  // 🎭 伪装身份设置弹窗（右键座位号设置 或 开始游戏强制设置）
  const [showCharadeModal, setShowCharadeModal] = useState<boolean>(false);
  const [charadeModalTargetSeatId, setCharadeModalTargetSeatId] = useState<
    number | null
  >(null);

  // 从对局记录快照恢复游戏（与 useGameController 共用唯一恢复构建器）
  const handleContinueGame = useCallback(
    (record: GameRecord) => {
      const updates = buildRestoreUpdatesFromSnapshot(record, scripts);
      if (!updates) return;
      dispatch(gameActions.updateState(updates));
    },
    [dispatch]
  );

  // 快速测试：委托统一发牌器（按剧本 min/max 与全部 setup 配比修正）
  const handleQuickTest = useCallback(() => {
    if (
      !selectedScript ||
      !selectedScript.roleIds ||
      selectedScript.roleIds.length === 0
    )
      return;

    const min = Math.max(5, selectedScript.minPlayers ?? 5);
    const max = Math.min(15, selectedScript.maxPlayers ?? 15);
    // 默认尽量取 15 人标准局；小剧本（无上愉悦 5-8 / 窃窃私语 7-10）自动落在上限
    const targetCount = Math.min(max, Math.max(min, 15));
    const gfAdj =
      gameState.godfatherAdjustment ??
      (controller as any).godfatherAdjustment ??
      0;
    const blAdj =
      gameState.balloonistAdjustment ??
      (controller as any).balloonistAdjustment ??
      0;
    const result = generateAndSortQuickStartLineup(
      selectedScript,
      roles,
      targetCount,
      {
        ...(gfAdj !== 0 ? { godfatherAdjustment: gfAdj } : {}),
        ...(blAdj !== 0 ? { balloonistAdjustment: blAdj } : {}),
      }
    );
    if (result.warnings?.length) {
      for (const w of result.warnings) {
        addLogWithDeduplication?.(`⚠️ 配比告警：${w}`);
      }
    }
    const selected = result.sortedRoles as any[];

    const newSeats: Seat[] = Array.from({ length: selected.length }, (_, i) => {
      const roleData = selected[i];
      const baseSeat =
        (seats[i] as any) ||
        ({
          id: i,
          playerName: `玩家 ${i + 1}`,
          role: null,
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
          hasAbilityEvenDead: false,
          statusDetails: [],
          statuses: [],
          voteCount: 0,
          isCandidate: false,
        } as any);
      return {
        ...baseSeat,
        id: i,
        role: roleData
          ? { id: roleData.id, name: roleData.name, type: roleData.type }
          : null,
        charadeRole: roleData?.charadeRole ?? null,
        displayRole: roleData?.displayRole ?? null,
        apparentDemonRole: roleData?.apparentDemonRole ?? null,
        isDead: false,
        isDrunk: false,
        isPoisoned: false,
      } as Seat;
    });

    // 酒鬼 / 疯子伪装身份补全（与正式发牌规则一致：仅从当前剧本角色池抽取，避免剧外角色渗入）
    const scriptRoleIdSet = new Set(selectedScript.roleIds);
    const scriptRoles = roles.filter((r: any) => scriptRoleIdSet.has(r.id));
    const allRoles = scriptRoles.length > 0 ? scriptRoles : (selected as Role[]);
    const groups = {
      townsfolk: allRoles.filter((r: any) => r.type === "townsfolk"),
      demon: allRoles.filter((r: any) => r.type === "demon"),
    };
    const inPlayIds = new Set(newSeats.map((s: any) => s.role?.id));
    const usedCharadeIds = new Set<string>();
    const drunkSeat = newSeats.find((s: any) => s.role?.id === "drunk");
    if (drunkSeat && !(drunkSeat as any).charadeRole) {
      const pool = groups.townsfolk.filter(
        (r: any) => r.id !== "drunk" && !inPlayIds.has(r.id)
      );
      const fallback = groups.townsfolk.filter((r) => r.id !== "drunk");
      const bag = pool.length > 0 ? pool : fallback;
      if (bag.length > 0) {
        const c = bag[Math.floor(Math.random() * bag.length)];
        usedCharadeIds.add(c.id);
        (drunkSeat as any).charadeRole = { id: c.id, name: c.name, type: c.type };
        (drunkSeat as any).displayRole = { id: c.id, name: c.name, type: c.type };
      }
    }
    const marionetteSeat = newSeats.find(
      (s: any) => s.role?.id === "marionette"
    );
    if (marionetteSeat && !(marionetteSeat as any).charadeRole) {
      const pool = groups.townsfolk.filter(
        (r: any) =>
          r.id !== "drunk" &&
          !inPlayIds.has(r.id) &&
          !usedCharadeIds.has(r.id)
      );
      const fallback = groups.townsfolk.filter((r) => r.id !== "drunk");
      const bag = pool.length > 0 ? pool : fallback;
      if (bag.length > 0) {
        const c = bag[Math.floor(Math.random() * bag.length)];
        usedCharadeIds.add(c.id);
        (marionetteSeat as any).charadeRole = {
          id: c.id,
          name: c.name,
          type: c.type,
        };
        (marionetteSeat as any).displayRole = {
          id: c.id,
          name: c.name,
          type: c.type,
        };
      }
    }
    const lunaticSeat = newSeats.find((s: any) => s.role?.id === "lunatic");
    if (lunaticSeat && !(lunaticSeat as any).apparentDemonRole) {
      const inPlayDemons = new Set(
        newSeats
          .filter((s: any) => s.role?.type === "demon")
          .map((s: any) => s.role?.id)
      );
      const pool = groups.demon.filter(
        (r: any) => r.id !== "lunatic" && !inPlayDemons.has(r.id)
      );
      const bag =
        pool.length > 0
          ? pool
          : groups.demon.filter((r: any) => r.id !== "lunatic");
      if (bag.length > 0) {
        const d = bag[Math.floor(Math.random() * bag.length)];
        (lunaticSeat as any).apparentDemonRole = {
          id: d.id,
          name: d.name,
          type: d.type,
        };
        (lunaticSeat as any).displayRole = {
          id: d.id,
          name: d.name,
          type: "demon",
        };
      }
    }

    const details = newSeats
      .filter((s) => s.role)
      .map((s: any) => {
        let roleName = s.role?.name || "未知";
        if (s.role?.id === "drunk" && s.charadeRole?.name) {
          roleName = `酒鬼(伪:${s.charadeRole.name})`;
        } else if (s.role?.id === "marionette" && s.charadeRole?.name) {
          roleName = `提线木偶(伪:${s.charadeRole.name})`;
        } else if (s.role?.id === "lunatic" && s.apparentDemonRole?.name) {
          roleName = `疯子(伪:${s.apparentDemonRole.name})`;
        }
        return `${s.id + 1}号${roleName}`;
      })
      .join("、");
    dispatch(
      gameActions.updateState({
        godfatherAdjustment:
          result.appliedAdjustments?.godfatherAdjustment ?? 0,
        balloonistAdjustment:
          result.appliedAdjustments?.balloonistAdjustment ?? 0,
      })
    );
    addLogWithDeduplication?.(
      `⚡ 快速测试（${newSeats.length}人落座）：${details}`
    );
    proceedToCheckPhase(newSeats);
  }, [
    selectedScript,
    seats,
    gameState.godfatherAdjustment,
    gameState.balloonistAdjustment,
    controller,
    dispatch,
    addLogWithDeduplication,
    proceedToCheckPhase,
  ]);

  // ⚡ 快速开始：根据所选人数与按行动顺序排定的角色列表进行落座
  const handleQuickStart = useCallback(
    (
      playerCount: number,
      sortedRoles: Array<
        Role & {
          charadeRole?: Role | null;
          apparentDemonRole?: Role | null;
          displayRole?: Role | null;
        }
      >,
      appliedAdjustments?: {
        godfatherAdjustment?: -1 | 0 | 1;
        balloonistAdjustment?: 0 | 1;
      }
    ) => {
      if (!selectedScript || !sortedRoles || sortedRoles.length === 0) return;

      const targetCount = playerCount || sortedRoles.length;
      const ensuredRoles = ensureMarionetteAdjacency(sortedRoles);
      const newSeats: Seat[] = Array.from({ length: targetCount }, (_, i) => {
        const roleData = ensuredRoles[i] || null;
        const baseSeat = seats[i] || {
          id: i,
          playerName: `玩家 ${i + 1}`,
          role: null,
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
          hasAbilityEvenDead: false,
          statusDetails: [],
          statuses: [],
          voteCount: 0,
          isCandidate: false,
          grandchildId: null,
          isGrandchild: false,
          isFirstDeathForZombuul: false,
          isZombuulTrulyDead: false,
          zombuulLives: 1,
        };

        return {
          ...baseSeat,
          id: i,
          playerName: baseSeat.playerName || `玩家 ${i + 1}`,
          role: roleData
            ? { id: roleData.id, name: roleData.name, type: roleData.type }
            : null,
          charadeRole: roleData?.charadeRole || null,
          displayRole: roleData?.displayRole || null,
          apparentDemonRole: roleData?.apparentDemonRole || null,
          isDead: false,
          isDrunk: false,
          isPoisoned: false,
        };
      });

      dispatch(gameActions.setSeats(newSeats));
      dispatch(
        gameActions.updateState({
          seats: newSeats,
          initialSeats: JSON.parse(JSON.stringify(newSeats)),
          godfatherAdjustment:
            appliedAdjustments?.godfatherAdjustment ?? 0,
          balloonistAdjustment:
            appliedAdjustments?.balloonistAdjustment ?? 0,
        })
      );
      dispatch(gameActions.saveHistory({ seats: newSeats }));

      const quickSeatDetails = newSeats
        .filter((s) => s.role)
        .map((s) => {
          let roleName = s.role?.name || "未知";
          if (s.role?.id === "drunk" && s.charadeRole?.name) {
            roleName = `酒鬼(伪:${s.charadeRole.name})`;
          } else if (s.role?.id === "marionette" && s.charadeRole?.name) {
            roleName = `提线木偶(伪:${s.charadeRole.name})`;
          } else if (s.role?.id === "lunatic" && s.apparentDemonRole?.name) {
            roleName = `疯子(伪:${s.apparentDemonRole.name})`;
          }
          return `${s.id + 1}号${roleName}`;
        })
        .join("、");

      addLogWithDeduplication?.(
        `⚡ 快速开始（${targetCount}人落座）：${quickSeatDetails}`
      );
    },
    [selectedScript, seats, dispatch, addLogWithDeduplication]
  );

  const handleSwapSeats = useCallback(
    (seatId1: number, seatId2: number) => {
      if (seatId1 === seatId2) return;
      const s1 = seats.find((s) => s.id === seatId1);
      const s2 = seats.find((s) => s.id === seatId2);
      if (!s1 || !s2) return;

      const newSeats = seats.map((s) => {
        if (s.id === seatId1) return { ...s2, id: seatId1 };
        if (s.id === seatId2) return { ...s1, id: seatId2 };
        return s;
      });
      dispatch(gameActions.setSeats(newSeats));
    },
    [seats, dispatch]
  );

  // [REFACTOR] seatsRef and gameStateRef sync removed - all state reads go through Context

  // --- Effects ---
  // Note: 初始化逻辑已迁移到 useGameController，这里不再需要

  useEffect(() => {
    setMounted(true);
    return () => {
      if (introTimeoutRef.current) {
        clearTimeout(introTimeoutRef.current);
      }
    };
  }, [introTimeoutRef.current, setMounted]);

  // 🖱️ 屏蔽浏览器原生右键菜单：游戏 UI 全部自绘，右键 / 长按只应弹出我们自己的座位菜单。
  //    移动端 Chrome/Edge 长按同样会派发原生 contextmenu（PC 端设备仿真同样会），不拦就会
  //    「应用菜单 + 浏览器菜单」一起弹。输入类元素保留原生菜单（粘贴 / 拼写检查）。
  //    注意：React 自己的 onContextMenu 处理器仍然照常触发（只是阻止浏览器的默认菜单）。
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
    };
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // 🏹 赏金猎人「设置调整」：在**准备阶段（点击「开始游戏」之前）**就把"哪名镇民属于邪恶阵营"
  // 结算好 —— 说书人此时即可在座位上看到（该座位圆环变为爪牙样式），并能用右键菜单「变为邪恶」纠正。
  // 纯函数自带幂等守卫（已存在被转换者时原样返回 convertedSeatId=null），故可安全地在 seats 变化时重复调用。
  useEffect(() => {
    if (gamePhase !== "setup") return;
    if (seats.filter((s) => s.role).length < 5) return;
    const bhResult = applyBountyHunterEvilConversion(seats);
    if (bhResult.convertedSeatId !== null) {
      dispatch(gameActions.setSeats(bhResult.seats));
      dispatch(gameActions.updateState({ seats: bhResult.seats }));
    }
  }, [gamePhase, seats, dispatch]);

  // Timer is now managed in useGameController

  // 间谍/隐士查验结果在同一夜晚保持一致伪装参数变化时刷新缓
  useEffect(() => {
    if (gamePhase === "firstNight" || gamePhase === "night") {
      resetRegistrationCache(`${gamePhase}-${nightCount}-disguise`);
    }
  }, [resetRegistrationCache, gamePhase, nightCount]);

  // 进入新的夜晚阶段时重置同夜查验结果缓存保证当晚内一致跨夜独
  useEffect(() => {
    if (gamePhase === "firstNight" || gamePhase === "night") {
      resetRegistrationCache(`${gamePhase}-${nightCount}`);
    }
  }, [gamePhase, nightCount, resetRegistrationCache]);

  // 检测设备方向和屏幕尺寸
  useEffect(() => {
    if (!mounted) return;

    const checkOrientation = () => {
      // 检测是否为竖屏高度大于宽度或者使用媒体查
      const isPortraitMode =
        window.innerHeight > window.innerWidth ||
        window.matchMedia("(orientation: portrait)").matches;
      setIsPortrait(isPortraitMode);
    };

    checkOrientation();
    window.addEventListener("resize", checkOrientation);
    window.addEventListener("orientationchange", checkOrientation);

    return () => {
      window.removeEventListener("resize", checkOrientation);
      window.removeEventListener("orientationchange", checkOrientation);
    };
  }, [mounted, setIsPortrait]);

  // [REFACTOR] seatsRef sync effect removed

  // 自动识别当前是否处于涡流恶魔环境镇民信息应为假
  useEffect(() => {
    // P1-3：统一走 SST（不再内联 role.id 判定）
    setIsVortoxWorld(isVortoxWorldActive(seats as any));
  }, [seats, setIsVortoxWorld]);

  // 预留的一次配对状态后续在梦陨春宵角色逻辑中使
  useEffect(() => {
    // 目前仅用于保持状态引用防止未使用警
  }, []);

  // 清理已离场的气球驾驶员记 - 仅在夜晚阶段执行
  useEffect(() => {
    if (gamePhase !== "night" && gamePhase !== "firstNight") return;

    setBalloonistKnownTypes((prev) => {
      const activeIds = new Set(
        seats.filter((s) => s.role?.id === "balloonist").map((s) => s.id)
      );
      const next: Record<number, string[]> = {};
      activeIds.forEach((id) => {
        if (prev[id]) next[id] = prev[id];
      });
      return next;
    });
  }, [seats, setBalloonistKnownTypes, gamePhase]);

  useEffect(() => {
    if (nightInfo) {
      // 生成缓存 key用上一时恢hint不重新生成
      const hintKey = `${gamePhase}-${currentWakeIndex}-${nightInfo?.seat?.id}`;

      // 检查缓存中是否有该角色hint用上一时恢复
      const cachedHint = hintCacheRef.current.get(hintKey);
      if (cachedHint) {
        setCurrentHint(cachedHint);
        if (cachedHint.fakeInspectionResult) {
          fakeInspectionResultRef.current = cachedHint.fakeInspectionResult;
        }
        return; // 使用缓存hint不重新计算
      }

      // 没有缓存重新计hint
      const fakeResult = currentHint.fakeInspectionResult;
      // 占卜师的假信息现在在玩家选择后根据真实结果生成toggleTarget 函数中
      // 这里不再预先生成假信息因为需要先知道玩家选择了谁才能计算真实结果
      // 🛡️ effectiveRole 在系统步骤/结算步骤的 nightInfo 上可能不存在，
      //    直接读 .id 会让整个应用白屏（实测：镜像双子步骤后必现）
      if (
        nightInfo.effectiveRole?.id !== "fortune_teller" ||
        !nightInfo.isPoisoned
      ) {
        fakeInspectionResultRef.current = null;
      }

      const newHint: NightHintState = {
        isPoisoned: nightInfo.isPoisoned,
        reason: nightInfo.reason,
        guide: nightInfo.guide,
        speak: nightInfo.speak,
        fakeInspectionResult: fakeResult,
      };

      // 气球驾驶员自动记录日志被动信息技能
      // 🛡️ 同样必须可选链：系统步骤/结算步骤的 nightInfo 上没有 effectiveRole，
      //    直接读 .id 会让整个应用白屏（用户实测：准备阶段点「确认无误，入夜」后必崩）。
      if (
        nightInfo.effectiveRole?.id === "balloonist" &&
        nightInfo.guide.includes("你得") &&
        !nightInfo.isPoisoned
      ) {
        // guide 中提取信息格式" 你得X号角色类型镇
        const match = nightInfo.guide.match(/你得(\d+)号，角色类型：(.+)/);
        if (match) {
          const seatNum = match[1];
          const typeName = match[2].trim();
          addLogWithDeduplication(
            `${nightInfo?.seat?.id ? nightInfo.seat.id + 1 : 0}号(气球驾驶员) 得知 ${seatNum}号，角色类型：${typeName}`,
            nightInfo?.seat?.id ?? 0,
            "气球驾驶员"
          );
          // 记录已知类型防止重
          setBalloonistKnownTypes((prev) => {
            const seatId = nightInfo?.seat?.id ?? 0;
            const known = prev[seatId] || [];
            if (known.includes(typeName)) return prev;
            return { ...prev, [seatId]: [...known, typeName] };
          });
        }
      }

      // 保存到缓
      hintCacheRef.current.set(hintKey, newHint);
      setCurrentHint(newHint);

      if (
        selectedActionTargets.length > 0 &&
        seats.find((s) => s.id === selectedActionTargets[0])?.id !==
          wakeQueueIds[currentWakeIndex]
      ) {
        setSelectedActionTargets([]);
        setInspectionResult(null);
        fakeInspectionResultRef.current = null;
      }
    }
  }, [
    currentWakeIndex,
    gamePhase,
    nightInfo,
    seats,
    selectedActionTargets,
    currentHint.fakeInspectionResult,
    addLogWithDeduplication,
    wakeQueueIds,
    fakeInspectionResultRef,
    hintCacheRef.current.get, // 保存到缓
    hintCacheRef.current.set, // 记录已知类型防止重
    setBalloonistKnownTypes,
    setCurrentHint,
    setInspectionResult,
    setSelectedActionTargets,
  ]);

  // 夜晚阶段切换角色时自动滚动控制台到顶部
  useEffect(() => {
    if (
      (gamePhase === "firstNight" || gamePhase === "night") &&
      consoleContentRef.current
    ) {
      consoleContentRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [gamePhase, consoleContentRef.current]);

  // 动态调当前是X号X角色在行的字体大小确保不超出容
  const adjustActionTextSize = useCallback(() => {
    if (currentActionTextRef.current && nightInfo) {
      const textElement = currentActionTextRef.current;
      const container = textElement.parentElement;
      if (!container) return;

      // 重置字体大小
      textElement.style.fontSize = "";

      // 获取容器宽度和文本宽
      const containerWidth = container.offsetWidth;
      const textWidth = textElement.scrollWidth;

      // 如果文本超出容器则缩小字体
      if (textWidth > containerWidth) {
        const baseFontSize = 30; // text-3xl 对应的大0px
        const scale = containerWidth / textWidth;
        const newFontSize = Math.max(baseFontSize * scale * 0.95, 12); // 最2px留5%边距
        textElement.style.fontSize = `${newFontSize}px`;
      }
    }
  }, [nightInfo, currentActionTextRef.current]);

  useEffect(() => {
    adjustActionTextSize();
    // 窗口大小改变时重新计
    window.addEventListener("resize", adjustActionTextSize);
    return () => {
      window.removeEventListener("resize", adjustActionTextSize);
    };
  }, [adjustActionTextSize]);

  // 组件卸载时清理所有长按定时器
  useEffect(() => {
    return () => {
      longPressTimerRef.current.forEach((timer) => {
        clearTimeout(timer);
      });
      longPressTimerRef.current.clear();
      longPressTriggeredRef.current.clear();
      if (checkLongPressTimerRef.current) {
        clearTimeout(checkLongPressTimerRef.current);
        checkLongPressTimerRef.current = null;
      }
      seatRefs.current = {};
    };
  }, [
    checkLongPressTimerRef,
    longPressTimerRef.current.clear,
    longPressTimerRef.current.forEach,
    longPressTriggeredRef.current.clear,
    seatRefs,
  ]);

  // 全局屏蔽系统默认的长按行为contextmenu文本选择等
  useEffect(() => {
    const preventDefault = (e: Event) => {
      // 阻止所有contextmenu事件（右键菜单）
      if (e.type === "contextmenu") {
        // 如果是 setup 阶段，我们允许 contextmenu 事件传播，以便触发自定义菜单
        // 或者我们可以直接在这里判断，如果不在此处阻止，组件内部的 preventDefault 也会生效
        return;
      }
    };

    const preventTouchCallout = (_e: TouchEvent) => {
      // 阻止触摸长按时的系统菜单
      // 注意这里不阻止所有touch事件只阻止可能导致系统菜单
      // 实际的触摸处理由各个组件的onTouchStart/End/Move处理
    };

    // 阻止全局contextmenu
    document.addEventListener("contextmenu", preventDefault, {
      passive: false,
      capture: true,
    });

    // 阻止触摸长按时的系统行为通过CSS已处理这里作为额外保障
    document.addEventListener("touchstart", preventTouchCallout, {
      passive: true,
    });
    document.addEventListener("touchmove", preventTouchCallout, {
      passive: true,
    });
    document.addEventListener("touchend", preventTouchCallout, {
      passive: true,
    });

    // 阻止文本选择通过CSS已处理这里作为额外保障
    document.addEventListener(
      "selectstart",
      (e) => {
        e.preventDefault();
        return false;
      },
      { passive: false }
    );

    return () => {
      document.removeEventListener("contextmenu", preventDefault, {
        capture: true,
      } as EventListenerOptions);
      document.removeEventListener("touchstart", preventTouchCallout);
      document.removeEventListener("touchmove", preventTouchCallout);
      document.removeEventListener("touchend", preventTouchCallout);
      document.removeEventListener("selectstart", preventDefault);
    };
  }, []);

  // Note: 游戏结束时保存对局记录的逻辑已迁移到 useGameController

  // 检查游戏结束条逻辑已迁移到 useGameController 中的 checkGameOver

  // ======================================================================
  //  游戏流程 / 剧本流程 / 通用流程
  //  - 以下 : gamePhase 相关的状态函数和处理逻辑
  //    定义了当前剧本暗流涌动的整套通用流程
  //    准备阶(setup) 核对身份 (check) 首夜 (firstNight)
  //      白天 (day) 黄昏/处决 (dusk) 夜晚 (night)
  //      天亮结算 (dawnReport) 游戏结束 (gameOver)
  //  - 未来如果开发新的剧本可以整体复制 / 修改这一段流程代码
  //    作为新剧本的游戏流/ 剧本流程 / 通用流程模板
  // ======================================================================
  // --- Handlers ---
  // demonActionDisabled and isTargetDisabled moved to GameStage component

  // handleSeatClick logic moved to useGameController as onSeatClick - using imported version
  const handleSeatClick = onSeatClick;

  // getStandardComposition is now imported from useGameController

  // validateBaronSetup and validateCompositionSetup are now imported from useGameController

  // proceedToCheckPhase is now imported from useGameController

  // closeNightOrderPreview moved to GameStage component

  // toggleTarget moved to GameStage component

  // handleConfirmAction moved to useGameController - using imported version

  // Note: 自动识别当前是否处于涡流环境逻辑已保留
  /*
  useEffect(() => {
    // [DELETED] Safeguard moved to useGameController.ts
  }, [gamePhase, nightInfo, wakeQueueIds, currentWakeIndex]);
  */

  // isConfirmDisabled moved to GameStage component

  // confirmNightOrderPreview moved to GameStage component

  // confirmKill moved to useGameController - using imported version

  // confirmMayorRedirect, confirmHadesiaKill, confirmMoonchildKill, confirmSweetheartDrunk,
  // confirmKlutzChoice, confirmStorytellerDeath, confirmHadesia, confirmSaintExecution,
  // cancelSaintExecution moved to useGameController - using imported versions

  // setHadesiaChoice moved to useGameController - using imported version

  // executeNomination, handleVirginGuideConfirm, handleDayAction, handleDayAbilityTrigger
  // moved to useGameController - using imported versions

  // reviveSeat is now imported from useGameController

  // submitVotes moved to useGameController - using imported version

  // executeJudgment moved to useGameController - using imported version

  // 6. 确认处决结果后继续游
  // confirmExecutionResult and enterDuskPhase moved to useGameController - using imported versions

  // declareMayorImmediateWin, handleDayEndTransition moved to useGameController - using imported versions

  // resolveLunaticRps and confirmShootResult moved to useGameController - using imported versions

  // openContextMenuForSeat, handleContextMenu, handleTouchStart, handleTouchEnd, handleTouchMove moved to GameStage component
  // canToggleRedHerring, handleCheckTouchStart, handleCheckTouchEnd, handleCheckTouchMove, handleCheckContextMenu moved to GameStage component
  // handleMenuAction moved to GameStage component

  // toggleStatus moved to useGameController - using imported version

  // confirmRavenkeeperFake, confirmVirginTrigger moved to useGameController - using imported versions

  // 注意此函数已不再使用守鸦人的结果现在直接显示在控制台
  // 保留此函数仅为了兼容性但不会被调用
  // confirmRavenkeeperResult deleted (dead code)

  // handleRestart, confirmRestart, handleSwitchScript, handleNewGame
  // moved to useGameController - using imported versions

  // executeAction from useRoleAction moved to GameStage component
  // seatScale, currentNightNumber, currentWakeSeat, nextWakeSeatId, nextWakeSeat, getDisplayRole, currentWakeRole, nextWakeRole moved to GameStage component

  // Day/Night transition sound effects
  // 注意：计时器初始化已由 useGameFlow.ts 统一管理，此处不再重复设置
  useEffect(() => {
    if (gamePhase === "day") {
      playSound("day");
    } else if (gamePhase === "night" || gamePhase === "firstNight") {
      playSound("night");
    }
  }, [gamePhase, playSound]);

  useEffect(() => {
    setMounted(true);
  }, [setMounted]);

  if (!mounted) return null;

  return (
    <ErrorBoundary
      fallbackTitle="魔典主舞台渲染异常"
      onReset={() => setGamePhase("scriptSelection")}
    >
      <GameActionsProvider controller={controller}>
        <GrimoireTooltipProvider>
          {/* PortraitLock 位于顶层原生视口，彻底摆脱 ScaleLayout transform 的劫持 */}
          <PortraitLock gamePhase={gamePhase} />
          <ScaleLayout>
            {/* data-stage-bg：舞台日夜渐变动画层（经典=深蓝日夜 / 现代=米白纸底，CSS 端覆盖） */}
            <motion.div
              data-stage-bg=""
              className="w-full h-full text-white overflow-hidden"
              initial={{ backgroundColor: "#030712" }}
              animate={{
                backgroundColor:
                  gamePhase === "day"
                    ? "rgb(8, 20, 36)"
                    : gamePhase === "dusk"
                      ? "rgb(20, 16, 14)"
                      : "rgb(3, 7, 18)",
              }}
              transition={{ duration: 1.5, ease: "easeInOut" }}
              onClick={() => {
                // 同上：关闭也必须走 controller 的同一个实例
                controller.setContextMenu(null);
                setShowMenu(false);
              }}
            >
              {/* ===== 通用加载动画不属于暗流涌动等具体剧本===== */}
              {showIntroLoading && (
                <div className="absolute inset-0 z-[9999] flex flex-col items-center justify-center bg-black">
                  <div className="font-sans text-7xl font-black tracking-[0.1em] text-red-400 animate-breath-shadow">
                    拜甘教
                  </div>
                  <div className="mt-8 flex flex-col items-center gap-3">
                    <div className="h-10 w-10 rounded-full border-4 border-red-500 border-t-transparent animate-spin" />
                    <div className="text-lg font-semibold text-red-200/90 font-sans tracking-widest">
                      祈祷中…
                    </div>
                  </div>
                </div>
              )}

              {baronSetupCheck && (
                <div className="absolute inset-0 z-[9900] bg-black/70 flex items-center justify-center px-4">
                  <div className="bg-gray-900 border-4 border-yellow-500 rounded-2xl p-6 max-w-xl w-full space-y-4 shadow-2xl">
                    <div className="text-xl font-bold text-yellow-300">
                      {" "}
                      Setup 校验
                    </div>
                    <p className="text-sm leading-6 text-gray-100">
                      检测到你选择了男(Baron)但当前镇外来者 ? 数量不符规则
                    </p>
                    <div className="text-sm text-gray-200 space-y-2 bg-gray-800/60 rounded-lg p-3 border border-gray-700">
                      <div>
                        当前{baronSetupCheck.current.townsfolk} 个镇民
                        {baronSetupCheck.current.outsider} 个外来者
                      </div>
                      <div className="font-semibold text-yellow-200">
                        建议调整为{baronSetupCheck.recommended.townsfolk} 个镇民
                        {baronSetupCheck.recommended.outsider} 个外来者
                      </div>
                      <div className="text-xs text-gray-400">
                        共 {baronSetupCheck.recommended.total} 人局含男爵自动2
                        名镇民替换为 2 名外来者
                      </div>
                    </div>
                    <p className="text-sm text-gray-300">
                      你可以点击"自动重排"由系统重新分配，点击"我手动调整"后再继续，或在说书人裁量下点击"保持当前配置"直接开始游戏
                    </p>
                    <div className="flex flex-row gap-3">
                      <button
                        onClick={handleBaronAutoRebalance}
                        className="flex-1 py-3 rounded-xl bg-yellow-500 text-black font-bold hover:bg-yellow-400 transition"
                      >
                        自动重排
                      </button>
                      <button
                        onClick={() => setBaronSetupCheck(null)}
                        className="flex-1 py-3 rounded-xl bg-gray-700 text-gray-100 font-bold hover:bg-gray-600 transition"
                      >
                        我手动调 :{" "}
                      </button>
                      <button
                        onClick={() => {
                          setIgnoreBaronSetup(true);
                          setBaronSetupCheck(null);
                        }}
                        className="flex-1 py-3 rounded-xl bg-gray-800 text-gray-100 font-bold hover:bg-gray-700 transition"
                      >
                        保持当前配置
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {/* ===== 剧本选择页：占满整个舞台区域，禁止二次缩放 ===== */}
              {gamePhase === "scriptSelection" && (
                <div data-stage="script-select" className="w-full h-full flex flex-col bg-slate-950 text-white">
                  <ScriptSelection
                    onScriptSelect={setSelectedScript}
                    saveHistory={saveHistory}
                    setGameLogs={setGameLogs}
                    setGamePhase={setGamePhase}
                    onContinue={handleContinueGame}
                  />
                </div>
              )}
              {gamePhase === "setup" && (
                <GameLayout
                  topBar={<GlobalNavBar />}
                  leftPanel={
                    <div className="w-full h-full p-4 bg-transparent">
                      <div className="w-full h-full flex items-center justify-center">
                        <div className="w-full h-full">
                          <RoundTable
                            seats={seats}
                            // ⚠️ 必须传真实 gamePhase：RoundTable 内部用 gamePhase 计算 isDragSwapEnabled
                            //    （setup/check/scriptSelection 才允许拖拽换位），SeatGrid/SeatNode 也依赖它。
                            //    此前漏传 → gamePhase 恒为 undefined → 准备阶段**拖拽换位完全不可用**。
                            gamePhase={gamePhase}
                            nightInfo={null}
                            selectedActionTargets={[]}
                            isPortrait={false}
                            longPressingSeats={new Set()}
                            onSwapSeats={handleSwapSeats}
                            onSeatClick={(id) => {
                              handleSeatClick(id);
                            }}
                            onContextMenu={(e, seatId) => {
                              e.preventDefault();
                              // ⚠️ 必须用 controller.setContextMenu（与 PlayerContextMenu 读取的是**同一个实例**）。
                              // 本文件里的 setContextMenu 来自独立的 useGameState() 调用，
                              // 与 useGameController 内部那个是两份独立状态 —— 写进去菜单组件读不到，
                              // 这正是「准备阶段右键完全没反应」的根因。
                              controller.setContextMenu({
                                x: e.clientX,
                                y: e.clientY,
                                seatId,
                              });
                            }}
                            onTouchStart={(e, _id) => {
                              // Don't preventDefault - let click events work normally
                              e.stopPropagation();
                            }}
                            onTouchEnd={(e, _id) => {
                              // Don't preventDefault - let click events work normally
                              e.stopPropagation();
                            }}
                            onTouchMove={(e, _id) => {
                              // Don't preventDefault - let click events work normally
                              e.stopPropagation();
                            }}
                            setSeatRef={() => {}}
                            getDisplayRoleType={(seat) =>
                              seat.role?.type || null
                            }
                            getDisplayRole={getDisplayRoleForSeat}
                            typeColors={typeColors}
                          />
                        </div>
                      </div>
                    </div>
                  }
                  rightPanel={
                    <div className="h-full flex flex-col overflow-hidden">
                      <div className="px-4 py-2 border-b border-white/10 shrink-0 h-16 flex items-center">
                        {/* 2026-10-13 现代杂志风：标题用衬线墨黑（紫罗兰残留是拼贴感来源） */}
                        <h2 className="text-lg font-bold text-purple-300 theme-modern:text-[color:var(--ink-900)] theme-modern:[font-family:var(--font-display)]">
                          说书人控制台
                        </h2>
                      </div>
                      <div className="flex-1 overflow-y-auto p-4 text-sm min-h-0">
                        <GameSetup
                          seats={seats}
                          selectedScript={selectedScript}
                          selectedRole={selectedRole}
                          setSelectedRole={setSelectedRole}
                          handleSeatClick={handleSeatClick}
                          handlePreStartNight={handlePreStartNight}
                          proceedToCheckPhase={proceedToCheckPhase}
                          filteredGroupedRoles={filteredGroupedRoles}
                          getCompositionStatus={getCompositionStatus}
                          getBaronStatus={getBaronStatus}
                          validateCompositionSetup={validateCompositionSetup}
                          validateBaronSetup={validateBaronSetup}
                          setCompositionError={setCompositionError}
                          setBaronSetupCheck={setBaronSetupCheck}
                          compositionError={compositionError}
                          baronSetupCheck={baronSetupCheck}
                          ignoreBaronSetup={ignoreBaronSetup}
                          setIgnoreBaronSetup={setIgnoreBaronSetup}
                          handleBaronAutoRebalance={handleBaronAutoRebalance}
                          hideSeatingChart={false}
                          onQuickTest={handleQuickTest}
                          onQuickStart={handleQuickStart}
                          onOpenCharadeModal={(targetId?: number | null) => {
                            setCharadeModalTargetSeatId(targetId ?? null);
                            setShowCharadeModal(true);
                          }}
                        />
                      </div>
                    </div>
                  }
                />
              )}
              {/* setup 阶段由上方 GameLayout 内的 RoundTable + GameSetup 负责，
              不再重复渲染 GameStage（否则会叠出第二套圆桌与 GameConsole 控制台） */}
              {/* 🔧 右键菜单必须**无条件渲染**。
                 踩过的两个坑（都是同一个结构问题）：
                 ① 它原先只挂在 <GameModals/> 末尾，而 GameStage 在准备阶段走另一条 return 分支 → 准备阶段没有菜单组件；
                 ② 搬到此处后，又被包在 `gamePhase !== "setup"` 的条件块里 → 准备阶段依然没有菜单组件。
                 因此这里移出条件，任何阶段（含 setup / scriptSelection）都渲染。 */}
              <PlayerContextMenu />

              {gamePhase !== "scriptSelection" && gamePhase !== "setup" && (
                <>
                  <GameStage />
                  <GameModals />
                </>
              )}

              {/* Setup 相关的 Modals 仍然留在本组件中 */}

              {/* 🔧 原「右键上下文菜单 (Setup 阶段专用)」已删除：它与 src/components/game/PlayerContextMenu.tsx
                  是**两套菜单**，导致准备阶段的菜单项/坐标与其它阶段不一致
                  （且它位于 ScaleLayout 内部用 fixed，被 transform 劫持 → 弹窗位置严重偏移）。
                  其准备阶段专属项「取消落座 / 设置伪装身份」已并入统一个 PlayerContextMenu。 */}


              {/* 🎭 伪装身份设置弹窗（右键座位号设置 或 开始游戏强制设置） */}
              <CharadeConfigModal
                isOpen={showCharadeModal}
                onClose={() => {
                  setShowCharadeModal(false);
                  setCharadeModalTargetSeatId(null);
                }}
                seats={seats}
                filteredGroupedRoles={filteredGroupedRoles}
                targetSeatId={charadeModalTargetSeatId}
                onConfirm={(configuredSeats) => {
                  dispatch(gameActions.setSeats(configuredSeats));
                  dispatch(gameActions.updateState({ seats: configuredSeats }));
                  dispatch(gameActions.saveHistory({ seats: configuredSeats }));
                  setShowCharadeModal(false);
                  setCharadeModalTargetSeatId(null);
                  dispatch(
                    gameActions.addLog({
                      day: 0,
                      phase: "setup",
                      message: "🎭 说书人已更新伪装身份设置",
                    })
                  );
                }}
              />
            </motion.div>
          </ScaleLayout>
        </GrimoireTooltipProvider>
      </GameActionsProvider>
    </ErrorBoundary>
  );
}
