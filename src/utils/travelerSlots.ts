import type { Role } from "../../app/data";

/**
 * 旅行者阵营映射：key = `travelers` 槽位下标（0..3），value = 本局说书人指定的阵营。
 */
export type TravelerAlignments =
  | { [slot: number]: "good" | "evil" }
  | null
  | undefined;

/**
 * 旅行者阵营判据（唯一收口）。
 */
export function isTravelerEvil(
  alignments: TravelerAlignments,
  slot: number
): boolean {
  return alignments?.[slot] === "evil";
}

/** travelers 索引 → 旅行者插槽 id（负数编码） */
export function travelerSlotId(travelerIndex: number): number {
  return -(travelerIndex + 1);
}

/** 旅行者插槽 id → travelers 索引；非本编码返回 null */
export function travelerIndexOfSlotId(
  id: number | null | undefined
): number | null {
  if (typeof id !== "number" || !Number.isInteger(id) || id >= 0) return null;
  return -id - 1;
}

/** 是否为旅行者插槽 id（负数整数） */
export function isTravelerSlotId(id: unknown): boolean {
  return typeof id === "number" && Number.isInteger(id) && id < 0;
}

/** 处决记录用的旅行者 id */
export function travelerExecutedId(travelerIndex: number): number {
  return travelerSlotId(travelerIndex);
}

/** 处决记录里的旅行者 id → travelers 索引；非本编码返回 null */
export function travelerIndexOfExecutedId(
  id: number | null | undefined
): number | null {
  return travelerIndexOfSlotId(id);
}

/** 存活的旅行者槽位（槽位非 null = 在场；旅行者的"死亡/离场"就是把槽位置 null） */
export interface TravelerSlot {
  /** 槽位下标 0..3 */
  index: number;
  /** 旅行者插槽 id（负数） */
  slotId: number;
  role: Role;
}

/**
 * 列出当前在场的旅行者槽位（不依赖 app/gameLogic，供纯规则层直接引用而无循环依赖）。
 */
export function listAliveTravelerSlots(
  travelers: (Role | null)[] | null | undefined
): TravelerSlot[] {
  if (!Array.isArray(travelers)) return [];
  const out: TravelerSlot[] = [];
  travelers.forEach((role, index) => {
    if (role) out.push({ index, slotId: travelerSlotId(index), role });
  });
  return out;
}

/** 场上是否存在某个旅行者角色（按 id；槽位非 null 即在场） */
export function hasTravelerRole(
  travelers: (Role | null)[] | null | undefined,
  roleId: string
): boolean {
  return listAliveTravelerSlots(travelers).some((t) => t.role.id === roleId);
}

/** 旅行者插槽 id → 该槽位的角色（不在场/非法返回 null） */
export function travelerRoleAtSlotId(
  travelers: (Role | null)[] | null | undefined,
  slotId: number | null | undefined
): Role | null {
  const index = travelerIndexOfSlotId(slotId);
  if (index === null || !Array.isArray(travelers)) return null;
  return travelers[index] ?? null;
}
