export const WORKFLOW_PRESETS = {
  build: {
    name: "build",
    description: "Plan, implement, verify, and review a feature.",
    steps: [
      { role: "plan", write: false, instruction: "Map affected files and outline the smallest safe plan. Wait for approval." },
      { role: "code", write: true, instruction: "Implement the approved plan with minimal changes." },
      { role: "review", write: false, after: "retry", retries: 2, instruction: "Inspect the diff and verify behavior against tests. End with TRIA_PASS or TRIA_FAIL." },
    ],
  },
  fix: {
    name: "fix",
    description: "Reproduce, fix, and verify a bug.",
    steps: [
      { role: "plan", write: false, instruction: "Trace the root cause and identify the minimal fix." },
      { role: "code", write: true, instruction: "Apply the smallest fix and add regression test coverage." },
      { role: "review", write: false, after: "retry", retries: 2, instruction: "Verify the bug is fixed and no regressions were introduced. End with TRIA_PASS or TRIA_FAIL." },
    ],
  },
  ship: {
    name: "ship",
    description: "Polish UI if changed, audit security/bloat, fix blockers, and verify release readiness.",
    steps: [
      {
        role: "code",
        write: true,
        instruction:
          "Pre-ship polish: if frontend/UI files changed, run a token-lean UI pass (remove bloat, refine spacing/hierarchy/accessibility); otherwise verify build & tests cleanly.",
      },
      {
        role: "review",
        write: false,
        after: "skipPass",
        instruction:
          "Audit the diff and connected code for secrets, auth/access-control gaps, UX/accessibility bugs, bloat, and missing tests. End with TRIA_PASS if ready to ship, or TRIA_FAIL with exact blockers.",
      },
      {
        role: "code",
        write: true,
        instruction:
          "Fix only the blockers reported in the audit above and run relevant tests.",
      },
      {
        role: "review",
        write: false,
        after: "retry",
        retries: 1,
        instruction:
          "Verify all audit fixes and test results. Report final release verdict (do not deploy). End with TRIA_PASS or TRIA_FAIL.",
      },
    ],
  },
};

export function getPreset(name) {
  return WORKFLOW_PRESETS[String(name || "").toLowerCase()] || null;
}
