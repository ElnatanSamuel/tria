import fs from "node:fs";
import path from "node:path";

const QUESTION_RE = /^(?:what|why|how|where|when|who|which|can|does|is|are|explain|show|list)\b/i;
const SIMPLE_RE = /^(?:fix\s+typo|rename|change\s+color|update\s+text|remove\s+unused)\b/i;
const APP_RE =
  /\b(?:mobile\s+app|web\s+app|full[\s-]?stack|saas|platform|mvp|from\s+scratch|ios\s+app|android\s+app|react\s+native|flutter|expo\s+app|dashboard\s+app|clone\s+of)\b/i;
const BUILD_VERB_RE = /\b(?:build|create|make|scaffold|implement|develop|add|integrate)\b/i;
const DOMAIN_PATTERNS = [
  ["ui", /\b(?:ui|screen|page|component|layout|form|modal|button|frontend|mobile|css|theme)\b/i],
  ["api", /\b(?:api|backend|server|endpoint|route|webhook|graphql|rest)\b/i],
  ["data", /\b(?:database|db|schema|sqlite|postgres|supabase|prisma|migration|auth|login|signup)\b/i],
  ["ops", /\b(?:payment|stripe|notification|push|email|upload|realtime|sync|offline)\b/i],
];
const MOBILE_RE = /\b(?:mobile|ios|android|react\s+native|expo|flutter|swiftui|kotlin)\b/i;

export function classifyTaskScope(prompt, { cwd = process.cwd() } = {}) {
  const text = String(prompt || "").trim();
  if (!text || text.startsWith("/")) return null;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 6 || QUESTION_RE.test(text) || SIMPLE_RE.test(text))
    return null;
  if (!BUILD_VERB_RE.test(text) && !APP_RE.test(text)) return null;

  const domains = DOMAIN_PATTERNS.filter(([, re]) => re.test(text)).map(([k]) => k);
  const isMobile = MOBILE_RE.test(text);
  const hasUi = isMobile || domains.includes("ui") || APP_RE.test(text);
  const emptyRepo =
    !fs.existsSync(path.join(cwd, "package.json")) &&
    !fs.existsSync(path.join(cwd, "Cargo.toml")) &&
    !fs.existsSync(path.join(cwd, "go.mod")) &&
    !fs.existsSync(path.join(cwd, "pyproject.toml")) &&
    !fs.existsSync(path.join(cwd, "src"));

  const isApp = APP_RE.test(text) || domains.length >= 3 || (emptyRepo && domains.length >= 2);
  const isFeature = !isApp && (domains.length >= 2 || (words.length >= 12 && domains.length >= 1));
  if (!isApp && !isFeature) return null;

  const steps = [
    {
      role: "plan",
      write: false,
      instruction: isApp
        ? "Architect the app: choose minimal stack, folder tree, data model, and ordered build plan. Wait for approval."
        : "Inspect affected files and propose the smallest safe implementation plan. Wait for approval.",
    },
    {
      role: "code",
      write: true,
      instruction: isMobile
        ? "Implement the mobile UI, state, and backend/API integration cleanly with safe offline/error states and minimal dependencies."
        : "Implement the planned changes cleanly with minimal diffs and proper error handling.",
    },
  ];
  if (hasUi) {
    steps.push({
      role: "code",
      write: true,
      instruction:
        "Token-lean Frontend Polish: strip UI bloat, refine visual hierarchy, spacing, typography, contrast, and keyboard/ARIA accessibility. Verify build.",
    });
  }
  steps.push({
    role: "review",
    write: false,
    after: "retry",
    retries: 2,
    instruction:
      "Run tests/build and audit for security, auth, edge cases, and bloat. End with TRIA_PASS or TRIA_FAIL.",
  });

  return {
    scope: isApp ? "app" : "feature",
    hasUi,
    isMobile,
    label: isApp
      ? `Full ${isMobile ? "mobile " : ""}app pipeline`
      : "Feature pipeline",
    summary: steps
      .map((s) => (s.role === "plan" ? "Plan" : s.role === "review" ? "Audit & Verify" : s.instruction.startsWith("Token-lean") ? "UI Polish" : "Code"))
      .join(" → "),
    steps,
  };
}
