import { useEffect, useRef } from "react";
import type { ReminderToken } from "@/app/data";
import type { GameRecord } from "@/src/types/game";
import { roles } from "../../../app/data";
import { isPlayerEvil } from "../../../app/gameLogic";
import {
  buildDawnAnnouncement,
  collectRevivedThisNight,
} from "../../../src/utils/dawnAnnouncement";
import { useGameActions } from "../../contexts/GameActionsContext";
import { gameActions, useGameContext } from "../../contexts/GameContext";
import { useGameState } from "../../hooks/useGameState";
import { useHistoryController } from "../../hooks/useHistoryController";
import { resolveDamselGuess } from "../../utils/damselRule";
import { getPlagueDoctorMinionTargetConfig } from "../../utils/plagueDoctorMinion";
import { showAlert } from "../../utils/nativeDialogShim";
import { markVoteSettled } from "../../utils/nominationEligibility";
import {
  createSnapshotFromState,
  deleteGameRecord,
  loadGameRecords,
} from "../../utils/persistence";
import { listAliveTravelerSlots } from "../../utils/travelerHooks";
import { nextNominationModalAfterGnome } from "../../utils/nominationFlow";
import { ArtistResultModal } from "../modals/ArtistResultModal";
import { AttackBlockedModal } from "../modals/AttackBlockedModal";
import { BarberSwapModal } from "../modals/BarberSwapModal";
import { CerenovusMadnessModal } from "../modals/CerenovusMadnessModal";
import { ConfirmChoiceModal } from "../modals/ConfirmChoiceModal";
import { ConjurerGuessModal } from "../modals/ConjurerGuessModal";
import { CourtierSelectRoleModal } from "../modals/CourtierSelectRoleModal";
import { DamselGuessModal } from "../modals/DamselGuessModal";
import { DayAbilityModal } from "../modals/DayAbilityModal";
import { DayActionModal } from "../modals/DayActionModal";
import { DreamerResultModal } from "../modals/DreamerResultModal";
import { DrunkCharadeSelectModal } from "../modals/DrunkCharadeSelectModal";
import { EvilTwinExecutionConfirmModal } from "../modals/EvilTwinExecutionConfirmModal";
import { ExecutionResultModal } from "../modals/ExecutionResultModal";
import { GameRecordsModal } from "../modals/GameRecordsModal";
import { GenericAlertModal } from "../modals/GenericAlertModal";
import { GenericConfirmModal } from "../modals/GenericConfirmModal";
import { HadesiaKillConfirmModal } from "../modals/HadesiaKillConfirmModal";
import { IdentityShowcaseModal } from "../modals/IdentityShowcaseModal";
import { InfoResultModal } from "../modals/InfoResultModal";
import { JugglerJudgeModal } from "../modals/JugglerJudgeModal";
import { KazaliSetupModal } from "../modals/KazaliSetupModal";
import { KillConfirmModal } from "../modals/KillConfirmModal";
import { KlutzChoiceModal } from "../modals/KlutzChoiceModal";
import { LunaticRpsModal } from "../modals/LunaticRpsModal";
import { MadnessCheckModal } from "../modals/MadnessCheckModal";
import { MayorThreeAliveModal } from "../modals/MayorThreeAliveModal";
import { ModalWrapper } from "../modals/ModalWrapper";
import { MoonchildKillModal } from "../modals/MoonchildKillModal";
import { MutantMadnessModal } from "../modals/MutantMadnessModal";
import { NightActionConfirmModal } from "../modals/NightActionConfirmModal";
import { NightDeathReportModal } from "../modals/NightDeathReportModal";
import { NightOrderPreviewModal } from "../modals/NightOrderPreviewModal";
import { PacifistConfirmModal } from "../modals/PacifistConfirmModal";
import { PitHagModal } from "../modals/PitHagModal";
import { PlagueDoctorMinionModal } from "../modals/PlagueDoctorMinionModal";
import { PoisonConfirmModal } from "../modals/PoisonConfirmModal";
import { PoisonEvilConfirmModal } from "../modals/PoisonEvilConfirmModal";
import { RangerModal } from "../modals/RangerModal";
import { RavenkeeperFakeModal } from "../modals/RavenkeeperFakeModal";
import { ReminderTokenPanel } from "../modals/ReminderTokenPanel";
import { RestartConfirmModal } from "../modals/RestartConfirmModal";
import { ReviewModal } from "../modals/ReviewModal";
import { RoleCodexModal } from "../modals/RoleCodexModal";
import { RoleSelectModal } from "../modals/RoleSelectModal";
import { SaintExecutionConfirmModal } from "../modals/SaintExecutionConfirmModal";
import { SavantResultModal } from "../modals/SavantResultModal";
import { ShamanConvertModal } from "../modals/ShamanConvertModal";
import { ShootResultModal } from "../modals/ShootResultModal";
import { SlayerSelectTargetModal } from "../modals/SlayerSelectTargetModal";
import { SpyDisguiseModal } from "../modals/SpyDisguiseModal";
import { SpyGrimoireModal } from "../modals/SpyGrimoireModal";
import { StorytellerCorrectionModal } from "../modals/StorytellerCorrectionModal";
import { StorytellerDeathModal } from "../modals/StorytellerDeathModal";
import { StorytellerSelectModal } from "../modals/StorytellerSelectModal";
import { SweetheartDrunkModal } from "../modals/SweetheartDrunkModal";
import { VirginGuideModal } from "../modals/VirginGuideModal";
import { VirginTriggerModal } from "../modals/VirginTriggerModal";
import { VizierExecutionModal } from "../modals/VizierExecutionModal";
import { VoteInputModalContent } from "../modals/VoteInputModal";
import { GameOverOverlay } from "./GameOverOverlay";

export function GameModals() {
  const actions = useGameActions();
  const gameState = useGameState();
  const { dispatch } = useGameContext();
  const { saveHistory } = useHistoryController();

  const {
    currentModal,
    seats,
    victorySnapshot,
    virginGuideInfo,
    klutzChoiceTarget,
    gameLogs,
    gamePhase,
    winResult,
    winReason,
    isPortrait,
    gameRecords,
    selectedScript,
    damselGuessUsedBy,
    damselGuessed,
    reminderTokens,
    nightCount,
    isVortoxWorld,
    deadThisNight,
    hadesiaChoices,
  } = gameState;

  const { nightInfo } = actions;

  // 在打开对局记录弹窗前自动保存当前进行中的对局状态，确保记录实时更新
  const prevModalTypeRef = useRef<string | null>(null);
  useEffect(() => {
    const currType = currentModal?.type ?? null;
    const hasAssignedRoles = seats.some((s) => Boolean(s.role));
    const isActiveGame =
      gamePhase !== "scriptSelection" &&
      gamePhase !== "setup" &&
      hasAssignedRoles;
    if (
      (currType === "GAME_RECORDS" || currType === "SPY_RECORDS") &&
      prevModalTypeRef.current !== currType &&
      isActiveGame
    ) {
      try {
        const now = new Date();
        const record: GameRecord = {
          id: `auto-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          scriptName: selectedScript?.name ?? "未知剧本",
          startTime: gameState.startTime?.toISOString?.() ?? now.toISOString(),
          endTime: now.toISOString(),
          duration: gameState.timer ?? 0,
          winResult: gameState.winResult ?? null,
          winReason: gameState.winReason ?? null,
          seats: JSON.parse(JSON.stringify(seats)),
          gameLogs: gameLogs as any[],
          snapshot: createSnapshotFromState(gameState as any, {
            maxHistory: 5,
          }),
        };
        actions.saveGameRecord?.(record);
      } catch (e) {
        console.error("[GameModals] 自动保存对局记录失败:", e);
      }
    }
    prevModalTypeRef.current = currType;
  }, [
    currentModal,
    selectedScript,
    seats,
    gameLogs,
    gamePhase,
    victorySnapshot,
    gameState,
    actions,
  ]);

  // 🥣 乞丐：投票标记账本 + 可捐赠者（已死 / 仍有幽灵票 / 未捐过）
  const aliveTravelerSlots = listAliveTravelerSlots(gameState.travelers);
  const beggarTraveler =
    aliveTravelerSlots.find((t) => t.role.id === "beggar") ?? null;
  // 🧙 巫毒师：改写投票规则（只有他本人与死亡玩家可投票、免投票标记、忽略过半）
  const voudonTraveler =
    aliveTravelerSlots.find((t) => t.role.id === "voudon") ?? null;
  const beggarLedger = gameState.beggarState ?? { tokens: 0, donations: [] };
  const beggarEligibleDonors = beggarTraveler
    ? seats
        .filter(
          (s) =>
            s.isDead &&
            (s as any).hasGhostVote !== false &&
            !beggarLedger.donations.some((d) => d.donorSeatId === s.id)
        )
        .map((s) => s.id)
    : [];

  // Modal data extraction
  const nightOrderModal =
    currentModal?.type === "NIGHT_ORDER_PREVIEW" ? currentModal.data : null;
  const drunkCharadeSelectModal =
    currentModal?.type === "DRUNK_CHARADE_SELECT" ? currentModal.data : null;
  const voteInputModal =
    currentModal?.type === "VOTE_INPUT" ? currentModal.data : null;
  const roleSelectModal =
    currentModal?.type === "ROLE_SELECT" ? currentModal.data : null;
  const madnessCheckModal =
    currentModal?.type === "MADNESS_CHECK" ? currentModal.data : null;
  // 🎭 畸形秀演员白天疯狂仲裁（说书人独立操作）
  const mutantMadnessModal =
    currentModal?.type === "MUTANT_MADNESS" ? currentModal.data : null;
  const dayActionModal =
    currentModal?.type === "DAY_ACTION" ? currentModal.data : null;
  const dayAbilityModal =
    currentModal?.type === "DAY_ABILITY" ? currentModal.data : null;
  const storytellerSelectModal =
    currentModal?.type === "STORYTELLER_SELECT" ? currentModal.data : null;
  const pacifistConfirmModal =
    currentModal?.type === "PACIFIST_CONFIRM" ? currentModal.data : null;
  const vizierExecutionModal =
    currentModal?.type === "VIZIER_EXECUTION" ? currentModal.data : null;
  const courtierSelectRoleModal =
    currentModal?.type === "COURTIER_SELECT_ROLE" ? currentModal.data : null;
  const poisonConfirmModal =
    currentModal?.type === "POISON_CONFIRM" ? currentModal.data : null;
  const poisonEvilConfirmModal =
    currentModal?.type === "POISON_EVIL_CONFIRM" ? currentModal.data : null;
  const dreamerResultModal =
    currentModal?.type === "DREAMER_RESULT" ? currentModal.data : null;
  const fortuneTellerResultModal =
    currentModal?.type === "FORTUNE_TELLER_RESULT" ? currentModal.data : null;
  const infoResultModal =
    currentModal?.type === "INFO_RESULT" ? currentModal.data : null;
  // 🧠 洗脑师专属：被洗脑玩家的「得知自己被洗脑」夜间节点页
  const cerenovusNoticeModal =
    currentModal?.type === "CERENOVUS_NOTICE" ? currentModal.data : null;
  const artistResultModal =
    currentModal?.type === "ARTIST_RESULT" ? currentModal.data : null;
  const savantResultModal =
    currentModal?.type === "SAVANT_RESULT" ? currentModal.data : null;
  const gamblerJudgeModal =
    currentModal?.type === "GAMBLER_JUDGE" ? currentModal.data : null;
  const jugglerJudgeModal =
    currentModal?.type === "JUGGLER_JUDGE" ? currentModal.data : null;
  const conjurerGuessModal =
    currentModal?.type === "CONJURER_GUESS" ? currentModal.data : null;
  const plagueDoctorMinionModal =
    currentModal?.type === "PLAGUE_DOCTOR_MINION" ? currentModal.data : null;
  const nightDeathReportModal =
    currentModal?.type === "NIGHT_DEATH_REPORT" ? currentModal.data : null;
  const hadesiaKillModal =
    currentModal?.type === "HADESIA_KILL_CONFIRM" ? currentModal.data : null;
  const nightActionConfirmModal =
    currentModal?.type === "NIGHT_ACTION_CONFIRM" ? currentModal.data : null;
  const kazaliSetupModal =
    currentModal?.type === "KAZALI_SETUP" ? currentModal.data : null;
  // 🎙️ 说书人「技能修正页」：结果页确认后弹出，只说书人可见
  const storytellerCorrectionModal =
    currentModal?.type === "STORYTELLER_CORRECTION" ? currentModal.data : null;

  return (
    <>
      {/* Action Data Modals */}
      {courtierSelectRoleModal && (
        <CourtierSelectRoleModal
          isOpen={true}
          sourceId={courtierSelectRoleModal.sourceId}
          roles={courtierSelectRoleModal.roles}
          seats={courtierSelectRoleModal.seats}
          onConfirm={courtierSelectRoleModal.onConfirm}
          onCancel={courtierSelectRoleModal.onCancel}
        />
      )}

      {nightOrderModal && (
        <NightOrderPreviewModal nightOrderModal={nightOrderModal} />
      )}

      {kazaliSetupModal && <KazaliSetupModal data={kazaliSetupModal} />}

      <MayorThreeAliveModal
        isOpen={currentModal?.type === "MAYOR_THREE_ALIVE"}
        onContinue={() => {
          actions.setCurrentModal(null);
          actions.enterDuskPhase();
        }}
        onDeclareWin={actions.declareMayorImmediateWin}
        onCancel={() => actions.setCurrentModal(null)}
      />

      {voteInputModal && (
        <VoteInputModalContent
          voterId={voteInputModal.voterId}
          seats={seats}
          travelers={gameState.travelers ?? []}
          beggarSlotId={beggarTraveler?.slotId ?? null}
          beggarTokens={beggarLedger.tokens}
          beggarEligibleDonors={beggarEligibleDonors}
          beggarDonations={beggarLedger.donations}
          voudonActive={voudonTraveler !== null}
          voudonSlotId={voudonTraveler?.slotId ?? null}
          travelerAlignments={gameState.travelerAlignments ?? {}}
          onGiveBeggarToken={(donorSeatId) => {
            dispatch(gameActions.giveBeggarToken(donorSeatId));
            const donorSeat = seats.find((s) => s.id === donorSeatId);
            const alignment =
              donorSeat && isPlayerEvil(donorSeat) ? "邪恶" : "善良";
            actions.addLog?.({
              day: nightCount,
              phase: gamePhase,
              message: `🥣 ${donorSeatId + 1}号（死亡）把自己的投票标记交给乞丐，乞丐得知其阵营为「${alignment}」`,
            } as any);
          }}
          registerVotes={actions.registerVotes}
          submitVotes={actions.submitVotes}
          onCancelVote={(nomineeId) =>
            actions.cancelNomination?.(undefined, nomineeId)
          }
          setCurrentModal={actions.setCurrentModal}
        />
      )}

      {roleSelectModal && <RoleSelectModal modal={roleSelectModal} />}
      {madnessCheckModal && <MadnessCheckModal modal={madnessCheckModal} />}
      {mutantMadnessModal && <MutantMadnessModal modal={mutantMadnessModal} />}
      {dayActionModal && <DayActionModal modal={dayActionModal} />}
      {virginGuideInfo && <VirginGuideModal />}
      {dayAbilityModal && <DayAbilityModal modal={dayAbilityModal} />}

      {poisonConfirmModal && (
        <PoisonConfirmModal
          targetId={poisonConfirmModal.targetId}
          onConfirm={actions.confirmPoison}
          onCancel={() => {
            actions.setCurrentModal(null);
            actions.setSelectedActionTargets([]);
          }}
        />
      )}

      {poisonEvilConfirmModal && (
        <PoisonEvilConfirmModal
          targetId={poisonEvilConfirmModal.targetId}
          onConfirm={() => {
            if (poisonEvilConfirmModal.targetId !== undefined) {
              actions.confirmPoisonEvil();
              actions.setCurrentModal(null);
            }
          }}
          onCancel={() => {
            actions.setCurrentModal(null);
            actions.setSelectedActionTargets([]);
          }}
        />
      )}

      {nightActionConfirmModal && (
        <NightActionConfirmModal
          data={nightActionConfirmModal}
          seats={seats}
          availableRoles={roles}
          selectedScript={selectedScript}
          onConfirm={(selectedTargetIds, chosenRole) => {
            nightActionConfirmModal.onConfirm(selectedTargetIds, chosenRole);
          }}
          onCancel={() => {
            actions.setCurrentModal(null);
            nightActionConfirmModal.onCancel();
          }}
        />
      )}

      <SaintExecutionConfirmModal
        isOpen={currentModal?.type === "SAINT_EXECUTION_CONFIRM"}
        onConfirm={actions.confirmSaintExecution}
        onCancel={actions.cancelSaintExecution}
      />

      {/* 🐑 旅行者 · 替罪羊：说书人裁定是否代刑 */}
      <ConfirmChoiceModal
        isOpen={currentModal?.type === "TRAVELER_SCAPEGOAT_CHOICE"}
        title="🐑 替罪羊代刑"
        message={
          currentModal?.type === "TRAVELER_SCAPEGOAT_CHOICE"
            ? `${currentModal.data.targetId + 1}号即将被处决。旅行者「替罪羊」与他同阵营且存活，是否由替罪羊代为受刑？`
            : ""
        }
        options={[
          { label: "🐑 替罪羊代刑", value: "substitute" },
          { label: "⚖️ 正常处决", value: "pass" },
        ]}
        onSelect={(v) => {
          if (v === "substitute") actions.confirmScapegoatSubstitute();
          else actions.cancelScapegoatSubstitute();
        }}
        onCancel={actions.cancelScapegoatSubstitute}
      />

      {/* 🔫 旅行者 · 枪手：首次投票统计后选射击目标 */}
      <ConfirmChoiceModal
        isOpen={currentModal?.type === "TRAVELER_GUNSLINGER_CHOICE"}
        title="🔫 枪手射击"
        message="首次投票已被统计。枪手可以选择一名刚投过票的玩家射击（该玩家立即死亡）："
        options={
          currentModal?.type === "TRAVELER_GUNSLINGER_CHOICE"
            ? currentModal.data.eligibleVoterIds.map((id) => ({
                label: `${id + 1}号`,
                value: String(id),
              }))
            : []
        }
        onSelect={(v) => actions.fireGunslinger(Number(v))}
        onCancel={actions.cancelGunslingerFire}
      />

      {/* 🧙 旅行者 · 侏儒：同伴被提名 ⇒ 可杀死提名者；提名与投票照常继续 */}
      <ConfirmChoiceModal
        isOpen={currentModal?.type === "TRAVELER_GNOME_CHOICE"}
        title="🧙 侏儒：是否杀死提名者"
        message={
          currentModal?.type === "TRAVELER_GNOME_CHOICE"
            ? `${currentModal.data.nominatorId + 1}号提名了侏儒的同伴 ${currentModal.data.nomineeId + 1}号。旅行者「侏儒」可以杀死提名者；无论是否发动，本次提名与投票都照常继续。`
            : ""
        }
        options={[{ label: "🧙 杀死提名者，提名继续", value: "kill" }]}
        onSelect={() => {
          if (currentModal?.type !== "TRAVELER_GNOME_CHOICE") return;
          const { nomineeId, nominatorId } = currentModal.data;
          actions.killPlayer(nominatorId, { source: "ability" });
          actions.addLog?.({
            day: nightCount,
            phase: gamePhase,
            message: `🧙 侏儒发动能力：${nominatorId + 1}号提名其同伴，${nominatorId + 1}号被杀死；本次提名与投票照常继续`,
          } as any);
          actions.setCurrentModal?.(
            nextNominationModalAfterGnome({
              travelers: gameState.travelers,
              judgeUsedThisGame:
                gameState.travelerHookChoices?.judgeUsedThisGame,
              gnomeAmigoSeatId: gameState.travelerHookChoices?.gnomeAmigoSeatId,
              nomineeId,
              nominatorId,
            }) as any
          );
        }}
        onCancel={() => {
          if (currentModal?.type !== "TRAVELER_GNOME_CHOICE") return;
          const { nomineeId, nominatorId } = currentModal.data;
          actions.addLog?.({
            day: nightCount,
            phase: gamePhase,
            message: "🧙 侏儒未发动能力，本次提名照常投票",
          } as any);
          actions.setCurrentModal?.(
            nextNominationModalAfterGnome({
              travelers: gameState.travelers,
              judgeUsedThisGame:
                gameState.travelerHookChoices?.judgeUsedThisGame,
              gnomeAmigoSeatId: gameState.travelerHookChoices?.gnomeAmigoSeatId,
              nomineeId,
              nominatorId,
            }) as any
          );
        }}
      />

      {/* ⚖️ 旅行者 · 法官：提名后、投票前，说书人裁定本次提名结局（每局限一次） */}
      <ConfirmChoiceModal
        isOpen={currentModal?.type === "TRAVELER_JUDGE_CHOICE"}
        title="⚖️ 法官裁决"
        message={
          currentModal?.type === "TRAVELER_JUDGE_CHOICE"
            ? `${currentModal.data.nominatorId + 1}号提名了${currentModal.data.nomineeId + 1}号。旅行者「法官」可（每局限一次）改写本次提名：直接执行处决，或让本次投票无效。`
            : ""
        }
        options={[
          { label: "⚖️ 直接执行处决", value: "execute" },
          { label: "🚫 让投票无效", value: "void" },
        ]}
        onSelect={(v) => {
          if (currentModal?.type !== "TRAVELER_JUDGE_CHOICE") return;
          const { nomineeId } = currentModal.data;
          if (v === "execute") {
            dispatch(gameActions.markJudgeUsed("execute"));
            // 该提名就此结算（官方：法官改写了本次提名的结局）⇒ 打结算闩锁
            markVoteSettled();
            dispatch(
              gameActions.updateState({
                todayExecutedId: nomineeId,
                hasExecutedThisDay: true,
              })
            );
            actions.addLog?.({
              day: nightCount,
              phase: gamePhase,
              message: `⚖️ 法官行使能力：本次提名直接执行处决 —— ${nomineeId + 1}号被处决`,
            } as any);
            (actions as any).executePlayer?.(nomineeId);
          } else {
            dispatch(gameActions.markJudgeUsed("void"));
            markVoteSettled();
            actions.addLog?.({
              day: nightCount,
              phase: gamePhase,
              message: `⚖️ 法官行使能力：本次提名投票无效 —— ${nomineeId + 1}号不会被处决`,
            } as any);
            actions.setCurrentModal?.({
              type: "EXECUTION_RESULT",
              data: { message: "⚖️ 法官宣布本次提名投票无效，无人被处决" },
            } as any);
          }
        }}
        onCancel={() => {
          // 「不使用能力」⇒ 不置闩锁（后续每次提名仍会再问一次），照常进入投票
          if (currentModal?.type !== "TRAVELER_JUDGE_CHOICE") return;
          const { nomineeId } = currentModal.data;
          actions.addLog?.({
            day: nightCount,
            phase: gamePhase,
            message: "⚖️ 法官未行使能力，本次提名照常投票",
          } as any);
          actions.setCurrentModal?.({
            type: "VOTE_INPUT",
            data: { voterId: nomineeId },
          } as any);
        }}
      />

      <EvilTwinExecutionConfirmModal
        isOpen={currentModal?.type === "EVIL_TWIN_EXECUTION_CONFIRM"}
        onConfirm={actions.confirmEvilTwinExecution}
        onCancel={actions.cancelEvilTwinExecution}
      />

      <LunaticRpsModal
        isOpen={currentModal?.type === "LUNATIC_RPS"}
        nominatorId={
          currentModal?.type === "LUNATIC_RPS"
            ? currentModal.data.nominatorId
            : null
        }
        targetId={
          currentModal?.type === "LUNATIC_RPS" ? currentModal.data.targetId : 0
        }
        onResolve={(isLoss) => {
          actions.resolveLunaticRps(isLoss ? "lose" : "win");
        }}
      />

      <VirginTriggerModal
        isOpen={currentModal?.type === "VIRGIN_TRIGGER"}
        onConfirm={actions.confirmVirginTrigger}
        onCancel={() => actions.setCurrentModal(null)}
      />

      {currentModal?.type === "RAVENKEEPER_FAKE" && (
        <RavenkeeperFakeModal
          targetId={currentModal.data.targetId}
          roles={roles}
          onSelect={actions.confirmRavenkeeperFake}
        />
      )}

      <StorytellerDeathModal
        isOpen={currentModal?.type === "STORYTELLER_DEATH"}
        sourceId={
          currentModal?.type === "STORYTELLER_DEATH"
            ? currentModal.data.sourceId
            : 0
        }
        seats={seats}
        onConfirm={(targetId) => actions.confirmStorytellerDeath(targetId)}
      />

      <SweetheartDrunkModal
        isOpen={currentModal?.type === "SWEETHEART_DRUNK"}
        sourceId={
          currentModal?.type === "SWEETHEART_DRUNK"
            ? currentModal.data.sourceId
            : 0
        }
        seats={seats}
        onConfirm={actions.confirmSweetheartDrunk}
      />

      <KlutzChoiceModal
        isOpen={currentModal?.type === "KLUTZ_CHOICE"}
        sourceId={
          currentModal?.type === "KLUTZ_CHOICE" ? currentModal.data.sourceId : 0
        }
        seats={seats}
        selectedTarget={klutzChoiceTarget}
        onSelectTarget={actions.setKlutzChoiceTarget}
        onConfirm={() => actions.confirmKlutzChoice()}
        onCancel={() => {
          actions.setCurrentModal(null);
          actions.setKlutzChoiceTarget(null);
        }}
      />

      {hadesiaKillModal && (
        <HadesiaKillConfirmModal
          isOpen={true}
          targetIds={hadesiaKillModal.targetIds}
          seats={seats}
          choices={hadesiaChoices ?? {}}
          onSetChoice={actions.setHadesiaChoice}
          onConfirm={actions.confirmHadesia}
          onCancel={actions.cancelHadesia}
        />
      )}

      <MoonchildKillModal
        isOpen={currentModal?.type === "MOONCHILD_KILL"}
        sourceId={
          currentModal?.type === "MOONCHILD_KILL"
            ? currentModal.data.sourceId
            : 0
        }
        seats={seats}
        onConfirm={actions.confirmMoonchildKill}
      />

      {currentModal?.type === "REVIEW" && (
        <ReviewModal
          isOpen={true}
          onClose={() => actions.setCurrentModal(null)}
          seats={seats}
          victorySnapshot={
            victorySnapshot && victorySnapshot.length > 0
              ? victorySnapshot
              : seats
          }
          gameLogs={gameLogs}
          gamePhase={gamePhase}
          winResult={winResult}
          winReason={winReason}
          isPortrait={isPortrait}
        />
      )}

      {/* 提醒标记面板 */}
      {currentModal?.type === "REMINDER_TOKENS" && (
        <ModalWrapper
          title={`🏷️ 提醒标记 — ${seats.find((s) => s.id === currentModal.data.seatId)?.playerName || `${currentModal.data.seatId + 1}号`}`}
          onClose={() => actions.setCurrentModal(null)}
        >
          <ReminderTokenPanel
            seatId={currentModal.data.seatId}
            tokens={reminderTokens?.[currentModal.data.seatId] ?? []}
            playerName={
              seats.find((s) => s.id === currentModal.data.seatId)?.playerName
            }
            onAdd={(seatId: number, token: ReminderToken) => {
              saveHistory();
              const current = reminderTokens ?? {};
              const seatTokens = current[seatId] ?? [];
              dispatch(
                gameActions.updateState({
                  reminderTokens: {
                    ...current,
                    [seatId]: [...seatTokens, token],
                  },
                })
              );
            }}
            onRemove={(seatId: number, tokenId: string) => {
              saveHistory();
              const current = reminderTokens ?? {};
              const seatTokens = (current[seatId] ?? []).filter(
                (t: ReminderToken) => t.id !== tokenId
              );
              dispatch(
                gameActions.updateState({
                  reminderTokens: { ...current, [seatId]: seatTokens },
                })
              );
            }}
            onClose={() => actions.setCurrentModal(null)}
            noOverlay
          />
        </ModalWrapper>
      )}

      <GameRecordsModal
        isOpen={currentModal?.type === "GAME_RECORDS"}
        onClose={() => actions.setCurrentModal(null)}
        gameRecords={gameRecords}
        isPortrait={isPortrait}
        onContinue={(actions as any).handleContinueGame}
        onDeleteRecord={(recordId) => {
          deleteGameRecord(recordId);
          dispatch(gameActions.setGameRecords(loadGameRecords()));
        }}
      />

      {/**
       * ⚠️ 2026-10-23 删掉了一段**重复渲染**：这里原本还有
       *   `<RoleInfoModal isOpen={currentModal?.type === "ROLE_INFO"} …/>`，
       *   而下方 `(ROLE_CODEX || ROLE_INFO)` 分支又会渲染 `RoleCodexModal`
       *   ⇒ 同一个 `ROLE_INFO` 会**同时弹出两个窗**（叠加）。
       *   且 `RoleInfoModal` 需要 `filteredGroupedRoles / groupedRoles` 等
       *   setup 期才有的四份 props，游戏内根本构造不出来 —— 这正是它
       *   长期 `ENTRY_LOST`（零生产点）的根因。
       *   ⇒ 统一由 `RoleCodexModal` 承担（超集：图鉴 + 角色详情），
       *     入口见 `GlobalNavBar` 的「📖 图鉴」与座位右键「ℹ️ 角色资料」。
       */}

      <ExecutionResultModal
        isOpen={currentModal?.type === "EXECUTION_RESULT"}
        message={
          currentModal?.type === "EXECUTION_RESULT"
            ? currentModal.data.message
            : ""
        }
        onConfirm={actions.confirmExecutionResult}
      />

      <PacifistConfirmModal
        isOpen={!!pacifistConfirmModal}
        targetId={pacifistConfirmModal?.targetId ?? 0}
        onResolve={(saved: boolean) => {
          if (!pacifistConfirmModal) return;
          const cb = pacifistConfirmModal.onResolve;
          actions.setCurrentModal(null);
          cb(saved);
        }}
      />

      <VizierExecutionModal
        isOpen={!!vizierExecutionModal}
        targetId={vizierExecutionModal?.targetId ?? 0}
        vizierId={vizierExecutionModal?.vizierId ?? 0}
        onResolve={(execute: boolean) => {
          if (!vizierExecutionModal) return;
          const cb = vizierExecutionModal.onResolve;
          actions.setCurrentModal(null);
          cb(execute);
        }}
      />

      <ShootResultModal
        isOpen={currentModal?.type === "SHOOT_RESULT"}
        message={
          currentModal?.type === "SHOOT_RESULT" ? currentModal.data.message : ""
        }
        isDemonDead={
          currentModal?.type === "SHOOT_RESULT"
            ? currentModal.data.isDemonDead
            : false
        }
        targetId={
          currentModal?.type === "SHOOT_RESULT"
            ? currentModal.data.targetId
            : undefined
        }
        shooterId={
          currentModal?.type === "SHOOT_RESULT"
            ? currentModal.data.shooterId
            : undefined
        }
        phaseText={
          currentModal?.type === "SHOOT_RESULT"
            ? currentModal.data.phaseText
            : undefined
        }
        detail={
          currentModal?.type === "SHOOT_RESULT"
            ? currentModal.data.detail
            : undefined
        }
        onConfirm={actions.confirmShootResult}
      />

      {currentModal?.type === "SLAYER_SELECT_TARGET" && (
        <SlayerSelectTargetModal
          isOpen={true}
          shooterId={currentModal.data.shooterId}
          seats={seats}
          onConfirm={(targetId) => {
            actions.handleSlayerTargetSelect(targetId);
          }}
          onCancel={() => {
            actions.setCurrentModal(null);
          }}
        />
      )}

      {currentModal?.type === "KILL_CONFIRM" && (
        <KillConfirmModal
          targetId={currentModal.data.targetId}
          isImpSelfKill={
            !!(
              nightInfo &&
              nightInfo.effectiveRole.id === "imp" &&
              currentModal.data.targetId === nightInfo.seat.id
            )
          }
          onConfirm={actions.confirmKill}
          onCancel={() => {
            actions.setCurrentModal(null);
            actions.setSelectedActionTargets([]);
          }}
        />
      )}

      <AttackBlockedModal
        isOpen={currentModal?.type === "ATTACK_BLOCKED"}
        targetId={
          currentModal?.type === "ATTACK_BLOCKED"
            ? currentModal.data.targetId
            : 0
        }
        reason={
          currentModal?.type === "ATTACK_BLOCKED"
            ? currentModal.data.reason
            : ""
        }
        demonName={
          currentModal?.type === "ATTACK_BLOCKED"
            ? currentModal.data.demonName
            : undefined
        }
        onClose={() => actions.setCurrentModal(null)}
      />

      <PitHagModal
        isOpen={currentModal?.type === "PIT_HAG"}
        targetId={
          currentModal?.type === "PIT_HAG" ? currentModal.data.targetId : null
        }
        roleId={
          currentModal?.type === "PIT_HAG" ? currentModal.data.roleId : null
        }
        seats={seats}
        roles={roles}
        onRoleChange={(roleId) => {
          const current = currentModal;
          if (current?.type === "PIT_HAG") {
            actions.setCurrentModal({
              ...current,
              data: { ...current.data, roleId },
            });
          }
        }}
        onCancel={() => actions.setCurrentModal(null)}
        onContinue={() => {}}
      />

      <RangerModal
        isOpen={currentModal?.type === "RANGER"}
        targetId={
          currentModal?.type === "RANGER" ? currentModal.data.targetId : 0
        }
        roleId={
          currentModal?.type === "RANGER" ? currentModal.data.roleId : null
        }
        seats={seats}
        roles={roles}
        selectedScript={selectedScript}
        onRoleChange={(roleId) => {
          const current = currentModal;
          if (current?.type === "RANGER") {
            actions.setCurrentModal({
              ...current,
              data: { ...current.data, roleId },
            });
          }
        }}
        onConfirm={() => {
          const rangerModalData =
            currentModal?.type === "RANGER" ? currentModal.data : null;
          if (!rangerModalData?.roleId) {
            showAlert("必须选择一个未在场的镇民角色");
            return;
          }
          const newRole = roles.find(
            (r) => r.id === rangerModalData?.roleId && r.type === "townsfolk"
          );
          if (!newRole) {
            showAlert("角色无效，请重新选择");
            return;
          }
          const targetId = rangerModalData.targetId;
          actions.setSeats((prev: any[]) =>
            prev.map((s: any) => {
              if (s.id !== targetId) return s;
              return actions.cleanseSeatStatuses(
                {
                  ...s,
                  role: newRole,
                  charadeRole: null,
                  isDemonSuccessor: false,
                },
                { keepDeathState: true }
              );
            })
          );
          actions.addLog(
            `巡山人将 ${rangerModalData.targetId + 1}号(落难少女) 变为 ${newRole.name}`
          );
          actions.insertIntoWakeQueueAfterCurrent(rangerModalData.targetId, {
            roleOverride: newRole,
            logLabel: `${rangerModalData.targetId + 1}号(${newRole.name})`,
          });
          actions.setCurrentModal(null);
          actions.continueToNextAction();
        }}
      />

      <DamselGuessModal
        isOpen={currentModal?.type === "DAMSEL_GUESS"}
        minionId={
          currentModal?.type === "DAMSEL_GUESS"
            ? currentModal.data.minionId
            : null
        }
        targetId={
          currentModal?.type === "DAMSEL_GUESS"
            ? currentModal.data.targetId
            : null
        }
        seats={seats}
        damselGuessUsedBy={damselGuessUsedBy}
        onMinionChange={(minionId) => {
          const current = currentModal;
          if (current?.type === "DAMSEL_GUESS") {
            actions.setCurrentModal({
              ...current,
              data: { ...current.data, minionId },
            });
          }
        }}
        onTargetChange={(targetId) => {
          const current = currentModal;
          if (current?.type === "DAMSEL_GUESS") {
            actions.setCurrentModal({
              ...current,
              data: { ...current.data, targetId },
            });
          }
        }}
        onCancel={() => actions.setCurrentModal(null)}
        onConfirm={() => {
          const damselModalData =
            currentModal?.type === "DAMSEL_GUESS" ? currentModal.data : null;
          if (
            !damselModalData ||
            damselModalData.minionId === null ||
            damselModalData.targetId === null
          )
            return;
          const { minionId, targetId } = damselModalData;
          // 判据唯一事实源：utils/damselRule（官方原文逐条落库）
          const resolution = resolveDamselGuess({
            seats,
            minionId,
            targetId,
            // 「已被猜测」是**全局一次**：旧实现按 per-minion 记账 → 违规
            alreadyGuessed:
              damselGuessed === true || damselGuessUsedBy.length > 0,
          });
          actions.setCurrentModal(null);
          if (!resolution.consumesGuess) {
            actions.addLog(
              `🎯 ${minionId + 1}号的猜测未生效：${resolution.reason}`
            );
            return;
          }
          actions.setDamselGuessUsedBy((prev: any[]) =>
            prev.includes(minionId) ? prev : [...prev, minionId]
          );
          if (resolution.evilWins) {
            // 落状态（快照/持久化/能力管道都要读到），再判终局
            actions.setDamselGuessed?.(true);
            actions.addLog(
              `🎯 爪牙猜中 ${targetId + 1}号是落难少女 —— 邪恶阵营获胜`
            );
            actions.checkGameOver(seats, undefined, undefined, true);
            return;
          }
          // 官方：猜测错误「无事发生」—— 旧实现让猜测者当场死亡，违规
          actions.addLog(
            `🎯 爪牙猜测失败：${targetId + 1}号不是落难少女；本局猜测机会已用完`
          );
        }}
      />

      <ShamanConvertModal />
      <BarberSwapModal />
      <SpyDisguiseModal />
      {currentModal?.type === "SPY_RECORDS" && (
        <SpyGrimoireModal
          isOpen={true}
          onClose={() => {
            actions.setCurrentModal(null);
            actions.continueToNextAction();
          }}
          seats={seats}
          gameLogs={gameLogs}
          nightCount={nightCount}
          reminderTokens={reminderTokens}
          isPortrait={isPortrait}
        />
      )}

      {currentModal?.type === "IDENTITY_SHOWCASE" && (
        <IdentityShowcaseModal
          isOpen={true}
          onClose={() => {
            actions.setCurrentModal(null);
            // P2（M-06）：关闭告知牌回到魔典底板时立即拉起防窥遮罩，防止明文泄露
            dispatch(gameActions.setPrivacyShieldActive(true));
          }}
          onFinish={() => {
            actions.setCurrentModal(null);
            dispatch(gameActions.setPrivacyShieldActive(true));
          }}
          seats={seats}
          initialSeatId={currentModal.data?.initialSeatId}
        />
      )}

      {(currentModal?.type === "ROLE_CODEX" ||
        currentModal?.type === "ROLE_INFO") && (
        <RoleCodexModal
          isOpen={true}
          onClose={() => actions.setCurrentModal(null)}
          initialRoleId={(currentModal as any).data?.roleId}
        />
      )}

      {storytellerSelectModal && (
        <StorytellerSelectModal
          sourceId={storytellerSelectModal.sourceId}
          roleId={storytellerSelectModal.roleId}
          roleName={storytellerSelectModal.roleName}
          description={storytellerSelectModal.description}
          targetCount={storytellerSelectModal.targetCount ?? 1}
          title={storytellerSelectModal.title}
          confirmLabel={storytellerSelectModal.confirmLabel}
          filterCandidates={storytellerSelectModal.filterCandidates}
          seats={seats}
          onConfirm={storytellerSelectModal.onConfirm}
          onCancel={() => actions.setCurrentModal(null)}
        />
      )}

      {drunkCharadeSelectModal && (
        <DrunkCharadeSelectModal
          isOpen={true}
          onClose={() => actions.setCurrentModal(null)}
          onConfirm={actions.handleDrunkCharadeSelect}
          drunkSeat={
            seats.find((s: any) => s.id === drunkCharadeSelectModal.seatId) ||
            null
          }
          availableTownsfolkRoles={drunkCharadeSelectModal.availableRoles}
          selectedScriptId={drunkCharadeSelectModal.scriptId}
        />
      )}

      {dreamerResultModal && (
        <DreamerResultModal
          roleA={dreamerResultModal.roleA}
          roleB={dreamerResultModal.roleB}
          onClose={() => {
            actions.setCurrentModal(null);
            actions.continueToNextAction();
          }}
        />
      )}

      {fortuneTellerResultModal && (
        <InfoResultModal
          roleName={
            fortuneTellerResultModal.roleName ||
            (fortuneTellerResultModal.actorSeatNo
              ? `${fortuneTellerResultModal.actorSeatNo}号-占卜师`
              : "占卜师")
          }
          resultText={
            fortuneTellerResultModal.result
              ? "【有】这两名玩家中有恶魔"
              : "【没有】这两名玩家中没有恶魔"
          }
          onConfirm={() => {
            actions.setCurrentModal(null);
            actions.continueToNextAction();
          }}
          onModify={() => {
            actions.setCurrentModal(null);
            actions.setSelectedActionTargets([]);
          }}
        />
      )}

      {/* 🧠 洗脑师专属结果页 / 被洗脑告知页（默认玩家视角 + 长按 1.5 秒解锁说书人视图）。
          玩家侧只有「你需要疯狂证明自己是【X】」+ 副标题；行动者真值只在解锁视图。 */}
      {infoResultModal?.cerenovusResult && (
        <CerenovusMadnessModal
          data={{
            targetId: infoResultModal.cerenovusResult.targetId,
            roleName: infoResultModal.cerenovusResult.roleName,
            actorSeatId: infoResultModal.cerenovusSeatId,
            actorRoleName: infoResultModal.cerenovusRoleName,
          }}
          onConfirm={() => {
            actions.setCurrentModal(null);
            if (infoResultModal.onNext) {
              infoResultModal.onNext();
            } else {
              actions.continueToNextAction();
            }
          }}
          onMadnessCheck={
            infoResultModal.cerenovusSeatId != null &&
            typeof (actions as any).handleDayAbility === "function"
              ? () =>
                  (actions as any).handleDayAbility(
                    infoResultModal.cerenovusSeatId
                  )
              : undefined
          }
        />
      )}

      {cerenovusNoticeModal && (
        <CerenovusMadnessModal
          data={cerenovusNoticeModal}
          onConfirm={() => {
            actions.setCurrentModal(null);
            actions.continueToNextAction();
          }}
          onMadnessCheck={
            cerenovusNoticeModal.actorSeatId != null &&
            typeof (actions as any).handleDayAbility === "function"
              ? () =>
                  (actions as any).handleDayAbility(
                    cerenovusNoticeModal.actorSeatId
                  )
              : undefined
          }
        />
      )}

      {/* 🧠 洗脑师专属结果页：改由上面的专属弹窗渲染。
          通用 <InfoResultModal/> 的标题是「${roleName} - 结果」（例：
          「11号-洗脑师 - 结果」），会把行动者的座位号/角色名直接暴露给
          被洗脑的玩家 —— 这里条件跳过，玩家侧永远看不到行动者信息。 */}
      {infoResultModal && !infoResultModal.cerenovusResult && (
        <InfoResultModal
          roleName={infoResultModal.roleName}
          resultText={infoResultModal.resultText}
          storytellerFacing={infoResultModal.storytellerFacing}
          onConfirm={() => {
            /**
             * 🎙️ 技能修正页（2026-09-14 用户要求）：
             * 结果页是给玩家看的，不能写"击杀失败/被僧侣挡下"；
             * 若引擎给出了 `storytellerCorrection`，则在玩家点完「确认结果」后
             * **紧接着**弹出**说书人专用**修正页，说明真实原因；
             * 说书人点「知道了，继续」后才真正推进夜间流程。
             */
            if (infoResultModal.storytellerCorrection) {
              actions.setCurrentModal({
                type: "STORYTELLER_CORRECTION",
                data: {
                  correction: infoResultModal.storytellerCorrection,
                  roleName: infoResultModal.roleName,
                  onNext: () => {
                    actions.setCurrentModal(null);
                    if (infoResultModal.onNext) {
                      infoResultModal.onNext();
                    } else {
                      actions.continueToNextAction();
                    }
                  },
                },
              });
              return;
            }
            actions.setCurrentModal(null);
            // 如果有关联的下一步动作（如占卜师需要先执行能力），调用它
            if (infoResultModal.onNext) {
              infoResultModal.onNext();
            } else {
              actions.continueToNextAction();
            }
          }}
          onModify={() => {
            actions.setCurrentModal(null);
            actions.setSelectedActionTargets([]);
          }}
        />
      )}

      {/* 🎙️ 说书人「技能修正页」：结果页确认后弹出，只说书人可见。 */}
      {storytellerCorrectionModal && (
        <StorytellerCorrectionModal
          correction={storytellerCorrectionModal.correction}
          roleName={storytellerCorrectionModal.roleName}
          onNext={storytellerCorrectionModal.onNext}
        />
      )}

      {artistResultModal && (
        <ArtistResultModal
          onClose={(result) => {
            if (result) {
              actions.addLog(result);
              actions.setSeats((prev: any[]) =>
                prev.map((s: any) => {
                  const isArtist =
                    s.role?.id === "artist" ||
                    (s.role?.id === "drunk" && s.charadeRole?.id === "artist");
                  return isArtist
                    ? {
                        ...s,
                        hasUsedDayAbility: true,
                        dayAbilityResult: {
                          type: "ARTIST_RESULT",
                          result,
                        },
                      }
                    : s;
                })
              );
            }
            actions.setCurrentModal(null);
          }}
        />
      )}

      {savantResultModal && (
        <SavantResultModal
          initialInfoA={savantResultModal.infoA}
          initialInfoB={savantResultModal.infoB}
          isReadOnly={savantResultModal.isReadOnly}
          onClose={(infoA, infoB) => {
            if (!savantResultModal.isReadOnly && infoA && infoB) {
              actions.addLog(`博学者获得信息：\n1. ${infoA}\n2. ${infoB}`);
              actions.setSeats((prev: any[]) =>
                prev.map((s: any) => {
                  const isSavant =
                    s.role?.id === "savant" ||
                    s.role?.id === "savant_mr" ||
                    (s.role?.id === "drunk" && s.charadeRole?.id === "savant");
                  if (isSavant) {
                    actions.markDailyAbilityUsed?.("savant", s.id);
                    actions.markDailyAbilityUsed?.("savant_mr", s.id);
                    return {
                      ...s,
                      hasUsedDayAbility: true,
                      dayAbilityResult: {
                        type: "SAVANT_RESULT",
                        infoA,
                        infoB,
                      },
                    };
                  }
                  return s;
                })
              );
            }
            actions.setCurrentModal(null);
          }}
        />
      )}

      {gamblerJudgeModal && (
        <ModalWrapper
          title="🎲 赌徒判定"
          onClose={() => actions.setCurrentModal(null)}
          className="max-w-md"
          footer={
            <div className="flex gap-3 w-full justify-end">
              <button
                onClick={() => {
                  const msg = `${gamblerJudgeModal.seatId + 1}号【赌徒】的猜测被判定为真（猜对），存活`;
                  actions.addLog(msg);
                  actions.setSeats((prev: any[]) =>
                    prev.map((s: any) =>
                      s.id === gamblerJudgeModal.seatId
                        ? {
                            ...s,
                            hasUsedDayAbility: true,
                            dayAbilityResult: {
                              type: "GAMBLER_JUDGE",
                              message: msg,
                              summary: msg,
                            },
                          }
                        : s
                    )
                  );
                  actions.setCurrentModal(null);
                }}
                className="flex-1 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-semibold transition-colors"
              >
                判断为真（猜对）
              </button>
              <button
                onClick={() => {
                  actions.killPlayer(gamblerJudgeModal.seatId, {
                    source: "gambler_day",
                    recordNightDeath: true,
                  });
                  const msg = `${gamblerJudgeModal.seatId + 1}号【赌徒】的猜测被判定为假（猜错），死亡！`;
                  actions.addLog(msg);
                  actions.setSeats((prev: any[]) =>
                    prev.map((s: any) =>
                      s.id === gamblerJudgeModal.seatId
                        ? {
                            ...s,
                            hasUsedDayAbility: true,
                            dayAbilityResult: {
                              type: "GAMBLER_JUDGE",
                              message: msg,
                              summary: msg,
                            },
                          }
                        : s
                    )
                  );
                  actions.setCurrentModal(null);
                }}
                className="flex-1 px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl font-semibold transition-colors"
              >
                判定为假（猜错）
              </button>
            </div>
          }
        >
          <div className="text-base text-slate-200 py-2 leading-relaxed text-center">
            {gamblerJudgeModal.seatId + 1}号【赌徒】使用了「赌徒猜测」。
            <br />
            说书人判定该玩家对目标角色的猜测是否正确？
          </div>
        </ModalWrapper>
      )}

      {jugglerJudgeModal && (
        <JugglerJudgeModal
          seatId={jugglerJudgeModal.seatId}
          seats={seats}
          isVortoxWorld={isVortoxWorld}
          onConfirm={(correctCount: number) => {
            const msg = `杂耍艺人公开猜测：得知的数字为 ${correctCount}`;
            actions.addLog(
              `🤹 ${jugglerJudgeModal.seatId + 1}号【杂耍艺人】使用技能，说书人记录得知的数字为 ${correctCount}`
            );
            actions.setSeats((prev: any[]) =>
              prev.map((s: any) =>
                s.id === jugglerJudgeModal.seatId
                  ? {
                      ...s,
                      hasUsedDayAbility: true,
                      dayAbilityResult: {
                        type: "JUGGLER_JUDGE",
                        correctCount,
                        message: msg,
                        summary: msg,
                      },
                    }
                  : s
              )
            );
            actions.setCurrentModal(null);
          }}
          onClose={() => actions.setCurrentModal(null)}
        />
      )}

      {plagueDoctorMinionModal && (() => {
        const cfg = getPlagueDoctorMinionTargetConfig(
          plagueDoctorMinionModal.minionRoleId
        );
        return (
          <PlagueDoctorMinionModal
            sourceSeatId={plagueDoctorMinionModal.sourceSeatId}
            minionRoleId={plagueDoctorMinionModal.minionRoleId}
            minionRoleName={plagueDoctorMinionModal.minionRoleName}
            seats={seats}
            minTargets={cfg.min ?? 0}
            maxTargets={cfg.max ?? 1}
            allowDead={Boolean(cfg.allowDead)}
            onConfirm={(targetIds) => {
              void actions.handlePlagueDoctorMinionConfirm?.(
                plagueDoctorMinionModal.sourceSeatId,
                targetIds
              );
            }}
            onCancel={() => actions.setCurrentModal(null)}
          />
        );
      })()}

      {conjurerGuessModal && (
        <ConjurerGuessModal
          seatId={conjurerGuessModal.seatId}
          seats={seats}
          onConfirm={(demonIds, minionIds) => {
            void actions.handleConjurerGuess?.(
              conjurerGuessModal.seatId,
              demonIds,
              minionIds
            );
          }}
          onCancel={() => actions.setCurrentModal(null)}
        />
      )}

      <RestartConfirmModal
        isOpen={currentModal?.type === "RESTART_CONFIRM"}
        onConfirm={actions.confirmRestart}
        onCancel={() => actions.setCurrentModal(null)}
      />

      {/**
       * ⚠️⚠️ 2026-09-21 修复 P0（用户实测报告）：「刚进白天点撤销，只能看到平安夜弹窗，
       *   只能点『进入白天』，实际无法撤销。」
       *
       * 旧条件：`(nightDeathReportModal || gamePhase === "dawnReport")`
       *   —— 撤销会把 `gamePhase` **从快照恢复**成 `"dawnReport"`
       *      （见 `utils/undoSnapshot.ts:110`：它只清了 `currentModal`，
       *        但 `gamePhase` 在 `SNAPSHOT_KEYS` 里，会被一并还原）；
       *   —— 于是这个 `|| gamePhase === "dawnReport"` 分支**强制重新渲染**
       *      平安夜弹窗，且它**全屏 + 只有一个「确认」出口**
       *      （`onConfirm` → `confirmNightDeathReport()` → 推进到白天）
       *   ⇒ 撤销按钮被弹窗遮住 ⇒ **撤销链被彻底截断**（点一次撤销 = 原地打转）。
       *
       * 改为**只认 `currentModal`**：
       *   · 正常流转仍显示 —— 夜晚结束一定由
       *     `useNightSnapshot.continueToNextAction()` 设置
       *     `{ type: "NIGHT_DEATH_REPORT", data: { message } }`（:386-400），
       *     该弹窗照常弹出，行为不变；
       *   · 撤销后 `currentModal` 已被 `undoSnapshot` 清空 ⇒ 弹窗不再出现
       *     ⇒ 说书人可以继续点撤销逐级回退。
       */}
      {nightDeathReportModal && (
        <NightDeathReportModal
          message={
            nightDeathReportModal?.message ??
            /**
             * 兜底（正常流转时上面已有 message）。也必须走唯一格式化入口：
             * 官方要求「先宣布死亡，再宣布复活」，这里少了复活段就会与主路径不一致。
             */
            buildDawnAnnouncement({
              deadThisNight,
              revivedThisNight: collectRevivedThisNight(
                seats as any,
                nightCount
              ),
            })
          }
          onConfirm={() => {
            if (gamePhase === "dawnReport") {
              actions.confirmNightDeathReport();
            } else {
              actions.setCurrentModal(null);
              actions.continueToNextAction();
            }
          }}
        />
      )}
      {currentModal?.type === "GENERIC_ALERT" && (
        <GenericAlertModal
          title={currentModal.data.title}
          message={currentModal.data.message}
          onClose={() => actions.setCurrentModal(null)}
        />
      )}
      {currentModal?.type === "GENERIC_CONFIRM" && (
        <GenericConfirmModal
          title={currentModal.data.title}
          message={currentModal.data.message}
          confirmLabel={currentModal.data.confirmLabel}
          cancelLabel={currentModal.data.cancelLabel}
          onConfirm={() => {
            currentModal.data.onConfirm();
            actions.setCurrentModal(null);
          }}
          onCancel={() => {
            currentModal.data.onCancel?.();
            actions.setCurrentModal(null);
          }}
        />
      )}

      <GameOverOverlay />
    </>
  );
}
