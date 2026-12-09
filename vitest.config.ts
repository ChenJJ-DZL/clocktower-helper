import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * `@` 别名必须与 tsconfig.json 的 paths（`"@/*": ["./*"]`）一致 —— 指向**仓库根**。
 * ⚠️ 旧值 `"@": "/src"` 与 tsconfig 不一致：它把 `@/app/data` 解析成
 *    `<root>/src/app/data`（不存在），把 `@/src/types/game` 解析成
 *    `<root>/src/src/types/game`（也不存在）⇒ 任何**值导入**（非 type-only）
 *    的 `@/...` 模块都会在 vite import-analysis 阶段直接解析失败。
 */
const repoRoot = fileURLToPath(new URL(".", import.meta.url)).replace(
  /[\\/]$/,
  ""
);

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    env: { NODE_ENV: "test" },
    /**
     * 🔴 2026-11-01：限制并发 worker 数。
     *
     * 本机 14 核，默认会开出接近核数的 forks；全量 6000+ 用例跑起来时，
     * 偶发出现 `Failed to start forks worker … Timeout waiting for worker to respond`
     * —— **文件本身没跑，测试结果却是全 passed**，只有进程退出码 1。
     * 症状极具误导性：看起来像"某用例红了"，实际是用例根本没执行。
     * （连续三次分别命中 bmr_townsfolk / executioner / investigator 三个不同文件 ⇒ 与代码无关。）
     *
     * 6 个 worker 足够跑满 CPU，又留出启动余量；代价是全量时间略增。
     * 宁可慢 30%，也不要一个会说谎的基线。
     */
    maxWorkers: 6,
    // 旧测试已全部清除（过期），保留框架以备后续新建测试
    passWithNoTests: false,
    include: ["**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/cypress/**",
      "**/.{idea,git,cache,output,temp}/**",
      "**/temp/**",
      "**/outputs/**",
      "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build}.config.*",
      // 排除Playwright E2E测试文件
      "**/*.e2e.spec.ts",
      "**/e2e_*.spec.ts",
      "**/*_e2e.spec.ts",
      "**/tests/*.spec.ts", // 排除Playwright spec文件
      "**/e2e/**", // 排除 Playwright E2E 目录（否则 vitest 会误扫）
      "**/*.e2e.ts",
      "**/e2e/**/*.spec.js", // 排除Playwright E2E JS spec文件
      "**/e2e/**/*.spec.ts", // 排除Playwright E2E TS spec文件
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules/",
        "dist/",
        "**/*.d.ts",
        "**/*.config.*",
        "**/test-helpers/**",
      ],
    },
  },
  // 仓库 tsconfig 使用 jsx: "preserve"（Next.js 需要），
  // 而 vitest 走 esbuild，遇到 .tsx 会原样保留 JSX → 解析失败。
  // 这里显式让 esbuild 走 React 17+ 的 automatic runtime，
  // 使 Node 环境下的组件渲染测试（react-dom/server 静态 HTML 断言）可用。
  oxc: {
    jsx: {
      runtime: "automatic",
      importSource: "react",
    },
  },
  resolve: {
    alias: {
      "@": repoRoot,
    },
  },
});
