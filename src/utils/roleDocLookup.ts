import { getAllRoleDefinitions } from "../roles";

// No longer using manual JSON files as documentation is now injected into RoleDefinitions.
// For non-migrated roles, we fall back to existing data if available.

type RoleDocSummary = {
  abilityText?: string;
  storytellerTips?: string[];
  traits?: string[];
  url?: string;
  rulesDetails?: string;
  examples?: string[];
  background?: string;
  operation?: string;
  prompts?: string;
};

let officialDocsCache: Record<string, string> | null = null;
let officialDocsPromise: Promise<Record<string, string> | null> | null = null;

/**
 * 懒加载官方角色文档大 JSON，将其拆离首页首屏包（按需加载并缓存）。
 */
export async function ensureRoleDocsLoaded(): Promise<Record<string, string> | null> {
  if (officialDocsCache) return officialDocsCache;
  if (!officialDocsPromise) {
    officialDocsPromise = import("../data/officialRoleDocs.json")
      .then((mod) => {
        officialDocsCache = ((mod as any).default ?? mod) as Record<
          string,
          string
        >;
        return officialDocsCache;
      })
      .catch(() => null);
  }
  return officialDocsPromise;
}

/**
 * 🀄 官方文档的**译名分歧**别名表（本地显示名 → `officialRoleDocs.json` 的键）
 * ======================================================================
 * `officialRoleDocs.json` 的键是**官方中文 wiki 的译名**，而本仓库部分角色沿用了
 * 早期社区译名 ⇒ 直接按 `role.name` 查会 miss，退回 `def.detailedDescription`
 * （内容更短、且缺【范例】【运作方式】）。
 *
 * 已确认的两个（2026-10-23 核对 `json/full/all_characters.json` 的 `英文名` 字段）：
 *   · `pit_hag`    本地「坑道巫婆」/ 官方「麻脸巫婆」—— 英文名同为 **Pit-Hag**
 *   · `no_dashii`  本地「诺-达」  / 官方「诺-达鲺」 —— 英文名同为 **No Dashii**
 * ⇒ 同一角色的两种译名，不是两个角色。别名只影响**文档查找**，
 *   不参与发牌、判胜、夜序任何逻辑（那是 `app/data.ts` 的 roleId 说了算）。
 */
const ROLE_DOC_ALIASES: Record<string, string> = {
  坑道巫婆: "麻脸巫婆",
  "诺-达": "诺-达鲺",
  // 2026-12-10 W0-5：官方实验恶魔 Ojo 的官方中文译名为「奥赫」，本地沿用「奥乔」。
  奥乔: "奥赫",
  /** 性别变体（`app/data.ts` 里为同一规则的男女两版，官方文本只有一版） */
  "教授（女）": "教授",
  "僧侣（女）": "僧侣",
};

// We first try to get the official verbatim doc from officialRoleDocs.json.
// If it's not present (e.g. custom roles), we fall back to the RoleDefinition.
const getRoleDocFromRegistry = (roleName: string): string | undefined => {
  const table = officialDocsCache;
  if (!table) {
    void ensureRoleDocsLoaded();
  }
  // Direct lookup in official docs by name（先原名，再别名）
  if (table && table[roleName]) return table[roleName];
  const alias = ROLE_DOC_ALIASES[roleName];
  if (alias && table && table[alias]) return table[alias];

  // Fallback to RoleDefinitions using ID or name
  const allDefs = getAllRoleDefinitions();
  const def = allDefs.find((d) => d.name === roleName || d.id === roleName);
  return def?.detailedDescription;
};

function extractSection(
  content: string,
  sectionTitle: string
): string | undefined {
  // Match: 【角色能力】 ... (until next 【xxx】 or end)
  // Improved to handle cases where there might not be a newline before the next header
  const re = new RegExp(`【${sectionTitle}】([\\s\\S]*?)(?=(\\n?\\s*【|$))`);
  const m = content.match(re);
  if (!m) return undefined;
  return m[1].trim();
}

function toBullets(text: string, maxItems: number): string[] {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // Prefer bullet-like lines, but fall back to sentences.
  const bulletLike = lines.filter(
    (l) => l.startsWith("- ") || l.startsWith("•")
  );
  const chosen = (bulletLike.length > 0 ? bulletLike : lines)
    .slice(0, maxItems)
    .map((l) => l.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);

  return chosen;
}

function extractRoleInfoTraits(content: string): string[] | undefined {
  const roleInfo = extractSection(content, "角色信息");
  if (!roleInfo) return undefined;

  const lines = roleInfo
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const traitLine = lines.find((l) => l.startsWith("- 角色能力类型："));
  const typeLine = lines.find((l) => l.startsWith("- 角色类型："));

  const traits: string[] = [];
  if (typeLine) traits.push(typeLine.replace("- 角色类型：", "").trim());
  if (traitLine) traits.push(traitLine.replace("- 角色能力类型：", "").trim());
  return traits.length ? traits : undefined;
}

export function getRoleDocSummary(roleName: string): RoleDocSummary | null {
  const name = (roleName || "").trim();
  if (!name) return null;

  const content = getRoleDocFromRegistry(name);
  if (!content) return null;

  const abilityText = extractSection(content, "角色能力");
  const backgroundText = extractSection(content, "背景故事");
  const examplesText = extractSection(content, "范例");
  const operationText = extractSection(content, "运作方式");
  const promptsText = extractSection(content, "提示标记");
  const rulesDetailsText = extractSection(content, "规则细节");
  const tipsText = extractSection(content, "提示与技巧");
  const storytellerTips = tipsText ? toBullets(tipsText, 3) : undefined;
  const traits = extractRoleInfoTraits(content);

  // Process examples to extract individual examples
  const examples = examplesText
    ? examplesText
        .split("\n")
        .filter(
          (line) =>
            line.trim().startsWith("> 范例:") ||
            line.trim().startsWith("> 示例:")
        )
        .map((line) => line.trim().replace(/^>\s*/, ""))
    : undefined;

  return {
    abilityText,
    background: backgroundText,
    examples,
    operation: operationText,
    prompts: promptsText,
    rulesDetails: rulesDetailsText,
    storytellerTips,
    traits,
  };
}
