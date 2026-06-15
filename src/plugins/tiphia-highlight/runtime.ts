import { defaultHighlightConfig, type HighlightConfig, type HighlightStyle } from "./config";
import { enhanceBlock } from "./runtime/block";
import { getHighlightConfig } from "./runtime/configLoader";
import { loadPrism } from "./runtime/prismLoader";

export type { HighlightConfig, HighlightStyle } from "./config";

const HIGHLIGHT_SELECTOR = ".content pre, .article pre, [data-highlight-root] pre";

export function enhanceCodeBlocks() {
  let cancelled = false;
  let configured = false;
  const run = () => {
    if (cancelled) return;
    if (!configured) void applyHighlight(defaultHighlightConfig, false);
    getHighlightConfig()
      .then(async (config) => {
        configured = true;
        await loadPrism(config);
        if (!cancelled) void applyHighlight(config);
      })
      .catch(() => {
        configured = true;
        if (!cancelled) void applyHighlight(defaultHighlightConfig);
      });
  };

  run();
  const observer = new MutationObserver(run);
  observer.observe(document.body, { childList: true, subtree: true });

  return () => {
    cancelled = true;
    observer.disconnect();
  };
}

export async function enhancePreviewCodeBlock(pre: HTMLElement, config: HighlightConfig) {
  await loadPrism(config);
  await enhanceBlock(pre, config, true);
}

async function applyHighlight(config: HighlightConfig, highlight = true) {
  await Promise.all(Array.from(document.querySelectorAll<HTMLElement>(HIGHLIGHT_SELECTOR))
    .filter((pre) => !pre.closest(".tiphia-code-block") || pre.classList.contains("tiphia-code-pre"))
    .map((pre) => enhanceBlock(pre, config, false, highlight)));
}


