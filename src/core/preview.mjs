import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const MAX_LOG = 4000;

export function isLocalPreviewUrl(raw) {
  try {
    const u = new URL(raw);
    return (
      ["http:", "https:"].includes(u.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
    );
  } catch {
    return false;
  }
}

// Strictly for user-initiated local dev commands; uses shell: true by design.
export function startPreview(
  command,
  { cwd = process.cwd(), timeoutMs = 15000, port } = {},
) {
  let log = "";
  let child = null;
  let closed = false;
  let settled = false;
  const append = (chunk) => {
    log = (log + chunk.toString("utf8")).slice(-MAX_LOG);
  };
  const stop = () => {
    if (closed || !child) return;
    closed = true;
    try {
      if (process.platform === "win32" && child.pid) {
        execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          timeout: 3000,
        });
      } else if (process.platform !== "win32" && child.pid) {
        process.kill(-child.pid, "SIGTERM");
      } else {
        child.kill("SIGTERM");
      }
    } catch {}
  };
  const ready = (async () => {
    const assignedPort =
      port === "auto"
        ? await findFreePort()
        : Number.isInteger(port) && port > 0
          ? port
          : undefined;
    return await new Promise((resolve, reject) => {
      child = spawn(command, {
        cwd,
        shell: true,
        env: assignedPort
          ? { ...process.env, PORT: String(assignedPort) }
          : process.env,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
      });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        stop();
        reject(Error("Preview server did not report a local URL in time."));
      }, timeoutMs);
      const checkUrl = () => {
        if (settled) return;
        const clean = log.replace(/\x1b\[[0-9;]*m/g, "");
        const m = clean.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+[^\s"'<>)]*/i);
        if (m) {
          settled = true;
          clearTimeout(timer);
          resolve({ url: m[0], port: assignedPort, log, stop });
        }
      };
      child.stdout?.on("data", (d) => {
        append(d);
        checkUrl();
      });
      child.stderr?.on("data", (d) => {
        append(d);
        checkUrl();
      });
      child.once("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
      child.once("exit", (code) => {
        closed = true;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(Error(`Preview server exited (${code ?? "signal"}).`));
      });
    });
  })();
  return { ready, stop, getLog: () => log };
}

export async function capturePreview(url, outPath) {
  if (!isLocalPreviewUrl(url))
    throw Error("Refusing to capture non-local URL.");
  const pw = await import("playwright-core").catch(() => null);
  if (!pw?.chromium)
    throw Error("playwright-core is not installed for screenshots.");
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "networkidle", timeout: 15000 });
    await page.screenshot({ path: outPath });
    return { path: outPath, errors };
  } finally {
    await browser.close();
  }
}

export async function runE2E(
  url,
  steps = [],
  {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-e2e-")),
    recordVideo = true,
    viewport = { width: 1280, height: 800 },
    timeoutMs = 15000,
  } = {},
) {
  if (!isLocalPreviewUrl(url))
    throw Error("Refusing to run E2E against non-local URL.");
  const pw = await import("playwright-core").catch(() => null);
  if (!pw?.chromium)
    throw Error("playwright-core is not installed for browser E2E.");
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await pw.chromium.launch();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const results = [];
  let videoPath = "";
  const screenshotPath = path.join(outDir, "final.png");
  const context = await browser.newContext({
    viewport,
    ...(recordVideo ? { recordVideo: { dir: outDir, size: viewport } } : {}),
  });
  try {
    const page = await context.newPage();
    const video = page.video();
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 400)
        failedRequests.push({ url: res.url(), status: res.status() });
    });
    await page.goto(url, { waitUntil: "networkidle", timeout: timeoutMs });
    for (const [i, step] of (Array.isArray(steps) ? steps : []).entries()) {
      const action = String(step?.action || "").trim();
      const target = String(step?.target || step?.selector || "");
      const value = step?.value !== undefined ? String(step.value) : "";
      try {
        if (action === "goto") {
          if (!isLocalPreviewUrl(target))
            throw Error("Refusing non-local navigation: " + target);
          await page.goto(target, { waitUntil: "networkidle", timeout: timeoutMs });
        } else if (action === "click") {
          await page.locator(target).first().click({ timeout: timeoutMs });
        } else if (action === "fill") {
          await page.locator(target).first().fill(value, { timeout: timeoutMs });
        } else if (action === "press") {
          await page.locator(target).first().press(value, { timeout: timeoutMs });
        } else if (action === "waitForSelector") {
          await page.locator(target).first().waitFor({ state: "visible", timeout: timeoutMs });
        } else if (action === "waitForText") {
          await page.getByText(value || target).first().waitFor({ state: "visible", timeout: timeoutMs });
        } else if (action === "assertText") {
          const text = await page.locator(target || "body").first().innerText({ timeout: timeoutMs });
          if (!text.includes(value))
            throw Error(`Expected "${value}" in ${target || "body"}`);
        } else if (action === "assertVisible") {
          const vis = await page.locator(target).first().isVisible();
          if (!vis) throw Error(`Element not visible: ${target}`);
        } else if (action === "assertUrl") {
          if (!page.url().includes(value || target))
            throw Error(`Expected URL to include "${value || target}", got ${page.url()}`);
        } else if (action === "screenshot") {
          const shot = path.join(outDir, `step-${i + 1}.png`);
          await page.screenshot({ path: shot });
          results.push({ step: i + 1, action, ok: true, screenshot: shot });
          continue;
        } else {
          throw Error(`Unsupported E2E action: ${action}`);
        }
        results.push({ step: i + 1, action, target, ok: true });
      } catch (err) {
        results.push({
          step: i + 1,
          action,
          target,
          ok: false,
          error: err?.message || String(err),
        });
        break;
      }
    }
    const finalUrl = page.url();
    await page.screenshot({ path: screenshotPath });
    await context.close();
    if (video) videoPath = await video.path().catch(() => "");
    const ok =
      results.every((r) => r.ok) &&
      pageErrors.length === 0 &&
      consoleErrors.length === 0 &&
      failedRequests.length === 0;
    return {
      ok,
      url: finalUrl,
      steps: results,
      pageErrors,
      consoleErrors,
      failedRequests,
      screenshotPath,
      videoPath,
    };
  } finally {
    await context.close().catch(() => {});
    await browser.close();
  }
}
