import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { detectChecks } from "./verify.mjs";
import { policy } from "./project.mjs";
import { resolveTool } from "./process.mjs";
import { writeAtomic } from "./write-atomic.mjs";

const exec = promisify(execFile);

const SECRET_RULES = [
  ["OpenAI / Gateway key", /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ["OpenRouter key", /\bsk-or-v1-[A-Za-z0-9]{20,}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ["AWS Access Key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Private key block", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
];

async function git(cwd, ...args) {
  return (await exec("git", args, { cwd, timeout: 15000, maxBuffer: 2 * 1024 * 1024 })).stdout.trim();
}

export function validBranchName(name) {
  const clean = String(name || "").trim();
  return Boolean(
    clean &&
      clean.length <= 100 &&
      !/^[-./]|\/\/|\.\.|[\x00-\x1f\x7f ~^:?*[\\]|\.(?:lock)?$|\/$/.test(clean),
  );
}

export async function gitWorktrees(cwd = process.cwd()) {
  const raw = await git(cwd, "worktree", "list", "--porcelain");
  const list = [];
  let cur = {};
  for (const line of raw.split("\n")) {
    if (!line.trim()) {
      if (cur.path) list.push(cur);
      cur = {};
      continue;
    }
    if (line.startsWith("worktree ")) cur.path = line.slice(9).trim();
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5, 12);
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace("refs/heads/", "");
    else if (line === "detached") cur.branch = "(detached)";
  }
  if (cur.path) list.push(cur);
  return list;
}

export async function gitStatusTree(cwd = process.cwd()) {
  const branch = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD").catch(() => "(no commits)");
  const statusOut = await git(cwd, "status", "--porcelain=v1", "-b").catch(() => "");
  const lines = statusOut.split("\n").filter(Boolean);
  const header = lines[0]?.startsWith("## ") ? lines.shift().slice(3) : branch;
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  for (const l of lines) {
    if (l.startsWith("??")) untracked++;
    else {
      if (l[0] && l[0] !== " ") staged++;
      if (l[1] && l[1] !== " ") unstaged++;
    }
  }
  const worktrees = await gitWorktrees(cwd).catch(() => []);
  const commits = (await git(cwd, "log", "-n", "5", "--oneline").catch(() => ""))
    .split("\n")
    .filter(Boolean);
  return { branch, header, staged, unstaged, untracked, worktrees, commits };
}

export async function gitBranches(cwd = process.cwd()) {
  const raw = await git(cwd, "branch", "--format=%(refname:short)");
  return raw.split("\n").map((s) => s.trim()).filter(Boolean);
}

export async function gitSwitchBranch(cwd, name, create = false) {
  const clean = String(name || "").trim();
  if (!validBranchName(clean)) throw Error("Invalid Git branch name.");
  await git(cwd, "switch", ...(create ? ["-c", clean] : [clean]));
  return clean;
}

export function bootstrapWorktree(sourceRoot, worktreeDir, { includeEnv = false } = {}) {
  const linked = [];
  const linkType = process.platform === "win32" ? "junction" : "dir";
  for (const name of ["node_modules", ".venv", "venv"]) {
    const src = path.join(sourceRoot, name);
    const dst = path.join(worktreeDir, name);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      try {
        fs.symlinkSync(src, dst, linkType);
        linked.push(name);
      } catch {}
    }
  }
  if (includeEnv) {
    for (const name of [".env", ".env.local"]) {
      const src = path.join(sourceRoot, name);
      const dst = path.join(worktreeDir, name);
      try {
        const st = fs.lstatSync(src, { throwIfNoEntry: false });
        if (st?.isFile() && st.size <= 64000 && !fs.existsSync(dst)) {
          fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
          linked.push(name);
        }
      } catch {}
    }
  }
  return linked;
}

export async function gitWorktreeAdd(cwd, branch, { includeEnv = false } = {}) {
  const clean = String(branch || "").trim();
  if (!validBranchName(clean)) throw Error("Invalid branch name for worktree.");
  const root = fs.realpathSync(cwd);
  const safeFolder = clean.replace(/[^\w.-]/g, "_");
  const dir = path.join(root, ".tria", "worktrees", safeFolder);
  if (fs.existsSync(dir)) throw Error("Worktree directory already exists: " + dir);
  fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 });
  const existing = await gitBranches(cwd).catch(() => []);
  const args = existing.includes(clean)
    ? ["worktree", "add", dir, clean]
    : ["worktree", "add", "-b", clean, dir];
  await git(cwd, ...args);
  const bootstrapped = bootstrapWorktree(root, dir, { includeEnv });
  return { branch: clean, dir, bootstrapped };
}

export async function gitWorktreeRemove(cwd, targetPath) {
  const root = fs.realpathSync(cwd);
  const allowedBase = path.join(root, ".tria", "worktrees");
  const resolved = fs.realpathSync(targetPath);
  if (!resolved.startsWith(allowedBase + path.sep) && !resolved.startsWith(os.tmpdir() + path.sep))
    throw Error("Can only remove Tria-managed worktrees under .tria/worktrees or temp.");
  await git(cwd, "worktree", "remove", resolved);
  return resolved;
}

export async function scanStagedSecrets(cwd = process.cwd()) {
  const diff = await git(cwd, "diff", "--cached", "--no-color").catch(() => "");
  const hits = [];
  let currentFile = "";
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6);
      continue;
    }
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    for (const [label, re] of SECRET_RULES) {
      if (re.test(line)) {
        hits.push({ file: currentFile || "staged diff", kind: label });
        break;
      }
    }
  }
  return hits;
}

export async function gitSafeCommit(cwd, message, { stageAll = false, access = "manual" } = {}) {
  if (access === "plan") throw Error("Leave Plan mode before committing.");
  const msg = String(message || "").trim();
  if (!msg || /[\x00-\x09\x0b-\x1f\x7f]/.test(msg))
    throw Error("Enter a valid commit message.");
  if (stageAll) {
    const out = await git(cwd, "status", "--porcelain=v1", "-z");
    const { blocked } = policy();
    const paths = [];
    for (const entry of out.split("\0")) {
      if (!entry || entry.length < 4) continue;
      const rel = entry.slice(3);
      if (rel && !blocked(rel)) paths.push(rel);
    }
    if (paths.length) await git(cwd, "add", "--", ...paths);
  }
  const stagedFiles = await git(cwd, "diff", "--cached", "--name-only");
  if (!stagedFiles) throw Error("No staged changes to commit.");
  const secrets = await scanStagedSecrets(cwd);
  if (secrets.length) {
    const list = secrets.map((s) => `${s.file} (${s.kind})`).slice(0, 5).join(", ");
    throw Error("Commit blocked — possible secret detected in staged changes: " + list);
  }
  await git(cwd, "commit", "-m", msg);
  return git(cwd, "log", "-n", "1", "--oneline");
}

export async function ciStatus(cwd = process.cwd(), { localOnly = false } = {}) {
  const wfDir = path.join(cwd, ".github", "workflows");
  const files = fs.existsSync(wfDir)
    ? fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/i.test(f)).sort()
    : [];
  let runs = [];
  let ghError = localOnly ? "Disabled in local-only mode." : "";
  if (!localOnly && resolveTool("gh")) {
    try {
      const out = (
        await exec(
          "gh",
          ["run", "list", "--limit", "5", "--json", "databaseId,displayTitle,status,conclusion,headBranch"],
          { cwd, timeout: 8000 },
        )
      ).stdout.trim();
      runs = out ? JSON.parse(out) : [];
    } catch (e) {
      ghError = e?.message?.split("\n")[0] || "gh unavailable";
    }
  }
  return { files, runs, ghError };
}

export function generateCiWorkflow(cwd = process.cwd()) {
  const checks = detectChecks(cwd);
  const steps = ["      - uses: actions/checkout@v4"];
  if (fs.existsSync(path.join(cwd, "package.json"))) {
    steps.push(
      "      - uses: actions/setup-node@v4",
      "        with:",
      "          node-version: 22",
      "      - run: npm ci",
    );
  } else if (fs.existsSync(path.join(cwd, "Cargo.toml"))) {
    steps.push("      - uses: dtolnay/rust-toolchain@stable");
  } else if (fs.existsSync(path.join(cwd, "go.mod"))) {
    steps.push("      - uses: actions/setup-go@v5", "        with:", "          go-version-file: go.mod");
  } else if (
    fs.existsSync(path.join(cwd, "pyproject.toml")) ||
    fs.existsSync(path.join(cwd, "pytest.ini"))
  ) {
    steps.push("      - uses: actions/setup-python@v5", "        with:", '          python-version: "3.12"');
  }
  for (const c of checks) steps.push(`      - name: ${c.label}`, `        run: ${c.command}`);
  if (!checks.length) steps.push('      - run: echo "Add build/test commands here"');
  return [
    "name: CI",
    "",
    "on:",
    "  push:",
    "    branches: [main, master]",
    "  pull_request:",
    "",
    "jobs:",
    "  verify:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    ...steps,
    "",
  ].join("\n");
}

export function writeCiWorkflow(cwd = process.cwd(), { overwrite = false } = {}) {
  const root = fs.realpathSync(cwd);
  const rel = path.join(".github", "workflows", "ci.yml");
  const target = path.join(root, rel);
  if (!overwrite && fs.existsSync(target))
    throw Error("Workflow already exists: " + rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const content = generateCiWorkflow(root);
  writeAtomic(target, content, 0o644);
  return { path: rel, content };
}

export async function gitMergeBranch(
  cwd,
  branch,
  { target = "", squash = false, access = "manual" } = {},
) {
  if (access === "plan") throw Error("Leave Plan mode before merging.");
  const source = String(branch || "").trim();
  if (!validBranchName(source)) throw Error("Invalid source branch name.");
  if (target) {
    if (!validBranchName(target)) throw Error("Invalid target branch name.");
    await git(cwd, "switch", target);
  }
  const current = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  if (current === source)
    throw Error("Already on branch " + source + ".");
  try {
    if (squash) {
      await git(cwd, "merge", "--squash", source);
      const secrets = await scanStagedSecrets(cwd);
      if (secrets.length) {
        await git(cwd, "reset", "--merge").catch(() => {});
        const list = secrets.map((s) => `${s.file} (${s.kind})`).slice(0, 5).join(", ");
        throw Error("Squash merge blocked — possible secret detected: " + list);
      }
      await git(cwd, "commit", "-m", `feat: merge ${source}`);
    } else {
      await git(cwd, "merge", "--no-ff", "--no-edit", source);
    }
    return { ok: true, branch: source, target: current, squash, conflicts: [] };
  } catch {
    const raw = await git(cwd, "diff", "--name-only", "--diff-filter=U").catch(
      () => "",
    );
    const conflicts = raw.split("\n").map((s) => s.trim()).filter(Boolean);
    await git(cwd, "merge", "--abort").catch(() => {});
    await git(cwd, "reset", "--merge").catch(() => {});
    return { ok: false, branch: source, target: current, squash, conflicts };
  }
}

export async function gitSyncMain(cwd, base = "") {
  const branches = await gitBranches(cwd).catch(() => []);
  const target =
    base && validBranchName(base)
      ? base
      : branches.includes("main")
        ? "main"
        : branches.includes("master")
          ? "master"
          : "";
  if (!target) throw Error("No main or master branch found to sync with.");
  const current = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  if (current === target) return { ok: true, base: target, upToDate: true, conflicts: [] };
  try {
    await git(cwd, "rebase", target);
    return { ok: true, base: target, upToDate: false, conflicts: [] };
  } catch {
    const raw = await git(cwd, "diff", "--name-only", "--diff-filter=U").catch(
      () => "",
    );
    const conflicts = raw.split("\n").map((s) => s.trim()).filter(Boolean);
    await git(cwd, "rebase", "--abort").catch(() => {});
    return { ok: false, base: target, conflicts };
  }
}

export async function gitPruneWorktrees(cwd) {
  const root = fs.realpathSync(cwd);
  await git(cwd, "worktree", "prune").catch(() => {});
  const merged = (await git(cwd, "branch", "--merged").catch(() => ""))
    .split("\n")
    .map((b) => b.replace(/^[*+\s]+/, "").trim())
    .filter((b) => b && !["main", "master", "HEAD"].includes(b));
  const list = await gitWorktrees(cwd).catch(() => []);
  const removedTrees = [];
  const baseDir = path.join(root, ".tria", "worktrees");
  for (const wt of list) {
    if (!wt.path.startsWith(baseDir + path.sep)) continue;
    if (wt.branch === "(detached)" || merged.includes(wt.branch)) {
      try {
        await git(cwd, "worktree", "remove", wt.path);
        removedTrees.push(wt.path);
      } catch {}
    }
  }
  const deletedBranches = [];
  for (const b of merged) {
    if (!/^(?:tria\/|feat\/)/.test(b)) continue;
    try {
      await git(cwd, "branch", "-d", b);
      deletedBranches.push(b);
    } catch {}
  }
  return { removedTrees, deletedBranches };
}

export async function gitPrReadiness(cwd) {
  const secrets = await scanStagedSecrets(cwd);
  const changed = (await git(cwd, "diff", "--name-only", "HEAD").catch(() => ""))
    .split("\n")
    .filter(Boolean);
  return {
    secretsClean: secrets.length === 0,
    secrets,
    changedCount: changed.length,
    largePr: changed.length > 15,
  };
}

export async function gitPrePrFiles(cwd, base = "") {
  const branches = await gitBranches(cwd).catch(() => []);
  const target =
    base && validBranchName(base)
      ? base
      : branches.includes("main")
        ? "main"
        : branches.includes("master")
          ? "master"
          : "HEAD";
  const diffRange = target === "HEAD" ? ["HEAD"] : [`${target}...HEAD`];
  const committed = (await git(cwd, "diff", "--name-only", ...diffRange).catch(() => ""))
    .split("\n")
    .filter(Boolean);
  const working = (await git(cwd, "diff", "--name-only", "HEAD").catch(() => ""))
    .split("\n")
    .filter(Boolean);
  const files = [...new Set([...committed, ...working])].filter(Boolean);
  return { base: target, files };
}

export function detectDeployTargets(cwd = process.cwd()) {
  const has = (f) => fs.existsSync(path.join(cwd, f));
  const targets = [
    { id: "ci", label: "PR Quality Gate (ci.yml)", file: "ci.yml", detected: true, secrets: [] },
    {
      id: "vercel",
      label: "Vercel Deploy (deploy-vercel.yml)",
      file: "deploy-vercel.yml",
      detected: has("vercel.json") || has("next.config.js") || has("next.config.mjs") || has("next.config.ts"),
      secrets: ["VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"],
    },
    {
      id: "cloudflare",
      label: "Cloudflare Workers/Pages (deploy-cf.yml)",
      file: "deploy-cf.yml",
      detected: has("wrangler.toml") || has("wrangler.jsonc"),
      secrets: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
    },
    {
      id: "fly",
      label: "Fly.io Deploy (deploy-fly.yml)",
      file: "deploy-fly.yml",
      detected: has("fly.toml"),
      secrets: ["FLY_API_TOKEN"],
    },
    {
      id: "supabase",
      label: "Supabase DB & Functions (deploy-supabase.yml)",
      file: "deploy-supabase.yml",
      detected: has("supabase/config.toml"),
      secrets: ["SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "SUPABASE_PROJECT_ID"],
    },
    {
      id: "railway",
      label: "Railway Deploy (deploy-railway.yml)",
      file: "deploy-railway.yml",
      detected: has("railway.json") || has("railway.toml"),
      secrets: ["RAILWAY_TOKEN"],
    },
    {
      id: "docker",
      label: "Docker → GHCR (docker.yml)",
      file: "docker.yml",
      detected: has("Dockerfile"),
      secrets: [],
    },
    {
      id: "release",
      label: "Tagged Release (release.yml)",
      file: "release.yml",
      detected: true,
      secrets: [],
    },
  ];
  return targets;
}

export function generateDeployWorkflow(cwd = process.cwd(), target = "ci") {
  const presets = detectDeployTargets(cwd);
  const meta = presets.find((p) => p.id === target) || presets[0];
  if (meta.id === "ci") {
    return { ...meta, path: path.join(".github", "workflows", meta.file), content: generateCiWorkflow(cwd) };
  }
  const bodies = {
    vercel: [
      "name: Deploy Vercel",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: actions/setup-node@v4",
      "        with:",
      "          node-version: 22",
      "      - run: npm install -g vercel",
      "      - run: vercel pull --yes --environment=production --token=${{ secrets.VERCEL_TOKEN }}",
      "        env:",
      "          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}",
      "          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}",
      "      - run: vercel deploy --prebuilt --prod --token=${{ secrets.VERCEL_TOKEN }}",
      "        env:",
      "          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}",
      "          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}",
      "",
    ],
    cloudflare: [
      "name: Deploy Cloudflare",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: cloudflare/wrangler-action@v3",
      "        with:",
      "          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}",
      "          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
      "",
    ],
    fly: [
      "name: Deploy Fly.io",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: superfly/flyctl-actions/setup-flyctl@1.5",
      "      - run: flyctl deploy --remote-only",
      "        env:",
      "          FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}",
      "",
    ],
    supabase: [
      "name: Deploy Supabase",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: supabase/setup-cli@v1",
      "        with:",
      "          version: latest",
      "      - run: supabase link --project-ref ${{ secrets.SUPABASE_PROJECT_ID }}",
      "        env:",
      "          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}",
      "          SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}",
      "      - run: supabase db push",
      "        env:",
      "          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}",
      "          SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}",
      "",
    ],
    railway: [
      "name: Deploy Railway",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - run: npx -y @railway/cli up --detach",
      "        env:",
      "          RAILWAY_TOKEN: ${{ secrets.RAILWAY_TOKEN }}",
      "",
    ],
    docker: [
      "name: Docker GHCR",
      "",
      "on:",
      "  push:",
      "    branches: [main]",
      "",
      "jobs:",
      "  image:",
      "    runs-on: ubuntu-latest",
      "    permissions:",
      "      contents: read",
      "      packages: write",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: docker/login-action@v3",
      "        with:",
      "          registry: ghcr.io",
      "          username: ${{ github.actor }}",
      "          password: ${{ secrets.GITHUB_TOKEN }}",
      "      - uses: docker/build-push-action@v6",
      "        with:",
      "          push: true",
      "          tags: ghcr.io/${{ github.repository }}:latest",
      "",
    ],
    release: [
      "name: Release",
      "",
      "on:",
      "  push:",
      '    tags: ["v*"]',
      "",
      "jobs:",
      "  release:",
      "    runs-on: ubuntu-latest",
      "    permissions:",
      "      contents: write",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - uses: softprops/action-gh-release@v2",
      "",
    ],
  };
  return {
    ...meta,
    path: path.join(".github", "workflows", meta.file),
    content: (bodies[meta.id] || bodies.release).join("\n"),
  };
}

export function writeDeployWorkflow(
  cwd = process.cwd(),
  target = "ci",
  { overwrite = false, access = "manual" } = {},
) {
  if (access === "plan") throw Error("Leave Plan mode before writing workflows.");
  const root = fs.realpathSync(cwd);
  const spec = generateDeployWorkflow(root, target);
  const full = path.join(root, spec.path);
  if (!overwrite && fs.existsSync(full))
    throw Error("Workflow already exists: " + spec.path);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  writeAtomic(full, spec.content, 0o644);
  return spec;
}

export async function gitCreatePr(
  cwd,
  { title, body = "", base = "", push = false, access = "manual" } = {},
) {
  if (access === "plan") throw Error("Leave Plan mode before creating a PR.");
  if (!resolveTool("gh"))
    throw Error("Install and sign in to GitHub CLI (gh) to create PRs.");
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle || /[\x00-\x09\x0b-\x1f\x7f]/.test(cleanTitle))
    throw Error("Enter a valid PR title.");
  const branch = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  if (!branch || branch === "HEAD")
    throw Error("Switch to a named branch before creating a PR.");
  if (push) {
    await git(cwd, "push", "-u", "origin", branch);
  }
  const args = [
    "pr",
    "create",
    "--title",
    cleanTitle,
    "--body",
    String(body || ""),
  ];
  if (base && validBranchName(base)) args.push("--base", base.trim());
  const url = (
    await exec("gh", args, { cwd, timeout: 20000 })
  ).stdout.trim();
  return { branch, url };
}

export async function gitPush(cwd, { access = "manual" } = {}) {
  if (access === "plan") throw Error("Leave Plan mode before pushing.");
  const branch = await git(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  if (!branch || branch === "HEAD")
    throw Error("Switch to a named branch before pushing.");
  await git(cwd, "push", "-u", "origin", branch);
  return { branch };
}
