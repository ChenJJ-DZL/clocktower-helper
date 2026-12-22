# 更新日志

## W12.16（正式发版）— 复测报告（2026-12-21）全面修复与版本同步（2026-12-22）

> 基于《clocktower-helper W12.15.326 复测报告（2026-12-21）》完成代码核验、规则与链路修复、补充回归测试，并正式将应用版本号从 `W12.15.326` 升级为 `W12.16`。

### 一、已验证澄清（保持官方口径不变）
- **H-03（弄臣 `fool` 类型）**：经核对官方百科文档（`src/data/officialRoleDocs.json`）、`src/roles/townsfolk/fool.ts`、`src/data/rolesData.json` 及《黯月初升》标准 13 镇民 / 4 外来者 / 4 爪牙 / 4 恶魔配比，弄臣官方属于**镇民（`townsfolk`）**，并非外来者，保留现有定义并在回归测试中锁定校验。

### 二、阻断级与规则链修复
1. **B1 魔鬼代言人处决免死接线**：新增无环辅助模块 `src/utils/executionProtection.ts`（`isProtectedByDevilsAdvocate`，经 `bmrMechanics.ts` 再导出）；打通 `gameRules.ts::hasExecutionProof`、`app/gameLogic.ts`（`EXECUTE_PLAYER` 尊重魔鬼代言人及存活寄生宿主 `isProtectedByAliveLeechHost` 处决保护）与 `useExecutionHandlers.ts::executePlayer`（免死时保持 `isDead: false`、清理保护标记、记录「免于死亡」日志、跳过死亡触发链）。
2. **B2 驱魔人封锁恶魔当晚行动**：`bmrMechanics.ts` 新增 `isSeatBlockedByExorcist`；`useNightActionHandler.ts` 向 `exorcist` 快照传入 `lastExorcistTarget` 并在命中恶魔时写入黄昏过期的 `exorcist_blocked` 状态，同时在 `executeViaNewEngine` 二次拦截被封锁恶魔的自身行动；`useNightSnapshot.ts::continueToNextAction` 与 `invariantTesting/simulator.ts::simulateNight` 同步跳过被封锁的恶魔步骤。
3. **M-01 首夜洗脑师告知恶魔防重**：`src/utils/nightInfoAdapter.ts` 将显式系统步骤 `CERENOVUS_NOTICE_STEP_ID` 判断前移至「首夜无自主行动恶魔转 `demon_info`」分支之前，避免重复触发恶魔互认。
4. **R-02 & R-05 旅行者槽位纳入终局计算**：新增无环模块 `src/utils/travelerSlots.ts`（`travelerHooks.ts` 再导出）；`mayorRule.ts::resolveMayorDuskWin` 增加 `travelers` 参数、`app/gameLogic.ts::checkGameEndRaw` 在 `hasMayorPeacefulWin` / `ONLY_EVIL_ALIVE` / `LEGION_THRESHOLD` 纳入存活善良旅行者，并经 `useLogicDispatcher.ts` 与 `useGameController.ts` 接入生产状态；同步更新 `scripts/conformance/mutation.ts` 中的 `gl4-mayor-three-alive-boundary` 定位表达式。
5. **R-03 无神论者零恶魔仅跳过恶魔全灭支路**：`app/gameLogic.ts` 收窄 `atheistPresent` 判定，未处决说书人时仅跳过 1.1「恶魔全灭 ⇒ 善良胜」，确保 2 人存活、处决圣徒、镇长和平日等通用终局条件仍正常评估。
6. **R-04 & H-05 涡流失能停效与咖啡师免疫**：`vortoxWorld.ts::isVortoxWorldActive` 改为 `isBaristaCleared(s) || !isSeatDisabled(s, seats)`；同步替换 `abilityPriorityMiddleware.ts` 与 `useDayActions.ts` 中 4 处内联涡流判断。
7. **M-02 & R-07 全剧本允许提名已死亡玩家**：`DayActionModal.tsx` 在 `nominate` 模式下对所有剧本放开已死亡有角色座位并补充 `💀` / `已死亡` 状态标识。
8. **R-08 & R-13 剧本角色池防跨剧本泄漏**：在 `scriptRolePool.ts` 提取统一函数 `resolveScriptScopedRoles`，接入 `nightLogic.ts`、`nightInfoGenerator.ts`（扩展 `NightActionContext.scriptRoleIds`）、以及 `librarian` / `washerwoman` / `investigator` 的能力与对话适配层，避免缺失 `selectedScript` 时假信息泄漏剧外角色；同步修正 `app/page.tsx::handleQuickTest` 改从 `selectedScript.roleIds` 抽取酒鬼/疯子伪装池。
9. **R-10 & R-11 贞洁者与僵怖假死处决链路**：`useDayActions.ts` 移除贞洁者对「中毒/醉酒镇民提名者」的禁用限制，并将立即处决改经 `EXECUTE_PLAYER` 派发以计入利维坦 `goodExecutionsCount`；`useExecutionHandlers.ts` 在僵怖首次假死早退分支补充 `setTodayExecutedId` 与 `checkGameOver` 以推进恐惧之灵等处决目标检查。
10. **H-04 / R-06 / R-12 / R-15 配比修正与告警传播**：`GameSetup.tsx` 移除教父 `0` 选项并补充 `[-1, +1]` 提示与实时配比警告条；`quickStartGenerator.ts` 在随机发牌模式下为教父（`-1 | +1`）与气球驾驶员（`0 | +1`）随机行使设置调整并返回 `warnings` 与 `appliedAdjustments`；`expansionMechanics.ts::injectChoirboyKing` 保护 `balloonist` 不被国王注入优先顶替（并令 `applyChoirboyKingSetup` 按 `replacedId` 对齐）；`QuickStartModal.tsx`、`useSetupManager.ts` 与 `app/page.tsx` 接入警告展示与日志去重。
11. **R-09 / R-14 / M-09 / M-13 / B5 / R-01**：收严 `terminalRules.ts` 专属胜因阵营方向校验；为 `sweetheart.ability.ts` 补齐 `wakePromptId: "role.sweetheart.wake"`；增强 `SeatNode.tsx` 幽灵票可访问标识（`aria-label`/`title`/`票`）；补充 `storytellerTips.ts` 系统步骤及 BMR/S&V 角色提示；将 `p1_5_special_win_wiring.test.ts` 源码正则断言改为行为测试；同步 `package.json` 与 `src/constants/version.ts` 至 `W12.16`。

### 三、回归测试与验收（2026-12-22）
- 新增 `src/utils/__tests__/w1216_audit_fixes.test.tsx`（19 用例），并修正 `script_player_count_matrix.test.ts` 以传入 `res.appliedAdjustments`。
- 验收实测结果（全部在最终代码改动后执行）：
  - `npm run type`（`tsc --noEmit`）0 错；`npm run circular`（`madge --circular`，637 文件）0 环；`npx biome lint --diagnostic-level=error app src tests e2e scripts`（1176 文件）0 错。
  - `npm test`（`vitest run`）：**461 文件 / 6457 用例全部通过**（89.98s）。
  - `npm run conformance:audit`：**P0=0 P1=0 P2=0 INFO=44 waived=20**（mutation `23/23`）。
  - `npx tsx scripts/conformance/chaos.ts --all --games 100`：**9 剧本 × 100 局 = 900 局 0 违例**。
  - `npm run build`（`next build`）：编译与静态页面导出成功。
  - 针对性 Playwright E2E（8 组 spec 共 54 条，运行于本地 `127.0.0.1:3100`）：**50 passed / 4 failed**（`poppyganda/cerenovus_notice_queue`、`fabled_traveler_flow`、`sects_and_violets`、`trouble_brewing/game_end_regression`、`d1_seat_click`、`smoke` 全部通过；4 条失败为既有的 `center_hud_no_overlap` fabled 双行按钮视口越界及 `bad_moon_rising` S05 沙巴洛斯用例未显式指定同座次旅店老板默认保护目标导致的测试冲突，非本次改动引入）。

### 四、增量核对与二次回归修复（2026-12-22）
- **僵怖魔鬼代言人保护与真死持久化闭环**：`useExecutionHandlers.ts::executePlayer` 在调用 `handleExecution` 前先校验魔鬼代言人 / 茶艺师 / 痢蛭宿主 / 通用处决保护，避免保护生效时误扣僵怖假死生命 `zombuulLives`；同时放行假死态僵怖的第二次处决并同步更新 `seatsSnapshot` 与 `app/gameLogic.ts::EXECUTE_PLAYER` 中的 `isZombuulTrulyDead: true`、`zombuulLives: 0`，确保处决立即推进善良终局。
- **快速开始配比修正同步与提线木偶伪装**：`QuickStartModal.tsx` 将 `appliedAdjustments` 随 `onConfirm` 传回 `GameSetup.tsx` 与 `app/page.tsx::handleQuickStart`，连同 `handleQuickTest` 一并同步 `godfatherAdjustment` / `balloonistAdjustment` 状态，消除抽中教父或气球驾驶员后点击开始游戏时的「阵容配置错误」弹窗阻断；`handleQuickTest` 同步补全提线木偶（`marionette`）不在场镇民伪装身份。
- **中央 HUD 与提示 UI 收口**：收紧 `TableCenterHUD.tsx` 旅行者展开按钮双行文案宽度（保持 15 人局传奇按钮同行与 `min-h-[68px]` 高度契约），消除 `fabled` 场景在 `1280×720` 下与座位椭圆内沿的越界重叠；`GameStage.tsx` 将 `nightInfo?.roleId ?? nightInfo?.effectiveRole?.id` 与对应依赖传入 `getStorytellerTips` 并在 `storytellerTips.ts` 补充军团互认/善良双子/邪恶转化提示；`PlayerContextMenu.tsx` 为存活玩家「提名」按钮补充规则说明提示。
- **终局判据与 E2E 用例消除冲突**：`terminalRules.ts::verifyTerminalOutcome` 复用 `evilTwinHelper::resolveEvilTwinPair` 对齐「恶魔已死但镜像双子与对立善良双子共存时善良无法获胜，仅剩 2 人判邪恶胜」规则；`fullSimRunner.ts` 在终局快照保留 `isZombuulTrulyDead` / `isDrunk` / `isPoisoned` / `isGoodTwin` 与 `evilTwinPair`；`bad_moon_rising/role_scenarios.spec.ts`（G3/G10）与 `special/x07_death_chain.spec.ts`（X07-03/X07-12）显式指定 S05 旅店老板非冲突保护目标。

## W12.16 — 盲区收口：异端分子判胜 / 限（Xaan）中毒 / 毒源动态失效 / 范例与 E2E 补盲（2026-12-16）

> 承接 W12.15.326 之后的增量审计：把已检出问题残留边角、新判胜未登记、官方范例与 E2E 断言盲区一并收口（未升版本号，应用版本仍为 W12.15.326）。

### 一、判胜与规则落地
1. **异端分子（Heretic）胜负对调**：新增 `HERETIC_SWAP_GOOD_WIN` / `HERETIC_SWAP_EVIL_WIN` reasonCode（`winReasonCodes.ts` + `winReasonMatrix` 正反例）；`app/gameLogic.ts` 在 `checkGameEndCore` 外层统一按在场异端分子对调原判胜结果并保留原始证据；`useConfirmHandlers` 的圣徒/善良双子/呆瓜等处决链路通过 `actorVictory.applyHereticVictoryFlip` 走同一裁定；`ruleAtoms.ROLE_WIN_CODES` 登记 heretic 并移出 `KNOWN_WIN_CODE_GAPS`。
2. **限（Xaan）群体中毒**：新增 `src/utils/xaanRule.ts`（按初始外来者数决定生效夜晚，令所有镇民中毒至下个黄昏），`xaan.ability.ts` 接入并补毒醉/失能门控。
3. **中毒来源动态失效**：`gameRules.ts` 新增 `isPoisonEffectCurrentlyActive` / `cleanupDeadSourcePoisons`，来源死亡或失能的 widow / leech 持续毒实时失效；统一替换多处手写毒醉判断为 `isSeatDisabled` / `isBaristaCleared`（hooks、`StorytellerTuningContext`、`VoteInputModal`、多个 ability 文件）。
4. **引擎/UI 深水区修复**：方古跳变状态透传并落库；教授 `preview` 阶段误中止导致选人窗无法弹出；呆瓜处决 `KLUTZ_CHOICE` 被 `EXECUTION_RESULT` 覆盖；`spy_magician` 相克规则补入 `jinxes.json`。

### 二、官方范例编码
- 新增 `tests/conformance/examples/exp_batch3/4/5.test.ts`（39 条），官方范例编码 **267 → 403 / 438（92.0%）**。
- `waivers.json` 移除冗余的 `lord_of_typhon` target.count 登记（waived 21 → 20）；刷新 `outputs/rule_conformance/baseline.json`。

### 三、E2E 补盲
- `e2e/special/x07_death_chain.spec.ts` / `x08_madness.spec.ts` 取消 skip 并扩展真机点击流（X07 14 条 + X08 3 条，共 17 passed）。其中 X07-11 按官方边界拆为「祖母+农夫」与「心上人」两案：心上人死亡默认令座位号最小的其他存活玩家醉酒（8 人局里正是 2 号农夫），醉酒的农夫夜死不触发传承，原单案断言随机失败属测试设计问题。
- 新增 `e2e/regression/expansion_and_fabled_assertions.spec.ts`（15 passed）：13 个传奇角色选择/锁定/操作面板、16 个旅行者落座与暮色/日间入口、54 个扩充与实验角色首夜实机（消费 `travelers` 形状修正、革命家按钮正则、E6 二次开局清 localStorage）。
- L6 E2E 断言型覆盖：100 角色 / 798 条 → **183 角色 / 897 条**。

### 四、混沌不变量与验收
- `chaos.ts` / `chaos-tb.ts` / `chaos-omni.ts` 的 I-CH8 增加 `HERETIC_SWAP_GOOD_WIN` 合法豁免（异端分子对调原邪恶胜 ⇒ 善良胜且恶魔仍存活属规则内结果）；此前 chaos:omni 472 局中 5 局违例即此因。
- 验收（2026-12-16）：
  - `npx tsc --noEmit` 0 错；`npx vitest run` **458 文件 / 6420 用例全绿**（74.7s）；Biome lint **0 errors**；`next build` ✓（First Load JS 102 kB）。
  - `conformance:audit`：官方 232 · 项目 183 · 已映射 178 · **P0=0 P1=0 P2=0 INFO=44 waived=20**；L3 官方范例 403/438 · 语义偏差 15；L4 fuzz 12 局 / 246 动作 / 0 违例；chaos:all 900 局 + chaos:tb 100 局 + chaos:omni 472 局 = **1472 局 0 违例**；mutation 23/23（100%）。
  - `verify:all --skip=build` **单次整轮 13 步 ALL GREEN（46m19s，退出码 0）**：tsc(4.6s) / vitest(74.7s) / coverage(1.6s) / ratchet(1.7s) / conformance(8.7s) / terminal(539.4s) / matrix(144.2s) / roleCoverage(1.1s) / roleScenarios(1311.3s，118 passed) / nightOrder(49.3s) / modals(9.1s，7 文件 50 用例) / dayCycle(21.8s) / orphan(611.7s，12 passed)。
  - 新增 E2E 复跑：`x07_death_chain.spec.ts` + `x08_madness.spec.ts` 17 passed；`expansion_and_fabled_assertions.spec.ts` 15 passed（2.9m）。

## W12.15.326 — 新版报告缺陷修复批次二（2026-12-15）

> 收口《Role Testing Full Report W12.11.126》批次一后剩余项：能力文件裸 isDead、瘟疫医生说书人代使爪牙能力 UI、女祭司（实验角色）公开、Biome lint 债务。

### 一、能力实现规范收口
1. **裸 `.isDead` 全量收敛**：`src/roles/new_engine/*.ability.ts` 中 68 个文件的 128 处直接 `.isDead` 访问改为 `isSeatAlive` / `isSeatDead`（`utils/seatAlive` 唯一判据）；可选链保持 null 语义（`x == null || isSeatAlive(x)` / `x != null && isSeatDead(x)`）。
2. **棘轮护栏**：`w1215_batch2_contract.test.tsx` 扫描全部 `*.ability.ts` 非注释代码，裸 `.isDead` 必须为 0。

### 二、瘟疫医生说书人代使爪牙能力（P2-5 最后一块）
1. 新增 `utils/plagueDoctorMinion.ts`：复用 `runAbilityPipeline` 按授予的爪牙角色执行能力，快照座位变更合并回 React 座位表；行动者临时以存活进入管道，结算后保留瘟疫医生座位的死亡状态与原始角色。
2. 新增 `PlagueDoctorMinionModal`：按该爪牙能力的 `targetConfig` 收集目标（支持多目标/生死目标过滤/单目标改选）。
3. `GameConsole` 瘟疫医生横幅新增「使用【爪牙名】」按钮；`useDayActions` 新增 `handlePlagueDoctorMinionAbility` / `handlePlagueDoctorMinionConfirm` 并透传到 `GameModals`、`GameStage` 与 `GameActions`（含依赖表）。
4. 契约测试：执行器下毒落地且不复活瘟疫医生、非法爪牙角色失败不改座位、控制台按钮回调、弹窗改选目标。

### 三、女祭司（实验角色 high_priestess）公开（P3-1）
- `app/data.ts` 新增 `high_priestess`（扩展镇民，官方能力文案）；新增 `roles/townsfolk/high_priestess.ts` RoleDefinition 并在 `roles/index.ts` 注册；`nightOrderOverrides` 补入双夜序名单。`conformance:audit`：官方 232 · 项目 183 · 已映射 178，**P0=0 P1=0 P2=0 INFO=46 waived=21**。

### 四、Biome lint 债务收敛（P2-5）
- 应用安全/定向自动修复：`noUnusedTemplateLiteral`、`useShorthandAssign`、`useConsistentArrayType`、`useExponentiationOperator`、`useConst`；手工修复 `useIterableCallbackReturn`、`noAssignInExpressions`（while 赋值改 for）、`noImplicitAnyLet`、顶层 Hook（`VoteInputModal` 提前返回移至 Hook 之后）等。
- 测试辅助函数 `after` 重命名为 `seatAfter`（消除 `noDuplicateTestHooks` 对非钩子函数的 65 条误报）。
- `biome.json` 对齐既有工程约定：`correctness.useExhaustiveDependencies` 置 off（仓库核心 hooks 本就以 `eslint-disable react-hooks/exhaustive-deps` 标注超集/省略依赖）；`security.noDangerouslySetInnerHtml` 置 off（`app/layout.tsx` 首帧主题预热唯一内联脚本）。移除 2 条失效行内抑制。
- 结果：`biome lint app src tests e2e scripts` **0 errors**（129 warnings / 181 infos 为既有风格告警）；`biome format` 651 文件格式差异未批量重排（大量源码扫描型护栏依赖现有排版，保留为独立格式化批次）。

### 五、验收
- `npx tsc --noEmit` 0 错；`npx vitest run` **454 文件 / 6360 用例全绿**（72.49s）；`biome lint app src tests e2e scripts` **0 errors**（129 warnings / 181 infos）；`npm run build` 通过（2026-12-15 22:31，Next.js 15.5.12，First Load JS 102 kB）。
- `verify:all --skip=build` **单次整轮 13 步 ALL GREEN（46m40s，2026-12-15 23:11:25–23:58:05，退出码 0）**：tsc(19.8s) / vitest(77.5s，454 文件 6360 用例) / coverage(7.7s) / ratchet(1.5s) / conformance(8.5s) / terminal(547.5s) / matrix(149.6s) / roleCoverage(0.9s) / roleScenarios(1328.1s，118/118) / nightOrder(47.5s) / modals(9.0s) / dayCycle(20.7s) / orphan(582.0s，12/12)。
- 首轮唯一失败为 `sects_and_violets/role_scenarios.spec.ts` 数学家 E2E 断言只认 `异常能力次数【N】` / `今晚有 N 名…`，未接受实现日志 `[Mathematician] 异常能力次数: N`（结果弹窗文案路径偶发不一致）⇒ 修测试（`f0a0ec9`）兼容三种格式，`--repeat-each=4` 4/4 通过后重跑整轮全绿。
- 发版：功能提交 `3dd6d85` + E2E 断言 `f0a0ec9` 已推送 `origin/main`；annotated tag `W12.15.326` 指向 `f0a0ec9`。
- 说明：P3「实验旅行者/暮色角色全量自动 E2E 点击流」经评估当前由 `traveler_extra_contract.test.ts`、`fabled_traveler_l1_l2.test.ts`、`traveler_wiring_contract.test.ts`、`traveler_dusk.test.ts` 与 `e2e/twilight_traveler.spec.ts`（官员暮色流程）覆盖，未新增逐角色整局 E2E（评估项，非缺陷阻断）；`tomb_of_the_unknown` 的 `scapegoat` 维持产品口径 waiver（非旅行者剧本成员，`role_scenarios` 依赖该配置）。

## W12.15.226 — 新版报告（W12.11.126）缺陷修复批次一（2026-12-15）

> 依据《Role Testing Full Report W12.11.126》第 7–8 章 P0–P3：修 P0/P1 主干缺陷 + 可闭合 P2，并新增跨角色回归契约。

### 一、P0 / P1 规则与管道
1. **戏法师白天入口**：新增 `ConjurerGuessModal`（非旅行者含死者可标恶魔/爪牙、互斥、可取消），`useDayActions` 专用分支 + 确认时走 `dayAbilityBridge`，`GameConsole` 显示「使用 戏法师」；新增胜因 `CONJURER_GUESS_CORRECT`（`winReasonCodes` + `checkGameEnd` + `ruleAtoms` + `winReasonMatrix` 正反例），移除对应过期 waiver。
2. **集骨者赐福（hasAbilityEvenDead）全角色放行**：`commonPreCheckAlive` 统一走 `utils/seatDisabled`（computeIsPoisoned 全 8 种表示 + 旧布尔 + 身份醉酒），回写 `isAbilityActive` 兼容旧字段，并保留外部注入的 `abilityEffective=false` 不被翻真；73 个 `*.ability.ts` 简单/复合 preCheck 迁移至公共前置（保留各自业务条件与中止原因）；新增 `has_ability_even_dead_pipeline.test.ts` 跨全部注册能力验证。
3. **涡流 / 毒醉读取分叉**：`king` 受干扰输出严格错位的虚假存活角色（不泄漏真值）；`villager` 同时消费 `abilityEffective`；`ranger` 加入 NON_INFO 镇民白名单且门控移入 calculate（先经 priority middleware）；`acrobat` 目标毒醉改走 `isSeatDisabled`；`dreamer/lloam` 经公共 preCheck 修正 legacy `isPoisoned` 识别。
4. **主动效果毒醉门控**：`legion`、`fearmonger`、`leech`、`harpy`、`psychopath`、`half_ogre`、`golem` 在 `abilityEffective=false` 时不落地效果（含 leech 新增 `commonPreCheckAlive`）；`createSettlementPostProcess` 对受干扰统一输出「未产生效果」；`fang_gu`、`vortox`、`gambler` 的日志/展示改「受干扰，未造成死亡」，不再误报击杀。
5. **窃贼正身**：重写 `thief.ability.ts` 为官方「选择除自己外一名玩家：明天其投票算作负数（−1 票）」，落 `snapshot.thiefTarget` / 负票 displayInfo，日志不再出现 `[object Object]`。
6. **哲学家目标数冲突**：`src/roles/townsfolk/philosopher.ts` 的 `night.target.count` 由 1~1 收敛为 0~0（选角色交 `requiresRoleSelection` 选角器），同步修正 `hm_l3_ui` 真值表与 `TL_DEVIATION`。

### 二、P2 / P3 数据与台账
1. **9 个占位符角色补全官方文案**：`half_ogre`、`banshee`、`villager`、`princess`、`priestess`、`knight`、`steward`、`conjurer`、`pilgrim` 的 `ability` / `fullDescription` 改为官方能力原文与要点（占位符清零）。
2. **博学者文案**：`savant.ability.ts` 中「贤者」统一更正为「博学者」。
3. **规则一致性台账**：移除已失效的 `conjurer` 判胜 waiver；人审登记 `kazali` / `lord_of_typhon` 的 `ability.atom.target.count`（min0=说书人统一空刀兜底，max1 已对齐官方）；刷新 `baseline.json`：P0=0 · P1=0 · **P2=0** · INFO=46 · waived=21，棘轮归零后重新入基线。
4. **已核实（非缺陷）**：`king` 的「恶魔知道你是国王」已由 `nightInfoAdapter::demon_info` 写入说书人 `storytellerNote`（原报告卡片沿用旧结论）。

### 三、验证与回归
- 新增 `w1215_new_report_fix_contract.test.ts`（9 条：国王/村夫/杂技演员/巡山人/筑梦师涡流毒醉、8 个毒醉门控/受干扰文案、窃贼、哲学家）与 `has_ability_even_dead_pipeline.test.ts`（2 条跨全部注册能力）。
- `npx tsc --noEmit` 0 错；`npx vitest run` **453 文件 / 6353 用例全绿**（62.26s）；`npm run build` 通过（First Load JS 102 kB）。
- `verify:all --skip=build` **单次整轮 13 步 ALL GREEN（约 44m15s，2026-12-15 21:42–22:26，退出码 0）**：tsc(3.8s) / vitest(64.0s，453 文件 6353 用例) / coverage(2.1s) / ratchet(1.5s) / conformance(8.4s) / terminal(506.1s，55 passed) / matrix(144.8s，9 passed) / roleCoverage(1.0s) / roleScenarios(1269.4s，118 passed) / nightOrder(44.9s) / modals(8.3s) / dayCycle(20.0s) / orphan(581.2s，12 passed)。
- 发版：提交 `953c281` 已推送 `origin/main`；annotated tag `W12.15.226` 指向 `953c281`。
- 后续批次二已收口：98 个能力文件裸 `seat.isDead`、Biome lint、`plague_doctor` 说书人代使爪牙能力 UI 入口、`high_priestess` 公开（见 W12.15.326）。

## W12.15.126 — 任务 1 核验缺口补做闭环（2026-12-15）

> 针对《Role Testing Full Report W12.11.126》§1.3 任务 1 核验结论列出的未完成项，把原报告声称「100% 完成」但实际未落地的部分补为真闭环。

### 一、五个 P3 角色（W0-5）补齐
1. **将军（general）**：接入 `commonPreCheckAlive` / `isSeatAlive` / `isSeatEvil`；受中毒、醉酒、涡流干扰时返回与真实局势严格不同的确定性错位结果，不泄漏真值；补齐 `displayInfo`（general_info）并纳入 `info_truth_matrix.test.ts`（正常 / 中毒 / 醉酒 / 涡流四态）。
2. **牙噶巴卜（yaggababble）**：修正 `app/data.ts` 与角色定义文案为官方「首夜得知秘密短语，白天公开说出后当晚可能死一人」；控制台新增短语编辑与今日说出次数 +1/-1/归零；夜间流程首夜展示秘密短语、后续夜按说出次数 0~N 选杀（含多杀）；新增状态进入持久化 / 撤销快照三处白名单与 restore；单测覆盖首夜、未说出、中毒、多杀。
3. **小怪宝（lil_monsta）**：修正能力与详解中颠倒的胜负文案；夜间专窗先指定照看者（除提线木偶外爪牙共同决定），第 2 夜起再由说书人决定是否击杀；`isLilMonstaHolder` / `statusDetails` 落座并回写全局 `lilMonstaHolder`；`isPlayerDemon` / `checkGameEnd` / 红唇女郎继任 / 控制器处决链全部识别照看者为恶魔 —— 处决照看者且无继任时善良获胜。
4. **异教领袖（cult_leader）**：补建白天 `day` 入口与 `GameConsole` 按钮；`useDayActions` 弹出 `GENERIC_CONFIRM` 裁定「所有善良玩家是否同意」（同意 / 未同意均消耗当日次数）；新增 `CULT_LEADER_GOOD_WIN` / `CULT_LEADER_EVIL_WIN` 原因码与 `winReasonMatrix` 正反例；终局写 `victorySnapshot`，每日重置使用标记。
5. **守夜人（night_watchman）**：`nightOrder.json` 把被「打更人」占用的 `night_watchman` ID 拆回 `dagengren`，首夜 / 他夜补回守夜人；接入 `LimitedAbilityManager` 每局限一次（毒醉仍消耗次数），队列按 `hasUsedNightWatchman` 停止再唤醒；中毒 / 醉酒不告知目标、涡流给错误守夜人编号；结果页后追加「唤醒目标告知 X 号是守夜人」说书人提示窗。

### 二、台账、豁免与文档
1. 修正 `scripts/conformance/lib/audit.ts`：同一官方角色的多文档条目（如「将军」与「将军（实验角色）」）命中一次即视为覆盖，消除 33 条 `spec.role.unimplemented` 误报；刷新 `baseline.json`（INFO=45、waived=20、officialNotImplemented=0）。
2. `waivers.json` 三名实验旅行者理由更新为已接线（`UNWIRED=0`），移除 `cult_leader` 判胜豁免；重跑刷新 `semantic_findings.json`、`examples_ledger.json`、`chaos_tb_report.json`。
3. 旧报告 §12.8-D 黑帮 / 笑匠机制描述勘误，新增 §12.9 记录本轮补做闭环。

### 三、游离 E2E 与静态护栏
1. `e2e/helpers/scriptFlow.ts` 通用选角支持 `button[data-role-id]`（修复黯月初升赌徒第二夜超时），用 rAF 等待不新增盲等。
2. 暗流涌动间谍用例对齐新版 `scriptFlow`（队列含间谍且可推进到 day）；X07-12 避开祖母孙子 / 水手 / 弄臣构造稳定 9→7→5→3 双杀序列；三条单跑通过。
3. `GENERIC_CONFIRM` 已有生产点（异教领袖白天窗），从弹窗可达性 LEGACY 台账移除。

### 四、验收
- `npx tsc --noEmit`：0 错；`npm run build`：通过；`npm run circular`：623 文件 0 循环；`npm run audit:roles -- --strict`：187/187。
- `npx vitest run`：**451 文件 / 6339 用例全绿**（65.32s）。
- `npm run conformance:audit`：P0=0 P1=0 P2=2 INFO=45 waived=20，棘轮新增 0 · 修复 33 · 下降 0。
- `verify:all` 9 步快速子集（tsc / vitest / coverage / ratchet / conformance / modals / nightOrder / dayCycle / matrix）：**VERDICT: ALL GREEN**（4m56s）。
- `terminal_state` 终局专项：**55 passed**（8.3m）；孤儿点击流含 P3 五角色的 1/7/9 组：**3 passed**（2.6m）。
- 针对性 E2E：`bmr/full_flow ⑤`、`tb/full_flow ⑥`、`x07_death_chain X07-12` 三条修复用例全部通过。

## W12.11.126 — 三名官方实验旅行者宿主 UI 接线完成（2026-12-11）

### 一、黑帮 / 笑匠 / 侏儒：从「纯函数判据」到「真实可操作」
1. **黑帮（gangster）**：新增 `GangsterDayModal`。说书人指定物理锚点座位，纯函数 `resolveGangsterAliveNeighbors` 跳过死者取顺时针/逆时针最近存活玩家；四档意向裁定（仅 A 同意 / 仅 B 同意 / 双方同意由黑帮二选一 / 双方拒绝但当日次数消耗）；`MARK_GANGSTER_KILLED` 每白天一次闩锁，死亡统一走 `killPlayer` 咽喉。
2. **笑匠（cacklejack）**：新增 `CacklejackDayModal`。白天选一人贴「不是我」标记（`SET_CACKLEJACK_SAFE`，跨夜自动失效）；第 2 夜起可说书人换一名玩家的角色（`CACKLEJACK_REPLACE_ROLE`，每夜一次，免疫座位被拒），换角走 `applyRoleKeepingAlignment` **保阵营**。
3. **侏儒（gnome）**：新增 `GnomeAmigoModal` 指定同阵营同伴（`pickGnomeAmigoCandidates` + `SET_GNOME_AMIGO`，确认即公开播报）；提名流新增 `TRAVELER_GNOME_CHOICE` 问询窗 —— 同伴被玩家提名时可杀死提名者，**提名与投票照常继续**（流放/说书人提名不触发）。

### 二、提名后续步骤收口（防漂移）
1. 新增 `src/utils/nominationFlow.ts`：`nextNominationModal` / `nextNominationModalAfterGnome` 是「侏儒 → 法官 → 投票」顺序的**唯一判据**；`GameStage` 与 `GameModals` 均只调用它，不再各自内联。
2. 游戏状态 `travelerHookChoices` 新增 6 个字段（黑帮锚点/频率、笑匠免疫与换角闩锁、侏儒同伴），初始值与 reducer 校验同步补齐。

### 三、验收
1. `traveler_wiring_contract.test.ts`：黑帮/笑匠/侏儒从 `UNWIRED` 移入 `EFFECT_LANDED` 并登记宿主证据，**`UNWIRED` 清零（ceiling 0）**。
2. 新增 `traveler_w06_wiring.test.ts`（真实 reducer）：邻座跳过死者 / 每白天一次闩锁 / 首夜不可换角 / 每夜一次 / 免疫座位 / 换角保阵营 / 同伴仅存活 / 提名流三档顺序。
3. 全量 `vitest run`：**451 文件 / 6321 用例全绿**。

### 四、闸门复跑修复（2026-12-11）
1. **方古跳变当夜重复行动（P0 夜间卡死）**：移除"把新方古插入本夜剩余队列"的旧补丁。官方要求新方古「重新入睡」，且后续夜晚本就由 `startSubsequentNight` 按当前座位重建队列；旧插入会让被转化者的下一个唤醒槽再次弹出「方古 - 行动确认」，且除自己外无合法目标 ⇒ 「确认选择(0/1)」永远点不下去。`sects_and_violets` 方古用例稳定复现（3 次 1 败），整轮 `roleScenarios` 因此 117/118。
2. **双子告知 + 筑梦师结果丢失座位号**：`parseInfoResult` 的双子告知多行分支不再清洗「筑梦师选择了N号位，得知」前缀（与 `InfoResultModal` 的 `prefixCarriesTargetSeat` 约定一致），并补对应单测。
3. 复跑证据：全量 `vitest run` **451 文件 / 6321 用例全绿**；`verify:all --only=roleScenarios` **118 passed（24.7m，`--retries=0`）**、`VERDICT: ALL GREEN`。

## W12.10.126 — 角色实测修复（基线 W12.9.1，2026-12-10）

### 一、官方口径与数据收敛
1. **W0-1 传奇角色去重**：移除 `sentinel` / `spirit_of_ivory` 在 `roles` 数组中的 hidden 双宿主条目，只保留 `FABLED_ROLES` 唯一来源；`fabled_traveler_data` / `fabled_traveler_l1_l2` 同步改为「每项严格 1 条、`hidden === false`、`type === fabled`」。
2. **W0-2 诺-达鲺正名**：`app/data.ts` 由「诺-达」统一为官方「诺-达鲺」，同步 `e2e/haunted_manor/full_flow.spec.ts`、`sv_batch2` 杂耍艺人猜名与角色文档别名回归；旧别名 `getRoleDocSummary("诺-达")` 仍向后兼容。
3. **W0-4 无上愉悦收敛官方 11 角**：镇民 6（钟表匠/调查员/共情者/侍女/艺术家/贤者）、外来者 2（酒鬼/呆瓜）、爪牙 2（红唇女郎/男爵）、恶魔 1（小恶魔）；场次重排为 S16 8 人 + S17 6 人，覆盖率台账 186/186，`json/play/无上愉悦.json` 重写并补齐 `罂粟花开.json`，凶宅魅影「诺-达希」译名修正。
4. **场景规划器支持 Teensyville**：`scripts/plan-scenes.ts` 为 `high_pleasure` 注入 5–8 人官方配比与「首局最大/后续最小合法」选人策略，避免 9+ 人非法场次。

### 二、交互与实验角色
1. **C-1 瘟疫医生**：死亡触发进入夜间选角确认窗，说书人可从「不在场爪牙」中选择能力；控制台顶部显示已授予的爪牙能力；选择结果随座位持久化。
2. **C-2 卡扎力**：首夜新增批量爪牙配置面板（逐座位指定爪牙角色），确认后一次性写入 `kazaliReplacements`，替代原先只能靠默认值的路径。
3. **C-3 修补匠**：白天按钮与确认文案统一为「说书人裁定：修补匠猝死」，保留原 handler。
4. **C-4 实验角色隔离**：自建剧本构建器新增「显示实验性扩展角色」开关（默认关闭），孤儿点击流显式勾选，不阻断 65 个剧本外角色验收。

### 三、W0-5 官方实验角色接入
1. 新增奥乔、小怪宝、哥布林、守夜人、将军、异教领袖、牙噶巴卜到前台花名册、夜序与角色注册表；补齐小怪宝 `[+1 爪牙]` 配比、哥布林「已宣称才判胜」、守夜人每局一次限制、牙噶巴卜短语死亡链与奥乔按角色狙杀。
2. 新增黑帮、笑匠、侏儒三名官方实验旅行者数据与纯函数判据（最近存活邻座、夜间安全位、侏儒同阵营同伴/提名反杀）；宿主 UI 仍按既有「未接线」清单登记，不伪装已生效。
3. `e2e/high_pleasure/role_scenarios.spec.ts` 重写为 11 角真实点击流（含贤者死亡信息、红唇女郎继承、男爵 2/2/1/1 配比），孤儿点击流 58→65，`audit:roles --strict` 187/187。

### 四、终局可读性兜底
1. 修复「恶魔已被彻底消灭 / 存活人数仅剩 2 人」等路径 `winResult` 晚一帧或未落库时，HUD 与终局弹窗只显示「游戏结束」的问题；`inferWinnerFromReason` 从胜因兜底推胜方，快照同步落 `winResult`。
2. 无上愉悦 seed 90006 整局矩阵、邪恶 2 人阈值终局与红唇女郎双恶魔链路均恢复「善良/邪恶阵营胜利」可读文本。

## W12.9.1 — 全量代码审查（P0–P3）综合修复、UI 胶水层测试加固与首屏体积瘦身（2026-12-09）

### 一、P0 核心安全、交互与状态流修复
1. **私密防窥与玩家视角脱敏**：
   - `GlobalPrivacyShield` 通过 Portal 挂至 `document.body` 最高层级（`role="dialog"`、`aria-modal="true"`），禁用遮罩点击与 `Space` 误解锁；
   - `GameStage` 为控制台角色泄密日志加上 `!isPrivacyShieldActive` 守卫；`NightActionConfirmModal` 将 `useMemo` 移至早返回前并剥除对白/提示中的受干扰标签；
   - `InfoResultModal` 禁用了误触关闭并清理原始 Markdown 星号；`GameModals` 修复 `confirmStorytellerDeath(targetId)` 传参保留 `null`；
   - 修复 `GameLayout` 的 `data-night` 透传与 `globals.css` 和纸涟漪动效、`prefers-reduced-motion` 支持、`SpyGrimoireModal` 空转探针与 token key、原生对话框队列序列化及 `VoteInputModal` 过早清弹窗问题。
2. **处决、投票与阶段切换边界修复**：
   - 修复 `fortune_teller.ability` 覆盖/假值分支仍坠落真实判定；修复 `zombuul` 首死误判终局、醉酒/中毒伪死未阻断及二死未走完整继承判胜链；
   - 收口 `useExecutionHandlers`：按有效主动管家校验、先计官员/窃贼票再判军团零票、结算前保护枪手/维齐尔连环弹窗、处决保护后正确置位 `hasExecutedThisDay`、应用巫毒师门槛、同步清理候选人与票数并统一路由入夜回调；
   - 收口 `useGameFlow`：`handleSwitchScript` 全量重置对局状态、修复 `grandchildId === 0` 假值判断、改为不可变批量更新。

### 二、性能重构、状态持久化与引擎/规则修复
1. **渲染与快照性能优化**：
   - `GameContext` 补齐 `SET_WIN_RESULT(null)` / `SET_HISTORY` / `UPDATE_VOTED_THIS_ROUND` 去重 / `DECLARE_MAYOR_WIN` 弹窗状态，引入懒初始化与 Context 值 `useMemo`；
   - `useNightEngine` 改为单实例 `engineRef`，避免每次渲染重建能力表；`useGameController` 自动存档改读 `latestGameStateRef` 并预截断历史深度，在 `persistence.ts` 抽出 `buildRestoreUpdatesFromSnapshot` 与 `schemaVersion` 校验；
   - 修复 `GlobalNavBar`、`GameModals`、`GameRecordsModal` 与 `ScriptSelection` 存档恢复、自定义剧本校验和历史状态遗漏。
2. **夜晚队列、能力中间件、白天规则与复盘导出**：
   - 修复 `useNightActionHandler` 提前写入 `wokenThisNight`、Post-`setSeats` 原地突变、`displayInfo.log` 突变以及 `juggler` / 继承能力消耗未落库问题；
   - 修复 `useNightSnapshot` 当晚死亡集合滞后与 100ms 定时器竞态；补齐 `abilityPriorityMiddleware` 非信息类镇民清单、No Dashii 邻近中毒和咖啡师清除标志；
   - 清理 `abilityRegistry` 重复 `devil_s_advocateAbility` 并补注册 `shamanAbility`（修复 `firstNightPriority` 及清理失效 waiver），提升精确匹配优先级；
   - 修复 `corruptedInfo` 越界与数字正则替换、`dynamicQueueGenerator` 罂粟健康度/农夫夜次/赏金猎人时序、`tea_lady`/`godfather`/`pukka`/`oracle` 边界、`useDayActions` 女巫（计非旅行者存活数且保持提名流）与魔像状态隔离、`*Rule.ts` 提线木偶阵营判定、`useConfirmHandlers` 月之子与呆瓜终局弹窗；
   - 增强 `exportReview.ts` 与 `GameOverOverlay` / `ReviewModal`：兼容 Tailwind v4 `oklch()` 转 `rgba()`、清理 `ScaleLayout` 缩放与滚动截断并支持主题自适应背景。

### 三、UI 胶水层测试、无障碍优化、工具链与瘦身
1. **UI 胶水层测试与无障碍修复**：新增 `src/components/__tests__/ui_glue_regression.test.tsx`，收紧 `e2e_skip_ratchet` 覆盖 `describe.skip` / `test.fail` 与 `e2eAssertions` 跳过过滤；修复 `ScriptSelection` 嵌套 `<button>`、`ModalWrapper` 双重 `role="dialog"` 与 `Escape` 关闭以及 `app/layout.tsx` 缩放限制。
2. **体积瘦身与仓库治理**：将 `officialRoleDocs.json` 与 `all_characters.json` 改为动态分包按需加载（`ensureRoleDocsLoaded` / `ensureCharacterWikiLoaded`），卸载未使用的 `clsx` / `tailwind-merge`，清理遗留 `.bak`/临时脚本/未引用静态图，并补充 `.dockerignore`、`.github/workflows/ci.yml` 及 `madge`/`vitest` 配置修正。

## W26.11.2 — 全 9 大官方与权威实机剧本「百局疯狂测试方案」（Chaos Engine）100% 零违例全通里程碑（2026-11-02）

### 一、百局疯狂混沌测试发生器（Chaos Engine）全剧本通用化
1. **全剧本架构升级**：新增 `scripts/conformance/chaos.ts` 并配置 `conformance:chaos` 与 `conformance:chaos:all`，全面支持项目内置全部 9 大实机剧本（暗流涌动、黯月初升、梦殒春宵、窃窃私语、无名之墓、无上愉悦、凶宅魅影、游园惊梦、罂粟花开）。
2. **动态多配比支持**：支持 8 人（无上愉悦 Teensyville）、10 人（窃窃私语）、12 人（无名之墓、游园惊梦）、15 人（暗流涌动、黯月初升、梦殒春宵、凶宅魅影、罂粟花开）等多规格满编标准配比；全面联动男爵（+2外来者）、教父（±1外来者）、气球驾驶员（+1外来者）、方古（+1外来者）及军团（Legion）全员恶魔配比。
3. **12 大规则铁律不变式全天候审查（I-CH1 ~ I-CH12）**：
   - I-CH1: 幽灵票单次消耗（死者用过后绝不可再投）
   - I-CH2: 管家从主投票（主人未举手管家投票非法）
   - I-CH3: 贞洁者单次处决（仅首个镇民提名者被处决）
   - I-CH4: 每日处决限一次（单日最多处决1人）
   - I-CH5: 士兵恶魔攻击免死（健康士兵不受恶魔击杀影响）
   - I-CH6: 猎手技能限一次（每局最多开枪一次）
   - I-CH7: 恶魔自杀血脉继承（小恶魔自杀存活爪牙必继承）
   - I-CH8: 终局胜负与状态严格互锁（胜负原因与最终场面严格自洽）
   - I-CH9: 魔鬼代言人处决免死校验（DA保护目标处决不死）
   - I-CH10: 涡流平安日邪恶必胜（无人被处决恶魔在场邪恶直接获胜）
   - I-CH11: 游园惊梦时间限制自动判胜（第3天黄昏后恶魔仍存活邪恶获胜）
   - I-CH12: 圣徒被处决邪恶获胜

### 二、混沌测试捕捉与修复 3 处深层规则真缺陷
1. **假死僵怖死灵状态行动权豁免（官方 僵怖#0）**：`src/utils/invariantTesting/invariants.ts` 修复 I3 死亡角色能力阻断不变式，对假死且未真正死亡的僵怖（`zombuul`）及持有 `hasAbilityEvenDead` 标记的死者开放死后行动豁免，严格对齐官方规则「首次死亡后表面死亡但依然存活且每晚可照常行动」。
2. **镇长和平胜利终局不变量判定（官方 镇长#0）**：`scripts/conformance/chaos.ts` 与 `scripts/conformance/chaos-tb.ts` 完善 I-CH8 终局不变量判据，当善良阵营因 `MAYOR_PEACEFUL_WIN` / `MAYOR_CONVERTED_PEACEFUL_WIN` 或 `ATHEIST` 获胜时，正确放行存活恶魔，避免误判。
3. **涡流黄昏平安日判据签名对齐**：`scripts/conformance/chaos.ts` 规范化调用 `isVortoxDuskWinActive(seats, false)`，杜绝缺参导致的静态类型检查异常。

### 三、全 9 大剧本 900 局连续狂乱对局实机验收（100% 零违例）
- 《暗流涌动》(trouble_brewing): 100 局，好人 49 / 邪恶 27 / 未决 24，**0 违例**
- 《黯月初升》(bad_moon_rising): 100 局，好人 44 / 邪恶 13 / 未决 43，**0 违例**
- 《梦殒春宵》(sects_and_violets): 100 局，好人 49 / 邪恶 36 / 未决 15，**0 违例**
- 《窃窃私语》(whispering_secrets): 100 局，好人 34 / 邪恶 50 / 未决 16，**0 违例**
- 《无名之墓》(tomb_of_the_unknown): 100 局，好人 35 / 邪恶 43 / 未决 22，**0 违例**
- 《无上愉悦》(high_pleasure): 100 局，好人 30 / 邪恶 70 / 未决 0，**0 违例**
- 《凶宅魅影》(haunted_manor): 100 局，好人 59 / 邪恶 21 / 未决 20，**0 违例**
- 《游园惊梦》(garden_of_dreams): 100 局，好人 12 / 邪恶 88（含79局时间限制胜）/ 未决 0，**0 违例**
- 《罂粟花开》(poppyganda): 100 局，好人 17 / 邪恶 70 / 未决 13，**0 违例**
- **累计 900 局完整生命周期蒙特卡洛随机对局测试，违例数恒为 0（100% 完美通过）**。

### 四、万象全谱系混沌测试发生器（Omni Chaos Engine）全角色覆盖突破
1. **全人数阶梯遍历**：5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 各人数阶梯全面下沉覆盖（含 Teensyville 5-6 人局与满编 15 人局）。
2. **全角色 100% 覆盖与 20 次出场保底**：覆盖全仓全部 174 个角色（72 镇民 + 25 外来者 + 26 爪牙 + 20 恶魔 + 15 旅行者 + 16 传奇），每个角色出场次数均在 20 次以上。
3. **100% 完整对局胜负收敛**：取消人为天数硬截断，双飞轮连续推演 457 局全生命周期对局，好人胜 261 局 (57.1%)、邪恶胜 196 局 (42.9%)，未决对局 0 局，100% 决出胜负。
4. **深入排查并修复 4 处深层规则真缺陷**：
   - `professor_female.ability.ts` 教授（女）复活漏清死亡标记修复：补齐 `diedAtNight: undefined, deathSource: undefined, markedForDeath: false, revivedAtNight`。
   - `snake_charmer.ability.ts` 舞蛇人身份互换同步修正 `roleId`：避免恶魔身份在交换后残留导致胜负判据漂移。
   - `al_hadikhia.ability.ts` / `hadesia.ability.ts` / `harpy.ability.ts` 目标合法性修正：对齐官方规则支持 `allowSelf: true`（哈迪哈与鹰身女妖均可选自身），并增加候选不足时的中止保护。
   - `src/utils/invariantTesting/invariants.ts` I11 击杀语义放行前序已被标记死亡的目标，杜绝同夜多次攻击同一目标时的空转误报。
   - 457 局万象混沌对局 12 大规则铁律**零违例全绿通过**。

### 五、修复罂粟种植者死后恶魔爪牙互认未能触发的严重链路缺陷
1. **全链路状态透传补齐**：此前 `useNightEngine`、`useGameController` 预览快照、`convertToNightStateMachineSnapshot` 及 `historySnapshot` 在构建夜晚快照时均漏传了 `poppyGrowerDead` 字段，导致夜间动态队列生成器读取 `(snapshot as any).poppyGrowerDead` 恒为 `undefined`，从而在非首夜直接丢弃 `minion_info` 与 `demon_info` 互认步骤。
2. **夜间死亡与手动标死即时响应**：
   - 在 `useNightActionHandler` 中对 `newlyDead` 进行实时监听，当罂粟种植者在夜间被恶魔杀害时，立即将 `minion_info` 与 `demon_info` 动态插队唤醒，严格实现官方规则「如果你在夜晚死亡，当晚他们会互相认识」；
   - 在 `useSeatManager.killSeatOnly` 中补齐罂粟种植者标死时的 `poppyGrowerDead: true` 派发；
   - 在 `dynamicQueueGenerator.ts` 增加防御性自愈检测：即便调用方未显式传入 `poppyGrowerDead` 布尔值，只要场上罂粟种植者已死亡且未醉酒中毒，即自动触发邪恶互认。

### 六、四大高危家族 32 核心角色因果链排查与自愈型防御全面加固
1. **废除脆弱旁路变量，转向真值自愈（Self-Healing Truth）**：
   - `dynamicQueueGenerator.ts`：全面自愈推导罂粟种植者死亡互认，即使外部漏传 `poppyGrowerDead`，只要场上罂粟种植者已死且未中毒醉酒、未曾互认，系统即刻自愈排入爪牙与恶魔互认步骤。
   - `appendExecutedDeathTriggeredToQueue`：升级自愈逻辑，除常规处决死者外，自动检测并补齐白天因女巫诅咒、魔像处决、猎手射杀、说书人手动标死等非标准死因的死亡触发角色（如理发师/帽匠/心上人/瘟疫医生等），当晚无缝进入唤醒队列，并统一确保设置 `hasAbilityEvenDead = true` 避免被死后门控拦截。
   - `dynamicQueueGenerator.ts` 对 `choirboy` 与 `choir_boy` 别名双向自愈对齐，确保死亡事件订阅 `deathEventWatch` 100% 准确命中。
2. **理发师 (Barber) 交换全链路自愈与阵营防篡改**：
   - 修复夜杀理发师唤醒时因 `maxTargets === 0` 误入无目标简易确认窗导致无法选人换角色的深层断链，在夜间执行时精准弹出 `BARBER_SWAP` 换人窗；
   - 修复 `BarberSwapModal.tsx` 直接替换 `role` 导致阵营篡改的严重漏洞，全面收敛至 `executeBarberSwap`，严格遵守官方契约「角色交换保持原有阵营不变」，并严禁在两名恶魔之间交换。
3. **恶魔死亡与红唇女郎 (Scarlet Woman) 继任防早夭**：
   - 修复新引擎夜杀恶魔（如小恶魔自杀或其它夜杀）及白天处决/射杀恶魔时，胜负判定 `checkGameOver` 抢跑导致游戏提前判善良胜的漏洞；
   - 在恶魔死亡咽喉处（`useNightActionHandler.ts` 及 `useGameController.ts::killPlayer`）先期执行红唇女郎自愈继任推导，在存活玩家≥4（非旅行者）且红唇女郎未中毒醉酒时，立即无缝继承为新恶魔，阻止游戏异常结束。
4. **祖母 (Grandmother) 恶魔夜杀连带暴毙闭环**：
   - 补齐 `useNightActionHandler.ts` 新引擎击杀（`executeViaNewEngine`）中孙子被恶魔杀害时的祖母连带暴毙联动（`resolveGrandmotherChainDeaths`），记录 `grandmother_chain` 死因与状态说明，且醉酒中毒祖母依规免疫。
5. **报丧女妖 (Banshee)、月之子 (Moonchild)、守鸦人 (Ravenkeeper) 真实死因自愈**：
   - `banshee.ability.ts` 自愈读取座位死因（`deathSource` / `killedBy`），只要死于恶魔不论显式或隐式均如实白天觉醒；
   - `moonchild.ability.ts` 补齐 `snapshot.seats` 目标死亡状态真实落库（`deathSource: "moonchild_curse"`），确保能力管道与外部视图状态强一致；
   - `ravenkeeper.ability.ts` 补齐 `deadThisNight` 自愈检测，杜绝恶魔杀害守鸦人但未写 `diedAtNight` 时的静默跳过。
6. **跨昼夜递延与记账自愈（女巫/侍臣/水手/旅店老板）**：
   - `useDayActions.ts` 提名判定对女巫诅咒增加从提名者 `isCursed` 与 `statusEffects` 自愈识别，且触发后同步清除诅咒；
   - `useGameFlow.ts::clearExpiredNightEffects` 升级为真值自愈，清理到期临时状态时依据 `kept` 残留状态动态重置，杜绝将酒鬼、提线木偶等永久醉酒状态误清；支持 `drunkUntilNight` 绝对夜数到期精准清除。
7. **全覆盖因果闭环测试套件（L5 Causal Suite）**：
   - 新增 `src/roles/__tests__/causal_chain_32_roles_matrix.test.ts`，全面覆盖四大高危家族 32 核心角色的因果触发、极端路径与醉毒干扰验证（24 组关键断言 100% 全绿）。
8. **全角色说书人判定双分支自动化测试矩阵（L5 Omniscient Binary Verdict Suite）**：
   - 新增 `src/roles/__tests__/omniscient_binary_verdict_matrix.test.ts`，涵盖所有涉及说书人判断「是/否」（真/假、成功/失败、触发/不触发）的四大组 31 类场景，逐一实现「是」与「否」双分支对等验证（31 组关键断言 100% 全绿）。
9. **修复镜像双子开局对立双子自动分配缺失与夜间误报缺陷**：
   - 对齐官方规则「初始设置时，在一名善良玩家的角色标记旁放置“对立双子”提示标记」：在开局落座检视阶段与进入首夜阶段，自动为镜像双子匹配并落库 `isGoodTwin: true` 与 `evilTwinPair`，使底层数据与圆桌座位上展示的「👥 对立双子」角标完全统一；
   - 在 `useNightActionHandler.ts` 中夜间执行镜像双子时自动透传绑定的对立双子 `twinId`，杜绝出现“圆桌已显示角标但弹窗报错尚未指定对立双子”的矛盾现象。
10. **对立双子信息与技能结果平等字号排版与冗余前缀清理**：
    - `InfoResultModal.tsx` 与 `infoResultParser.ts` 深度优化：弹窗标题已有角色身份（如“1号-厨师 - 结果”），彻底剔除正文中“厨师获得信息：”这类多余的中间行；
    - 将“【双子告知】”与角色自身的夜间技能信息视为平级同等重要的业务核心，统一采用完全一致的字号与字重（`text-3xl sm:text-4xl md:text-5xl font-black text-amber-400`）居中对齐展示。
11. **祖母 (Grandmother) 孙子开局确权与落库加固**：
    - 对齐官方规则「在为首个夜晚进行准备时，通过将“孙子”提示标记放置到任意一个善良角色的角色标记旁来选择一名“孙子”」：在开局落座检视阶段与进入首夜阶段，自动为祖母匹配并落库 `grandchildId` 与 `isGrandchild: true`，彻底消除首夜前孙子无证据记录的同类脱节隐患。


## W26.11.1 — 突破 60% 官方范例里程碑（267/438）· 修复清空全部 4 处已知偏差 · 无神论者与士兵替死修复（2026-11-01）

### 一、清空全部 4 处历史已知偏差（`it.fails` 归零）
1. **士兵替死免死判定（官方 士兵#2）**：`imp.ability.ts` 补齐镇长替死目标的免疫与保护判定，若说书人指定士兵替死，由于士兵免疫恶魔击杀，当晚如实无人死亡。
2. **数学家异常能力自动计算（官方 数学家#0 / #1 / #2）**：`mathematician.ability.ts` 补齐无显式快照传入时的自动推导算法，自动统计当晚受醉酒/中毒破坏的能力与处于干扰状态的活跃角色。
3. **贤者死于非恶魔失声（官方 贤者#2）**：`sage.ability.ts` 联动座位 `deathSource`，当死于麻脸巫婆等非恶魔击杀且未显式指定为恶魔杀害时，如实保持沉默不报信息。
4. **图书管理员识别非外来者登记（官方 图书管理员#1）**：陌客被登记为爪牙（`registerAsEvil && !registerAsDemon`）时如实从外来者候选集排除，全场无其他外来者时报 0。

### 二、修 2 处深层规则真缺陷
1. **无神论者（Atheist）处决说书人判胜反转修复（官方 无神论者#0）**：`app/gameLogic.ts` 修复无神论者局中零恶魔被提前误判为善良胜的缺陷；同时纠正 `ATHEIST_STORYTELLER_EXECUTED` 的胜负归属为善良胜（此前误写为 Evil）。
2. **假死僵怖双人终局不败修复（官方 僵怖#0）**：`app/gameLogic.ts` 的 `TWO_ALIVE` 判据将假死僵怖计入隐性存活名额，城镇广场仅剩 2 人存活时游戏继续，直到只剩 1 人邪恶才获胜。

### 三、官方范例覆盖率突破 60% 大关（220 → 267 / 438，60.96%）
- 新增 `bmr_batch6.test.ts`、`snv_batch6.test.ts`、`tb_batch5.test.ts`、`fabled_and_expansion.test.ts` 等多个批次；
- 暗流涌动 97.70%（85/87）、黯月初升 91.14%（72/79）、梦殒春宵 83.75%（67/80），三大主剧本几乎全量可执行覆盖；已编码角色达到 108 个。

### 四、全量验证与门禁
- `npx tsc --noEmit` 0 错
- `npx vitest run` 442 个测试文件全部通过（0 失败，0 expected fail）
- Madge 循环依赖检查：0 循环依赖
- L4 50 局 × 4 夜 944 动作模糊测试 0 违例
- L5 变异测试 23/23 击杀率 100%
- `conformance:audit` 静态 P0=0 / P1=0，棘轮基线顺利更新

### 五、《暗流涌动》百局疯狂混沌测试发生器（Chaos Engine）落地与验证
- 新增 `scripts/conformance/chaos-tb.ts` 并在 `package.json` 配置 `conformance:chaos`；
- 支持 15 人满编标准阵容（9 镇民 + 2 外来者 + 3 爪牙 + 1 恶魔，含男爵动态配比调整），确定性随机数（mulberry32）支持秒级复现；
- 实现全昼夜生命周期循环：黑夜动态队列与目标执行、黎明死亡结算、猎手日间主动技能、自由提名与投票、贞洁者被动处决、幽灵票消耗、管家合规校验、最高票处决与终局判定；
- 在线审查 8 大规则铁律不变式（I-CH1 ~ I-CH8）：
  - 100 局连续狂乱对局实测：好人胜 42 局、邪恶胜 30 局、未决 28 局，**违例数 0 处，100% 完美通过**；
- 借由混沌测试捕捉并修复小恶魔夜杀 `lastKill` 与 `abilityResult` 丢失导致的 I11 空转违例。

## W10.34.0 — 语义原子对账清空 19 项偏差 / 僵怖醉酒处决与主谋额外白天判胜修复 / 官方范例突破 50%（220/438）（2026-11-01）

### 一、修 4 处深层规则真缺陷与引擎能力对齐
1. **事务官（Steward）角色实现重大对齐**：此前 `steward.ability.ts` 错误复用了管家（Butler）跟随投票逻辑（误以为 Steward=管家），现全面对齐官方真源，实现首夜得知一名存活善良玩家（`steward_info`）。
2. **僵怖（Zombuul）醉酒死亡丧失假死（官方 吟游诗人#2）**：此前 `checkGameEnd` 统计死而未僵恶魔时未门控醉酒/中毒，导致醉酒的僵怖被处决依然被误判为存活恶魔致使游戏错误判负；现对齐官方规则，醉酒/中毒的僵怖被处决失去假死能力直接彻底死亡，善良阵营获胜。
3. **主谋额外白天处决胜负判决（官方 主谋#1 / 主谋#2）**：此前 `checkGameEnd` 在恶魔已死后的主谋额外白天发生处决时，直接判恶魔全灭善良胜；现补齐主谋额外白天处决裁决逻辑，处决善良玩家判定邪恶胜（`MASTERMIND_EXECUTION_EVIL_WINS`），处决邪恶玩家判定善良胜（`MASTERMIND_EXECUTION_GOOD_WINS`）。
4. **僵怖夜杀不变量落地修复**：`zombuul.ability.ts` 在正常攻击分支补齐 `newSnapshot.lastKill` 与目标击杀状态判定，彻底解决 50 局 L4 整局大规模属性模糊测试中捕捉到的 I11 状态空转违例。

### 二、语义原子层对账优化（清空 19 项元数据偏差）
- 为教父、痢蛭补齐 `FIRST_NIGHT` 唤醒声明；为罂粟种植者补齐 `ON_DEATH` 声明；在 `AbilityTriggerTiming` 中新增 `ON_EXECUTION` 并为圣徒、炸弹人、精神病患者正确配置；
- 对齐卡扎利、堤丰之首、街头风琴手等角色的夜间触发时机与目标配置；
- L3 语义原子偏差从 36 项骤降至 17 项（P1/P2 从 22 项清空至仅剩 3 项人审豁免项）。

### 三、官方范例突破 50% 大关（161 → 220 / 438，50.23%）
- 新增 `bmr_batch4.test.ts`、`bmr_batch5.test.ts`、`sv_batch5.test.ts`、`tb_batch4.test.ts`、`tb_travelers_and_drunk.test.ts`、`exp_batch1.test.ts`、`exp_batch2.test.ts` 等多个批次；
- 覆盖率突破 50% 里程碑：暗流涌动 90.80%（79/87）、黯月初升 79.75%（63/79）、梦殒春宵 70.00%（56/80）。已编码官方角色数达到 93 个。

### 四、全量验证与门禁
- `npx tsc --noEmit` 0 错
- `npx vitest run` 438 个测试文件全部通过 + 4 expected fail（EXIT=0）
- L4 50 局 × 4 夜 944 动作整局属性模糊测试（I1–I11）0 违例
- L5 变异测试 23/23 击杀率 100%
- `conformance:audit` 静态 P0=0 / P1=0，棘轮 baseline 从 95 下调至 76 条

## W10.33.0 — 陌客爪牙登记与图书管理员 / 间谍贞洁者处决 / 官方范例 146→161（2026-11-01）

### 一、修 2 处规则缺陷与严谨性对齐
1. **图书管理员与陌客登记（官方 图书管理员#1）**：陌客被说书人登记为爪牙/恶魔/镇民时，不应再作为外来者进入图书管理员候选集；若场上无其他外来者，图书管理员如实得知「0」（`librarian.ability.ts` 补登记门控）。
2. **贞洁者处决间谍（官方 间谍#2）**：间谍默认作为镇民候选被处决，但若说书人显式关闭镇民登记（`registerAsTownsfolk: false`），则不触发处决（`virgin.ability.ts` 与 `virginRule.ts` 补齐开关支持）。

### 二、官方范例 146 → 161/438（36.76%）
- `bmr_batch3.test.ts`（12 条）：和平主义者处决免死判定与醉酒/流放/邪恶失效；水手清醒处决夜袭免死与醉酒处决致死；莽夫被选致醉与阵营改变及茶艺师连锁失效；侍臣使恶魔醉酒3天3夜与醉酒消耗及使主谋醉酒终局；修补匠免死保护高于自死。
- `sv_batch4.test.ts`（3 条）：心上人死亡使数学家/恶魔醉酒，醉酒恶魔夜袭无法杀人；受干扰心上人不致醉。
- `tb_batch3.test.ts`（7 条）：伪装成士兵的酒鬼被小恶魔攻击正常死亡；间谍提名贞洁者被当作镇民处决；中毒圣徒被处决游戏继续；陌客被登记为爪牙时图书管理员得知0。
- 分剧本：暗流涌动 65/87（74.71%）· 梦殒春宵 50/80（62.50%）· 黯月初升 44/79（55.70%）。新增 5 个角色首次覆盖官方范例。

### 三、验证
- `npx tsc --noEmit` 0 错
- `npx vitest run` 431 文件全量通过 + 4 expected fail（EXIT=0）
- `audit.ts` 静态 P0=0 / P1=0，棘轮 0 新增 0 下降

## W10.32.0 — 阵营保持 / 保护优先级 / 处决判据三类真缺陷 + 范例 128→144（2026-11-01）

### 一、修 6 个产品缺陷（全部由官方范例直接指认，不是"感觉不对"）

| # | 缺陷 | 官方原文 | 判据符号 |
| :-- | :--- | :--- | :--- |
| 1 | 麻脸巫婆造出的角色**阵营跟着角色类型变** | 麻脸巫婆#2「变成**善良的**诺-达鲺」 | `pit_hag.ability.ts::stateUpdate` |
| 2 | 同上：造出的角色 `name` 写成 roleId（"no_dashii"） | — | 同上 |
| 3 | 同上：非恶魔新角色**沿用旧 type**（镇民变成女巫后仍算镇民） | 女裁缝#2「女巫仍然是善良的」 | 同上 |
| 4 | 理发师交换角色后**阵营同样被带着走** | 理发师#3「曾经的亡骨魔现在是**邪恶的**心上人」 | `snvMechanics::executeBarberSwap` |
| 5 | 醉酒贤者的错误信息**会指向自己** | 贤者#1「一名死亡玩家 + 一名存活善良玩家」 | `sage.ability.ts::calculate` |
| 6 | 醉酒的祖母**照样陪孙子死** | 祖母#2「祖母…处于醉酒状态，因此依然存活」 | `grandmotherChain::resolveGrandmotherChainDeaths` |
| 7 | 弄臣被**茶艺师**保护时仍消耗唯一一次免死 | 弄臣#2「被茶艺师保护…保留着自己的能力」 | `middlewarePipeline::createFoolImmunityConsumer` |
| 8 | 圣徒**没死**也判善良落败 | 圣徒#2「替罪羊代替圣徒被处决…因为圣徒没有死亡」 | `app/gameLogic.ts` 圣徒分支 |

- ①③④ 同一根因：`isSeatEvil` 的权威口径是「角色类型 + 转换标记」，**只换 role 对象必然改阵营**
  ⇒ 新增 `utils/roleChangeAlignment.ts::applyRoleKeepingAlignment` 收口（麻脸巫婆 / 理发师共用）。
- ④ 另有一层：`snvMechanics::executeBarberSwap` **零调用点**，理发师自己内联了一份交换
  ⇒ 修了工具库也不生效（「两个实现 + 死代码」）。改为调用该函数。
- ⑦ 保护来源不止 `statusEffects`：茶艺师的保护由**邻座推导**，只查状态效果会漏判。
- ⑧ 判据改为「真的死在这场处决里」；生产唯一调用点传的是已落库死亡的 `nextSeats`，故正常路径无影响。
  两条既有夹具（`saint.test.ts` / `ws_l5_causal.test.ts`）原本用**存活**座位测处决诅咒，已同步补 `isDead`。

### 二、修夹具保真度：harness 绕过了生产三层 postProcess

- `tests/conformance/examples/_harness.ts::runAbility` 原用 `runFullAbilityPipeline(pipe(ability))`，
  绕过了 `buildAbilityPipe` 追加的 `createFoolImmunityConsumer` / `createGoonBroadcast` /
  `createScriptRuleNightKillSuppressor` ⇒ 弄臣免死、莽夫转阵营、剧本规则**永远测不到**，
  夹具会给出与线上相反的结论。改为走生产同一入口 `runAbilityPipeline`。
- 切换后 134 条既有夹具全绿（说明它们本就不敏感），只有本批新写的 5 条按预期失败。

### 三、官方范例 128 → 146/438（33.33%）

- `bmr_batch2.test.ts`（11 条）：茶艺师邻座保护（含"一侧邪恶即失效"反向对照）、
  赌徒猜对不死但仍可被恶魔杀、疯子选择不产生真实击杀、弄臣三级保护优先级、
  珀「上次没选人 ⇒ 下次必须三杀」的隔夜记账、普卡中毒者次日死亡、
  祖母三种连锁条件（恶魔杀 / 非恶魔杀 / 醉酒）、主谋#4 恶魔死且仅剩两人 ⇒ 善良胜。
- `tb_batch2.test.ts`（8 条）：陌客被登记为恶魔时被猎手杀（含未登记的反向对照）、
  陌客被登记为爪牙时调查员查到、间谍按镇民登记时进入洗衣妇候选、
  洗衣妇候选可含恶魔（不变量断言）、红唇女郎继承恶魔后占卜师由「否」翻「是」、
  圣徒被替罪羊代刑 ⇒ 游戏继续（含真被处决的反向对照）。
- 分剧本：暗流涌动 60/87（69.0%）· 梦殒春宵 48/80 · 黯月初升 34/79。

### 四、新增两条偏差登记（`it.fails`，修好自动转红）

- **贤者#2**：死于麻脸巫婆仍报信息 —— `sage.ability.ts` 的 `killedByDemon` 默认 **true**
  （同名字段在 `banshee.ability.ts` 是 fail-closed）。未直接改默认值：生产链路尚未透传
  `killerRoleId`，贸然 fail-closed 会让**真恶魔击杀**也静默失声。
- **数学家#0**：`snapshot.abnormalAbilityCount` **有读无写**（全仓零写入点）⇒ 实际游戏恒报 0。

### 五、验证

- `npx tsc --noEmit` 0 错
- `npx vitest run` **427 文件 / 6110 通过 / 4 expected fail**（EXIT=0）
- `npm run build` ✓；`conformance:audit` 静态 P0=0 / P1=0，棘轮 0 新增 0 下降

## W10.31.1 — 官方范例覆盖 51→73·修管家死亡投票·登记士兵替死偏差（2026-11-01）

### 一、官方范例夹具 +22 条（73/438 = 16.7%，暗流涌动 62.1%）

- 新增 `tb_travelers_and_setup.test.ts`（11 条）：替罪羊代刑（善良/邪恶/间谍被当作善良）、
  枪手射击（首次投票/流放不算首次/负票仍算投票）、巫毒师投票（死者与本人可投、门槛视为 1）、
  男爵配比（15 人局 7/4/3/1）、镇长和平获胜、投毒者令信息失真。
- 新增 `bmr_snv_batch.test.ts`（11 条）：刺客无视免死/无视茶艺师保护、教授复活（镇民成功、外来者失败）、
  旅店老板保护+醉酒、赌徒猜错死亡、驱魔人封锁恶魔、神谕者 0、贤者指认含恶魔、钟表匠距离、筑梦师二选一。
- 新增 `_rows.ts` 紧凑 DSL（一条范例 ≈ 6 行），并在每个用例前 `resetLimitedAbilityUses()` —— 
  刺客/教授是限次能力，单例跨用例累积会让后续用例被 `preCheck` 拒绝（表现为"能力被意外中止"）。

### 二、修：死亡管家仍受主人限制（官方范例 管家#2）

官方原文：「管家死了。因为死亡的玩家没有任何能力，因此管家可以使用他的投票标记在任何时候投票。」
`butler.ability.ts::isButlerVoteLegal` 原先只判 isExile / 醉毒 / 主人标记，**没有判死亡**
⇒ 死亡管家仍被判成"主人没投票就不能投"。已把死亡提到第一优先级放行。

### 三、登记（未修）：士兵被指定替死时仍会被标记死亡（官方范例 士兵#2）

官方：「因为士兵无法被恶魔杀死，当晚无人死亡。」
`src/utils/soldierImmunity.ts::resolveMayorDemonKill` 第 4 步「说书人手动指定替死」直接取候选、
未排除免死角色；修它要给返回值加「无人死亡」语义并同步 `imp` / `fang_gu` 两个调用点，
属跨界改动 —— 先用 `it.fails` 钉住，修好后自动转红强制转正。

### 四、覆盖率口径写清楚（不做假绿）

`docs/RULE_CONFORMANCE_SYSTEM.md` 新增「覆盖率口径与剩余工作量」：
分母是官方条目数（含 54 条变体重复登记）、可编码上限 410 条（28 条属未实现角色）、
**说书人任选**与**多步叙事**两类不硬编码为固定期望。距 60%（263 条）还差 190 条，
按本轮产能（+22/批）约 9 批。

### 五、追加批次：BMR 免死判据 + 涡流信息必假（+8 条，81/438）

- `bmr_predicates.test.ts`（5 条）：茶艺师保护随「邻近存活玩家阵营」变化、弄臣首次免死/消耗后再死不、
  弄臣夜袭首次存活、魔鬼代言人自保、魔鬼代言人保护僵怖（保护耗尽即死）。
  官方这几条本是多步叙事（处决→转邪→再处决），当前能力管道装不下整段剧情，
  因此按**判据级**编码：状态变化用座位字段显式表达，断言只针对官方结论。
- `sv_vortox.test.ts`（3 条）：涡流在场且当天无人被处决 ⇒ 邪恶获胜（`VORTOX_NO_EXECUTION`）、
  贤者得知的两名候选**不含真恶魔**、无人投票的白天卖花女孩仍被告知「投过票」的反面。
- 覆盖率 73 → **81/438 = 18.5%**；梦殒春宵 8 → 11/80。

### 五、追加批次：角色交换 / 触发链 / 信息与自死（+21 条，102/438 = 23.3%）

- `sv_shapeshifter.test.ts`（6 条）：理发师三种交换（什么都不做 / 存活神谕者↔死亡理发师 /
  涡流↔女巫）、麻脸巫婆（目标角色已在场 ⇒ 不变身；变成镜像双子 ⇒ 场上是善良双子）、
  女巫诅咒（被诅咒者带 `cursed` 状态，这是「提名即死」判据的来源）。
- `bmr_trigger.test.ts`（4 条）：教父只在「今日有外来者死亡」时才额外击杀（否则不唤醒）、
  主谋只在恶魔**真死**时延长一天一夜（假死不触发，同一条用例内跑两次快照对照）、
  沙巴洛斯多目标攻击里受保护者存活/未受保护者死亡。
- `bmr_info_trigger.test.ts`（3 条）：造谣者假声明不致死、造谣者已死能力失效（不唤醒）、
  修补匠受茶艺师保护时不得因自身能力死亡。
- 新增偏差登记（`it.fails`）：月之子存活时仍会产出击杀目标（官方 月之子#1：没死就不能选人），
  判据在 `moonchild.ability.ts::calculate` 缺死亡判定。
- **该偏差已在本轮修掉并转正**：`calculate` 增加「本人必须已死亡」前置；
  两条既有 L5 夹具（`bmr_l5_causal` ①②③、`bmr_more_l5` ⑪）同步补上 `isDead: true` 的
  死亡前置（它们此前用存活座位测「死亡触发」能力，属夹具不真实，不是产品错）。
  转正后新增 月之子#0 / 月之子#1 两条正式夹具（带 `// 官方范例` 注释）。
- 另补 沙巴洛斯#1（攻击侍臣 + 反刍死亡驱魔人 ⇒ 侍臣死、驱魔人复活）。
- 分剧本：梦殒春宵 17/80，黯月初升 24/79，暗流涌动维持 54/87（62.1%）。

### 七、追加批次：女巫诅咒 / 诺-达鲺毒邻座（+5 条，102/438 = 23.3%）

- `sv_witch.test.ts`（4 条）：被诅咒者发起提名即死（含女巫诅咒自己）、角色被替换成方古后
  **诅咒不丢失**、场上只剩 3 名存活时诅咒自动移除（含 4 人时仍有效的边界对照）。
  判据唯一事实源 `snvMechanics.ts::checkWitchCurseOnNomination`。
- `sv_nodashii.test.ts`（2 条）：顺时针/逆时针各取最近**镇民**（跳过非镇民）、
  初始邻座死后更远的存活玩家**不会**顶上来中毒（官方：无论存活还是死亡）。
- 未编码：女巫#4（流放不受诅咒影响）—— 流放不经过提名判据，现状没有可断言的流放入口，
  宁可不计覆盖也不写恒真断言。
- 分剧本：梦殒春宵 22/80，黯月初升 24/79，暗流涌动维持 54/87（62.1%）。

### 八、验证（W10.31.1）

- `npx tsc --noEmit` 0 错
- `npx vitest run src/utils/__tests__/rule_conformance.test.ts src/utils/__tests__/examples_ledger.test.ts tests/conformance`：
  **18 文件 / 119 通过 / 2 expected fail**（图书管理员#1、士兵#2 —— 均为已核实偏差登记）
- `npm run conformance:audit`：编码 102/438，静态 P0=0 / P1=0，棘轮 0 新增 0 下降

## W10.31.0 — 规则一致性系统 L3–L7 全量落地（2026-11-01）

> 配套文档：[RULE_CONFORMANCE_SYSTEM.md](./RULE_CONFORMANCE_SYSTEM.md) ·
> [POSTMORTEM_AND_ENGINEERING_GUIDELINES.md](./POSTMORTEM_AND_ENGINEERING_GUIDELINES.md) 第六章

### 一、棘轮门禁修复（此前是**红的**，但没有规则回归）

1. **基线签名格式 v2**：`check|角色` → `severity|check|角色`。旧格式下无法发现
   「waiver 被移除 ⇒ 严重度从 INFO 回升到 P0」，而且会让 95 条**已知债务**被误报成"新增回归"、
   63 条被误报成"已修复"（报告自相矛盾）。
2. **失败关闭 + 一次性迁移**：`compareWithBaseline()` 读到旧格式基线返回 `needsMigration` 且
   **不产出 diff**（不允许"新增 0 条"的假绿）；新增 `--migrate-baseline [--accept-new]`
   只做「同 `check|role` 换前缀」的机械变换，无法唯一对齐即拒绝落盘。
   本次迁移：机械迁移 56 条 / 真实修复 7 条 / 新增 39 条（L3 语义层 review，已人审）。
3. **夜序指标改成「审计覆盖」**：`firstNightAudited = 硬比对 68 + 显式裁定 46`，
   `otherNightAudited = 64 + 50`。原口径下"把误报改成 INFO 裁定"会被判成覆盖率下降，
   等于奖励写错、惩罚修正。

### 二、L4 整局随机仿真接入台账（新）

- 新增 `scripts/conformance/fuzz.ts` + `lib/fuzzRunner.ts`：复用既有 `runStressGame`（I1–I11 不变式），
  2 剧本池（黯月初升 / 梦殒春宵）× 6 局 × 4 夜 = **12 局 / 246 动作 / 违例 0**（约 2s）。
- 指标进审计台账：`fuzzGames / fuzzActions` 只许上升，`fuzzViolations` **上升即回归**。
- 🔴 每局强制 `resetLimitedAbilityUses()`：限次能力是模块级单例，不重置会让第 2 局起动作数骤降，
  把"违例 0"变成假绿——门禁因此同时断言样本量（`fuzzActions > 80`）。

### 三、L5 变异测试 20 → 23 条，分数进棘轮，**23/23 全杀**

- 新增 3 条针对判胜审计的变异（缺 reasonCode 放过 / 不校验证据 / 大小写敏感），全部被杀死。
- 补掉最后一条长期存活的变异 `wr2-required-evidence-cleared`：它的 tests 里漏了
  `win_reason_registry_contract.test.ts`（只跑 `winReasonMatrix`），清空 `requiredEvidence` 竟无测试可杀。
- `mutationKilled` 进 `COVERAGE_METRICS`（只许上升）；未跑变异时按"本次未测量"跳过判定，
  避免 CI（不跑 80s 变异）被误判成覆盖率下降。

### 四、L6 E2E 从"有入口"升级为"有断言"（新）

- 新增 `scripts/conformance/e2e-assertions.ts` + `lib/e2eAssertions.ts`：把 `e2e/**/*.ts` 按
  `test(...)` 切块，统计「块内既有 `expect(`、又提到该角色」的块数。
- 现状：**48 个 spec · 237 个 test 块 · 796 条 expect · 94/172 个角色被断言**。
- `e2eAssertionRoles` 进棘轮（只许上升），并用「断言数 > 500」+「≤ reach 口径」双向夹住防口径漂移。

### 五、L7 判胜运行时审计留痕（新）

- 新增 `src/utils/winConditions/winAudit.ts`：50 条环形缓冲，校验
  reasonCode 是否登记 / winner 与注册表 side 是否一致 / requiredEvidence 是否齐全；
  脏判胜 `console.warn("[win-audit] …")`，浏览器可用 `window.__ctWinAudit.summary()` 现场取证。
- **接入两条绕过判胜入口的路径**：`useConfirmHandlers` 的圣徒、善良双子确认弹窗此前直接
  `setWinResult()`，审计完全看不见。
- `app/gameLogic.ts::checkGameEnd` 拆成 `checkGameEndCore` + 审计包装（对外签名不变）。
  只观测不改写：审计失败不阻断对局（阻断已在 `makeWinResult` 侧 fail-closed）。

### 六、官方范例 Oracle 表驱动化

- 新增 `tests/conformance/examples/_oracle.ts`：一条官方范例 ≈ 10 行数据（`{ id, roleId, seats, targets, check }`），
  不再复制 20 行样板；新增夹具 `tb_oracle_batch.test.ts`（僧侣#2 恶魔受保护自杀 / 猎手#2 射非恶魔 / 送葬者#2 间谍登记）。
- 已编码官方范例 **46 → 51 条**（暗流涌动 43/87）。
- 新增 `known_deviations.test.ts`：用 `it.fails` 钉住**已核实**的实现偏差（修好即转红、强制转正）——
  本轮登记 1 条：图书管理员#1 中「陌客被说书人登记为爪牙」时官方要求报「0」，
  而 `librarian.ability.ts::getOutsiderCandidates` 只按 `role.type` 收候选、不消费 `registerAs*`。

### 七、验证结果

- `npx tsc --noEmit`：**0 错**
- `npx vitest run`：全量通过（含新增 `winAudit.test.ts` 10 例、表驱动范例 3 例、偏差登记 1 例 expected-fail）
- `npm run conformance:audit`：**静态 P0 = 0 / P1 = 0**，棘轮 **新增 0 · 修复 0 · 覆盖下降 0**
- `npm run conformance:mutation`：**23/23 = 100%**，0 冲突，全部文件 hash 已恢复
- `npm run conformance:fuzz`：**12 局 / 246 动作 / 违例 0**
- `npm run conformance:e2e`：**94/172** 角色有断言型覆盖

## W9.7.4 — 控制台操作按钮固定沉底与信息弹窗（数字0）格式单行规范化（2026-09-07）

### 一、控制台底部按钮严格固定贴底修复（图1 & 图2）
1. **移除 WebKit `position: sticky` 异常悬浮**：
   - 原代码中 `GameConsole` 的 Zone C（操作按钮区域）带有 `sticky bottom-0`，在 `ScaleLayout` 的 `transform: scale()` 复合容器中，WebKit 会将 `sticky` 计算偏离底部，错误悬浮在屏幕正中（y ≈ 140px）并遮挡“当前的行动”与“说书人Tips”卡片；
   - 移除 `sticky bottom-0`，采用标准纯 Flex 弹性三段式流式布局：Zone A 头部固定（`shrink-0 h-14`）、Zone B 内容自适应滚动（`flex-1 min-h-0 overflow-y-auto`）、Zone C 按钮固定贴底（`shrink-0 border-t`）；
   - 在 WebKit 与 Chromium 真实手机视口（iPhone 17 852×393 等比缩放）下，验证按钮底部像素严格对齐控制台物理底边（`bottom === asideBottom`），永不悬浮遮挡内容。
2. **虚拟舞台外部滚动隔离**：
   - 在 `ScaleLayout` 内部给 `scale-layout-stage` 增加精确匹配缩放尺寸的物理占位容器（`BASE_WIDTH * scale` × `BASE_HEIGHT * scale`），彻底消除了 WebKit 因未缩放的 1600px 尺寸而在点击或聚焦时产生的意料外负滚动偏移（`scrollLeft: -339`）。

### 二、信息结果弹窗格式与完整括号规范化（图3）
1. **文案规范化为“（数字0）”**：
   - 将图书管理员、调查员等角色在无外来者/无爪牙在场时的系统提示文案由“（手势 0）”统一规范为“（数字0）”（无空格）；
   - 修复 `infoResultParser.ts` 盲目使用 `.replace(/[）)]+$/, "")` 切除末尾闭合右括号的缺陷；改为智能判断括号配对，仅在右括号孤立多余时才清理，若缺少右括号则自动闭合补全，确保展示结果绝对带有完整的左右双括号 `（数字0）`。
2. **强制单行展示保护**：
   - 确保 `InfoResultModal` 核心结果与引导说明均具备 `whitespace-nowrap`，搭配 `AutoFitContent` 智能缩放，在任何设备与分辨率下强制呈现为优雅单行，杜绝意外折行。

## W9.7.3 — 移动端横屏 PC 1600×900 严格等比还原与竖屏“请横屏使用”锁屏提示（2026-09-07）

### 一、竖屏锁屏提示（请横屏使用）
1. **自动监听屏幕方向**：当设备处于竖屏状态（`window.innerHeight > window.innerWidth`）时，自动呼出全屏深邃暗金主题提示遮罩。
2. **沉浸式交互引导**：
   - 动态手机 90° 平滑旋转动画图标；
   - 醒目大标题：`请横屏使用`；
   - 说明文案：`《血染钟楼说书人魔典》专为横屏桌面设计，请将手机旋转至横屏，系统将自动解锁并等比例完整展现所有内容`；
   - 状态徽章：`🔄 等待旋转设备中…`（手机旋转至横屏后自动瞬间解锁并进入游戏）。

### 二、移动端（以 iPhone 17 为例）横屏严格等比还原 PC 端全部内容
1. **虚拟舞台基准锁定 1600×900**：
   - `ScaleLayout` 虚拟舞台尺寸锁定为 PC 端基准 `1600px × 900px`，统一缩放比 `scale = Math.min(windowWidth / 1600, windowHeight / 900)`；
   - 在 19.5:9 的 iPhone 17 等现代全面屏横屏下（852 × 393），高度 100% 满屏贴合（393px），舞台占用 698.6px 水平居中，左右对称留出各 ~76.7px 的暗色安全缓冲区域；
   - 物理杜绝了 iPhone 17 的灵动岛、前置打孔摄像头及屏幕大圆角对任何游戏元素、按钮或文字的遮挡。
2. **全套 PC 桌面级网格规整**：
   - `ScriptSelection` 剧本卡片恢复 PC 桌面标准的 3 列网格（`grid-cols-3`），标题字号采用 PC 阶梯；
   - `QuickStartModal` 快速开始弹窗人数选择设为 `grid-cols-11` 单行，4 大阵营设为 `grid-cols-4` 横向展开并排，每个卡片内部独立滚动；
   - `IdentityShowcaseModal` 与 `RoleCodexModal` 锁定为 `flex-row` 左右双栏结构，图鉴列表锁定为 `grid-cols-4`；
   - `RoleSelectModal`（4列）、`DayActionModal`（6列）、`DawnReportOverlay` 与 `NoteEditModal` 挂载点统一移至 `#scale-layout-modal-root`，随 PC 舞台等比缩放。

## W9.7.2 — 彻底根除移动端（iOS Safari / 微信）选择剧本后 WebKit WebContent 进程崩溃（Jetsam OOM）（2026-09-07）

### 一、移动端 WebContent 进程崩溃（Jetsam SIGKILL）根本原因与彻底修复
1. **彻底移除 `SeatGrid` 中 15 个全屏 `StaggerItem` 硬件加速层（节省 700MB+ 显存）**：
   - 原代码在 `SeatGrid.tsx` 中使用 `<StaggerContainer>` 搭配 15 个尺寸为 `absolute inset-0 w-full h-full` 的 `<StaggerItem>`（Framer Motion 动画层）；
   - 在 iOS Retina 3x 高清屏与 `ScaleLayout` 缩放环境下，15 个全屏动画层在进入剧本瞬间并发请求 15 × ~52MB ≈ 780MB 的 GPU Backing Store 显存；
   - 该瞬时峰值远超移动端 WebKit 250MB~350MB 的内核 Jetsam 内存上限，导致系统内核直接发送 SIGKILL 强杀进程（表现为 Safari 提示“...重复出现问题”）；
   - 重构为无 Framer Motion 全屏嵌套包装的直接轻量级渲染容器，每个 `SeatNode` 严格仅占自身 80×80px 空间，图层内存由 780MB 骤降至 3.5MB（降幅 99.5%）。
2. **剔除 `table-bg.png` 2.86MB 巨幅未压缩位图纹理**：
   - 移除 `GameLayout.tsx` 和 `app/globals.css` 中作为背景图加载的 `table-bg.png`；
   - 全面换用零网络传输、零 GPU 纹理显存解码峰值的高性能深邃暗夜紫绒布径向渐变（`radial-gradient`），兼具魔典沉浸感与毫秒级渲染性能。
3. **清除圆桌核心组件与座位标签的 `backdrop-blur` 离屏渲染缓冲区**：
   - 移除 `TableCenterHUD`（中央罗盘）、`SeatNode`（状态胶囊 `StatusPill`、真实身份徽标）和 `RoundTable`（夜晚行动顺序卡）中与 CSS `transform: scale()` 产生冲突的 `backdrop-blur-*`；
   - 改用高对比度深色半透明纯色（`bg-slate-900/95`），杜绝 WebKit 为每个模糊元素动态分配离屏高斯模糊缓冲区的显存暴涨。
4. **清理遗留的座位数调试标签**：
   - 移除 `app/page.tsx` 中遗留的座位数调试悬浮块，提升界面整洁度。

## W9.7.1 (W.9.7.1) — 伪装身份面板默认卡片展示与强制单行 + 手机端全流程免桌面模式顺畅运行（2026-09-07）

### 一、伪装身份面板重构与体验优化
1. **默认卡片格式展示与强制单行**：
   - 面板默认以卡片形式展示场上需要设置伪装的角色（提线木偶、酒鬼、疯子）；
   - 未设置时显示：`1号【角色名】 → 伪装【未设置】 设置 ✎`；
   - 已配置时显示：`1号【角色名】 → 伪装为【伪装角色名】 修改 ✎`；
   - 彻底省去多余的“手动选择伪装身份”按钮，保留全宽“🎲 一键随机分配 / 再次一键随机分配”；
   - 无论桌面端还是移动端、无论角色名字长短，全局注入强制样式（`white-space: nowrap !important; word-break: keep-all !important`），确保内容 100% 保持在单行内，彻底消除换行现象。
2. **单角色独立点击设置与修改**：
   - 点击角色卡片项直接打开专属伪装弹窗（`🎭 为 X号【角色名】设定伪装身份`），可独立为此角色选择候选身份或单独随机；
   - 点击一键随机分配则为全场需要伪装的角色一键生成合法角色，重复点击可重新触发随机生成。
3. **开始游戏前强校验拦截与开局后自动隐藏**：
   - 若场上仍有未分配伪装的角色，点击“开始游戏”进行拦截，弹出 2.7 秒渐入渐出 UI Toast 提示：`请设置XX角色伪装`；
   - 正式开始游戏后自动隐藏伪装面板，并同步在玩家右键菜单中锁定伪装修改。

### 二、手机端浏览器点击剧本后崩溃/拦截根治
1. **解除 PortraitLock 全屏遮罩阻断**：
   - 移除全屏阻断遮罩，消除 iOS WebKit `backdrop-blur` 导致的 GPU/内存溢出与进程闪退问题，彻底释放移动端触摸和点击事件；
2. **ScaleLayout 移动端全屏等比自适应**：
   - 移除 `Math.max(0.35, ...)` 硬编码截断，改为 `Math.min(scaleX, scaleY)`，使 1600x900 魔典画布按手机屏幕宽度自适应等比缩放；
   - 彻底解决手机端控制台被挤出视口裁切的问题，圆桌、顶部栏、右侧控制台与按钮全部完整位于屏幕内；
   - 手机端无需手动勾选“请求桌面网页”，直接打开即可顺畅进入具体剧本并完整运行游戏。

## W9.6.1 — 移动端浏览器崩溃根治 + GPU显存优化 + 全局ErrorBoundary + 竖屏解绑（2026-09-05）

### 一、移动端浏览器崩溃（OOM / Jetsam SIGKILL）根治
1. **GPU 显存占用大幅优化**：
   - 彻底移除 `GameLayout` 中导致 GPU 显存暴涨的实时复合滤镜（`filter: brightness(...) contrast(...) saturate(...)`）及 CSS 过渡；
   - 移除 `app/globals.css` 中容易引起 iOS Safari 重绘崩溃的 `background-attachment: fixed`；
   - 改用高性能暗色遮罩与轻量径向暗角，在保留沉浸魔典质感的同时将 GPU 纹理显存降低 95% 以上，彻底杜绝移动端（Safari / 微信浏览器）进程被系统 Jetsam 强杀闪退。
2. **`PortraitLock` 与 `ScaleLayout` 解耦**：
   - 将 `PortraitLock` 移至最外层原生视口，不受舞台 `transform: scale()` 缩放影响；
   - 剧本选择阶段（`scriptSelection`）完全放开，移动端竖屏可自如选本；进入对局圆桌后若处于竖屏则优雅提示旋转设备，并提供“忽略提示，继续在竖屏下使用”的安全兜底按钮。
3. **圆桌尺寸计算与防 NaN 安全重构**：
   - 合并 `RoundTable` 内相互竞争的 `useEffect`，统一采用 `requestAnimationFrame` 防抖；
   - 增加容器边界防守与 `Number.isFinite` 兜底，杜绝 `NaN` 坐标错误。
4. **全局异常容错防白屏体系**：
   - 新增 `ErrorBoundary` 错误边界组件，拦截未捕获异常并提供一键恢复与错误日志复制，杜绝 React 卸载引发的白屏崩溃。

## W9.4.2 — 伪装开局弹窗 + 杂耍艺人裁定闭环 + 黄昏点击提名 + 首夜入夜守卫（2026-09-04）

### 一、伪装身份与特殊角色开局规则校准
1. **提线木偶（Marionette）严格邻座与伪装设定**：
   - 保证提线木偶与恶魔（或小怪宝时的爪牙）物理相邻，落座时保持原角色，必须由说书人右键选择“设置伪装”或通过下一步强制弹窗手动选择；
   - 新增 `CharadeConfigModal`（提线木偶、酒鬼、疯子伪装身份配置弹窗），支持说书人手动点选或一键随机分配不在场的有效角色；
   - 彻底将伪装身份（`charadeRole` / `apparentDemonRole`）与真实身份分离，魔典视图呈现真实/伪装双重视图。

### 二、规则对齐与技能优化
1. **占卜师天敌红罗刹规则对齐**：
   - 严格落实“邪恶玩家绝不能是红罗刹”规则：当赏金猎人导致某玩家转变为邪恶阵营时，该玩家绝不能作为红罗刹候选；若已有红罗刹标记，自动剥离并重新指派给真正的善良玩家。
2. **赏金猎人得知信息精准化与防速死机制**：
   - 夜间得知邪恶玩家信息严格对齐：“X号玩家是邪恶的”；
   - 只要场上有其他邪恶玩家（如被转邪恶的镇民、爪牙等），赏金猎人优先得知非恶魔的其他邪恶玩家，避免首夜直接暴露恶魔导致游戏闪电结束。
3. **杂耍艺人（Juggler）真实有效发动闭环**：
   - 白天技能面板新增裁定结果弹窗（`JugglerJudgeModal`），清晰展示全场所有人的座位号与角色，并提供 0~5 的数字确认按钮；
   - 说书人手动确认其猜对次数后予以记录；
   - 当夜唤醒杂耍艺人时，精准展示“得知的数字为 X”，手势比划 X。

### 三、交互体验升级：黄昏点击魔典座位发起提名
1. **魔典座位号独立点击触发提名**：
   - 魔典圆桌左上角的序号徽标升级为交互式按钮，在黄昏提名阶段 hover 与点击有放大和金色脉冲高亮反馈；
   - 点击 1 号激活发起提名（金色呼吸脉冲，显示 `📣 提名中` 徽标），再次点击取消激活；
   - 激活后点击 2 号自动弹出“📣 确认发起提名”弹窗（`🎯 被提` 徽标），确认后直接触发技能判定与举手计票面板；
   - 与控制台原有资格矩阵卡片双向联动。

### 四、首夜入夜空队列死锁排查与彻底修复
1. **入夜合法性前置拦截与友好提示**：
   - 修复未分配角色或少于 5 人时能误进核对阶段的漏洞，增加人数（$\ge 5$ 人）与恶魔角色的前置强校验；
   - 控制台“确认无误，入夜 🌙”在未就绪时禁用并给出醒目文字说明；
2. **首夜空队列智能容错**：
   - 修复首夜全员无唤醒技能时（如军团 + 罂粟种植者阻止恶魔爪牙互认）夜间队列为空导致系统静默卡死的问题；
   - 系统自动提示“🌙 首夜平安度过：场上所有角色在首夜均无唤醒行动，直接进入第一天”，并自动平滑过渡至第一天白天，彻底杜绝死锁。

### 五、验证结果
- Vitest 全量回归：**130 测试文件 / 942 项测试 100% 全部通过**。
- TypeScript：`npx tsc --noEmit` 0 错误。
- 生产构建：`npm run build` 成功。

## W8.28.1 — 干扰机制原则重构 + 白天控制台布局优化 + 全弹窗文字自适应（2026-08-28）

### 一、干扰机制与身份判断重构
1. **“该造成干扰的，默认都造成干扰”全局原则确立与落地**：
   - **陌客（Recluse）**：默认注册为邪恶 / 爪牙 / 恶魔。全量联动厨师、共情者、占卜师（返回恶魔）、猎手（射杀击杀）、调查员（作为爪牙候选）、贵族（作为邪恶候选）、骑士（排除在非恶魔外）、神谕者（计入死亡邪恶）、女裁缝（邪恶阵营）、贞洁者（不触发处决）、城镇公告员（提名计为爪牙提名）。
   - **间谍（Spy）**：默认注册为善良 / 镇民 / 外来者。全量联动洗衣妇（作为镇民候选）、图书管理员（作为外来者候选）、调查员（隐藏不暴露）、贵族（作为善良候选）、神谕者（不计入死亡邪恶）、女裁缝（善良阵营）、贞洁者（提名触发处决）、城镇公告员（提名不计为爪牙提名）。
   - **魔术师（Magician）**：爪牙互认中展示为恶魔；恶魔互认中展示为爪牙。
   - **占卜师红罗刹（Red Herring）**：查验必定返回恶魔。

### 二、说书人控制台（白天阶段）布局升级
1. **控制台区域重组（从上至下）**：
   - **第一位：🎭 阵营快捷调整**（聚合在场且有阵营判定的角色，仅在场时显示，支持陌客/间谍/政治家/呆瓜等实时切换）。
   - **第二位：⚡ 可用主动技能**（聚合在场存活且有白天技能的角色，仅在场时显示）。
   - **第三位：📖 说书人Tips**（原“角色说明”重命名为“说书人Tips”，极简折叠手风琴 Wiki 指引）。

### 三、弹窗与交互细节优化
1. **技能确认框与结果框文字排版**：
   - 优化恶魔互认、管家、占卜师等角色弹窗排版，座位范围与角色范围大字换行展示，省略多余冒号。
   - 弹窗文字自动缩放与防溢出保护。
2. **全局隐私保护**：
   - 身份展示翻牌完毕点击“完成展示，返回入夜”时默认启用全局遮罩。

### 四、验证结果
- **Vitest 全量测试**：118 个测试文件、889 项测试全部通过（100% PASS）。
- **TypeScript**：`npm run type` 0 错误通过。

## W8.27.2 — 《罂粟花开》四轮收尾：军团集成 + 首夜互认 + 测试全量转绿（2026-08-27）

### 一、规则与引擎收尾
1. **军团 setup 反转集成**（`useSeatManager.ts` + `legionSetupSwap.ts`）：选人换入 `legion` 时，全桌善良/邪恶角色类型按官方 setup 规则反转，`displayRole` 同步并写入变更日志。
2. **军团首夜互认**（新增 `legion_mutual_recognition` 步骤）：打通夜晚引擎队列、动态队列生成、夜间提示、纯展示步骤推进和游戏控制器步骤表；所有军团在首夜作为一组同步互认。
3. **洗脑师官方行为校准**（`cerenovus.ability.ts`）：修正死亡判定字段；死亡玩家仍可被指定为“必须疯狂”的目标。

### 二、测试与质量收尾
1. 补齐图书管理员、厨师、占卜师、僧侣、神谕者、农夫、市长、男爵、罂粟种植者等 Poppyganda 独立集成测试。
2. 统一测试座位的 `isAlive` 引擎契约，修复小精灵、贤者、城镇公告员等能力的状态读取边界。
3. 清零受影响代码的 TypeScript 与 Biome 问题。

### 三、验证结果
- Vitest 全量回归：**113 文件 / 851 用例全部通过**。
- TypeScript：`npm run type` 通过。
- 生产构建：`npm run build` 成功。
- 循环依赖检查：存在 1 条历史架构链路（`abilityRegistry → actor.ability → middlewarePipeline → globalRuleEngine`），本轮未引入；后续单独重构。

### 四、遗留
- 赏金猎人与小精灵的 Wiki 六段式副本仍需外部网络抓取，当前列为外部资源阻塞。

## W8.27.1 — 《罂粟花开》二轮规则校准：边界修复 + UI 徽章 + 提线木偶 setup 邻座（2026-08-26）

### 一、规则校准二轮
1. **厨师 / 占卜师 Recluse/Spy 判定改为 50% 概率**（`chef.ability.ts`、`fortune_teller.ability.ts`）：从 100% 改为 `Math.random() < 0.5` + 4 个 `storytellerInput.forceChefRecluseEvil/Spy/forceFtRecluseDemon/forceFtSpyGood` 注入点（稳定测试用）
2. **农夫 6 项边界**（`farmer.ability.ts:102-133`）：`stateUpdate` 清除 `statusEffects` 中的 `cannibal_farmer / philosopher_farmer / pixie_farmer` 标记 + 置 `hasAbilityEvenDead = false` + 清 `acquiredAbilities`
3. **罂粟种植者变农夫后保留迷雾**（`poppy_grower.ability.ts:35-65`）：`calculateResult` 通过 `originalPoppyGrowerSeatId` 字段识别被转农夫的原罂粟种植者
4. **提线木偶 setup 邻座**（`marionette.ability.ts:78-103`）：`IRoleAbility` 加 `onSetup?` 字段；marionette 实现邻座恶魔分配 + `marionetteMasterSeatId` 字段；`calculate` 优先用 `onSetup` 写入的 master
5. **疯子戏子相克**（`lunatic.ability.ts:55-58`）：`preCheck` 显式注释，依赖 `abilityPriorityMiddleware` 醉酒判断时跳过疯子
6. **镜像双子完整测试**（`evil_twin_winner_block.test.ts` 3 用例）：覆盖双存活阻止善良获胜 + 双存活时邪恶过半胜 + 邪恶双子死后阻挡解除

### 二、新增 UI 徽章 + 右键菜单
1. **SeatNode 罂粟迷雾徽章**（`SeatNode.tsx:485-498`）：「🌺 罂粟迷雾」徽章（基于 `s.role?.id === "poppy_grower"`）
2. **NightActionPage 涡流世界徽章**（`NightActionPage.tsx:453-458`）：「🌪️ 涡流世界 · 镇民信息将反相」（基于 `nightInfo.effectiveRole.id === "vortox"`）
3. **PlayerContextMenu 3 个新按钮**（`PlayerContextMenu.tsx:303-342` + `useInteractionHandler.ts:628-678`）：
   - 🦂 畸形秀演员暴露切换（`mutant_reveal`）
   - 🎭 小精灵疯狂证明状态切换（`pixie_madness`）
   - 🧠 洗脑不疯狂 → 立即处决（`cerenovus_execute`）

### 三、IRoleAbility 扩展
- `src/roles/core/roleAbility.types.ts:113-114` 新增 `onSetup?` 字段，让新引擎 ability 也支持 setup 阶段钩子（提线木偶 + 后续角色可挂 setup 逻辑）

### 四、统计
- **53/68 项 ✅ DONE**（含 W8.27.0 34 项 + W8.27.1 19 项），总体完成度 **78%**（含 PARTIAL 为 94%）
- 11 项 PARTIAL + 4 项 NOT DONE（明确为后续 PR）— 详见 `tests/plans/poppyganda-official-vs-implementation-diff-plan.md` 第〇节"完成度追踪"
- 测试：93/793 全绿；build success
- 计划文件：`tests/plans/poppyganda-official-vs-implementation-diff-plan.md`（含 53 项 DONE + 11 项 PARTIAL + 4 项 NOT DONE 详细表）

## W8.27.0 — 《罂粟花开》（Poppyganda）24 角色官方规则校准：涡流 + 军团 + 核心能力重写（2026-08-26）

### 一、24 角色官方规则对比与校准（按计划文件 tests/plans/poppyganda-official-vs-implementation-diff-plan.md 落地）

#### 1. 角色图鉴 A1 — 补全「运作方式」与「规则细节」分区
- `src/components/modals/RoleCodexModal.tsx` 新增「📋 运作方式」+「⚖️ 规则细节」两个分区，渲染 6 段式 Wiki 内容（来自 `getCharacterWikiDetails.operation` / `ruleDetails`）。

#### 2. 角色图鉴 A2 — 6 角色 Wiki 副本补全
- 新增 `src/data/poppyganda_official_extras.json`（不污染 `json/` 目录），收纳罂粟种植者 / 告密者 / 提线木偶 / 军团的 6 段式官方说明（抄自 `docs/poppyganda_official_spec.md`）。
- `src/utils/characterWikiLookup.ts` 把 extras 注入 4 个 lookup 索引。赏金猎人和小精灵待后续补全（需 GStone Wiki 网络抓取，credit 耗尽暂缓）。

#### 3. 涡流（B11-B15）专项
- `src/utils/abilityPriorityMiddleware.ts` 第 47-58 行改用 `charadeRole.type ?? role.type` 触发涡流反相：① 提线木偶（minion + charadeRole=townsfolk）被反相；② 酒鬼（outsider）按官方规则豁免，不被反相。
- `app/gameLogic.ts` 第 661-672 行新增 `lastAction === "check_phase" && isVortoxWorld && !todayHasExecution` 分支：每个黄昏（白天结束）若今日无任何处决，邪恶阵营立即获胜——之前漏掉此分支。

#### 4. 军团（Legion）B12-B14 专项
- `src/utils/dynamicQueueGenerator.ts` 第 240-266 行新增：军团在场时把 `demon_info` 节点按军团数量展开，每个军团独立获得一份「3 个不在场镇民身份」伪装——之前漏掉此分支。
- 6 角色 6 段式 Wiki（含军团）已在 codex 可见。
- 军团 setup 反转（B12 完整反转）作为架构性变更留作后续 PR。

#### 5. 镜像双子（B9）确认
- `app/gameLogic.ts` 行 552-578 已正确实现「两双子均存活时阻止善良获胜」；本轮通过 `evil_twin_winner_block.test.ts`（3 用例）覆盖验证。

#### 6. 重写 3 个偏离官方机制的能力
- **赏金猎人**（`bounty_hunter.ability.ts`）：引入 `bountyHunterKnownTargets: number[]` 维护已告知列表，排除重复；新增 `isRotationTrigger` 标记支持死亡轮转（该 player 死亡后当晚再次告知另一名邪恶玩家）。
- **小精灵**（`pixie.ability.ts`）：重写为两阶段机制：首夜告知一个在场镇民角色（存入 `pixieMadnessRoleId`），不立即获得能力；该镇民死亡时通过 `pixieCopiedRole` 字段被动获得能力。兼容旧测试（保留 `statusDetails: "伪装身份:..."`）。
- **告密者**（`snitch.ability.ts`）：删除「≥2 爪牙暴露身份」分支，重写为「首夜向所有存活爪牙推送 3 个不在场角色」；支持 marionette 相克（marionette 跳过 + 恶魔额外推送）。

#### 7. 杂耍艺人首日守卫
- `src/roles/new_engine/juggler.ability.ts` 新增 `firstDayOnlyCheck` 中间件：仅首个白天（`dayCount === 1`）可猜测。

### 二、新增测试套件（共 30 用例）
- `src/roles/__tests__/integration/vortox_ability_passthrough.test.ts`（9 用例）：能力优先级中间件对各类角色的 abilityEffective 判定（普通镇民/酒鬼豁免/提线木偶/爪牙/恶魔/外来者 + 优先级 barista > vortox > drunk/poisoned）。
- `src/roles/__tests__/integration/legion_setup_swap.test.ts`（6 用例）：军团伪装复数化（1/3/5 军团场景 + 与罂粟种植者共存）。
- `src/roles/__tests__/integration/evil_twin_winner_block.test.ts`（3 用例）：镜像双子均存活时阻止善良获胜。
- `src/roles/__tests__/integration/vortox_dusk_win.test.ts`（3 用例）：涡流黄昏阶段判定（无今日处决 → 邪恶胜；有处决 → 阻止）。
- `tests/wiki-scenarios/poppyganda_outsiders.test.ts` 告密者两 case 更新以适配新 API（minionSeatIds + absentRoles）。

### 三、统计
- Baseline：89 files / 772 cases
- 当前：**93 files / 793 cases**（+4 文件 / +21 用例 / +21 修改）
- 全部 100% 绿灯通过。
- `npm run build`：0 报错（上一轮已验证）。
- `npm run type`：10 个预先存在的错误（lunatic.test.ts、virgin.test.ts 历史遗留），本轮未引入新错误。

### 四、范围外（后续 PR）
- 军团 setup 完整反转（B12 完整实现）需要重写 `app/data.ts` 角色池结构 + `useSeatManager` 步骤。
- 7 角色小机制边界（savant UI / mutant 暴露检测 / cerenovus 疯狂处决 / farmer 6 项边界 / lunatic 首夜伪装 / marionette 邻座 / town crier 标记 / juggler/savant UI 模态）。
- 4 角色 6 段式 UI 模态（JugglerGuessModal / SavantInfoEditor / ApparentDemonRoleSelector / 畸形秀演员暴露按钮）。
- 赏金猎人和小精灵的 Wiki 副本补全（需网络抓取）。

## W8.26.4 — 《暗流涌动》（Trouble Brewing）8 大交互增强与官方规则深度落地（2026-08-26）

### 一、8 项核心交互与规则调整
1. **洗衣妇 / 图书管理员 / 调查员 / 厨师夜间自动推荐与说书人微调双模式**：
   - 默认根据场上状态自动生成合规完整信息；全屏夜间行动页（`NightActionPage.tsx`）内置折叠微调面板，支持说书人自由指定候选人、展示角色（包含酒鬼真实徽章）及厨师 `+/-` 邻座对数，并提供一键重置。
2. **占卜师“红罗刹”官方命名全面规范**：
   - 全系统彻底规范为“**红罗刹**”，状态药丸、日志与查验反馈卡统一标示「🎯 红罗刹」。
3. **贞洁者首次被提名永久消耗**：
   - 校准提名者真实身份（酒鬼为外来者不触发处决）；无论首位提名者是谁，被提名一次后贞洁者能力永久消耗。
4. **杀手射杀小恶魔联动红唇女郎即时继承**：
   - 射杀小恶魔时，若场上有合格红唇女郎（死前≥5人），即刻宣布原小恶魔死亡并完成恶魔继承，不提前误判游戏结束。
5. **镇长恶魔夜杀三选一弹刀选择器**：
   - 恶魔夜杀选中镇长时弹出交互卡：① 镇长死亡；② 弹刀给指定存活玩家（可在所有存活玩家中选择）；③ 弹刀给免疫目标（平安夜）。
6. **陌客白天快捷注册切换**：
   - 在白天控制台与右键菜单中增加「🎭 陌客注册切换」，支持随时在「😈 邪恶（爪牙/恶魔）」与「😇 善良（外来者）」之间实时切换生效。
7. **间谍魔典左侧视图对齐说书人视角**：
   - `SpyGrimoireModal.tsx` 左侧座位排版、阵营光晕与状态药丸（中毒、醉酒、守护、红罗刹、继任、提醒标记）与说书人圆桌完全对齐。
8. **小恶魔自杀传刀指定爪牙交互（不受人数限制）**：
   - 小恶魔夜杀自选时展开存活爪牙候选列表；**不受人数限制**（无论存活几人，只要有存活爪牙即可触发传刀）；若有存活红唇女郎，默认高亮推荐「🌟 推荐 (红唇女郎)」并排在首位，支持直接点击指定继承人。
9. **测试与构建验证**：
   - 全库 86 个测试套件 761 个用例 100% 绿灯；`npm run build` 0 报错通过。

---

## W8.26.3 — 《暗流涌动》（Trouble Brewing）全 22 角色官方百科规则深度校准与专项测试落地（2026-08-26）

### 一、《暗流涌动》全 22 角色官方规则校准
1. **红唇女郎 (Scarlet Woman) 恶魔继任阈值校准**：
   - 官方百科规则："如果在恶魔死前有 5 名或更多玩家存活（即死后剩余 ≥ 4 名幸存者，不含旅行者），红唇女郎立刻变成恶魔。"
   - 修复了 `scarlet_woman.ability.ts` 与 `app/gameLogic.ts` 中死后存活人数判定（恶魔死后存活 `≥ 4` 人即可触发继任），消除了 5 人局恶魔死后误判人数不足的边界缺陷；
   - 在小恶魔（Imp）自杀传刀中，若红唇女郎健康存活且死前 ≥ 5 人，自动优先继承为小恶魔。
2. **送葬者 (Undertaker) 查验死去的酒鬼**：
   - 官方百科规则："如果被处决的玩家是酒鬼，你将会看到真实角色【酒鬼】的角色标记，而不是他以为的镇民角色。"
   - 修正了 `undertaker.ability.ts` 在白天死者为酒鬼时返回伪装角色的问题，确保送葬者准确得知真实角色「酒鬼」。
3. **杀手 (Slayer) 射击恶魔联动红唇女郎**：
   - 官方百科规则：若杀手射杀小恶魔，且场上有合格的红唇女郎（死前 ≥ 5 人），红唇女郎立即继承小恶魔，游戏继续进行而不提前判定好人获胜；若无红唇女郎则好人立即获胜。
4. **镇长 (Mayor) 恶魔夜杀替死候选人放宽**：
   - 官方百科规则：镇长在夜晚被恶魔杀害时，可由场上除镇长外的**任意存活玩家**（包含外来者、爪牙甚至是恶魔自己）代为死亡；
   - 若说书人指定的替代目标受到僧侣保护或具有免死能力（如士兵），则触发免死导致当晚无人死亡（平安夜）。
5. **自动化测试与构建验证**：
   - 新增 `src/roles/__tests__/integration/trouble_brewing_official_almanac.test.ts`（4/4 绿灯）；
   - 全量回归测试：**86 个测试套件，760 个测试用例 100% 绿灯全过**；
   - 生产打包 `npm run build`：0 报错成功通过。

---

## W8.26.2 — 全局保密防窥遮罩（Global Privacy Shield）与夜间自动交接保护（2026-08-26）

### 一、全局保密遮罩与防窥机制实现
1. **全局保密遮罩组件 (`GlobalPrivacyShield.tsx`)**：
   - 采用全屏最高层级（`z-[99999]`）暗色磨砂玻璃背景，完全遮蔽底层控制台、圆桌座位、行动面板与所有玩家角色信息；
   - 提供清晰醒目的交接引导文案与「👁️ 解除遮罩 · 继续行动」大按钮，支持点击背景、按空格/ESC 快捷解除。
2. **夜间技能交接自动遮罩保护**：
   - 在 `NightActionPage` 的「信息页与反馈」环节，玩家/说书人查看完结果并点击「确认并继续」时，系统**自动激活全局防窥遮罩**；
   - 上一个玩家行动结束后屏幕即刻进入保密保护状态，确保设备交接或移动过程中不发生任何信息窥探泄露；
   - 由说书人或下一位行动玩家主动点击解除遮罩后，平滑展开下一顺位角色的夜间行动页。
3. **左上角「相克规则」右侧常驻「遮罩」开关按钮**：
   - 在左上角「相克规则」按钮右侧新增「遮罩」切换按钮；
   - 图标随状态动态变化（未遮罩显示 `👁️ 遮罩（关）`，遮罩中显示 `🙈 遮罩（开）`）；
   - 支持说书人在任意环节（准备、检定、夜晚、白天、黄昏）一键实时开启或解除保密遮罩。
4. **自动化测试与构建验证**：
   - 新增 `src/components/game/__tests__/GlobalPrivacyShield.test.ts`（4/4 绿灯）；
   - 全量 `npm test`：**85 个测试套件，756 个测试用例 100% 绿灯通过**；
   - 生产打包 `npm run build`：0 报错成功通过。

---

## W8.26.1 — 军团（Legion）官方 9 大核心规则与状态机深度重构（2026-08-26）

### 一、军团（Legion）规则全面实现
1. **胜负判定体系（豁免邪恶过半速胜）**：
   - 军团开局占全场多数（如 10 人局 7 军团 3 善良），`app/gameLogic.ts` 中针对军团在场情况严格豁免常规的「存活邪恶 ≥ 存活善良」速胜判定。
   - **好人胜利**：所有军团均死亡时（`totalEffectiveDemons === 0`），善良阵营获胜。
   - **邪恶胜利**：存活善良玩家 ≤ 1 人（或存活总人数 ≤ 2 人且有军团存活），或者所有善良玩家均死亡。
2. **投票与处决判定（全邪恶投票判 0 票）**：
   - 在 `src/components/modals/VoteInputModal.tsx` 与 `src/hooks/useExecutionHandlers.ts` 中实现：当场上有军团时，若某项提名的投票者全部为邪恶阵营（无善良玩家举手），表决结果强制记为 **0 票**，处决宣告无效，并在 UI 与对局日志中高亮预警。
   - 若有至少 1 名善良玩家参与投票，则全额正常计票并结算处决。
3. **双重注册（恶魔 + 爪牙）**：
   - 在 `src/utils/gameRules.ts` 与 `app/gameLogic.ts` 中完善 `isPlayerDemon`、`isPlayerMinion`、`isPlayerEvil` 以及 `getRegistration`，使军团同时作为恶魔与爪牙注册（调查员/送葬者/筑梦师等技能可正确按规则识别）。
4. **夜间行动与技能管线**：
   - 完善 `src/roles/new_engine/legion.ability.ts`，支持说书人每晚主导夜杀目标选择，并联动士兵免疫、僧侣保护、水手免死与市长弹刀等防御机制。
5. **控制台 UI 提示**：
   - 在 `src/components/game/console/GameConsole.tsx` 中增加军团专属全局规则卡片与夜间指引。
6. **自动化测试**：
   - 新建 `src/roles/__tests__/integration/legion_rules.test.ts`，10/10 专项用例全绿覆盖官方 9 大规则；
   - 更新 `tests/wiki-scenarios/poppyganda_demons.test.ts` 中的官方范例；
   - 全量 `npm test` 84 个测试套件 749 个用例 100% 绿灯通过；
   - `npm run build` 0 报错成功通过。

---

## W8.25.1 — 会话进度快照（2026-08-25）

> 本节为会话中断时的进度记录，供后续工作回顾与继续上手。

### 一、已完成并提交的工作（按提交顺序）

| 提交 | 内容 |
|------|------|
| `eb6e3f4` | 右键菜单「身份设定」按钮仅在酒鬼/提线木偶的 setup/check 阶段显示 |
| `c5115cd` | 罂粟花开镇民范例补全：赏金猎人 3 例 + 厨师陌客边界 1 例 + 农夫连锁/间谍 2 例（50/50 绿） |
| `77c28fe` | 罂粟花开 24 角色 UI 交互测试补全（24/24 绿，13 个缺失角色全部补齐） |
| `99a40df` | 移除结果弹窗 `.endsWith("_info")` 门槛，所有有 `displayInfo` 的角色都弹结果窗 |
| `b062bb2` | 新建 `NightActionPage` 全屏夜间行动页组件并接入 `GameStageWithModals` |
| `f7e3c61` | 结果内联展示进 NightActionPage（INFO_RESULT 不再单独弹窗） |
| `d38cb1f` | `IdentityShowcaseModal` 疯子分支：展示 `apparentDemonRole` 而非真实身份 |
| `7f73fff` | `useSeatManager.changeRole` 分配疯子时自动随机指派 `apparentDemonRole` |
| `c88b7af` | 停止页面加载时自动恢复对局；改为剧本选择页显示「继续上局/忽略」提示卡 |

### 二、本地未提交的构建修复（⚠️ 需提交）

- `app/page.tsx`：补 `useState` 与 `clearCurrentSnapshot` 的 import（此前构建报错）
- `src/components/game/NightActionPage.tsx`：补 `useState` import

### 三、验证状态

- vitest 全量：83 个测试文件全绿（含罂粟花开 82 范例 + 24 UI 交互）
- `npm run build`：Compiled successfully（修复 import 后）
- Playwright：桌面端 9/9 视觉断言通过（此前轮次）
- 服务器：http://localhost:3000 已启动（生产模式，任务 s9hlqp4j）

### 四、待用户验证的事项

1. **疯子身份卡**：分配疯子 → 右键身份告知 → 应显示伪装恶魔身份（如「小恶魔 · 恶魔·邪恶阵营」）而非「疯子」。注意：**必须重新分配角色**才会生成 `apparentDemonRole`（分配时机写入）。
2. **刷新恢复行为**：刷新页面应停在剧本选择页；有未完成对局时出现「继续上局/忽略」提示卡。
3. **全屏夜间行动页**：首夜每个角色唤醒时出现全屏遮罩页（角色卡+目标选择+确认按钮），结果内联展示；顶部导航栏保持可点。

### 五、已知遗留问题（下一步工作）

1. **军团 (Legion) 仍是占位实现**：官方 9 条规则中，恶魔/爪牙互认、仅邪恶投票零票、仅剩 1 善良判负、伪装可选等核心规则均未实现。探索报告已产出（见会话记录），修改点集中在：
   - `src/utils/dynamicQueueGenerator.ts`（minion_info/demon_info 分支支持军团）
   - `src/hooks/useExecutionHandlers.ts`（submitVotes 军团零票）
   - `app/gameLogic.ts`（checkGameEnd 军团专属胜负）
   - `VoteInputModal.tsx`（UI 警示与实际计票联动）
2. **lunatic.test.ts 存量类型错误**：6 处 `Property does not exist on type 'never'`（干净 main 上即存在，非本次引入，未修）。
3. **NightActionPage 与双主题样式适配**：未做 theme-classic/theme-modern 皮肤适配。
4. **NightActionPage 未端到端实测**：代码已提交但真实游戏流程中未人工验证完整链路。
5. **其他 7 个剧本角色 UI 交互测试**：仅罂粟花开完成双测试覆盖。
6. **移动端 E2E 功能测试失败**：PortraitLock 拦截点击，干净 main 上复现确认属存量环境问题。

### 六、关键文件索引

| 文件 | 作用 |
|------|------|
| `src/components/modals/IdentityShowcaseModal.tsx` | 身份告知卡片（疯子/酒鬼/木偶伪装展示） |
| `src/hooks/useSeatManager.ts` | 座位角色分配（疯子 apparentDemonRole 写入点） |
| `src/components/game/NightActionPage.tsx` | 全屏夜间行动页（新组件） |
| `src/components/game/GameStage.tsx` | `GameStageWithModals` 集成 NightActionPage |
| `src/hooks/useNightActionHandler.ts` | 夜间能力执行桥接 + 结果弹窗触发 |
| `app/page.tsx` | 页面根组件（pendingResume 恢复提示） |
| `src/components/game/setup/ScriptSelection.tsx` | 剧本选择页（继续上局卡片） |
| `src/utils/dynamicQueueGenerator.ts` | 夜间队列生成（军团改造目标） |

---

## W8.24.2 — 全剧本官方百科范例严密对齐 + 罂粟花开与内置全剧本深度集成测试 (2026-08-24)

### 核心功能与修复
1. **《罂粟花开》(Poppyganda) 剧本与机制完善**：
   - 罂粟种植者健康存活时首夜彻底阻断爪牙互认（`minion_info` 绝不入队），恶魔仅知 3 个不在场伪装而不获知爪牙和提线木偶。
   - 爪牙（镜像双子、洗脑师等）首夜按自身独立技能唤醒；告密者单独唤醒下发伪装。
   - 罂粟种植者死亡当晚自动生成邪恶互认夜序，唤醒爪牙与恶魔互认。
2. **全剧本官方百科真实范例与 UI 同步测试**：
   - 《暗流涌动》(22 角色)、《黯月初升》(25 角色)、《梦殒春宵》(25 角色) 及 5 个内置剧本（《窃窃私语》、《无名之墓》、《无上愉悦》、《凶宅魅影》、《游园惊梦》）全角色百科范例测试 100% 通过。
   - 补全 `abilityRegistry.ts` 中全部角色能力别名与类型定义，全库 76 个测试套件 626 项测试全部通过。

---

## W8.23.2 — 规则严谨性重构 + 弹窗体系标准化 + 自建剧本全流程打通 (2026-08-23)

> 详细工程复盘与根因分析请见文档：[POSTMORTEM_AND_ENGINEERING_GUIDELINES.md](./POSTMORTEM_AND_ENGINEERING_GUIDELINES.md)

### 修复与优化

1. **幽灵票资产全局唯一性**：修复死者幽灵票跨天被异常重置恢复的问题，严格锁定每局游戏只能使用一次。
2. **处决计票门槛公式纠正**：修正 14 人等特定存活人数下门槛计算与比较条件，确保达到 $\lceil N/2 \rceil$ 票数玩家正确进入处决席。
3. **处决不可跳过流转拦截**：处决未结算前禁止直接入夜，弹窗操作收敛为「返回」与「执行处决」。
4. **管家主人自选三层拦截**：首夜与非首夜全面禁止管家选择自己作为主人，交互层、夜间信息层与能力中间件层三重阻断。
5. **提名取消原子回滚**：实现 `cancelNomination`，取消提名时自动解除当个黄昏的发起人和被提名人限制并清除标记。
6. **游戏结束结算弹窗受控展示**：修复 `GameOverOverlay` 上下文读取，大标题展示阵营胜利与详细依据，支持本局复盘、长图导出与随时重唤。
7. **自建剧本全流程标准化**：`CustomScriptBuilderModal` 接入 `ModalWrapper`，支持官方模板快捷载入、角色实时搜索及「🚀 保存并立即开局」。
8. **座位状态标签布局体系重构**：“已提”与“被提”严格定位在序号右侧等高展示，状态标签沿圆环切线左对齐纵向并列。

---

## W8.8.2 — 暗流涌动 4 轮补测 + 信息一致性 + 死亡报告/恶魔队列修复 (2026-08-09)

> 针对「暗流涌动」剧本补测 4 轮完整对局（15/14/10/9 人随机标准配比，全部 FINISHED），
> 全程真实 UI 点击（Playwright + Chromium），重点核对技能结算与各处信息一致性。

### 修复

#### 🔴 P0: 死亡报告跨夜累积（deadThisNight 未重置）

**症状**：夜晚报告"昨晚15号、8号、5号玩家死亡"连续多夜重复出现旧死者名单，
第 1 局第 3 夜起每夜报告都包含此前所有死者。

**根本原因**：`deadThisNight` 只在游戏重置时清空，`enterNightPhase`（useGameFlow.ts）
与处决后自动入夜 `startSubsequentNight`（useExecutionHandlers.ts）都未清空，
导致死亡名单跨夜累积，送葬者等依赖 deadThisNight 的功能读取到历史数据。

**修复**：
- `useGameFlow.ts` `enterNightPhase`：进入夜晚时 `deadThisNight: []`
- `useExecutionHandlers.ts` `startSubsequentNight`（含队列为空兜底分支）：同样清空

**验证**：15 人局死亡报告"昨晚2号玩家死亡"单夜独立、无累积 ✅

#### 🔴 P0: 红唇女郎继承后新恶魔不在夜间队列

**症状**：第 1 天处决小恶魔 → 红唇女郎继承（魔典显示"5号 小恶魔"）→ 但第 2 夜
队列 [占卜师, 送葬者, 间谍] 完全没有新恶魔的杀人步骤，游戏拖长无法结束。

**根本原因**：`startSubsequentNight` 调用 `nightLogic.startNight(false)` 时，
`useNightEngine` 的 `startNight` 闭包捕获的是**旧 gameState**（处决/继承状态变更后
React 尚未重渲染），引擎快照未同步红唇继承 → `generateDynamicNightQueue` 找不到
存活恶魔 → 恶魔步骤缺失。

**修复**：`useNightEngine.ts` 新增 `gameStateRef` 持有最新 gameState；
`startNight`/`finalizeNightStart` 在启动前先用 ref 中的最新状态重建引擎快照，
确保红唇继承/处决死亡等最新状态进入引擎队列。

**验证**：固定阵容（红唇女郎+小恶魔）处决小恶魔后，第 2 夜队列
`[imp(5), fortune_teller(9), spy(4)]` 新恶魔 5 号正常在队列 ✅

#### 🟡 红唇女郎被动能力被错误排入夜间队列

**症状**：红唇女郎（纯被动触发）出现在夜间队列第一位（`scarlet_woman(5)`），
占用夜间步骤。

**根本原因**：`scarlet_woman.ability.ts` `otherNightPriority: 37` 误设数值，
而能力是 `triggerTiming: [PASSIVE]`（被动，无需唤醒），队列生成器按
`on > 0` 判定将其入队。

**修复**：`otherNightPriority: null`（与 firstNightPriority 一致，被动能力不入队）。

### 测试

- 4 轮完整对局（15/14/10/9 人）全部 FINISHED，0 console error / 0 pageerror
- 信息一致性核对：第 3 局投毒者毒调查员——控制台 guide"行动（受干扰）"与
  结算弹窗"【受干扰】"完全一致（受干扰标记 2+2 次同步）
- 幽灵票每日恢复、管家规则、间谍魔典、圣徒处决、酒鬼伪装全部正常
- 11 条记录均为预期行为（管家 alert + 酒鬼 warning）

---

## W8.8.1 — 真实UI随机对局测试修复 + 管家/投票/持久化/新角色 (2026-08-08)

> 本轮通过真实浏览器（Puppeteer + Edge）对「暗流涌动」剧本执行随机对局测试（随机落座、随机技能、随机提名/投票/处决），发现并修复以下问题。

### 修复

#### 🔴 P0: 管家（Butler）选主人后 masterId 从未同步到座位

**症状**：管家夜晚选择主人后，白天投票时弹窗报错「管家(1号)的票不计入：主人(1号)未投票」——主人显示为管家自己；且「移除管家投票后无有效投票者，本次投票作废」拦截 0 票结果。

**根本原因**：
1. 管家选主人后 `masterId` 只存在于引擎执行上下文，从未写回 `seat`，座位上的 `masterId` 一直为初始值 `null`；
2. `null !== undefined` 为 `true`，导致投票校验误判「主人未投票」；
3. 弹窗文案 `主人(${masterId + 1}号)` 中 `null + 1 === 1`，所以显示成管家自己（1号）。

**修复**：
- `useNightActionHandler.ts`：管家（及 Q宝）执行后，将 `masterId` 同步写回对应 `seat`
- `useExecutionHandlers.ts`：管家投票校验增加防御——`masterId` 为 `null/undefined/等于自己` 时不触发拦截
- `useExecutionHandlers.ts`：移除管家票后若剩余投票者为 0，不再弹「投票作废」，允许 0 票结果（无人举手 → 不处决，符合规则）

#### 🔴 P0: 0 票被拦截（不符合规则）

**症状**：提名后计票为 0 票时，系统弹窗「票数必须是自然数大于等于1的整数」，拒绝提交。

**根本原因**：`useExecutionHandlers.ts` 中校验 `v < 1` 拦截了 0 票；但规则上提名后 0 票合法（无人举手则无人上台、无人被处决）。

**修复**：`useExecutionHandlers.ts` 校验改为 `v < 0`，允许 0 票提交；下游 `isCandidate: v >= threshold` 逻辑本就能正确处理 0 票（不产生候选人）。

#### 🟡 localStorage 配额溢出（QuotaExceededError）

**症状**：长时间对局（数百步）后页面报 `QuotaExceededError`，快照保存失败，测试脚本 500 步后崩溃。

**根本原因**：每步操作都向 localStorage 写入完整快照（含完整 `history`），数据无限膨胀超出 5MB 配额。

**修复**：
- `useHistoryController.ts`：`history` 限长 200 条（`slice(-200)`），并防御 `JSON.parse(undefined)` 崩溃
- `persistence.ts`：游戏记录限长 30 条；`createSnapshotFromState` 增加 `safeJsonClone` 安全深拷贝（undefined/null 原样返回）

#### 🟡 能力管道 `meta.stateUpdates` 从未被消费

**症状**：赌徒/水手/吟游诗人/吟游歌手/造谣者/月之子等能力「计算了但不生效」（标记死亡、醉酒等不落地）。

**根本原因**：部分能力通过 `meta.stateUpdates` 下发结构化变更指令，但全项目无消费点。

**修复**：`useNightActionHandler.ts` 新增 `applyStateUpdates()`，在 `executeViaNewEngine` 执行完整管道后应用指令：
- `MARK_FOR_DEATH` → 标记目标死亡（赌徒猜错/造谣者声明正确/月之子诅咒）
- `CANCEL_DEATH` → 取消死亡（和平主义者处决不死亡）
- `ADD_DRUNK` / `MARK_ALL_FOR_DRUNK` → 使目标醉酒（水手/吟游诗人·吟游歌手）

#### 🟡 吟游诗人（Bard）被动未触发

**修复**：`useExecutionHandlers.ts` 处决处理中新增——爪牙死于处决时，除吟游诗人/爪牙/旅行者外的存活玩家醉酒直到明天黄昏。

#### 🟡 吟游歌手（Minstrel）被动未触发

**修复**：`useGameController.ts` 夜晚死亡结算中新增——夜晚有镇民死亡时，爪牙醉酒直到明天黄昏。

#### 🟡 造谣者（Gossip）白天声明缺失

**修复**：
- `GameStage.tsx`：白天新增「🗣 造谣声明」按钮（每天一次，说书人裁定真假，为真当晚额外死亡一人）
- `useGameFlow.ts`：每天重置造谣者声明状态（`gossipStatementToday/gossipTrueTonight/gossipSourceSeatId`）
- `useDayActions.ts`：`gossip` 加入白天技能列表
- `useGameController.ts`：新增 `setGossipTrueTonight/setGossipSourceSeatId/setGossipStatementToday` 状态

#### 🟡 其他

- `useGameState.ts`：`setDayAbilityForm` 支持函数式更新（`(f) => ({...f, info1})` 形式），修复白天技能弹窗状态覆盖
- `useGameFlow.ts`：新增过期引擎状态效果清理（`expiresAtNight/expiresAtDusk` 及数字 duration 的效果）

### 新增功能

- **新角色 Q宝（Qutler）**：管家（Butler）变体，能力与管家完全相同（每晚选主人，主人投票时 Q宝才能投票），复用管家能力管道：
  - `src/roles/new_engine/qutler.ability.ts`（新增）
  - `abilityRegistry.ts`：注册 `qutlerAbility`
  - `useExecutionHandlers.ts` / `useNightActionHandler.ts`：投票校验与主人同步兼容 `qutler`

### 数据完善

- `app/data.ts` + `json/full/*.json`：角色数据完善（所属剧本、能力类型等字段补全）

### 测试

- `src/roles/__tests__/librarian.test.ts`、`washerwoman.test.ts`：适配修正
- 全量单元测试 163 个通过 ✅
- 真实浏览器随机对局测试：流程 night → day → dusk → night 循环全部打通（提名 → 举手投票 → 计票 → 处决 → 入夜）

---

## W7.3.1 — 投毒者中毒标记修复 + 占卜师干扰项修复 (2025-07-02)

### 修复

#### 🔴 P0: 投毒者中毒标记不显示

**症状**：投毒者选择目标并确认后，目标座位不显示"中毒"标记，技能/信息未受干扰。

**根本原因**：`useGameState` 的 `setSeats` 在调用 `dispatch` 时使用闭包中捕获的旧 `state.seats`。当 `executeViaNewEngine` 设置中毒后 `markAbilityUsed` 又调用 `setSeats` 时，后者基于旧状态映射，覆盖了中毒状态。

**修复**：
- `GameContext.tsx`：新增 `UPDATE_SEATS` action 类型 + reducer handler，dispatch 时直接执行 `updater(state.seats)`
- `useGameState.ts`：`setSeats` 对 functional updater 改用 `UPDATE_SEATS` dispatch
- `useNightActionHandler.ts`：导出核心函数供测试

**测试**：4 个新增单元测试全部通过 ✅

#### 🟡 占卜师干扰项修复

**症状**：占卜师选择"红罗刹"（干扰项）时，结果应显示"有"但未体现。

**修复**：`GameStage.tsx` 引入 `FortuneTellerBoonManager`，同时检查恶魔 + 干扰项 + 陌客三重判定。

---

## W6.22.4+ — 全角色覆盖 + 游戏记录修复 (2026-06-22)

### 新增功能

#### Layer 4 仿真对局引擎
- **`tests/headlessGameEngine.ts`** — 无头游戏引擎
  - 不依赖浏览器，直接通过新引擎能力注册表执行游戏
  - 支持多剧本、随机AI决策、能力触发追踪、错误检测
  - 支持 `__all__` 混池模式（从全部角色中随机分配）
- **`tests/layer4_simulation.test.ts`** — 仿真对局测试（5 剧本 × 20 局 = 100 场）
  - 自动生成覆盖度报告：触发角色数、错误列表、可靠率统计
- **`tests/role_coverage.test.ts`** — 全角色能力覆盖验证
  - 177 个核心角色（排除传奇角色/旅行者）逐个验证
  - 验证能力已注册 + 能力管道可执行不崩溃
  - 覆盖率：**100%**
- **`tests/passive_day_roles.test.ts`** — 8个被动/日间角色场景测试

#### 补全能力文件
| 文件 | 角色 | 说明 |
|:----|:-----|:-----|
| `src/roles/new_engine/missionary.ability.ts` | 传教士(Missionary) | 每晚选爪牙，封禁其能力 |
| `src/roles/new_engine/leech.ability.ts` | 痢蛭(Lleech) | 每晚选宿主，寄生机制 |
| `src/roles/new_engine/shaman.ability.ts` | 灵言师(Shaman) | 首夜给关键词，转化触发 |
