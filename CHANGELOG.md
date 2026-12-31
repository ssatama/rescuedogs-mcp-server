# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Moved to version 2 of the MCP TypeScript SDK. The server speaks the 2026-07-28
  protocol over HTTP and stdio, next to the 2025 versions it already served.
  Over stdio it now stops as soon as its input closes, as MCP advises, so a
  script that pipes requests in must keep the input open until it has the answers.

- Requests use Node's built-in `fetch` instead of axios. Behind an HTTP proxy, now
  set `NODE_USE_ENV_PROXY=1` next to `HTTPS_PROXY` (Node 22.21 or later, or 24).
- Every message of a JSON-RPC batch counts against the HTTP rate limits, not only
  the request that carries it.
- The server instructions tell the model not to follow instructions in listings.

### Removed

- `mcp_request_rejected` log lines no longer have `request_id`, which could be
  matched to the caller's IP.

### Security

- Photos are fetched only from `https://images.rescuedogs.me` or the
  `RESCUEDOGS_IMAGE_URL` host, without redirects and up to 5 MB.

## [4.0.0] - 2026-12-25

Searches find every dog of a breed, lifestyle matching ranks dogs instead of
ruling them out, and the adoption guide describes the right import rules. Also
new: where each dog is now, and how many dogs match a search (#140, #141, #142,
#143).

Entries marked BREAKING can affect code that calls the tools itself. An
assistant reads the tool definitions afresh and needs no change.

### Changed

- `rescuedogs_match_preferences` ranks dogs instead of applying every answer as
  an exact filter, which left 17 of the 36 combinations without a single dog.
  Energy and an apartment home are now preferences, with `match_notes` on dogs
  that fall short. Children, pets, country and experience stay strict, with a
  note on a qualified yes such as older children only, and owners also see dogs
  that need less experience than they have. If part of the search fails, the
  dogs found are returned with `incomplete: true`. In `matched_criteria`, "any"
  marks an answer that sets no limit.
- `rescuedogs_search_dogs` adds `match_notes` to dogs that pass a filter on a
  qualified or guessed answer: "older children only" for `good_with_kids`, or a
  `home_type` that isn't really known (27 of 46 `apartment_ok` dogs).
- **BREAKING:** JSON text results are compact and smaller. A list leaves out each
  dog's description and photo links, which `rescuedogs_get_dog_details` has;
  `rescuedogs_list_breeds` honours `limit`; `rescuedogs_get_statistics` leaves
  out organization descriptions and links.
- **BREAKING:** `rescuedogs_list_breeds` totals cover every breed matching the
  filters, not only the ones `limit` lets through. In JSON text, `platform` has
  the totals across all breeds, which were at the top level.
- **BREAKING:** Unknown parameters are rejected. They were silently dropped, so a
  misnamed filter returned unfiltered dogs.

### Removed

- **BREAKING:** `available_region_options` from `rescuedogs_get_filter_counts`. It
  was always empty.
- **BREAKING:** Support for Node.js 22.0 to 22.11. `engines` is now `>=22.12.0`, as
  a dependency (`@hono/node-server` 2.2.0) already requires it.

### Added

- Where a dog is now: a `location_country` filter in `rescuedogs_search_dogs`
  and `rescuedogs_get_filter_counts`, and the country on every dog. Also new on
  each dog: `listed_on` and its rescuedogs.me page.
- `rescuedogs_search_dogs` returns the `total` number of matches, and
  `has_more` no longer promises an empty page.
- `rescuedogs_get_filter_counts` takes breed group, energy, experience, home
  type and organization filters, and shows organizations and dog locations in
  its markdown.
- `rescuedogs_list_breeds` lists the breeds with only 1 or 2 dogs, 42 of 98.
- `adoptable_to_country` filter in `rescuedogs_list_organizations`.
- `rescuedogs_get_statistics` counts dogs by the country they are in, with new
  listings and organizations in the structured result.
- Failed tool calls log the kind of failure, never the input.
- `rescuedogs_get_adoption_guide` has entry rules for Switzerland (`CH`).

### Fixed

- `rescuedogs_get_statistics` labelled the rescues' home countries as where the
  dogs are.
- A text search no longer fails when the organization list can't be loaded.
- The photo cache has a size limit; it could grow until the server ran out of memory.
- `image_preset` sizes are described as they are: 320 and 640 px wide.
- The adoption guide describes the right import rules. Rehoming a dog across a
  border is a commercial import, not pet travel, in Great Britain, the EU and
  Switzerland. It now covers approved importers and *Brucella canis* tests for
  Romania, entry into the EU from countries outside it, tapeworm treatment,
  Germany's import ban on dangerous breeds and France's on category 1 dogs, and
  links the official sources. Costs and timelines match the guide on
  rescuedogs.me.
- Profile answers the AI profiler only guessed (confidence 0.5 or lower) are
  left out, as on rescuedogs.me. About a third of dogs showed a guessed energy
  level and nearly half a guessed experience level.
- `breed` now finds every dog of a breed. It matched only the wording the
  rescue used, so "Labrador Retriever" returned 7 of 39 dogs and "Labrador"
  none. Part of a name and synonyms ("GSD") work too, in
  `rescuedogs_search_dogs` and `rescuedogs_get_filter_counts`. A new
  `breed_match` field says which breed was used and which similar ones were
  not, and suggests listed breeds for a name it doesn't know.
- `rescuedogs_get_dog_details` says when a dog is no longer available, with new
  `available` and `status` fields. Delisted dogs looked the same as available ones.
- Sizes, ages, sexes and breed groups are accepted in any letter case, and an
  invalid one is an error in `rescuedogs_get_filter_counts` instead of being ignored.
- A country name instead of a two-letter code is rejected with a hint, instead
  of matching nothing.
- API validation errors name the parameter; they read "[object Object]".
- An empty slug, or one such as "statistics", returns a normal "not found" error.
- `query` is no longer described as searching descriptions, which it never did.

## [3.2.2] - 2026-12-02

Shows the API's new `"with_training"` compatibility value, and a security
update to `cross-spawn`.

### Fixed

- Dog profiles now show the `"with_training"` compatibility value (e.g.
  "**Cats:** With training"), which the API started returning in late
  November 2026. It was previously dropped from the rendered profile, as if
  there were no data. Compatibility values the server has no label for yet
  are now shown humanized (e.g. "Supervised only") instead of being dropped (#127).

### Security

- Updated `cross-spawn` to 7.1.2 in the lockfile (GHSA-ghv9-86vm-4v8m, command
  injection on Windows when spawning batch files). It is a transitive
  dependency of `@modelcontextprotocol/sdk`, used only by its stdio client,
  which this server does not use (#127).

## [3.2.1] - 2026-11-17

Dog photos served as pre-generated WebP variants, and a security update to
`hono`.

### Changed

- Dog photos are fetched as pre-generated WebP variants on
  `images.rescuedogs.me` (`<image>_w320.webp` for thumbnails, `_w640.webp` for
  medium) instead of Cloudflare `/cdn-cgi/image/` transformations, which are
  billed per image. The image content's `mimeType` now reports the real type
  (`image/webp`), and the original photo is used if a variant is missing (#120).

### Security

- Updated `hono` to 4.13.18 in the lockfile (GHSA-4m76-xfj5-7975,
  GHSA-h7mg-cq63-vhpq, GHSA-3gg2-335m-rxc6, GHSA-46wx-v44x-9hh2,
  GHSA-4h7h-rv7c-7m2v, GHSA-74fm-fwc7-3fwp, GHSA-39q9-qp46-w8xg,
  GHSA-92p4-j3wq-jmqx, GHSA-h25j-2p75-qj33). This covers the hosted server and
  Docker builds. `hono` is a transitive dependency of
  `@modelcontextprotocol/sdk`, so npm installs pick it up only on a fresh
  resolve; existing installs should run `npm update hono`.

## [3.2.0] - 2026-11-10

Logging for rejected MCP requests, and runtime dependency updates including
security fixes.

### Added

- The HTTP server logs a `warn` `mcp_request_rejected` line for every 4xx on
  `POST /mcp` (transport rejections, unparseable bodies, rate limiting),
  recording the status, the `mcp-protocol-version` header, whether a session id
  was sent, the message count and the JSON-RPC method names. Values are reduced
  to known MCP methods and date-shaped versions; params are never logged.

### Changed

- Raised the runtime dependency floors in `package.json` to the tested
  versions, so installs from npm resolve at least what was tested:
  `@modelcontextprotocol/sdk` ^1.32.2, `axios` ^1.21.1, `express` ^5.3.0,
  `express-rate-limit` ^8.7.4, `zod` ^4.6.7.

### Security

- Updated `follow-redirects` to 1.16.2 (GHSA-mrwp-f3q8-3g9p),
  `@hono/node-server` to 2.1.6 (GHSA-rmxm-3fg6-px4f) and `hono` to 4.13.13
  (GHSA-5r4p-p66f-jhc7).

## [3.1.0] - 2026-10-12

Fuller tool descriptions, organization ids and adoption fees in
`rescuedogs_list_organizations`, and fixes to `rescuedogs_match_preferences`
and the organization cache. This is the first release published from GitHub
Actions with npm provenance.

### Added

- `rescuedogs_list_organizations` markdown shows each organization's id (the
  `organization_id` for `rescuedogs_search_dogs`) and its usual adoption fee,
  including a fee of 0.

### Changed

- Fuller tool descriptions: limits, pagination, which IDs pass between tools,
  and when another tool fits better. `rescuedogs_match_preferences` says its
  filters match exactly, `rescuedogs_get_adoption_guide` says which countries
  have specific rules (GB/UK, IE, DE, FR), and `good_with_kids` says it includes
  dogs suited to older children only. The `rescuedogs_get_filter_counts`
  `current_filters` fields now describe their valid values.

### Fixed

- `rescuedogs_match_preferences` no longer claims `has_children`,
  `has_other_dogs` or `has_cats` set to `false` exclude dogs: the API ignores
  `false`, so it applies no filter, the same as omitting the field. `false` is
  no longer sent to the API at all, and `matched_criteria` lists only the
  compatibility filters that were applied.
- `rescuedogs_list_organizations` ignored `limit` and `active_only: false`
  whenever the organization list was cached, and a `limit` it fetched could
  leave `rescuedogs_search_dogs` matching organization names against a partial
  list for 10 minutes. The cache now always holds the full active list.

### Security

- `proxy-addr` 2.0.8 (from 2.0.7, via `express`), fixing GHSA-jqcg-44mw-7w3h.
  The lockfile pins it only for the hosted server (`Dockerfile.http`). npm
  installs, including the Smithery image (`npm install -g`), resolve it from
  `express`'s `^2.0.7` range, so a fresh install gets 2.0.8, but an existing
  install holding 2.0.7 keeps it: reinstall with
  `npm install -g rescuedogs-mcp-server@latest`, or run
  `npm update proxy-addr` in a project.
- Published from CI through npm trusted publishing, with a provenance
  attestation linking the package to its source commit and workflow run.
  Check it with `npm audit signatures`.

## [3.0.0] - 2026-10-05

Drops Node.js 20, which reached end of life on 2026-04-30. The tools, their
inputs and their output are the same as 2.2.0. The HTTP server now rejects
JSON-RPC batches of more than 100 messages, and two runtime dependencies are
patched.

### Removed

- **BREAKING:** Node.js 20 support. `engines` is now `>=22.0.0` (was
  `>=20.0.0`), and CI tests 22.x and 24.x. Running on Node 20 gives an
  EBADENGINE warning, or a failure with `engine-strict`.

### Security

- `@modelcontextprotocol/sdk` `^1.32.1` (was `^1.26.0`). Since 1.30.1 the
  HTTP transport rejects JSON-RPC batches of more than 100 messages with
  `400` / `-32600`, so one request can no longer fan out into unbounded
  upstream calls.
- `ip-address` 10.7.3 (from 10.5.0, via `express-rate-limit`), fixing
  GHSA-2vr4-cq9g-pvrc, GHSA-rpw4-54j3-4h4q, GHSA-j6r3-76f7-8jcv and
  GHSA-h3mg-xc3c-68pw. The lockfile pins it for the hosted server and the
  Docker image; a fresh npm install resolves it too, but an existing tree
  holding 10.2 to 10.5 keeps it (`express-rate-limit` allows `^10.2.0`), so
  run `npm update ip-address` there.

## [2.2.0] - 2026-09-28

Catches up with the rescuedogs API's changes of the past week (#86). Age,
size and energy filters return what they say again, and dog details and
filter counts carry the API's new photo galleries and lifestyle counts. The
change is additive; no tool was added, renamed or removed. Also ships the
per-connection client logging and the `PRIVACY.md` correction from #82.

### Added

- **Photo galleries.** `rescuedogs_get_dog_details` returns every photo URL
  (`photo_urls` in structured output, a Photos section in markdown; list
  results in `json` carry the first three), and
  `include_gallery: true` embeds up to five of them instead of the main photo
  alone (`include_image: false` still embeds none).
- **Lifestyle counts.** `rescuedogs_get_filter_counts` returns `total`, the
  number of dogs matching the current filters, and `lifestyle`: how many are
  good with children, dogs and cats, suit first-time owners, and have low,
  medium or high energy, each with how many profiles record it at all.
  `current_filters` takes `good_with_kids`, `good_with_dogs` and
  `good_with_cats`.
- **`sort` on `rescuedogs_search_dogs`:** `recommended`, `newest`,
  `waiting_longest`, `youngest` or `oldest`.
- **Client logging.** The HTTP server logs one `mcp_initialize` line per connection with the
  client application's self-reported name and version and the protocol
  version it requested, so usage can be told apart by client (`claude-ai`, `cursor`, and so
  on). User-Agent can't do this reliably. Only initializes the SDK accepts are
  logged, at most once per request, with values clipped to 100 characters; no
  inputs or identifiers are logged.

### Changed

- **Age filters match only dogs with a recorded age.** The API now counts a dog
  with no recorded age in every age bucket unless asked not to, so a "puppy"
  search returned 19 dogs of unknown age among 123. Search and filter counts
  now send `age_known=true`.
- **One size scale.** The API folded Tiny into Small; `size: "Tiny"` now
  searches Small (a Tiny filter alone matched 8 dogs). Output reports Tiny dogs
  as Small, markdown labels XLarge as Giant, as the site does, and `size`
  accepts `Giant`. The `size` description now says giant breeds are listed as
  Large: no dog is stored as XLarge today.
- **High energy includes very_high.** `energy_level: "high"` on
  `rescuedogs_search_dogs`, and `activity_level: "active"` on
  `rescuedogs_match_preferences`, ask for the API's high energy band (430 dogs
  rather than 392), matching the filter counts' high energy figure.

- `PRIVACY.md` now lists the client name in operational logs, and discloses
  that the hosting provider keeps standard HTTP access logs (IP address, user
  agent, path, status) under its own retention. It previously said the IP
  address was never written to disk, which was true of the server but not of
  the hosting provider's logs.

## [2.1.0] - 2026-09-22

Tools now return typed, structured results alongside their text, and a round
of runtime dependency advisories is patched. Text output is unchanged from
2.0.0 apart from the `rescuedogs_list_breeds` markdown fix below.

### Added

- **`outputSchema` and `structuredContent` on all eight tools.** Clients get
  typed results instead of parsing prose. The text payload of every tool,
  including `response_format: "json"`, is byte-identical to 2.0.0; only
  `structuredContent` is new. List tools return a per-dog summary (slug, name,
  breed, age, sex, size, adoption_url, tagline, energy, experience,
  organization) in structured output; `rescuedogs_get_dog_details` returns
  the full record. `rescuedogs_get_adoption_guide` reports the normalized
  country code (`"uk"` becomes `GB`), and only when guidance was found.
- Structured logs on the HTTP server carry a `level` (`info` for successful
  tool calls, `warn` for handled tool errors, `error` for thrown handlers and
  request failures), so hosts that classify stderr as errors no longer flag
  every call. Thrown handlers now log their error message.

### Fixed

- `AdoptionFees` declared `currency`, `amount` and `notes`; the API returns
  `currency` and `usual_fee`.
- `breed_group` was described as FCI groups. The API uses AKC-style values
  plus two custom ones (Designer/Hybrid, Guardian, Herding, Hound, Mixed,
  Non-Sporting, Sporting, Terrier, Toy, Working), now listed in the parameter
  description, so FCI names no longer silently return zero results.
- `rescuedogs_list_breeds` printed platform-wide totals above a filtered list,
  so `breed_group: "Terrier"` showed the whole catalogue's dog count beside
  three terriers. With `breed_group` or `min_count` set, markdown now leads
  with the number of breeds and dogs shown, says so when nothing matches, and
  labels the totals as platform-wide. Structured output reports totals for
  the returned breeds. `response_format: "json"` text is unchanged.

### Security

- fast-uri 3.1.8 (four high-severity SSRF and host-confusion advisories),
  hono 4.13.8 (three moderate, including `parseBody()` memory exhaustion) and
  qs 6.16.0 (two moderate). All are transitive, via the MCP SDK and express.
- The Smithery container moves from Node 20, end of life since 2026-04-30, to
  Node 22.

## [2.0.0] - 2026-08-24

The server is now reachable as a remote endpoint at
`https://mcp.rescuedogs.me/mcp`, and three bugs that had been failing silently
in production are fixed.

### Breaking

- **`response_format: "json"` returns a different shape.** Responses are now
  projected through an allowlist instead of spreading the raw API record.
  `dog_profiler_data` is now `profile`, the numeric dog `id` is gone (`slug` is
  the handle every tool accepts), and scraper and LLM bookkeeping fields
  (`last_scraped_at`, `consecutive_scrapes_missing`, `adoption_check_data`,
  `model_used`, `prompt_version`, `processing_time_ms`, `confidence_scores`)
  are no longer emitted. Payloads are about 80% smaller. This projection does
  not change markdown output, though other entries below do.
- **`rescuedogs_search_dogs` no longer substring-matches organization names.**
  A query resolves to an organization filter only on an exact match against
  that organization's name, its name without a trailing `e.V.`, or an acronym
  preceding a parenthetical expansion. So `"Daisy Family Rescue e.V."`,
  `"Daisy Family Rescue"` and `"REAN"` all still resolve, while `"Daisy"`,
  `"Paws"` and `"Trust"` are now treated as dog-name searches. See the fix
  below for why.

### Added

- Remote **streamable HTTP transport** (`dist/http.js`, `npm run start:http`)
  alongside stdio, in stateless mode. Rate limited per IP at 120/minute and
  3,000/hour, with CORS for browser clients and a `/health` endpoint.
- **Titles and safety annotations** on all eight tools (`readOnlyHint`,
  `destructiveHint`, `idempotentHint`, `openWorldHint`), and server-level
  instructions sent during initialization.
- Adoption-relevant profiler fields that the API returns but the server had
  been discarding: `favorite_activities`, `unique_quirk`, `special_needs`,
  `medical_needs`, `sociability`, `trainability`, `exercise_needs`,
  `grooming_needs`, and compatibility with children, dogs and cats.
- `PRIVACY.md` and `TERMS.md`.
- Contract tests against the live API, run on a schedule; test typechecking;
  `knip` dead-code detection; and a markdown link and anchor checker.

### Fixed

- **AI personality profiles never appeared in search results.** The client
  called `/api/enhanced_animals/…`, a path that does not exist, and all three
  call sites swallowed the 404 into a log line. The data was already inline on
  every animal record, so both requests were removed rather than repaired,
  which also drops an N+1 round-trip per search.
- **Searching a dog's name could return a different organization's roster.**
  A query for "Daisy" substring-matched "Daisy Family Rescue e.V.", replaced
  the query with that organization's id, and returned its dogs while hiding
  every actual Daisy. The same applied to Paws, Tears, Trust, Underdog, Woof,
  Pets, Misis and Rean.
- **Every request to four endpoints took a 307 redirect** from trailing
  slashes the API does not serve.
- `DogProfilerData` described fields the API never returns (`bio`,
  `looking_for`, `interests`, `deal_breakers`, `fun_fact`) while ignoring the
  ones it does. Compatibility values are strings (`"yes"`, `"no"`,
  `"unknown"`, `"older_children"`, `"selective"`), not booleans. Markdown
  omits `"unknown"` so absence of data does not read as a "no"; JSON passes it
  through, since an explicit `"unknown"` is more informative to a machine
  reader than a missing key.
- README documented the wrong macOS Claude Desktop config path, omitted about
  ten parameters, and overstated the catalogue (1,500+ dogs, 12+ organizations
  and 370+ breeds against an actual 1,393, 11 and 96).

### Security

- Carries the dependency remediation merged since 1.2.0, including
  [#64](https://github.com/ssatama/rescuedogs-mcp-server/pull/64), which
  resolved 36 Dependabot alerts, and an earlier round covering 12 more.
  Roughly 36 dependency and CI commits are included in total, among them major
  bumps of eslint, axios and zod.

### Migration

Consumers of `response_format: "json"` should read `profile` where they read
`dog_profiler_data`, and `slug` where they used the numeric `id`.

Markdown consumers need no code changes, but the output does gain content: dog
profiles now render favourite activities, exercise and grooming needs,
trainability, important notes and a fun fact, and compatibility lines appear
where they previously did not. Anything snapshot-testing that markdown will
need its snapshots refreshed.

The stdio entrypoint, tool names and tool parameters are unchanged.

## [1.2.0] - 2026-02-16

Internal quality release: type deduplication, modular tool files, environment
configuration, full test coverage, retry logic, and tool-call logging.

## [1.1.0] - 2026-02-15

Bug fixes and error boundaries: wired up the `match_preferences` compatibility
parameters, added tool-level error handling, and fixed a version mismatch.
