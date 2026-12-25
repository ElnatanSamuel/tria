# Tria provider benchmarks

**Decision for the beta.** Demonstrate the savings on a test-log review. Hold off on an average token, cost or speed claim until the workload mix and repeated trials support one.

## Live pilot · Tria 0.8.0-beta.2 · macOS

The [live harness](../tests/bench-live.mjs) created a disposable pricing function and ran 121 Node tests. Only test 61 failed. The function excluded the threshold of 2,500 cents. A correct answer had to give the test number, amount and corrected operator `>=` in JSON. The model diagnosed the bug without editing files.

Each provider received two fresh read-only requests, baseline first. The first used Tria's standard handoff without compaction. The second condensed passing TAP records and preserved the failure. Both included the implementation and requested no tools. This isolates a change inside Tria. It does **not** compare Tria with launching a provider directly.

| Provider and model | Variant | Input | Cached input | Output | Total | Time | Check |
|---|---|---:|---:|---:|---:|---:|---|
| Codex · gpt-6.3-astra | Baseline | 19,302 | 0 | 20 | 19,322 | 6.192 s | Pass |
| Codex · gpt-6.3-astra | Compact | 14,048 | 0 | 20 | 14,068 | 6.580 s | Pass |
| Antigravity · gemini-helium-high | Baseline | 19,271 | 0 | 670 | 19,941 | 7.387 s | Pass |
| Antigravity · gemini-helium-high | Compact | 13,279 | 0 | 892 | 14,171 | 6.638 s | Pass |
| Claude Code via configured gateway | Both | — | — | — | — | — | HTTP 403, insufficient balance |

- **Codex** used 5,254 fewer input tokens (27.2%). Its compact run took 388 ms longer.
- **Antigravity** used 5,992 fewer input tokens (31.1%). Output grew by 222 tokens. Total usage fell 28.9%.
- The outgoing prompt fell from 16,067 to 1,600 UTF-8 bytes. Provider instructions and processing explain why prompt bytes and reported usage must be measured separately. No tool events were observed on the four successful requests.
- Claude has no usable comparison. Do not count missing usage as zero. The direct API connector was added after this pilot and has no live result here.

One pair per model, a fixed order and a log with many passing tests favor this demonstration. No cost, general latency or typical coding savings can be inferred. The figures above are transcribed from the pilot. Provider versions, defaults and test runner formatting can change.

## Reproduce from the repository root

Run the offline checks first. The second command also times cold and warm snapshots. Keep the saved TAP log outside the indexed tree when timing it.

```sh
node tests/bench-live.mjs
node tests/bench-context.mjs < results.tap
```

Generate `results.tap` with `node tests/run.mjs > results.tap` after building. Each live command below consumes two provider requests, potentially billable. Only use the gateway flag after checking the configured route.

```sh
node tests/bench-live.mjs --live codex
node tests/bench-live.mjs --live agy --reverse
node tests/bench-live.mjs --live claude --gateway
node tests/bench-live.mjs --live codex --tools
```

The `--tools` variant moves the code into a file with a per-run verification marker. The answer must include that marker. The offline fixture has been checked. Live tool-assisted runs remain outstanding. Native agents choose their own internal calls, so compare whole-task usage and keep the number of observed events alongside each measurement.

## Next experiment

1. Prepare 20 tasks across log review, ordinary short questions, multi-file diagnosis, code changes and interrupted handoffs. Include tasks where compression should make little difference. The current script covers only the seeded diagnosis and its file variant.
2. Fix the provider, model, effort, repository revision, permissions and test oracle. Run each condition at least three times, alternating order. Reset the workspace and thread each time. Record cache reads and writes separately. Never upload private fixtures by default.
3. Compare compact and baseline Tria first. For a claim about switching from a native CLI, add a separate native run with identical source, request and permissions.
4. Record pass rate, incorrect answers, refused and failed requests, median elapsed time, input, output, cache, total and cost where pricing is known. Check code changes by running independent tests. Keep failures in the denominator. Separate providers and workload classes.
5. Calculate input reduction as `100 × (baseline − compact) / baseline`. Report regressions and missing measurements. Reject a savings claim if correctness falls or evidence is lost. Retain numeric records and fixture revisions without credentials or user conversations.

See the [product assessment](product-assessment.md) for how this informs the roadmap.
