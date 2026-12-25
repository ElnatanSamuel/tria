import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveTool, spawnSync } from "./process.mjs";

const exec = promisify(execFile);

export const DEPLOY_SERVICES = [
  {
    id: "github",
    label: "GitHub (gh)",
    bin: "gh",
    args: ["auth", "status"],
    login: ["auth", "login"],
    install: process.platform === "darwin" ? ["brew", ["install", "gh"]] : ["npm", ["install", "-g", "gh"]],
  },
  {
    id: "vercel",
    label: "Vercel",
    bin: "vercel",
    args: ["whoami"],
    login: ["login"],
    install: ["npm", ["install", "-g", "vercel"]],
  },
  {
    id: "supabase",
    label: "Supabase",
    bin: "supabase",
    args: ["projects", "list", "--output", "json"],
    login: ["login"],
    install: process.platform === "darwin" ? ["brew", ["install", "supabase/tap/supabase"]] : ["npm", ["install", "-g", "supabase"]],
  },
  {
    id: "cloudflare",
    label: "Cloudflare (wrangler)",
    bin: "wrangler",
    args: ["whoami"],
    login: ["login"],
    install: ["npm", ["install", "-g", "wrangler"]],
  },
  {
    id: "fly",
    label: "Fly.io (flyctl)",
    bin: "flyctl",
    args: ["auth", "whoami"],
    login: ["auth", "login"],
    install: process.platform === "darwin" ? ["brew", ["install", "flyctl"]] : ["npm", ["install", "-g", "flyctl"]],
  },
  {
    id: "railway",
    label: "Railway",
    bin: "railway",
    args: ["whoami"],
    login: ["login"],
    install: ["npm", ["install", "-g", "@railway/cli"]],
  },
];

export function connectDeployService(id, mode = "login") {
  const svc = DEPLOY_SERVICES.find((s) => s.id === id);
  if (!svc) throw Error("Unknown deploy service: " + id);
  if (mode === "install" || !resolveTool(svc.bin)) {
    const [bin, args] = svc.install;
    const r = spawnSync(bin, args, { stdio: "inherit" });
    if (r.status !== 0) throw Error(`Failed to install ${svc.label}.`);
    if (mode === "install") return;
  }
  const r = spawnSync(svc.bin, svc.login, { stdio: "inherit" });
  if (r.status !== 0) throw Error(`${svc.label} login exited with status ${r.status ?? 1}.`);
}

export async function connectedDeployAccounts(cwd = process.cwd()) {
  return Promise.all(
    DEPLOY_SERVICES.map(async (svc) => {
      if (!resolveTool(svc.bin)) {
        return { id: svc.id, label: svc.label, status: "missing", text: "Not installed" };
      }
      try {
        await exec(svc.bin, svc.args, { cwd, timeout: 6000, maxBuffer: 256000 });
        return { id: svc.id, label: svc.label, status: "in", text: "Signed in" };
      } catch (e) {
        const msg = String(e?.stderr || e?.stdout || e?.message || "");
        if (/not logged|unauth|login|token|401|forbidden/i.test(msg)) {
          return { id: svc.id, label: svc.label, status: "out", text: "Signed out" };
        }
        return { id: svc.id, label: svc.label, status: "unknown", text: "Status unavailable" };
      }
    }),
  );
}

export async function recentDeployments(cwd = process.cwd()) {
  const has = (f) => fs.existsSync(path.join(cwd, f));
  const items = [];

  if (resolveTool("vercel") && (has("vercel.json") || has(".vercel") || has("next.config.js") || has("next.config.mjs") || has("next.config.ts"))) {
    try {
      const { stdout } = await exec("vercel", ["ls", "--yes"], { cwd, timeout: 8000, maxBuffer: 256000 });
      const lines = stdout.split("\n").filter((l) => /https?:\/\/|Ready|Error|Building/i.test(l)).slice(0, 4);
      items.push({ provider: "Vercel", summary: lines.join("\n") || "Connected (no recent deployments listed)" });
    } catch {
      items.push({ provider: "Vercel", summary: "CLI installed (sign in with `vercel login` to pull deployments)" });
    }
  }

  if (resolveTool("supabase") && has("supabase/config.toml")) {
    try {
      const { stdout } = await exec("supabase", ["migration", "list"], { cwd, timeout: 8000, maxBuffer: 256000 });
      const lines = stdout.split("\n").filter(Boolean).slice(-5);
      items.push({ provider: "Supabase", summary: lines.join("\n") || "Supabase project linked" });
    } catch {
      items.push({ provider: "Supabase", summary: "Supabase config detected (`supabase login` / `supabase link` to pull status)" });
    }
  }

  if (resolveTool("flyctl") && has("fly.toml")) {
    try {
      const { stdout } = await exec("flyctl", ["releases", "--json"], { cwd, timeout: 8000, maxBuffer: 256000 });
      const list = JSON.parse(stdout || "[]").slice(0, 3);
      items.push({
        provider: "Fly.io",
        summary: list.map((r) => `v${r.Version} · ${r.Status} · ${r.Description || ""}`).join("\n") || "No releases",
      });
    } catch {
      items.push({ provider: "Fly.io", summary: "fly.toml detected (`flyctl auth login` to pull releases)" });
    }
  }

  if (resolveTool("railway") && (has("railway.json") || has("railway.toml"))) {
    try {
      const { stdout } = await exec("railway", ["status"], { cwd, timeout: 8000, maxBuffer: 256000 });
      items.push({ provider: "Railway", summary: stdout.trim().split("\n").slice(0, 4).join("\n") });
    } catch {
      items.push({ provider: "Railway", summary: "Railway config detected (`railway login` to pull status)" });
    }
  }

  if (resolveTool("gh") && has(".github/workflows")) {
    try {
      const { stdout } = await exec(
        "gh",
        ["run", "list", "--limit", "4", "--json", "displayTitle,status,conclusion,headBranch"],
        { cwd, timeout: 8000, maxBuffer: 256000 },
      );
      const runs = JSON.parse(stdout || "[]");
      if (runs.length) {
        items.push({
          provider: "GitHub Actions",
          summary: runs.map((r) => `${r.conclusion || r.status} · ${r.headBranch}: ${r.displayTitle}`).join("\n"),
        });
      }
    } catch {}
  }

  return items;
}

export async function runDeploy(
  cwd,
  target,
  { env = "preview", access = "manual" } = {},
) {
  if (access === "plan") throw Error("Leave Plan mode before deploying.");
  const prod = env === "production";
  const cmds = {
    vercel: ["vercel", prod ? ["--prod", "--yes"] : ["--yes"]],
    cloudflare: ["wrangler", ["deploy"]],
    fly: ["flyctl", ["deploy"]],
    railway: ["railway", ["up", "--detach"]],
    supabase: ["supabase", ["db", "push"]],
  };
  const entry = cmds[target];
  if (!entry) throw Error("Unsupported deploy target: " + target);
  const [bin, args] = entry;
  if (!resolveTool(bin))
    throw Error(`Install and sign in to ${bin} CLI first (or use GitHub Actions workflow).`);
  const { stdout, stderr } = await exec(bin, args, {
    cwd,
    timeout: 180000,
    maxBuffer: 2 * 1024 * 1024,
  });
  const output = (stdout + "\n" + stderr).trim();
  const url = output.match(/https:\/\/[^\s"'<>]+/)?.[0] || "";
  return { target, env, url, output: output.slice(-1200) };
}
