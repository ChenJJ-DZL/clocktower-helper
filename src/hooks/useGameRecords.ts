import type { Dispatch, SetStateAction } from "react";
import { useCallback } from "react";

import type { GameRecord } from "../types/game";
import {
  loadGameRecords as loadGameRecordsFromStorage,
  saveGameRecord as saveGameRecordToStorage,
} from "../utils/persistence";

export interface UseGameRecordsOptions {
  setGameRecords: Dispatch<SetStateAction<GameRecord[]>>;
}

/**
 * 轻量级对局记录 Hook：委托 persistence.ts 统一读写 localStorage，
 * 避免双处维护 STORAGE_KEY / MAX_GAME_RECORDS 造成配额行为分叉。
 */
export function useGameRecords({ setGameRecords }: UseGameRecordsOptions) {
  const loadGameRecords = useCallback(() => {
    const records = loadGameRecordsFromStorage();
    setGameRecords(records);
  }, [setGameRecords]);

  const saveGameRecord = useCallback(
    (record: GameRecord) => {
      saveGameRecordToStorage(record);
      setGameRecords(loadGameRecordsFromStorage());
    },
    [setGameRecords]
  );

  return {
    loadGameRecords,
    saveGameRecord,
  };
}
