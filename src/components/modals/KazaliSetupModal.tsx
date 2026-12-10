import { useMemo, useState } from "react";
import type { Role } from "../../../app/data";
import { ModalWrapper } from "./ModalWrapper";

/**
 * 😈 卡扎力（Kazali）首夜批量配角面板
 *
 * 官方：「每个夜晚*，你要选择一名玩家：他死亡。
 *   [由你决定谁是什么爪牙，-或+任意数量外来者]」
 *
 * 首夜由说书人一次性为每名爪牙指定新角色；提交后写成
 * `kazaliReplacements: Array<{ minionSeatId, targetDemonId }>`
 * （引擎侧的字段名沿用历史 `targetDemonId`，值实际是爪牙角色 id）。
 *
 * 第 2 夜起不再使用本面板，继续走普通单目标击杀确认窗。
 */
export interface KazaliSetupReplacement {
  minionSeatId: number;
  targetDemonId: string;
}

export interface KazaliSetupData {
  sourceId: number;
  minionSeats: Array<{ seatId: number; currentRoleId: string }>;
  minionRoles: Role[];
  onConfirm: (replacements: KazaliSetupReplacement[]) => void;
  onCancel: () => void;
}

export function KazaliSetupModal({ data }: { data: KazaliSetupData }) {
  const [choices, setChoices] = useState<Record<number, string>>(() =>
    Object.fromEntries(data.minionSeats.map((s) => [s.seatId, s.currentRoleId]))
  );

  const roleOptions = useMemo(() => {
    const seen = new Set<string>();
    return data.minionRoles.filter((r) => {
      if (!r?.id || seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }, [data.minionRoles]);

  const nameOf = (roleId: string) =>
    roleOptions.find((r) => r.id === roleId)?.name ?? roleId;

  return (
    <ModalWrapper
      title={`😈 卡扎力首夜 · 指定爪牙归属（${data.sourceId + 1}号）`}
      onClose={data.onCancel}
      maxWidthPx={720}
      footer={
        <div className="w-full flex justify-end gap-3">
          <button
            type="button"
            onClick={data.onCancel}
            className="px-4 py-2.5 rounded-xl border border-white/10 text-slate-300 hover:bg-slate-700/50 transition text-sm"
          >
            撤销本次行动
          </button>
          <button
            type="button"
            onClick={() =>
              data.onConfirm(
                data.minionSeats.map((s) => ({
                  minionSeatId: s.seatId,
                  targetDemonId: choices[s.seatId] ?? s.currentRoleId,
                }))
              )
            }
            className="px-6 py-2.5 rounded-xl font-black text-white bg-red-600 hover:bg-red-500 shadow-lg shadow-red-600/30 transition text-sm"
          >
            确认爪牙配置
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-slate-200">
        <p className="text-slate-400 text-xs leading-relaxed">
          官方规则：卡扎力在首夜决定每名爪牙是谁。请为下列每个爪牙座位选择角色；
          未改动的座位保留当前角色。
        </p>

        {data.minionSeats.length === 0 ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-amber-200 text-xs">
            场上没有存活爪牙 —— 直接确认即可（本局按无爪牙处理）。
          </div>
        ) : (
          <div className="space-y-3">
            {data.minionSeats.map((s) => (
              <div
                key={s.seatId}
                className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/20 px-3 py-2.5"
              >
                <div className="w-32 shrink-0 font-bold text-red-200">
                  {s.seatId + 1}号 · 当前【
                  {nameOf(s.currentRoleId)}】
                </div>
                <select
                  value={choices[s.seatId] ?? s.currentRoleId}
                  onChange={(e) =>
                    setChoices((prev) => ({
                      ...prev,
                      [s.seatId]: e.target.value,
                    }))
                  }
                  className="flex-1 rounded-lg border border-white/10 bg-slate-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-red-400"
                  aria-label={`为 ${s.seatId + 1} 号选择爪牙角色`}
                >
                  {roleOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}（{r.type}）
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalWrapper>
  );
}
