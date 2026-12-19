export function permissionKey(tool, details) {
  const cmd =
    typeof details === "string"
      ? details
      : details?.command ||
        details?.CommandLine ||
        details?.input?.command ||
        details?.input?.CommandLine ||
        details?.rawInput?.command ||
        details?.rawInput?.CommandLine ||
        "";
  if (typeof cmd === "string" && cmd.trim())
    return "cmd:" + cmd.trim();
  const changes = details && typeof details === "object" ? details.changes : null;
  if (changes) {
    const paths = (Array.isArray(changes)
      ? changes.map((c) => (typeof c === "string" ? c : c?.path || c?.file || ""))
      : Object.keys(changes)
    )
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .sort();
    if (paths.length) return "files:" + paths.join(",");
  }
  const title =
    typeof details === "object" && details?.title ? details.title : "";
  return "tool:" + String(tool || title || "unknown").trim();
}

export function createPermissionGuard(db, save) {
  db.approvals ??= [];
  const sessionRules = new Set();

  return {
    isAllowed(key, taskRules) {
      if (!key) return false;
      return Boolean(
        taskRules?.has(key) ||
          sessionRules.has(key) ||
          db.approvals.includes(key),
      );
    },
    grant(key, scope, taskRules) {
      if (!key || scope === "once") return;
      if (scope === "task") taskRules?.add(key);
      else if (scope === "session") sessionRules.add(key);
      else if (scope === "always") {
        if (!db.approvals.includes(key)) {
          db.approvals.push(key);
          save();
        }
      }
    },
    list() {
      return {
        session: [...sessionRules],
        always: [...db.approvals],
      };
    },
    revoke(scope, key) {
      if (scope === "session") sessionRules.delete(key);
      else if (scope === "always") {
        db.approvals = db.approvals.filter((x) => x !== key);
        save();
      }
    },
    clearAll() {
      sessionRules.clear();
      db.approvals = [];
      save();
    },
  };
}
