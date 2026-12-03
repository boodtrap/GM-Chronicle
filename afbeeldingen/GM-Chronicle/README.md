# GM-Chronicle

Standalone userscript — Grepolis Report Converter met extra town-tools.
A standalone userscript — Grepolis Report Converter with extra town tools.

| Bestand / File | Inhoud / Contents |
|---|---|
| `GM-Chronicle.user.js` | Het script zelf / The script itself |

---

## 🇳🇱 Nederlands

### Module

**📜 Rapport-converter (BB-code)**
- Zet geopende gevechts-, ondersteunings- en spionagerapporten om naar nette BB-tabellen
- Per rapport configureerbaar: eenheden, gebouwen, buit, zilver, kosten, moraal, goden/spreuken, stadnamen verbergen, aan- en verdediger verbergen, revolt-info, simulator-verliezen, conquer-counter, bondskleuren
- Kopieer-knop (klembord) en " plak in tekstveld"-knop in rapport- en forum-vensters
- **⚔️ Simulator**-knop: zet eenheden, muur en bonussen over naar de in-game simulator
- **Markeer als gelezen**-knoppen in het rapportenoverzicht (per klik één POST)
- **💾 Muur opslaan**: gespieönde/waargenomen muurniveaus per stad bijhouden, zoeken en als BB exporteren
- **📡 Radar — Stedenzoeker**: vind vijandelijke steden/spooksteden binnen CS-bereik (configurable:max. uren, min. punten, oceaanfilter)
- **📑 Gesorteerde Stedenlijst (TSL)**: eigen steden sorteerbaar op naam/punten/oceaan/eiland, BB-export
- Activiteitenlog in het paneel

### Werking

- Vierkante 📜-launcher linksboven, direct rechts van de GM-Pantheon 🏛️-knop
- Module start **uitgeschakeld**; schakel in via het paneel-vinkje "Rapport-tools & converter inschakelen"
- Zolang actief injecteert het knoppen in geopende rapport- en rapportenlisten-vensters (DOM-observer + trage scanlus, **geen** server-requests)
- Instellingen opgeslagen via `GM_setValue` + `localStorage`-mirror (`gm_`-prefix)

### Privacy & regels

- Geen externe resources geladen — volledig self-contained
- Converter is **read-only** t.o.v. de game: leest geopende rapporten en game-data
- Enige server-acties:
  - `GET https://{wereld}.grepolis.com/data/towns.txt` + `players.txt` — **alleen** als jij de radar of stedenlijst gebruikt (gecacheerd)
  - `POST /game/report` — **alleen** bij expliciete klik op "markeer (alle/geselecteerde) als gelezen"; exact één request per klik
- Geen automatische requests, polls of uploads
- De gegenereerde BB-code bevat `[img]`-URL's naar `grcrt.net` (unit-/god-iconen) — dat is **tekst** voor de forum-post, het script laadt ze niet zelf
- `@match` beperkt tot `https://zz34.grepolis.com/game/*`
- `@privacy`-metadata in de header

### Bekende beperkingen

- Werkt alleen op wereld **zz34**
- De radar/TSL gebruikt de publieke werelddata-bestanden van de wereld (zelfde bron als de in-game kaart)
- BB-code is getest op forum-CC; weergave kan per forum variëren

---

## 🇬🇧 English

### Module

**📜 Report Converter (BB-code)**
- Converts opened battle, support and espionage reports into clean BB tables
- Per-report configurable: units, buildings, loot, silver, costs, morale, gods/spells, hide town names, hide attacker/defender, revolt info, simulator losses, conquer counter, alliance colors
- Copy-to-clipboard button and "paste into text field" button in report and forum windows
- **⚔️ Simulator** button: transfers units, wall and bonuses into the in-game simulator
- **Mark as read** buttons in the report overview (one POST per click)
- **💾 Save wall**: tracks spied/observed wall levels per town, with search and BB export
- **📡 Radar — Town finder**: finds enemy towns/ghost towns within colonization-ship range (configurable: max hours, min points, ocean filter)
- **📑 Sorted Town List (TSL)**: own towns sortable by name/points/ocean/island, BB export
- Activity log in the panel

### How it works

- Square 📜 launcher top-left, directly right of the GM-Pantheon 🏛️ button
- Module starts **disabled**; enable via the panel checkbox "Enable report tools & converter"
- While active it injects buttons into opened report and report-list windows (DOM observer + slow scan loop, **no** server requests)
- Settings stored via `GM_setValue` + `localStorage` mirror (`gm_` prefix)

### Privacy & rules

- No external resources loaded — fully self-contained
- Converter is **read-only** towards the game: reads opened reports and game data
- Only server actions:
  - `GET https://{world}.grepolis.com/data/towns.txt` + `players.txt` — **only** when you use the radar or town list (cached)
  - `POST /game/report` — **only** on explicit click of "mark (all/selected) as read"; exactly one request per click
- No automatic requests, polls or uploads
- The generated BB-code contains `[img]` URLs pointing to `grcrt.net` (unit/god icons) — that is **text** for the forum post; the script never loads them itself
- `@match` restricted to `https://zz34.grepolis.com/game/*`
- `@privacy` metadata in the header

### Known limitations

- Only works on world **zz34**
- Radar/TSL uses the world's public data files (same source as the in-game map)
- BB-code is tested on forum-CC; rendering may vary per forum
