import { useEffect, useMemo, useState } from "react";
import { normalizedAssetUrl, normalizedHttpUrl } from "../../blog/lib/url";
import type { FriendLink } from "./types";

/** =========================
 *  1. 统一状态模型
 * ========================= */

type CheckState = "checking" | "ok" | "warn" | "bad" | "unknown";

type DiagnosticCode =
  | "CHECKING"
  | "URL_INVALID"
  | "URL_OK"
  | "URL_BAD"
  | "HTTPS"
  | "HTTP"
  | "SSL_UNKNOWN"
  | "BACKLINK_OK"
  | "BACKLINK_MISSING"
  | "BACKLINK_UNKNOWN"
  | "BACKLINK_UNCONFIGURED";

/** =========================
 *  2. 单一真相映射表
 * ========================= */

const DIAGNOSTICS: Record<
  DiagnosticCode,
  { state: CheckState; label: string }
> = {
  CHECKING: { state: "checking", label: "检测中" },

  URL_INVALID: { state: "bad", label: "无效URL" },
  URL_OK: { state: "ok", label: "OK" },
  URL_BAD: { state: "bad", label: "友链不可达" },

  HTTPS: { state: "ok", label: "HTTPS" },
  HTTP: { state: "warn", label: "HTTP" },
  SSL_UNKNOWN: { state: "unknown", label: "Unknown" },

  BACKLINK_OK: { state: "ok", label: "已互链" },
  BACKLINK_MISSING: { state: "warn", label: "未互链" },
  BACKLINK_UNKNOWN: { state: "unknown", label: "需服务端检测" },
  BACKLINK_UNCONFIGURED: { state: "unknown", label: "未配置" },
};

/** =========================
 *  3. 组件
 * ========================= */

interface FriendLinkDiagnostics {
  reachability: DiagnosticCode;
  ssl: DiagnosticCode;
  backlink: DiagnosticCode;
}

export function FriendLinkCard({ link }: { link: FriendLink }) {
  const avatarUrl = normalizedAssetUrl(link.avatar_url);
  const url = normalizedHttpUrl(link.url);
  const sourceUrl = normalizedHttpUrl(link.source || undefined);

  const diagnostics = useFriendLinkDiagnostics(url, sourceUrl);

  const overallState = useMemo(
    () => overallDiagnosticsState(diagnostics),
    [diagnostics]
  );

  const reach = DIAGNOSTICS[diagnostics.reachability];
  const ssl = DIAGNOSTICS[diagnostics.ssl];
  const backlink = DIAGNOSTICS[diagnostics.backlink];

  return (
    <a
      className="friend-link"
      href={url || "#"}
      target="_blank"
      rel="noreferrer noopener"
      data-link-health={overallState}
    >
      <span
        className={`friend-link-health-dot is-${overallState}`}
        aria-label={reach.label}
        title={reach.label}
      />

      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : null}

      <span className="friend-link-body">
        <strong>{link.name}</strong>
        {link.description ? <small>{link.description}</small> : null}

        <span className="friend-link-checks" aria-label="友情链接检测状态">
          {diagnostics.reachability === "URL_BAD" ? (
            <StatusPill code={diagnostics.reachability} />
          ) : (
            <>
              <StatusPill code={diagnostics.reachability} />
              <StatusPill code={diagnostics.ssl} />

              {/* backlink 过滤掉两个状态 */}
              {diagnostics.backlink !== "BACKLINK_UNKNOWN" &&
                diagnostics.backlink !== "BACKLINK_UNCONFIGURED" && (
                  <StatusPill code={diagnostics.backlink} />
                )}
            </>
          )}
        </span>
      </span>
    </a>
  );
}

/** =========================
 *  4. Status Pill（彻底简化）
 * ========================= */

function StatusPill({ code }: { code: DiagnosticCode }) {
  const meta = DIAGNOSTICS[code];

  return (
    <span className={`friend-link-check is-${meta.state}`} title={meta.label}>
      {meta.label}
    </span>
  );
}

/** =========================
 *  5. Hook
 * ========================= */

function useFriendLinkDiagnostics(
  url?: string | null,
  sourceUrl?: string | null
) {
  const [diagnostics, setDiagnostics] = useState<FriendLinkDiagnostics>({
    reachability: "CHECKING",
    ssl: "CHECKING",
    backlink: "CHECKING",
  });

  const ownCandidates = useMemo(() => currentSiteCandidates(), []);

  useEffect(() => {
    let cancelled = false;

    setDiagnostics({
      reachability: "CHECKING",
      ssl: "CHECKING",
      backlink: "CHECKING",
    });

    async function run() {
      const reachability = await checkReachability(url);
      const ssl = checkSsl(url, reachability);
      const backlink = await checkBacklink(sourceUrl, ownCandidates);

      if (!cancelled) {
        setDiagnostics({ reachability, ssl, backlink });
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [url, sourceUrl, ownCandidates]);

  return diagnostics;
}

/** =========================
 *  6. 检测逻辑（纯返回 code）
 * ========================= */

async function checkReachability(
  url?: string | null
): Promise<DiagnosticCode> {
  if (!url) return "URL_INVALID";

  try {
    await fetchWithTimeout(url, {
      method: "GET",
      mode: "no-cors",
      cache: "no-store",
      credentials: "omit",
    });

    return "URL_OK";
  } catch {
    return "URL_BAD";
  }
}

function checkSsl(
  url?: string | null,
  reachability?: DiagnosticCode
): DiagnosticCode {
  if (!url) return "SSL_UNKNOWN";

  try {
    const parsed = new URL(url);

    if (parsed.protocol !== "https:") return "HTTP";
    if (reachability === "URL_BAD") return "SSL_UNKNOWN";

    return "HTTPS";
  } catch {
    return "SSL_UNKNOWN";
  }
}

async function checkBacklink(
  sourceUrl: string | null | undefined,
  ownCandidates: string[]
): Promise<DiagnosticCode> {
  if (!sourceUrl) return "BACKLINK_UNCONFIGURED";

  try {
    const response = await fetchWithTimeout(sourceUrl, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
    });

    const html = (await response.text()).toLowerCase();

    const matched = ownCandidates.some((c) =>
      html.includes(c.toLowerCase())
    );

    return matched ? "BACKLINK_OK" : "BACKLINK_MISSING";
  } catch {
    return "BACKLINK_UNKNOWN";
  }
}

/** =========================
 *  7. 通用工具
 * ========================= */

function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 5500
) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  return fetch(input, { ...init, signal: controller.signal }).finally(() =>
    window.clearTimeout(timeout)
  );
}

function currentSiteCandidates() {
  if (typeof window === "undefined") return [];

  const origin = window.location.origin.replace(/\/$/, "");
  const host = window.location.host;
  const hostname = window.location.hostname;

  return Array.from(new Set([origin, host, hostname].filter(Boolean)));
}

/** =========================
 *  8. overall state（简化版）
 * ========================= */

const PRIORITY: Record<CheckState, number> = {
  bad: 4,
  checking: 3,
  warn: 2,
  unknown: 1,
  ok: 0,
};

function overallDiagnosticsState(
  diagnostics: FriendLinkDiagnostics
): CheckState {
  return (Object.values(diagnostics) as DiagnosticCode[])
    .map((c) => DIAGNOSTICS[c].state)
    .reduce((a, b) => (PRIORITY[b] > PRIORITY[a] ? b : a), "ok" as CheckState);
}