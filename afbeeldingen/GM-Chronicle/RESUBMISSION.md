# Review request — GM-Chronicle

Dear Grepolis review team,

We would like to submit **GM-Chronicle** for review. It is a report-converter userscript and we have designed it to stay well within the rules you outlined in previous reviews.

## What the script does

- **Report Converter**: converts opened battle, support and espionage reports into clean BB tables. Fully local — it parses the report DOM that is already open in the game and produces copyable BB-code. Per-report options (units, buildings, loot, silver, costs, morale, gods/spells, hide names, revolt info, simulator losses, conquer counter, alliance colors) are stored locally.
- **Extra town tools** in the same panel: wall-level tracker with BB export, a colonization-ship-range town finder ("radar"), a sortable own-town list, and a "paste last report" helper.
- It also adds a **📋 BB** button inside opened reports, a **⚔️ Simulator** button that fills the game's own simulator form, and **mark-as-read** buttons in the report overview.

The module starts **disabled** and only activates via an explicit checkbox in its panel.

## Compliance notes

- **No automatic server requests.** While enabled, the script only observes the DOM to inject its buttons — there is no polling and no background traffic.
- **Two kinds of user-initiated requests only:**
  1. `GET https://{world}.grepolis.com/data/towns.txt` and `players.txt` — the world's own public data files, fetched **only** when the user clicks the radar search or opens data that needs them (cached afterwards).
  2. `POST /game/report` — **only** when the user explicitly clicks "mark all/selected as read" in the report overview. Exactly one request per click (`mark_all_read` or `set_read`); nothing is sent automatically.
- **No external resources.** No `@icon`, `@resource`, or third-party `@connect`; the script is fully self-contained and loads nothing from outside `*.grepolis.com`. (The generated BB-code text contains `[img]` URLs for forum posts — those are output text, never fetched by the script.) `@connect *.grepolis.com` covers the game data files above.
- **No global exposure.** Nothing is attached to `window`/`unsafeWindow`.
- **Local settings only** via `GM_setValue`/`localStorage`; no uploads, no analytics, no external services.
- `@match` is restricted to `https://zz34.grepolis.com/game/*`.
- `@privacy` metadata accurately describes all of the above.

We would appreciate your review and approval. If anything needs to be adjusted, please let us know — we are happy to iterate.

Best regards,

Zambia1972
