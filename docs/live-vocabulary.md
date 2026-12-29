# Live vocabulary

This automation targets `banana-suisei/hololive-dictionary` on `main`. Live terms are included in both combined exports and the three standalone `--live.txt` exports. The standalone files start empty. Reimporting an updated file may leave previously imported words in a local IME. Remove the older imported dictionary first if necessary.

## Enable the fork

1. Review the code and regeneration changes before putting them on the fork's default branch. Keep the fork's Actions workflows enabled. The scheduled jobs and manual dispatches check the repository and branch before running.
2. In **Settings → Actions → General → Workflow permissions**, keep the default read-only and enable **Allow GitHub Actions to create and approve pull requests**. The publisher creates or refreshes a PR. It never approves or merges one. Allow the bot to push cleanup commits to `main` and update the reserved `automation/live-vocabulary` branch. A protected branch may reject a push. The workflow does not bypass protection.
3. In **Settings → Secrets and variables → Actions**, add a dedicated repository secret named `DEEPSEEK_API_KEY` with access to [DeepSeek Search](https://api-docs.deepseek.com/guides/search/) and chat completions. Use a provider-side budget if available. Keep the key out of variables, files, prompts, issues and PRs. Removing the secret stops research. Cleanup is independent.
4. In **Actions**, run **Weekly live vocabulary research** on `main` with **dry_run** checked. Inspect the job summaries for coverage, rejected proposals and the review table. A research preview uses billable API calls and stores the validated candidate file for one day. It writes neither branches nor PRs. Preview **Daily live vocabulary cleanup** separately. Uncheck **dry_run** for a manual write.
5. Review the next PR, including the diff and evidence links. Approve the validation workflow run if GitHub requests it. Verify readings, safe content, actual participation, event identity, and final dates before merging. Do not edit the bot branch directly. Use the exclusions file on `main` for persistent rejections.

| Workflow | JST | Behavior |
|---|---|---|
| Weekly research | Monday 04:17 | Search, validate, refresh a single review PR or close it if empty |
| Daily cleanup | Every day 03:17 | Direct commit for expired associations, permanent duplicates, history aging and regenerated files |
| Validation | Push to main or PR | Type check, offline tests and reproducible build |

Both scheduled workflows share a concurrency group. A changed default branch aborts publication. Rerun against the latest commit. If the baseline check fails, regenerate and review stale exports separately. Scheduled times are targets. Removal occurs at the first successful cleanup on or after the expiry date.

## Configuration

Optional Actions **variables** may lower the per-run ceilings. Values must be positive integers.

| Variable | Default and maximum |
|---|---:|
| MAX_SEARCHES | 250 |
| MAX_INPUT_TOKENS | 1000000 |
| MAX_OUTPUT_TOKENS | 100000 |
| MAX_CANDIDATES | 200 |

`DEEPSEEK_MODEL` defaults to `deepseek-flash` and also accepts `deepseek-v4-pro`. The controller reserves input bytes plus framing and up to 4,096 output tokens before a call and reconciles provider usage afterward. Failed calls retain their reservations. The research and review jobs have 50 and 10 minute timeouts. Incomplete batches are reported. A run with failures and no usable proposals fails without changing the rolling PR.

## How terms are selected

The roster comes from active JP, DEV_IS, EN and ID entries in the source dictionary. Keep member flags current. Group records, staff and HOLOSTARS are excluded. Studio STELLAR and 星街すいせい also have a dedicated search. The controller plans Japanese, English and Indonesian queries for individual members and shared events, covering the previous week, ongoing activities and the next calendar month. It revisits known event names for schedule changes. Coverage depends on public indexed evidence. The workflow does not watch streams or transcribe audio.

The controller reads bounded search excerpts. Each proposed spelling must occur in a supplied record. Primary sources outside hololivepro.com, hololive.tv and cover-corp.com require a second hostname with matching evidence. Check that sources are genuinely independent. End dates require a record containing the date. Missing readings or weak evidence may cause valid vocabulary to be skipped. Uncertain readings are listed separately in the summary.

- Keep distinctive, difficult-to-convert names, songs, hashtags and expressions. Routine streams and repeated mentions do not extend existing terms. A new qualifying event can add an independent expiry.
- Use the last performance, broadcast, competition, campaign end or order closing date as appropriate. When a stream or radio show has only a scheduled date, use it. For confirmed cancellations use the announcement date. Corrections go through review.
- Dates are JST calendar dates in `YYYY-MM-DD`. The expiry is one calendar month after the end, clamped to the last valid day. If the end is unknown, store `null` and use the original collection date. January 31 becomes February 28 or 29. Rediscovery does not reset collection.
- Compare normalized reading and spelling with permanent sources and live entries. Keep alternate readings. The last remaining event controls when a term disappears. Promotion recommendations require three distinct occurrences spanning at least 60 days. Only a human edits the permanent dictionary.

## Files

| File in src | Role |
|---|---|
| live-vocabulary.json | Reviewed terms and event associations. See [the schema](../scripts/vocabulary/schema.ts) |
| live-vocabulary-upcoming.json | Far-future event leads for subsequent searches, excluded from IME output |
| live-vocabulary-history.json | Hashes of retired terms and events plus occurrence and retirement dates, pruned after 180 days |
| live-vocabulary-exclusions.json | Human-maintained list of rejected reading and spelling pairs |

Example exclusion file

```json
[
  { "word": "架空ライブ", "reading": "かくうらいぶ", "expiresAt": null },
  { "word": "架空フェス", "reading": "かくうふぇす", "expiresAt": "2027-05-01" }
]
```

Exclusions filter proposals. Remove any already accepted entry separately through review. Expiry and history pruning change the current files. They do not erase public Git history.

## Security boundaries

Only the trusted controller step receives the provider key. It sends authenticated requests to two fixed DeepSeek endpoints and rejects redirects. Queries are built from trusted repository data. No local process fetches a URL provided by the model or a search result.

Each batch starts a new Pi SDK worker with an empty environment, Node permissions, no tools, no extensions and no persisted session. It can read its entry point and installed modules. It has no network, child process or file write permission. The controller accepts one exact transcript over standard I/O. It validates structured results against the supplied records, computes dates and discards raw material. A separate job reads a short-lived JSON artifact and the two pending data files. The publisher never executes the PR branch and limits writes to fixed paths. Only trusted jobs on the fork's default branch can publish.

An injected page can still influence a model's suggestions. Validation cannot establish the meaning of a date, detect all sensitive text or verify a reading. Human review remains essential. Protect the default branch, review workflow and dependency changes, and rotate any key suspected of exposure. The trusted controller and its dependencies run with the provider credential. Treat changes to those files as security-sensitive.

## Local checks

Use Node 26.13.0 as in CI. These commands use no provider credentials.

```sh
npx --yes yarn@1.22.22 install --ignore-scripts --frozen-lockfile
npm test
npm run generate
git diff -- dictionary WORD_LIST.md
```

`npm run vocab:cleanup` rewrites the local live list and history using today's JST date. Run `npm run generate` afterward. Generation is reproducible from committed data and never silently reinterprets expiry using the build machine's date.
