import { useState, useEffect, useRef } from "react";
import { X, Check, FileText, AudioLines } from "lucide-react";
import type { StudioSnapshot, StudioCall } from "./studioTypes";
import type { State } from "./state";
import { RouteSelect } from "./RouteSelect";
import logo from "./logo.svg";

export function Setup({
  studio,
  call,
  close,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  close: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [route, choose] = useState({
    a: studio.settings.agent,
    model: studio.settings.model,
    effort: studio.settings.effort,
  });
  const [saving, wait] = useState(false),
    [error, warn] = useState("");
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function save() {
    wait(true);
    try {
      await call("settings.update", {
        patch: { agent: route.a, model: route.model, effort: route.effort },
      });
      close();
    } catch (e) {
      warn(String(e));
      wait(false);
    }
  }
  return (
    <dialog
      ref={box}
      className="default-setup"
      aria-labelledby="setup-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <img width="36" src={logo} alt="" />
      <h2 id="setup-heading">Choose your default setup</h2>
      <p>
        Pick the coding CLI, model and reasoning effort for new projects. You
        can change them in chat anytime.
      </p>
      <div className="setup-labels">
        <span>Harness</span>
        <span>Model</span>
        <span>Effort</span>
      </div>
      <RouteSelect
        studio={studio}
        call={call}
        cli={route.a}
        model={route.model}
        effort={route.effort}
        onChange={choose}
        disabled={saving}
      />
      <p>
        Default lets the provider choose. Effort options depend on the model.
      </p>
      {error && <p className="red">{error}</p>}
      <footer>
        <button disabled={saving} onClick={close}>
          Skip for now
        </button>
        <i />
        <button
          disabled={saving || !route.a}
          className="primary"
          onClick={save}
        >
          Save defaults
        </button>
      </footer>
    </dialog>
  );
}

export function Attachment({
  name,
  item,
  call,
  remove,
}: {
  name: string;
  item?: { id: string; type: string };
  call: StudioCall;
  remove: () => void;
}) {
  const [url, show] = useState("");
  const preview = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!item?.type.startsWith("image/")) return;
    let active = true;
    call<string>("attachments.preview", { key: item.id })
      .then((data) => {
        if (active) show(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item?.id, call]);
  return (
    <div className="upload-chip">
      {url ? (
        <button
          aria-label={"Preview " + name}
          onClick={() => preview.current?.showModal()}
        >
          <img src={url} alt={name} />
        </button>
      ) : item?.type.startsWith("audio/") ? (
        <AudioLines />
      ) : (
        <FileText />
      )}
      <span title={name}>{name}</span>
      <button aria-label={"Remove " + name} onClick={remove}>
        <X />
      </button>
      {url && (
        <dialog
          className="image-viewer"
          ref={preview}
          aria-label={name}
          onClick={() => preview.current?.close()}
        >
          <img src={url} alt={name} />
          <button aria-label="Close preview">
            <X />
          </button>
        </dialog>
      )}
    </div>
  );
}

export function Recording({
  state,
  finish,
  cancel,
}: {
  state: State;
  finish: () => void;
  cancel: () => void;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const f = state.voiceFrame,
    seconds = Math.max(0, Math.floor((now - (f?.started || now)) / 1000));
  const levels = f?.levels || [];
  return (
    <div className="recording">
      <div className="record-head">
        <span className="rec-dot" />
        <strong role="status">{state.voiceStatus}</strong>
        <span>{f?.language}</span>
        <i />
        <time>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </time>
      </div>
      <div className="record-wave" aria-hidden="true">
        {Array.from({ length: 34 }, (_, i) => (
          <span
            key={i}
            style={{
              height: 3 + Math.min(1, levels[i + levels.length - 34] || 0) * 31,
            }}
          />
        ))}
      </div>
      <div className="transcript" aria-live="polite">
        {f?.partial || "Your transcript will appear here."}
      </div>
      <footer>
        <button onClick={cancel}>
          <X />
          Cancel
        </button>
        <i />
        <button className="primary" onClick={finish}>
          <Check />
          Finish dictation
        </button>
      </footer>
    </div>
  );
}
