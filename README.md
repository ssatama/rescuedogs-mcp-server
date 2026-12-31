# rescuedogs-mcp-server

[![npm version](https://badge.fury.io/js/rescuedogs-mcp-server.svg)](https://www.npmjs.com/package/rescuedogs-mcp-server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

### Search by lifestyle
![Search demo](demo-1.png)

### Get detailed profiles
![Detail demo](demo-2.png)

MCP server for discovering rescue dogs from European and UK organizations. Search, filter, and get detailed profiles of dogs available for adoption.

Listed in the [Claude Connectors Directory](https://claude.ai/directory/connectors/rescue-dogs).

**Run a rescue or shelter?** [FOR-RESCUES.md](FOR-RESCUES.md) shows how to
publish your own animals the same way, with a working example server.

## Connect

### Claude

Enable **Rescue Dogs** from the
[Connectors Directory](https://claude.ai/directory/connectors/rescue-dogs). No
account or setup needed.

### Remote (any MCP client)

No install. Add the endpoint as a custom connector or remote MCP server:

```
https://mcp.rescuedogs.me/mcp
```

It speaks MCP streamable HTTP, needs no authentication, and is read-only.

### Local (npm, stdio)

```bash
npm install -g rescuedogs-mcp-server
```

Requires Node.js 22.12 or later.

Then add it to your client's MCP config. For Claude Desktop that is
`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS or
`%APPDATA%\Claude\claude_desktop_config.json` on Windows:

```json
{
  "mcpServers": {
    "rescuedogs": {
      "command": "npx",
      "args": ["-y", "rescuedogs-mcp-server"]
    }
  }
}
```

## Available Tools

### rescuedogs_search_dogs

Search for rescue dogs with comprehensive filtering.

```
"Find medium-sized dogs good for first-time owners"
"Show me golden retrievers available to adopt in the UK"
"Find low-energy dogs suitable for apartments"
```

**Parameters:**
- `query` - Text search in dog names and breeds
- `breed` - A breed from `rescuedogs_list_breeds`, part of its name or a synonym
  ("Labrador", "GSD", "Mixed"). `breed_match` in the result says how it was read
- `breed_group` - Filter by breed group: Designer/Hybrid, Guardian, Herding, Hound, Mixed, Non-Sporting, Sporting, Terrier, Toy, Working
- `size` - Small, Medium, Large. Giant breeds are listed as Large; XLarge (also
  accepted as Giant) is rarely used. Tiny is searched as Small
- `age_category` - puppy, young, adult, senior. Matches only dogs with a recorded age
- `sex` - male, female
- `energy_level` - low, medium, high (also matches very_high), very_high
- `experience_level` - first_time_ok, some_experience, experienced_only
- `home_type` - apartment_ok, house_preferred, house_required. Nearly all dogs are
  house_preferred, most of them as a guess. Dogs matching only by a guess say so
- `adoptable_to_country` - ISO country code (GB, IE, FR, DE)
- `location_country` - ISO code of the country the dog is in now
- `organization_id` - Restrict to one rescue (see `rescuedogs_list_organizations`)
- `good_with_kids`, `good_with_dogs`, `good_with_cats` - boolean
- `sort` - recommended (mixes rescues), newest (default), waiting_longest, youngest, oldest
- `limit` (1-50, default 10), `offset` - pagination
- `include_images` - Include dog photos (default: false, max 5 dogs)
- `image_preset` - `thumbnail` (320 px wide) or `medium` (640 px wide)
- `response_format` - `markdown` (default) or `json`

### rescuedogs_get_dog_details

Get full details for a specific dog including AI-generated personality profile.

```
"Tell me about the dog with slug 'buddy-12345'"
"Show me details for Max"
```

**Parameters:**
- `slug` - Dog's URL slug (required)
- `include_image` - Include photo (default: true)
- `include_gallery` - With `include_image`, embed up to 5 photos from the dog's gallery instead
  (default: false). Every photo URL is listed either way
- `image_preset` - `thumbnail` or `medium` (default)
- `response_format` - `markdown` (default) or `json`

### rescuedogs_list_breeds

Get available breeds with counts and statistics. Breeds with only 1 or 2 dogs are
listed by name and count, and not with `breed_group`, as their group isn't known.

```
"What breeds are available?"
"Show me herding breeds with at least 10 dogs"
```

**Parameters:**
- `breed_group` - Filter by breed group (see the list under `rescuedogs_search_dogs`)
- `min_count` - Minimum dogs available
- `limit` - Number of breeds to return (1-100, default 20)
- `response_format` - `markdown` (default) or `json`

### rescuedogs_get_statistics

Get overall platform statistics.

```
"How many rescue dogs are available?"
"Show me platform statistics"
```

**Parameters:**
- `response_format` - `markdown` (default) or `json`

### rescuedogs_get_filter_counts

Get available filter options with counts based on current filters, plus how
many dogs match and how many are good with children, dogs and cats, suit
first-time owners, and have low, medium or high energy.

```
"What filter options are available if I've selected Labrador breed?"
"Show me available sizes for dogs in Spain"
```

**Parameters:**
- `current_filters` - Object with any `rescuedogs_search_dogs` filter except
  `query`, by the same names
- `response_format` - `markdown` (default) or `json`

### rescuedogs_list_organizations

List rescue organizations with their statistics.

```
"Which rescue organizations are in the UK?"
"Show me all organizations"
```

**Parameters:**
- `country` - Filter by ISO country code
- `adoptable_to_country` - Only rescues that adopt to this country
- `active_only` - Only active organizations (default: true)
- `limit` - Number to return (1-50, default 20)
- `response_format` - `markdown` (default) or `json`

### rescuedogs_match_preferences

Find dogs for an adopter who describes their lifestyle. Children, pets, country
and experience are strict, and owners also see dogs that need less experience
than they have. Energy and an apartment home are preferences: the best matches
come first, then the closest others and dogs whose energy level isn't known,
each saying what differs. Dogs that need a house or a yard are left out for an
apartment. `incomplete` is true when part of the search failed. Use
`rescuedogs_search_dogs` for exact filters or to page through results.

```
"I live in an apartment, have moderate activity, and am a first-time dog owner"
"Find dogs for an active family with a house and garden"
```

**Parameters:**
- `living_situation` - apartment, house_small_garden, house_large_garden, rural
- `activity_level` - sedentary, moderate, active, very_active
- `experience` - first_time, some, experienced
- `has_children`, `has_other_dogs`, `has_cats` - boolean. `true` filters to dogs
  good with them (for children, this includes dogs suited to older children
  only, with a note saying so); `false` or omitted applies no filter
- `adoptable_to_country` - ISO country code
- `limit` - Number of matches (1-20, default 5)
- `include_images` - Include dog photos (default: false)
- `response_format` - `markdown` (default) or `json`

### rescuedogs_get_adoption_guide

Get information about the rescue dog adoption process.

```
"How does rescue dog adoption work?"
"Tell me about transport for adopting to the UK"
"What fees should I expect?"
```

**Parameters:**
- `topic` - overview, transport, fees, requirements, timeline
- `country` - ISO code for country-specific info: GB (or UK), IE, DE, FR or CH; other
  codes return the general guide

## Geographic Scope

Dogs are listed by European and UK rescue organizations, and most rescues ship
across the EU, EEA and UK. A dog is often not in the country its rescue is based
in: in December 2026 most were in the UK, Romania, Spain and Germany. Filter by
`location_country` for where a dog is now, or `adoptable_to_country` for where
it can go.

US, Canadian and Australian rescues are not covered.

Use `rescuedogs_list_organizations` to see where each rescue ships, and
`rescuedogs_get_filter_counts` for the live list of destination countries -
coverage changes as organizations are added.

## Country Codes

Use these codes for `adoptable_to_country` and `location_country`:

| Code | Country |
|------|---------|
| GB | United Kingdom (UK also accepted) |
| IE | Ireland |
| DE | Germany |
| FR | France |
| ES | Spain |
| IT | Italy |
| NL | Netherlands |
| BE | Belgium |
| AT | Austria |
| RO | Romania |
| GR | Greece |
| BG | Bulgaria |
| CY | Cyprus |

Dogs can be adopted to countries where the rescue organization ships to. Use `rescuedogs_list_organizations` to see which countries each organization serves.

## Data Source

All data comes from [rescuedogs.me](https://www.rescuedogs.me), which aggregates
listings from independent rescue organizations. At the time of writing that is
roughly 1,500 available dogs from 12 organizations; call
`rescuedogs_get_statistics` for current figures. About 99% of dogs carry an
AI-generated personality profile.

The platform is powered by the open-source
[rescue-dog-aggregator](https://github.com/ssatama/rescue-dog-aggregator)
project, which handles collection, breed standardization, AI personality
extraction, and the public API.

### How the data is gathered, and how to be removed

Listings are collected from the public adoption pages of each rescue
organization. Nothing behind a login, paywall or `robots.txt` restriction is
collected, and no personal data about adopters or staff is stored.

Every result links to the rescue's own adoption page. This project sends people
to the rescues; it does not take applications, take payment, or stand between an
adopter and an organization.

If you run one of these organizations and want your listings removed, changed,
or credited differently, open an issue on
[rescue-dog-aggregator](https://github.com/ssatama/rescue-dog-aggregator/issues)
or contact the maintainer. Removal requests are honoured, and no justification
is required.

## Transports

| Transport | Entrypoint | Used by |
|-----------|-----------|---------|
| stdio | `dist/index.js` (`npm start`) | Local clients, the npm package, Smithery |
| Streamable HTTP | `dist/http.js` (`npm run start:http`) | The remote endpoint at `/mcp` |

The HTTP transport is stateless: every request gets its own server instance, so
there are no sessions to expire and it scales horizontally without shared state.
SSE is not implemented - it is deprecated in the MCP SDK, and the current spec
revision defines only stdio and streamable HTTP.

The public endpoint is rate limited per IP, 120 requests/minute and
3,000 requests/hour. Each message of a JSON-RPC batch counts as a request.
`/health` is exempt.

Those ceilings are deliberately generous. Hosted MCP clients egress from small
shared IP pools, so a per-IP bucket is shared by everyone behind that client;
the limits exist to stop a scraper hammering the backend, not to ration normal
use.

Run it locally:

```bash
npm run dev:http          # tsx, no build step
# or
npm run build && npm run start:http
```

Then point the [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
at `http://localhost:3000/mcp` with transport "Streamable HTTP".

## Docker

The stdio image installs the published npm package:

```bash
docker build -t rescuedogs-mcp .
docker run -i rescuedogs-mcp
```

The remote endpoint builds from source:

```bash
docker build -f Dockerfile.http -t rescuedogs-mcp-http .
docker run -p 3000:3000 rescuedogs-mcp-http
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `RESCUEDOGS_API_URL` | Base URL for the rescuedogs API | `https://api.rescuedogs.me` |
| `RESCUEDOGS_IMAGE_URL` | Base URL for the image CDN | `https://images.rescuedogs.me` |
| `PORT` | Port for the HTTP transport | `3000` |
| `HOST` | Bind address for the HTTP transport | `0.0.0.0` |
| `OPENAI_APPS_CHALLENGE` | Token served at `/.well-known/openai-apps-challenge` for OpenAI domain verification | unset (route returns 404) |

Behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1` next to `HTTPS_PROXY` (Node 22.21
or later in the 22 line, or 24 and up). Node ignores the proxy variables without it.

## Architecture

```
src/
├── index.ts              # Entry point — stdio transport
├── http.ts               # Entry point — streamable HTTP transport
├── http-app.ts           # Express app: /mcp, /health, rate limiting
├── server.ts             # Shared MCP server factory used by both entrypoints
├── constants.ts          # Shared constants (API URLs, cache TTLs, rate limits)
├── types.ts              # TypeScript type definitions for API responses
├── schemas/
│   └── index.ts          # Zod input schemas for all tools
├── services/
│   ├── api-client.ts     # Axios-based API client with retry logic
│   ├── breed-resolver.ts # Maps a typed breed to the API filter for it
│   ├── cache-service.ts  # In-memory cache with TTL support
│   ├── filter-counts.ts  # Cached filter counts
│   ├── formatters.ts     # Markdown formatters for API responses
│   ├── image-service.ts  # Image fetching and CDN transform URLs
│   ├── matching.ts       # Ranked lifestyle matching
│   ├── profile.ts        # Drops profile answers that were only guessed
│   └── projection.ts     # Allowlisted public shapes for JSON responses
├── tools/
│   ├── index.ts          # Tool registration barrel with logging wrapper
│   ├── search-dogs.ts    # rescuedogs_search_dogs handler
│   ├── get-dog-details.ts
│   ├── list-breeds.ts
│   ├── get-statistics.ts
│   ├── get-filter-counts.ts
│   ├── list-organizations.ts
│   ├── match-preferences.ts
│   └── get-adoption-guide.ts
├── utils/
│   └── mappings.ts       # Value mappings (age, sex, country, preferences)
└── data/
    └── adoption-guides.ts # Static adoption guide content
```

## Development

```bash
# Install dependencies
npm install

# Run tests
npm test

# Contract tests against the live API (excluded from `npm test`)
npm run test:contract

# Type check src
npm run typecheck

# Type check tests as well
npm run typecheck:tests

# Lint
npm run lint

# Lint with auto-fix
npm run lint:fix

# Check markdown links and cross-file heading anchors
npm run lint:links

# Build
npm run build

# Development mode (tsx)
npm run dev
```

CI runs `lint`, `typecheck`, `typecheck:tests`, `lint:links`, `test` and `build`
on every pull request. `test:contract` runs on a schedule instead, so an upstream API
outage cannot block an unrelated PR.

## Changelog

See [CHANGELOG.md](CHANGELOG.md). The 2.0.0 release changes the shape of
`response_format: "json"` output; markdown output is unaffected.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues and PRs welcome!

## Privacy and Terms

- [Privacy policy](PRIVACY.md) - the short version: no personal data is
  collected, and tool inputs are search filters, not profiles.
- [Terms of use](TERMS.md)

## License

MIT
