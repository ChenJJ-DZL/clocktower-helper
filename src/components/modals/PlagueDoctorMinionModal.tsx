"use client";

import { useEffect, useMemo, useState } from "react";
import type { Seat } from "../../../app/data";
import { isSeatDead } from "../../utils/seatAlive";
import { ModalWrapper } from "./ModalWrapper";

interface PlagueDoctorMinionModalProps {
  sourceSeatId: number;
  minionRoleId: string;
  minionRoleName: string;
  seats: Seat[];
  minTargets: number;
  maxTargets: number;
  allowDead: boolean;
  onConfirm: (targetIds: number[]) => void;
  onCancel: () => void;
}

/**
 * 瘟疫医生（Plague Doctor）：说书人代使已获得的爪牙能力。
 *
 * 官方：「当你死亡时，说书人会获得一个爪牙能力。」
 * 本弹窗只负责收集目标（目标数量取该爪牙能力的 targetConfig），
 * 实际结算统一走 `utils/plagueDoctorMinion::executePlagueDoctorMinionAbility`。
 */
export function PlagueDoctorMinionModal({
  sourceSeatId,
  minionRoleId,
  minionRoleName,
  seats,
  minTargets,
  maxTargets,
  allowDead,
  onConfirm,
  onCancel,
}: PlagueDoctorMinionModalProps) {
  const candidates = useMemo(
    () =>
      seats
        .filter(
          (s) =>
            s.id !== sourceSeatId &&
            Boolean(s.role) &&
            (allowDead || !isSeatDead(s))
        )
        .sort((a, b) => a.id - b.id),
    [seats, sourceSeatId, allowDead]
  );

  const [picked, setPicked] = useState<number[]>([]);

  useEffect(() => {
    setPicked([]);
  }, [sourceSeatId, minionRoleId]);

  const toggle = (id: number) => {
    setPicked((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= Math.max(1, maxTargets)) {
        // 单目标能力：再点他人视为改选
        return maxTargets <= 1 ? [id] : prev;
      }
      return [...prev, id];
    });
  };

  const canConfirm = picked.length >= Math.max(0, minTargets);

  return (
    <ModalWrapper
      title={`🩺 瘟疫医生 · 说书人代使【${minionRoleName}】能力`}
      onClose={onCancel}
      widthRatio={0.9}
      footer={
        <div className="flex gap-4 w-full justify-center">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 max-w-xs py-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold transition"
          >
            取消
          </button>
          <button
            type="button"
            data-testid="plague-doctor-minion-confirm"
            disabled={!canConfirm}
            onClick={() => onConfirm(picked)}
            className="flex-1 max-w-xs py-3 rounded-xl bg-lime-600 hover:bg-lime-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black shadow-lg transition"
          >
            确认代行能力（已选 {picked.length} 人）
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 w-full text-slate-100">
        <div className="text-sm text-slate-300 bg-slate-800/60 border border-white/5 rounded-xl p-3 leading-relaxed">
          {sourceSeatId + 1}号【瘟疫医生】已死亡，说书人获得爪牙能力【
          {minionRoleName}】。请按该爪牙能力规则选择目标
          {maxTargets > 0 ? `（最多 ${maxTargets} 人）` : "（该能力无需目标）"}。
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
          {candidates.map((s) => {
            const active = picked.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`plague-doctor-target-${s.id}`}
                onClick={() => toggle(s.id)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? "border-lime-400 bg-lime-950/40"
                    : "border-slate-700 bg-slate-800/70 hover:border-slate-500"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-base text-white">
                    {s.id + 1}号
                  </span>
                  {isSeatDead(s) && (
                    <span className="text-xs text-slate-400">已死亡</span>
                  )}
                </div>
                <div className="text-xs text-slate-300 mt-1 truncate">
                  {s.role?.name ?? "未知"}
                </div>
              </button>
            );
          })}
          {candidates.length === 0 && (
            <div className="col-span-full text-sm text-slate-400 py-4 text-center">
              没有可选目标（该能力可无目标确认或当前无合法目标）。
            </div>
          )}
        </div>
        <div className="text-xs text-slate-500">
          能力标识：{minionRoleId} · 结算后仅回写其他座位变化，瘟疫医生死亡状态保持不变。
        </div>
      </div>
    </ModalWrapper>
  );
}
