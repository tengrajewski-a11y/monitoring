# Monitoring mediów i social media — źródła

Stan na 8.12.2026. Kod: `src/lib/connectors/media/` (konektory), `src/lib/media/` (import, klasyfikacja,
zapytania), strona `/media`, frazy: `/panel-admina/frazy`.

## Jak to działa

1. **Kontekst przebiegu**: aktywne dziedziny (słowa kluczowe z bazy + angielskie terminy z `src/lib/domains.ts`)
   i aktywne **frazy obserwowane** (`WatchPhrase`: fraza, zasięg `pl`/`eu`/`all`, opcjonalnie dziedzina i klient).
2. **Konektory** (każdy pomijany bez klucza/konfiguracji — status `skipped` w logu, to nie błąd).
3. **Klasyfikacja**: dziedzina przypisywana, gdy słowo kluczowe jest w tytule albo ≥ 2 różne słowa kluczowe są
   w tytule + leadzie (dopasowanie na granicy słowa, akronimy dokładnie, odmiana fraz). Kanały ogólne
   (`filter: true`) przepuszczają tylko wzmianki pasujące do dziedziny lub frazy. Fraza z dziedziną dopisuje dziedzinę.
4. **Deduplikacja**: externalId → kanoniczny URL (bez `utm_*`, `fbclid`, `www.`…) → odcisk tytułu (artykuły);
   względem bazy także ten sam URL / identyczny tytuł z 7 dni. Źródło pierwotne (RSS) wygrywa z Google News.
5. **Zapis**: `MonitoringItem` — `MEDIA` (artykuły, `ARTYKUL_MEDIALNY`) lub `SOCIAL` (wpisy, `WPIS_SOCIAL`),
   pola `platform`, `author`, `metrics`, `matchedPhrases`; `IngestionLog` per konektor (`platform` = id konektora).
   Zdarzenie na stronie Alerty powstaje tylko dla **nowej wzmianki z trafioną frazą**.
6. **Uruchamianie**: harmonogram/`POST /api/ingest`/przycisk „Odśwież dane” (po imporcie legislacyjnym, wspólna
   blokada) oraz ręcznie `npx tsx scripts/ingest-media.ts [id-konektora…]`. `MEDIA_MONITORING=off` wyłącza.

## Źródła

| Platforma | Metoda | Koszt | Wymagane | Status |
|---|---|---|---|---|
| Google News (PL + EN/UE) | RSS wyszukiwania `news.google.com/rss/search` (`hl=pl&gl=PL&ceid=PL:pl`; dla UE `hl=en-GB&gl=BE&ceid=BE:en`), `when:7d` | 0 | — | **działa** |
| PAP | biznes.pap.pl, samorzad.pap.pl, pap-mediaroom.pl, naukawpolsce.pl (RSS) + Google News `site:pap.pl` | 0 | — | **działa** (www.pap.pl/rss.xml za Imperva — nie da się pobrać) |
| Polskie media (RSS) | 26 zweryfikowanych kanałów, lista `RSS_FEEDS` w `config.ts` | 0 | — | **działa** |
| Media europejskie (RSS) | EUobserver, Euronews EN/PL, Eunews, KE Press corner, PE komunikaty, Rada UE | 0 | — | **działa** |
| Bankier, Puls Biznesu, Business Insider, TVN24, Onet, Politico Europe, Euractiv | Google News `site:` (RSS blokuje klienta Node.js / 403) | 0 | — | **przez agregator (Google News)** |
| gov.pl (ministerstwa) | HTML listy `gov.pl/web/<ministerstwo>/wiadomosci` (brak RSS) | 0 | — | **działa** |
| Telegram | HTML `t.me/s/<kanał>` (publiczny podgląd) | 0 | lista kanałów (domyślna startowa) | **działa** |
| Mastodon | API hashtagów `/api/v1/timelines/tag` | 0 | (opc.) `MASTODON_INSTANCES`, `MASTODON_ACCESS_TOKEN` | **działa** |
| Bluesky | `app.bsky.feed.searchPosts` | 0 | (zalecane) `BLUESKY_HANDLE` + `BLUESKY_APP_PASSWORD` | **działa** (bez logowania niestabilne) |
| YouTube | YouTube Data API v3 `search.list` | 0 (limit 10 000 jedn./dzień) | `YOUTUBE_API_KEY` | wymaga klucza |
| X / Twitter | X API v2 recent search | płatne (plan X API) | `X_BEARER_TOKEN` | wymaga klucza |
| Facebook, Instagram, LinkedIn, TikTok | **Apify** (aktory z Apify Store) | płatne za wynik (ok. 1,5–5 USD / 1000) | `APIFY_TOKEN` | **przez agregator (Apify)** — rekomendowane |
| X, Facebook, LinkedIn, Google News (+ opc. TikTok, Instagram, YouTube) | **Composio** (`/tools/execute`) | płatne (patrz niżej) | `COMPOSIO_API_KEY` (+ `COMPOSIO_USER_ID` dla X) | **przez Composio** |
| Brand24 / Apify / Make / Zapier / inne | `POST /api/media/import` (push) | wg narzędzia | `MEDIA_IMPORT_SECRET` | **przez agregator (import)** |

**Decyzja właściciela (8.12.2026): na tym etapie bez płatnych wywołań.** Konektory Apify i Composio są gotowe,
przetestowane na fixtures i **wyłączone, dopóki nie ustawi się klucza** — w tym środowisku nie wykonano żadnego
płatnego wywołania.

### Polskie kanały RSS (zweryfikowane 7–8.12.2026)

PAP Biznes, PAP MediaRoom, PAP Serwis Samorządowy, PAP Nauka w Polsce, Rzeczpospolita, Parkiet, DGP, money.pl,
Forbes, Interia Biznes, Polsat News, RMF24, OKO.press, wnp.pl, Portal Samorządowy (wszystkie filtrowane słowami
kluczowymi); branżowe (bez filtra, z domyślną dziedziną): wnp.pl Energia, WysokieNapiecie.pl, Energetyka24,
Rynek Zdrowia, Telko.in, CyberDefence24, Computerworld, Telepolis (filtrowany), dlahandlu.pl, Wiadomości Handlowe.
Odrzucone: www.pap.pl (Imperva), bankier.pl (403), gramwzielone.pl (pusta odpowiedź), pulsmedycyny.pl, cire.pl,
medexpress.pl (brak RSS), zdrowie.pap.pl (nieaktualny), euractiv.pl (brak odpowiedzi), Business Insider, Puls Biznesu,
Euractiv, Onet, TVN24, Medonet (200 dla curl, 403 dla Node.js — blokada po odcisku TLS / limit) — pięć pierwszych
z tej grupy pokrywa Google News `site:`.
Własne kanały: `MEDIA_EXTRA_FEEDS` (JSON), wyłączanie: `MEDIA_FEEDS_DISABLED`.

### Telegram — lista startowa

Polska administracja rządowa **nie prowadzi** publicznych kanałów Telegram (sprawdzono KPRM, MSZ, MSWiA, RCB,
MON, ministerstwa — brak lub brak podglądu). Lista startowa (`TELEGRAM_DEFAULT_CHANNELS`): `KrzysztofBosak`,
`SlawomirMentzen`, `zaufanatrzeciastrona` (cyberbezpieczeństwo → dziedzina cyfryzacja), `nexta_live`,
`bezpiecznapolska`, `rmf24` — wszystkie filtrowane słowami kluczowymi. Nadpisanie: `TELEGRAM_CHANNELS`.

## Composio — szczegóły

`POST https://backend.composio.dev/api/v3.1/tools/execute/{SLUG}`, nagłówek `x-api-key`, body
`{ arguments, user_id?, connected_account_id? }`, odpowiedź `{ data, error, successful, log_id }`.
Slugi i schematy wejścia/wyjścia zweryfikowano w katalogu Composio 7.12.2026:

| id | Slug | Platforma | Koszt (orient.) | Konto |
|---|---|---|---|---|
| `x` | `TWITTER_RECENT_SEARCH` | x | wg planu X + Composio | połączone konto X (`COMPOSIO_USER_ID`) |
| `facebook` | `JUST_ONE_API_FACEBOOK_SEARCH_POST` | facebook | ~0,029 USD / wywołanie | instant account |
| `linkedin` | `GETANYAPI_LINKEDIN_SEARCH_POSTS` | linkedin | ~0,8–4 USD / 1000 | instant account |
| `news` | `SERPER_SEARCH_NEWS` | serper-news (MEDIA) | ~0,001 USD / zapytanie | instant account |
| `tiktok` (opc.) | `GETANYAPI_TIKTOK_SEARCH_KEYWORD` | tiktok | wg AnyAPI | instant account |
| `instagram` (opc.) | `GETANYAPI_INSTAGRAM_HASHTAG_RECENT_POSTS` | instagram | wg AnyAPI | instant account |
| `youtube` (opc.) | `YOUTUBE_SEARCH_YOU_TUBE` | youtube | 0 (limit Google) | połączone konto Google |

**Kontrola kosztów**: `COMPOSIO_MAX_REQUESTS_PER_RUN` (domyślnie 8, dzielone po równo między narzędzia,
`COMPOSIO_MAX_REQUESTS_<ID>` nadpisuje udział), `COMPOSIO_MAX_COST_USD` (domyślnie 0,01 — `max_cost_usd`
narzędzi GETANYAPI), klucz idempotencji GETANYAPI = hash(slug+argumenty+godzina) — powtórka w tej samej
godzinie nie jest rozliczana ponownie; brak automatycznych ponowień; po 401/402/403 narzędzie przerywa przebieg.
Zapytania: najpierw frazy obserwowane, potem po jednym na dziedzinę.

**Założenia mapowania (do weryfikacji przy pierwszym płatnym wywołaniu — pole `raw` zachowuje identyfikatory):**
- Facebook (JustOneAPI): schemat Composio opisuje tylko kopertę `{ code, data, message }` — **kształt `data` nie jest
  udokumentowany**. Mapper szuka listy w `data`, `data.results`, `data.posts`, `data.items`, `data.data` i czyta pola
  `post_id|id`, `message|text`, `url|post_url|link`, `author.name`, `timestamp|creation_time`, `reactions_count`…
- LinkedIn/TikTok/Instagram (AnyAPI): `data.output.data.posts|videos[]`; `createdUtc` traktowany jako sekundy
  (wartości > 10¹² jako ms); `data.cost_usd` sumowany w logu.
- Serper: `data.articles[]`, daty względne („3 hours ago”) przeliczane na przybliżony czas.
- X: kształt X API v2 — te same `externalId` (`x:<id>`) co konektor `x.ts`, więc wpisy się deduplikują.

## Apify — szczegóły (rekomendowana droga dla FB/IG/LinkedIn/TikTok)

`POST https://api.apify.com/v2/acts/{owner~actor}/run-sync-get-dataset-items?timeout&maxItems&maxTotalChargeUsd`,
`Authorization: Bearer APIFY_TOKEN`. Aktory domyślne (zmiana: `APIFY_ACTOR_<PLATFORMA>`):

| Platforma | Aktor | Wejście | Cena (Store, 12.2026) |
|---|---|---|---|
| facebook | `scraper_one/facebook-posts-search` | `query`, `resultsCount`, `searchType: latest`, `startDate`, `endDate` | od ~2 USD / 1000 wyników |
| instagram | `apify/instagram-hashtag-scraper` | `hashtags[]`, `resultsType: posts`, `resultsLimit` | wg Store |
| tiktok | `clockworks/tiktok-scraper` | `searchQueries[]`, `resultsPerPage` | wg Store |
| linkedin | `harvestapi/linkedin-post-search` | `searchQueries[]`, `maxPosts`, `postedLimit: week`, `sortBy: date` | ~2 USD / 1000 postów |

Limity: `APIFY_MAX_RUNS_PER_RUN` (4 na przebieg, dzielone między platformy), `APIFY_MAX_ITEMS` (50 płatnych wyników
na uruchomienie), `APIFY_MAX_CHARGE_USD` (0,25 USD na uruchomienie), `APIFY_PLATFORMS`. Aktory IG/TikTok/LinkedIn
przyjmują wiele zapytań w jednym uruchomieniu (taniej). Mapowanie wg przykładowych wyników ze stron aktorów.
Przy imporcie co godzinę i domyślnych limitach: maks. ~4 uruchomienia × 50 wyników ≈ 200 wyników/h ≈ 0,4 USD/h —
**dla produkcji zalecany rzadszy harmonogram dla płatnych źródeł** (np. osobny cron z `scripts/ingest-media.ts apify`).

## Import z narzędzi zewnętrznych — `POST /api/media/import`

- Nagłówek `x-import-secret: <MEDIA_IMPORT_SECRET>` (porównanie w stałym czasie); bez zmiennej endpoint zwraca 503.
- Treść: tablica wzmianek albo `{ "provider": "brand24", "items": [...] }` (lub `?provider=`), maks. 500 pozycji, 2 MB.
- Pozycja: `url` (wymagane, http/https), `title` lub `text` (wymagane jedno), `platform`, `type` (`article`/`post`),
  `externalId`, `author`, `publisher`, `publishedAt` (ISO 8601), `lang`, `metrics` (`likes, shares, comments, views,
  reactions, replies, quotes, bookmarks`), `domains` (slugi), `phrases`.
- Odpowiedź: `{ ok, provider, received, accepted, itemsNew, itemsUpdated, rejected: [{ index, error }] }`;
  400 (zły JSON/format), 401, 413, 422 (brak poprawnych pozycji), 503.
- Przykład (Make/Zapier/Apify webhook):
  ```bash
  curl -X POST https://APP/api/media/import -H "x-import-secret: $MEDIA_IMPORT_SECRET" \
    -H "Content-Type: application/json" \
    -d '{"provider":"brand24","items":[{"url":"https://www.facebook.com/...","text":"...","platform":"facebook","author":"...","publishedAt":"2026-12-08T10:00:00Z","metrics":{"likes":12}}]}'
  ```

## Aspekty prawne (RODO, regulaminy, scraping)

- **RODO**: wpisy w social media zawierają dane osobowe (autor, treść). Podstawa: prawnie uzasadniony interes
  (art. 6 ust. 1 lit. f) — monitoring mediów dla klientów; wymagane: test równowagi, obowiązek informacyjny
  (art. 14 — np. informacja na stronie agencji), minimalizacja (zapisujemy tylko autora, treść ≤ 1000 znaków,
  metryki, link), okres retencji (zalecane usuwanie wzmianek social starszych niż np. 12 miesięcy — do decyzji),
  realizacja żądań usunięcia. Dostawcy (Apify, Composio, Brand24) — umowy powierzenia (DPA), transfer poza EOG (SCC).
- **Google News RSS**: stopka kanału ogranicza użycie do „personal, non-commercial use”. Do użytku komercyjnego
  bezpieczniejsza jest płatna wyszukiwarka (Serper przez Composio) albo licencjonowany agregator.
- **RSS wydawców**: kanały udostępnione publicznie; przechowujemy tytuł, krótki lead i link (bez pełnej treści).
  Prawo cytatu / przegląd prasy — nie redystrybuować pełnych tekstów klientom bez licencji (np. Repropol / umowy z wydawcami).
- **gov.pl, Telegram t.me/s**: strony publiczne, robots.txt nie blokuje; niska częstotliwość, opisowy User-Agent.
- **Facebook/Instagram/LinkedIn/TikTok**: regulaminy zabraniają automatycznego pozyskiwania danych bez zgody;
  korzystamy z dostawców (Apify, AnyAPI/JustOneAPI przez Composio), którzy biorą na siebie warstwę techniczną,
  ale ryzyko regulaminowe pozostaje — tylko treści publiczne, bez kont prywatnych (mapper pomija `private`).
- **X**: oficjalne API (płatne) — zgodne z regulaminem.

## Niezawodność

- Kanały RSS i Google News: wysoka; pojedyncze błędy kanału nie zatrzymują konektora (lista błędów w logu).
- Blokady botów (Imperva, Cloudflare, odcisk TLS Node.js) zmieniają się — sprawdzaj „Stan źródeł” na `/media`
  (widoczny dla zespołu) i wyłączaj kanały przez `MEDIA_FEEDS_DISABLED`.
- gov.pl: parsowanie HTML — zmiana szablonu spowoduje błąd „brak wiadomości na liście”.
- Telegram: ~20 ostatnich wiadomości na kanał na przebieg.
- Bluesky bez logowania bywa niedostępny (403) — ustaw hasło aplikacji.
