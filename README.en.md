# dsh-im-bridge · QQ ⇄ DeepSeek Harness

![Workbench](docs/screenshots/01-overview.png)

Connect DeepSeek Harness to QQ. NapCat (OneBot 11) carries QQ messages; the DSH Session thinks, remembers, and calls tools. This is not a separate web chat box: the same character, memory, schedule, media capabilities, and operation receipts follow the conversation into QQ.

Current snapshot: **1.63.0-rc.36**. Chinese: [README.md](README.md).

Quick start (Chinese): [docs/quickstart.md](docs/quickstart.md) · Feature guide (Chinese): [docs/feature-guide.md](docs/feature-guide.md) · API and voice presets (Chinese): [docs/api-workflows.md](docs/api-workflows.md).

> This repository contains plugin source and public assets only. QQ login caches, API keys, personal voice samples, runtime data, `napcat/`, and local settings are not committed.

---

## What it is

- **QQ is the mouth, not a second bot**: private chat, groups, quotes, forwards, voice, stickers, and pokes enter one DSH task chain.
- **One character**: persona, memory, mood, learning, schedule, and tool results are scoped by account/persona/chat; private content is not automatically shared to groups.
- **Verifiable**: a send API accepting a message is not proof the recipient read it. Images, voice, video, and schedule steps are recorded by real receipts; failures cannot be disguised as completion.
- **Desktop and phone are different**: desktop can use local models, ComfyUI workflows, and desktop control; phone uses the API route and cannot run desktop-local models or Windows control.
- **Costs are visible**: model usage, media wallets, points, voice, and video sources are shown separately. Balance awareness is read-only: it will not recharge for you or set a hard spending cap.

---

## Features

### Conversation and groups

| Capability | Behavior |
|---|---|
| Private chat | Direct replies; line breaks are preserved; the character decides when to split into multiple messages |
| Groups | Silent by default; it reacts only when @-mentioned or inside an observation window, and may still choose `[skip]` |
| Quotes / forwards | Reads quoted messages and merged-forward text/images; says when content cannot be read instead of inventing it |
| Voice input | QQ voice goes through transcription and becomes a user message; transcription failure is stated plainly |
| Stickers / pokes | Sticker semantics and poke events are handled; `[表情包:name]` and `[表情包:search keywords]` are supported |
| Media | Images, stickers, voice, video, and forwarded QQ content can enter context; unreadable attachments are not claimed as seen |
| Failure handling | When an image or voice fails to send, the character explains it in her own words next turn; if delivery may have succeeded, it checks before resending |
| Proactive messages | Time window, frequency, daily quota, and idle threshold are configurable; “busy / good night / stop” pauses follow-ups until the user speaks again |
| Private follow-up | A new private message can interrupt an in-flight turn and be merged into the next turn; groups keep their multi-user boundary and do not interrupt each other |

### Persona, memory, and growth

| Capability | Behavior |
|---|---|
| Self layer | Starts blank; supplied with meme references, human dialogue samples, and real experience; personality grows through interaction |
| Cosplay layer | A persona card can define name, address, tone, gestures, and reference images; cards can be swapped or empty |
| Memory | People, shared topics, and events are separated by context; summary + local retrieval, no vector database required |
| Journal and learning | The character chooses when to write a journal; it records actual use, feedback, and what was learned |
| Persona growth | With enough interaction, short-term observations are kept; after monthly archival they can become long-term settings and be rolled back |
| Isolation | Memory is read by account, persona, and conversation scope; private content is not automatically exposed to groups |

### Schedule and initiative

| Capability | Behavior |
|---|---|
| Plan vs execution | Schedules distinguish `planOnly` from actual execution; the user's current request wins over an automatic slot |
| Real actions | A schedule can bind group chat, drawing, browsing, listening, social, writing, or digital-life capabilities; completion is recorded by tool/send receipts |
| Concrete activity | Each generated schedule window keeps at least one concrete activity with a goal and duration; all-rest/all-sleep windows are left alone |
| Ordinary chat | Ordinary chat only records interaction; it does not cancel a running schedule. An explicit request, `/stop`, or disabling execution pauses it |
| Resume | Automatic resume only matches a task in its current slot; old tasks do not run in a new slot. Explicit `resume` is not restricted |
| Sleep | Sleep-window inbound messages follow the sleep policy rather than being forced into a normal turn |

### Images, voice, video, and music

| Capability | Behavior |
|---|---|
| Seeing images | Images, stickers, and screenshots enter the vision path; when needed they are first saved as attachments so a raw base64 reference is not lost |
| Drawing vs photos | “Draw ...” uses the hand-drawing flow (canvas, sketch, color, export); “photo / selfie / take a picture” uses AI image generation |
| Image generation | API image generation, RunningHub AI apps/workflows, and local ComfyUI; persona reference images can be used |
| Voice | Edge/SAPI, Breeze TTS 2, MiniMax, RunningHub, local vLLM-Omni, and custom HTTP TTS; emotion can follow content |
| Singing | Breeze short-form singing is experimental; melody and long songs are not guaranteed; RunningHub singing is billed by workflow |
| Music understanding | A NetEase song shared in QQ can be fetched; waveform, spectrum, tempo, and key candidates are produced locally |
| Video | Bilibili and similar videos can provide sampled frames, subtitles, and some platform metadata; full audio parsing and model quality are not guaranteed |

### Tools, devices, and permissions

| Capability | Behavior |
|---|---|
| Browser | A real independent browser: navigate, click, fill forms, screenshot, read subtitles |
| Desktop | Windows input and screenshots; observe before acting; window coordinates do not cross devices |
| Phone | Runs through DSHBox / Companion; final permission is confirmed by the phone OS |
| Permission ledger | Each operation is bound to a real target and parameter fingerprint; a permission is single-use and cannot be replayed against another target |
| Long-term trust | `fullTrust` can disable permission prompts; payment, privacy/credentials, login, deletion, and system security keep their boundaries |
| Panel session | The panel reuses the owner's persona, memory, and permission ledger without forwarding through QQ |
| Operation record | Requests, prompts, model/tool calls, media artifacts, QQ sends, and read-back evidence can be correlated |

### QQ Zone and social features

- QQ Zone browsing, posting, image attachment, and comment replies have separate switches; read-only use is possible.
- Actions record submission and read-back. Read-back is not proof the other person read it.
- Non-official QQ interfaces are unstable and carry account risk. Enable only what you need; do not turn everything on by default.

### Balance, cost, and reliability

| Capability | Behavior |
|---|---|
| Balance awareness | Queries chat, image, speech, and video accounts separately; currencies, points, and quotas are shown separately, never added or converted |
| Low-balance state | Below the amount threshold, owner private chat carries the current balance every turn; the first dip and a recovery each alert the bot once; turning off change alerts does not remove the every-turn balance state |
| Startup cache | The balance snapshot warms in the background after startup and retries on failure; the panel does not stay “not queried” after every restart |
| Cost estimate | Chat token cost uses the built-in DeepSeek price estimate; media wallets/points and actual invoices are separate; the provider invoice is authoritative |
| Delivery reliability | Outbox, QQ receipts, read-back checks, and failure explanations; an accepted send API call is not proof of delivery |
| Context budget | Prompt budget, deduplication, and pruning keep long chats from inserting all history into every request |

### Management panel

- Account/connection, persona, memory, schedule, voice, image/video, device sync, operation records, backups, and logs.
- A panel test chat does not go through QQ; it shares character configuration but never impersonates a real QQ message.
- Separate phone and desktop profiles can be stored; the same plugin can switch the active device offline.

---

## Cost

### Summary

- **The plugin is free**: MIT licensed, no subscription, no built-in markup.
- **QQ / NapCat / DeepSeek Harness**: the software itself is free; costs are hardware, electricity, and your own account risk.
- **Metered services are models and media**: chat models, image generation, video, speech synthesis, speech recognition, and some web/search services.
- **A local route can have zero API cost**: local chat, local TTS, and local ComfyUI consume electricity and hardware only; quality is not guaranteed to match cloud services.
- **Balance awareness is not a spending cap**: it only reads and informs. It does not auto-recharge, stop a model, or decide whether to continue generating.

### By capability

| Item | Default/optional source | Billing unit | When it costs | Notes |
|---|---|---|---|---|
| Chat model | DeepSeek official, DSH account, any compatible API, local model | Input tokens, cached tokens, output tokens | Every model reply, tool call, proactive message, summary/vision sub-call | Local models have no API token charge; unit prices depend on the provider |
| Image generation | RunningHub points/API wallet, local ComfyUI, other image APIs | Per task/points/wallet balance | Generation, editing, reference images, failed retries | Points and API wallet are separate; never added or converted |
| Video generation | RunningHub, other video APIs, local ComfyUI | Per task/points/wallet balance | Generation, retry, extension, export | Different workflow nodes consume differently |
| Speech synthesis | Edge/SAPI, Breeze official, MiniMax, RunningHub, local vLLM-Omni, custom HTTP | Characters/request/plan/points | Each voice message, singing, emotion re-record | Local synthesis only consumes power; official APIs bill separately |
| Speech recognition | Local audio model, third-party ASR | Audio duration/request | Each QQ voice message, long audio transcription | Local recognition has no API fee |
| Image/video understanding | Chat model, vision model, local vision model | Model tokens or local compute | Looking at images, video sampled frames, subtitles | A tool result read back may add tokens |
| Web/search/browser | Local browser, site APIs, third-party APIs | Model tokens; occasional site API fee | Search, opening pages, screenshot understanding | The browser itself is free; model reading costs tokens |
| QQ / NapCat / DSH | Local software | No software subscription | Running, device, electricity | Non-official QQ interfaces carry account risk |
| Storage | Local disk | No cloud storage fee | Memory, media cache, logs | Data stays local by default |

### What one ordinary conversation contains

```text
User message + memory/persona/schedule context
        ↓
chat-model input tokens + cached tokens
        ↓
model output tokens (may include tool calls)
        ↓
tool results go back to the model (may add another token round)
        ↓
QQ send (no fee)
```

Therefore:

- **Chat only**: mostly one or more chat-model token rounds.
- **Chat + search/web reading**: chat tokens + tool-result read-back tokens; the browser is free.
- **Chat + image understanding**: chat tokens + vision sub-call tokens; image preprocessing is local.
- **Chat + image/voice/video**: chat tokens + the corresponding media account's points/wallet; failed retries may also consume.
- **Proactive messages / schedule execution**: billed like normal model calls; the schedule itself is not a free action.
- **Groups**: each trigger is still a model turn; a larger group is not cheaper, and longer context may cost more.

### Panel estimate vs invoice

- The panel's chat cost is an **estimate** based on the plugin's built-in DeepSeek token prices and daily usage. After changing providers or provider price changes, it may not match the invoice.
- Image/voice/video points and wallets come from the corresponding service API. Points, API wallet, and legacy RH coins are separate; no exchange-rate conversion.
- Media balances and model token costs are separate ledgers and cannot be added into one “total balance”.
- Actual charges, grants, exchange rates, taxes, and plan discounts are determined by the provider console/invoice.
- Low, unknown, or timed-out balance does not mean zero. The plugin does not infer “how many generations remain”.

### How to control cost

1. **Prefer local where possible**: local chat, local TTS, and local ComfyUI avoid API fees; verify hardware and quality first.
2. **Match model to task**: use a cheaper/faster model for ordinary chat and raise the level only for complex work. The intelligence level affects token consumption.
3. **Compress context**: prompt budget, deduplication, and on-demand memory retrieval avoid inserting all history every turn.
4. **Limit initiative**: proactive messages, schedule execution, group observation, and media sharing each have switches/frequency/daily quotas. Turning off what you do not need is the biggest saving.
5. **Limit media**: image, video, voice, and singing have separate switches and quotas. Confirm failed retries instead of letting failed jobs loop.
6. **Separate sources**: do not mix API and local costs; do not treat RunningHub points and API wallet as one balance.
7. **Read the invoice, not only the panel**: the panel is for anomalies and trends; the provider invoice is authoritative.

### Limits of saving

- Local models are free but may be slower, less capable, and VRAM-hungry; cloud-level quality is not guaranteed.
- Caching and context pruning reduce tokens but cannot make a long chat free.
- Balance awareness will not block paid calls. If you need a hard stop at a low balance, set a budget/limit on the provider side or disable the capability.
- Trials, grants, plans, and exchange-rate changes are outside the plugin's control.

---

## Installation

### Requirements

- **DeepSeek Harness** installed
- **NapCat** installed with OneBot 11 WebSocket server enabled
- A QQ account that can log in (a secondary account is recommended)
- Optional: local model, ComfyUI, Breeze/MiniMax/RunningHub, or other media services

### Install the plugin

```sh
dsh plugin --profile <your-profile> add /path/to/this/repo
```

You can also reference this repository as a bundle in the profile's `cordis.patch.yml`. The repository root is the plugin source; `cordis.patch.yml` is the base insertion config.

The repository root uses the desktop identity. Generate a separate mobile bundle; see [platform installation](docs/upgrade-rc36.md). Keep existing host profiles and machine-local overrides during upgrades.

### First setup

1. In “Account & Connection”, enter the NapCat WebSocket URL and access token; confirm QQ is logged in and the bridge is connected.
2. In “Contacts & Permissions”, add your own QQ to the allowlist and set it as owner; add group allowlists as needed.
3. In “Connections & Pairing”, choose chat, image, voice, and video sources separately. Confirm workflow inputs/outputs for local workflows.
4. Send an ordinary private message and check receive, model reply, queue, and QQ send receipt; then test image/voice media.
5. Enable QQ Zone, Bilibili comments, desktop/phone control separately. Do not enable everything at once.

After updating source, **fully restart the DSH backend**. Refreshing the panel does not load new backend modules. Keep your data directory, connection settings, and keys before upgrading.

---

## Data and privacy

- Settings, memory, schedules, logs, and media caches stay on the local machine by default and are not uploaded to a plugin cloud.
- The exact path depends on the DSH data directory. A portable build may place caches on another disk; verify the running directory before upgrading.
- The repository contains no QQ cookies, API keys, personal voice samples, chat history, or runtime logs.
- When using third-party model/media APIs, relevant text, images, or audio are sent to that service under its terms. What is uploaded depends on the source you choose.
- Do not commit `settings.json`, `state.json`, `napcat/`, `assets/voice-recipes/`, `assets/sfx-samples/`, or keys to a public repository.

---

## Known limitations

- One bot QQ account at a time; multi-account deployments need separate instances.
- Some capabilities are Windows-leaning: hidden NapCat launch, desktop control, SAPI fallback voices.
- Speech recognition, image generation, video, and some search require third-party keys or local services.
- Video understanding depends on sampled frames, subtitles, audio tracks, and model capability; full parsing is not guaranteed.
- Memory is “summary + local retrieval”, not a vector database; it may misunderstand or omit.
- Group schedule execution and cross-app screen reading depend on platform/OS permissions and may not behave identically on every device.
- Non-official QQ interfaces carry account risk; NapCat/QQ updates may change behavior.
- “Send succeeded” only means the protocol endpoint accepted it; read-back is not proof the other person read it.

---

## Recent versions

### 1.63.0-rc.36

Fix idle schedule resumption, local sticker image input, platform package identities, stale UI cache versions and per-unit wallet alert deduplication. Add a public lexicon asset, machine-local media overrides and hashed platform bundles. See [platform installation and migration](docs/upgrade-rc36.md).

### 1.63.0-rc.35

- **Persistent balance awareness**: below the amount threshold, owner private chat carries the current balance every turn; the first dip and a recovery each alert the bot once.
- **Startup balance warm-up**: the snapshot is loaded in the background after startup with retries; the panel no longer shows “not queried” for a long time after restart.
- **Separate ledgers**: chat, image, speech, and video are separate; RunningHub points/API wallet are not mixed; unknown billing source is not treated as depleted.

### 1.63.0-rc.31

- **Schedules execute**: each generated schedule window keeps at least one concrete activity; all-rest/all-sleep windows are left alone.
- **Ordinary chat does not cancel schedules**: ordinary chat only records; an explicit request, `/stop`, or disabling execution pauses.
- **Resume is slot-bound**: old tasks do not run in a new slot.

### Earlier

- Private in-flight interruption, image attachment handling, vision sub-calls with thinking disabled to save tokens, sticker preservation, QQ forwards, and delivery read-back fixes.

See commit history for the full changelog.

---

## Development and verification

```sh
npm run check
```

The source package ships a syntax and entry-point check covering every JavaScript module and inline script in the package. The development working copy's automated tests are not included in this source release. Real QQ, paid models, and media services still need verification on a logged-in device. The source release omits personal voice recipes, recordings, caches, and font slices without a clear license; this does not affect basic chat or task flows, but voice effects that depend on personal samples need your own setup.

Third-party sources and licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

MIT. See `THIRD_PARTY_NOTICES.md` for third-party components, data, and licenses.
