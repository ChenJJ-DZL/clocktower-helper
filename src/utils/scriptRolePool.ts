/**
 * 剧本角色池过滤 —— 假信息 / 微调下拉的唯一来源
 * ==================================================================
 * 背景（P1-1）：调查员 / 图书管理员 / 洗衣妇在「醉酒·中毒·涡流」生成假信息时，
 * 兜底把 `app/data.ts` 的**全量 roles** 塞进候选池 ⇒ 暗流涌动局能报出
 * 维齐尔 / 精神病患者 / 狂热者 / 魔像 等剧本外角色（报告 2 实锤）。
 *
 * 约定：snapshot.scriptRoleIds 存在且非空 ⇒ 只允许该集合内的角色；
 * 缺失（旧测试 / 未提供剧本）才降级全量，保证向后兼容。
 */
import { roles, type Role } from "../../app/data";

export function getScriptRolesForType(
  scriptRoleIds: unknown,
  type: Role["type"]
): Role[] {
  const list = roles.filter((r) => r.type === type);
  if (!Array.isArray(scriptRoleIds) || scriptRoleIds.length === 0) {
    return list;
  }
  const allowed = new Set(scriptRoleIds.map(String));
  const filtered = list.filter((r) => allowed.has(r.id));
  return filtered;
}

export function getScriptRoleNamesForType(
  scriptRoleIds: unknown,
  type: Role["type"],
  extraNames: Iterable<string> = []
): string[] {
  const names = new Set<string>(extraNames);
  const pool = getScriptRolesForType(scriptRoleIds, type);
  // 若剧本 id 集合存在但该类型一个都没匹配（数据异常）则仍回退全量该类型
  const fallback =
    pool.length > 0
      ? pool
      : Array.isArray(scriptRoleIds) && scriptRoleIds.length > 0
        ? roles.filter((r) => r.type === type)
        : [];
  for (const r of fallback) names.add(r.name);
  return Array.from(names);
}
