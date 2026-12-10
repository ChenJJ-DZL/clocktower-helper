/**
 * 麻脸巫婆（Pit-Hag）新引擎技能实现
 *
 * 【角色能力】"每个夜晚*，你要选择一名玩家和一个角色，如果该角色不在场，
 *   他变成该角色。如果因此创造了一个恶魔，当晚的死亡由说书人决定。"
 *
 * 每夜选择目标+角色，进行角色变换。
 */
import { roles } from "../../../app/data";
import type { MiddlewareContext } from "../../utils/middlewareTypes";
import { applyRoleKeepingAlignment } from "../../utils/roleChangeAlignment";
import {
  AbilityTriggerTiming,
  createRoleAbility,
} from "../core/roleAbility.types";

const preCheck = async (ctx: MiddlewareContext): Promise<MiddlewareContext> => {
  const seat = ctx.snapshot.seats.find(
    (s: any) => s.id === ctx.actionNode.seatId
  );
  if (!seat || seat.isDead)
    return { ...ctx, aborted: true, abortReason: "已死亡" };
  return ctx;
};

const calculate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const targetId = ctx.targetIds?.[0] ?? ctx.actionNode.targetIds?.[0] ?? null;
  /**
   * 🔴 2026-10-23：确认窗回传的字段名是 `chosenRoleId`（与洗脑师/哲学家同一通路），
   *   本文件原先只认 `newRoleId / roleId` ⇒ 恒 null ⇒ `transformed` 恒 false
   *   ⇒ **角色变换永不生效**（游园惊梦 S21 实测：第 2 夜前后角色表一字未变）。
   */
  /**
   * ⚠️ 优先级：`newRoleId`（**专用字段**）> `chosenRoleId`（确认窗通用字段）> `roleId`。
   *   不能让 `chosenRoleId` 抢在前面 —— 单测/其它角色会把 `chosenRoleId` 塞进共享入参
   *   （`snv_l1_l2::COMMON_INPUT` 就有 `chosenRoleId: "chambermaid"` 给哲学家），
   *   优先读它会让麻脸巫婆拿到别人的角色，且该角色可能已在场 ⇒ 变换被 `isAlreadyInPlay` 挡掉。
   */
  const newRoleId =
    ctx.storytellerInput?.newRoleId ??
    ctx.storytellerInput?.chosenRoleId ??
    ctx.storytellerInput?.roleId ??
    null;

  // 官方规则：如果该角色在场，则无事发生
  const seats = ctx.snapshot.seats ?? [];
  const isAlreadyInPlay =
    newRoleId != null &&
    seats.some(
      (s: any) => s.role?.id === newRoleId || (s as any).roleId === newRoleId
    );

  const canTransform =
    targetId !== null && newRoleId !== null && !isAlreadyInPlay;

  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      abilityResult: {
        targetId,
        newRoleId,
        isAlreadyInPlay,
        transformed: canTransform,
      },
    },
  };
};

const stateUpdate = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  /**
   * ⚠️⚠️ 2026-09-21 修复 P0-B（醉酒/中毒门控缺失）：
   *   本 `stateUpdate` 此前**完全不消费 `ctx.meta.abilityEffective`**
   *   ⇒ 中毒/醉酒的该角色照样施加效果（与已修的 cerenovus / vortox 同类）。
   *
   * 🔒 blocked 分支**只记「选择」与「已受干扰」**，刻意**不写**：
   *   · `snapshot.seats`（死亡 / 状态效果本身就是"效果"，写了就等于能力生效）
   *   · 各角色的特征副作用字段（如相邻中毒名单 / 变身标记 / 交换标记）
   *   ⇒ 说书人能看到技能被发动过，但世界没有变化。
   */

  const abilityEffective = ctx.meta.abilityEffective ?? true;
  if (!abilityEffective) {
    return {
      ...ctx,
      meta: {
        ...ctx.meta,
        pit_hagResult: { ...r, blockedByDrunkOrPoison: true },
        isCorrupted: true,
      },
      snapshot: {
        ...ctx.snapshot,
        _abilityResults: {
          ...((ctx.snapshot as any)._abilityResults ?? {}),
          pit_hag: { ...r, blockedByDrunkOrPoison: true },
        },
      },
    };
  }

  if (!r?.transformed) return ctx;

  const seats = ctx.snapshot.seats ?? [];
  const targetSeat = seats.find((s: any) => s.id === r.targetId);
  /**
   * 🔴 2026-11-01：**角色定义必须取真实的 `app/data` 条目，不能造 stub**。
   *
   * 旧实现写的是
   *   `role: { id: r.newRoleId, name: r.newRoleId, type: isDemonCreated ? "demon" : 旧 type }`
   * 三处都是错的（官方范例 麻脸巫婆#2 / 女裁缝#2 / 涡流#3 全部指向这一点）：
   *   ① `name` 写成了 **roleId**（"no_dashii"），任何报角色名的信息/UI 都会露出英文 id；
   *   ② 非恶魔的新角色**沿用旧 type** ⇒ 把镇民变成爪牙（女巫）后 `isSeatMinion` 仍为 false，
   *      城镇公告员/亡骨魔/镜像双子等一切按类型判定的规则集体失效；
   *   ③ 恶魔用硬编码清单判定，且变成恶魔后**没有保持原阵营** ⇒ 官方「善良的诺-达鲺」被算成邪恶。
   */
  const newRoleDef = roles.find((role) => role.id === r.newRoleId);
  const isDemonCreated = newRoleDef?.type === "demon";

  const nextSeats = seats.map((s: any) => {
    if (s.id === r.targetId) {
      // 阵营保持逻辑收口在 `utils/roleChangeAlignment`（理发师同一处缺陷共用一份实现）
      return applyRoleKeepingAlignment(s, {
        id: newRoleDef?.id ?? r.newRoleId,
        name: newRoleDef?.name ?? r.newRoleId,
        type: newRoleDef?.type ?? s.role?.type ?? "townsfolk",
      });
    }
    return s;
  });

  return {
    ...ctx,
    snapshot: {
      ...ctx.snapshot,
      seats: nextSeats,
      isDemonCreatedByPitHag: isDemonCreated,
      deathDecidedByStoryteller: isDemonCreated,
      roleChanges: [
        ...((ctx.snapshot as any).roleChanges ?? []),
        { seatId: r.targetId, newRole: r.newRoleId },
      ],
      _abilityResults: {
        ...((ctx.snapshot as any)._abilityResults ?? {}),
        pit_hag: r,
      },
    },
    meta: { ...ctx.meta, pitHagResult: r },
  };
};

const postProcess = async (
  ctx: MiddlewareContext
): Promise<MiddlewareContext> => {
  const r = ctx.meta.abilityResult as any;
  if (r?.targetId == null) {
    console.log("[PitHag] 无操作");
    return ctx;
  }
  const newRoleName =
    roles.find((x) => x.id === r.newRoleId)?.name ??
    r.newRoleId ??
    "未指定角色";
  const log = `[PitHag] ${r.targetId + 1}号 → ${newRoleName}`;
  const playerLog = r.transformed
    ? `${r.targetId + 1}号玩家已变为【${newRoleName}】${r.isDemonCreated ? "（创造恶魔，今晚死亡由说书人决定）" : ""}`
    : `${r.targetId + 1}号未发生变化（角色【${newRoleName}】已在场或无效）`;
  console.log(log);
  return {
    ...ctx,
    meta: {
      ...ctx.meta,
      prompt: `唤醒${ctx.actionNode.seatId + 1}号【麻脸巫婆】，选择一名玩家和一个角色进行变换。`,
      abilityLog: log,
      displayInfo: {
        type: "pit_hag_transform",
        targetId: r.targetId,
        newRoleId: r.newRoleId,
        transformed: r.transformed,
        log: playerLog,
      },
    },
  };
};

export const pit_hagAbility = createRoleAbility({
  roleId: "pit_hag",
  abilityId: "pit_hag_transform",
  abilityName: "角色变换",
  triggerTiming: [AbilityTriggerTiming.EVERY_NIGHT],
  firstNightPriority: null,
  otherNightPriority: 11,
  firstNightOnly: false,
  wakePromptId: "role.pit_hag.wake",
  targetConfig: { min: 1, max: 1, allowSelf: true, allowDead: false },
  preCheck: [preCheck],
  calculate: [calculate],
  stateUpdate: [stateUpdate],
  postProcess: [postProcess],
});
