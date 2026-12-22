import { useEffect, useState } from "react";
import type { StudioCall, StudioSnapshot } from "./studioTypes";

export function RouteSelect({
  studio,
  call,
  cli,
  model,
  effort,
  onChange,
  disabled,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  cli: string;
  model: string;
  effort: string;
  onChange: (next: { a: string; model: string; effort: string }) => void;
  disabled?: boolean;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [efforts, setEfforts] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);

  const selectedCli = cli || studio.available[0] || "";

  useEffect(() => {
    if (!selectedCli || !studio.available.includes(selectedCli)) {
      setModels([]);
      return;
    }
    let alive = true;
    call<{ ids: string[] }>("models", { agent: selectedCli })
      .then((res) => {
        if (alive) setModels(res?.ids || []);
      })
      .catch(() => {
        if (alive) setModels([]);
      });
    return () => {
      alive = false;
    };
  }, [selectedCli, studio.available.join(",")]);

  useEffect(() => {
    if (!selectedCli || !studio.available.includes(selectedCli)) {
      setEfforts([]);
      return;
    }
    let alive = true;
    call<{ levels: string[] }>("efforts", { agent: selectedCli, model })
      .then((res) => {
        if (alive) setEfforts(res?.levels || []);
      })
      .catch(() => {
        if (alive) setEfforts([]);
      });
    return () => {
      alive = false;
    };
  }, [selectedCli, model, studio.available.join(",")]);

  const modelOptions = [
    ...new Set(
      [
        studio.choices[selectedCli],
        ...(studio.recent[selectedCli] || []),
        ...studio.workflows.flatMap((w) =>
          w.steps.filter((s) => s.a === selectedCli).map((s) => s.model),
        ),
        ...models,
        model,
      ].filter((x): x is string => Boolean(x)),
    ),
  ];

  const effortOptions = [
    ...new Set([...efforts, effort].filter((x): x is string => Boolean(x))),
  ];

  return (
    <div className="studio-route">
      <select
        className="studio-select"
        aria-label="CLI"
        disabled={disabled}
        value={selectedCli}
        onChange={(e) => {
          const nextA = e.target.value;
          const nextM = studio.choices[nextA] || "";
          const key = JSON.stringify([nextA, nextM]);
          setCustom(false);
          onChange({
            a: nextA,
            model: nextM,
            effort: studio.efforts[key] || "",
          });
        }}
      >
        {studio.available.map((a) => (
          <option key={a} value={a}>
            {a === "free" ? "Custom Gateway" : a}
          </option>
        ))}
        {cli && !studio.available.includes(cli) && (
          <option value={cli}>{cli} (unavailable)</option>
        )}
      </select>

      <div className="studio-route-model">
        {custom ? (
          <input
            className="studio-input"
            aria-label="Custom model ID"
            placeholder="Model ID (empty = default)"
            disabled={disabled}
            value={model}
            onChange={(e) => onChange({ a: selectedCli, model: e.target.value, effort })}
            onBlur={() => {
              if (!model) setCustom(false);
            }}
          />
        ) : (
          <select
            className="studio-select"
            aria-label="Model"
            disabled={disabled}
            value={model}
            onChange={(e) => {
              if (e.target.value === "__custom__") {
                setCustom(true);
                return;
              }
              const nextM = e.target.value;
              const key = JSON.stringify([selectedCli, nextM]);
              onChange({
                a: selectedCli,
                model: nextM,
                effort: studio.efforts[key] || "",
              });
            }}
          >
            <option value="">Default model</option>
            {modelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value="__custom__">Enter custom ID…</option>
          </select>
        )}
      </div>

      <select
        className="studio-select"
        aria-label="Effort"
        disabled={disabled}
        value={effort}
        onChange={(e) => onChange({ a: selectedCli, model, effort: e.target.value })}
      >
        <option value="">Default effort</option>
        {effortOptions.map((lvl) => (
          <option key={lvl} value={lvl}>
            {lvl}
          </option>
        ))}
      </select>
    </div>
  );
}
