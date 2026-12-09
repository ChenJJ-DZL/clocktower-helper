/**
 * 复盘长图导出工具
 *
 * 使用 html2canvas 将对局复盘内容捕获为 PNG 图片并下载。
 * 处理 Retina 高分屏清晰度（scale: 2）和跨域图片容错。
 */
import type { WinResult } from "../../app/data";

export interface ExportReviewOptions {
  /** 要捕获的 DOM 元素 */
  targetElement: HTMLElement;
  /** 剧本名称 */
  scriptName?: string;
  /** 胜利结果 */
  winResult?: WinResult;
  /** 缩放比例（Retina 用 2） */
  scale?: number;
}

/**
 * 导出复盘长图为 PNG
 */
export async function exportReviewAsImage(
  options: ExportReviewOptions
): Promise<void> {
  const { targetElement, scriptName, winResult, scale = 2 } = options;

  // 动态导入 html2canvas（避免 SSR 问题）
  const html2canvas = (await import("html2canvas")).default;

  const isModernTheme =
    typeof document !== "undefined" &&
    (document.documentElement.classList.contains("theme-modern") ||
      Boolean(targetElement.closest(".theme-modern")));
  const resolvedBackground = isModernTheme ? "#f7f0df" : "#0f172a";

  // 把 Tailwind v4 产出的 oklch(...) 颜色转为 html2canvas 可解析的 sRGB rgb(...)
  const oklchToRgba = (raw: string): string =>
    raw.replace(
      /oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+(?:deg|rad|turn|grad)?)(?:\s*\/\s*([0-9.]+%?))?\s*\)/gi,
      (_match, lStr, cStr, hStr, aStr) => {
        const L = lStr.endsWith("%") ? parseFloat(lStr) / 100 : parseFloat(lStr);
        const C = parseFloat(cStr);
        let hDeg = parseFloat(hStr);
        if (hStr.endsWith("rad")) hDeg = (hDeg * 180) / Math.PI;
        else if (hStr.endsWith("turn")) hDeg *= 360;
        else if (hStr.endsWith("grad")) hDeg *= 0.9;
        const hRad = (hDeg * Math.PI) / 180;
        const a = C * Math.cos(hRad);
        const b = C * Math.sin(hRad);
        const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
        const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
        const s_ = L - 0.0894841775 * a - 1.291485548 * b;
        const l = l_ * l_ * l_;
        const m = m_ * m_ * m_;
        const s = s_ * s_ * s_;
        const to255 = (lin: number) => {
          const clamped = Math.max(0, Math.min(1, lin));
          const enc =
            clamped <= 0.0031308
              ? 12.92 * clamped
              : 1.055 * clamped ** (1 / 2.4) - 0.055;
          return Math.round(enc * 255);
        };
        const r = to255(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
        const g = to255(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
        const bl = to255(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
        if (!aStr) return `rgb(${r}, ${g}, ${bl})`;
        const alpha = aStr.endsWith("%") ? parseFloat(aStr) / 100 : parseFloat(aStr);
        return `rgba(${r}, ${g}, ${bl}, ${Math.max(0, Math.min(1, alpha))})`;
      }
    );

  try {
    const canvas = await html2canvas(targetElement, {
      scale,
      backgroundColor: resolvedBackground,
      useCORS: true,
      allowTaint: false,
      logging: false,
      windowWidth: targetElement.scrollWidth,
      windowHeight: targetElement.scrollHeight,
      onclone: (clonedDoc, clonedEl) => {
        // 展开克隆树中所有滚动裁剪区域并清除 ScaleLayout 缩放 transform
        let p: HTMLElement | null = clonedEl;
        while (p && p.style) {
          if (p.style.transform) p.style.transform = "none";
          p.style.overflow = "visible";
          p.style.maxHeight = "none";
          p = p.parentElement;
        }
        clonedEl.querySelectorAll<HTMLElement>("*").forEach((node) => {
          const st = node.style;
          if (st.overflowY === "auto" || st.overflowY === "scroll" || st.maxHeight) {
            st.overflow = "visible";
            st.overflowY = "visible";
            st.maxHeight = "none";
            st.height = "auto";
          }
        });
        clonedDoc.querySelectorAll("style").forEach((styleEl) => {
          if (styleEl.textContent?.includes("oklch(")) {
            styleEl.textContent = oklchToRgba(styleEl.textContent);
          }
        });
        clonedDoc.querySelectorAll<HTMLElement>("*").forEach((node) => {
          const inlineCss = node.getAttribute("style");
          if (inlineCss?.includes("oklch(")) {
            node.setAttribute("style", oklchToRgba(inlineCss));
          }
        });
      },
    });

    // 添加水印和时间戳
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const timestamp = new Date().toLocaleString("zh-CN");
      const watermark = `血染钟楼说书人 · ${timestamp}`;
      ctx.save();
      ctx.font = `${14 * scale}px sans-serif`;
      ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
      ctx.textAlign = "right";
      ctx.fillText(
        watermark,
        canvas.width - 20 * scale,
        canvas.height - 15 * scale
      );
      ctx.restore();
    }

    // 下载
    const link = document.createElement("a");
    const resultTag =
      winResult === "good" ? "善良胜" : winResult === "evil" ? "邪恶胜" : "";
    const filename = `复盘_${scriptName || "对局"}_${resultTag}_${new Date().toISOString().slice(0, 10)}.png`;
    link.download = filename;
    link.href = canvas.toDataURL("image/png");
    link.click();
  } catch (error) {
    console.error("[ExportReview] 导出失败:", error);
    throw error;
  }
}
