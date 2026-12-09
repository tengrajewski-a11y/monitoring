# Monitoring mediów i social media — źródła

Stan na 9.12.2026 (feedback #1: „więcej polskich mediów”, „X i LinkedIn”, „nasłuch social bez zalewu”).
Kod: `src/lib/connectors/media/` (konektory; katalog źródeł: `sources.ts`; nasłuch social: `social.ts`),
`src/lib/media/` (import, klasyfikacja, zapytania, szacunek kosztu social), strona `/media`, konfiguracja:
`/panel-admina/frazy` (frazy w mediach + nasłuch social media). Kontrola źródeł na żywo:
`npx tsx scripts/check-media-sources.ts`.

## Jak to działa

1. **Kontekst przebiegu**: aktywne dziedziny (słowa kluczowe z bazy + angielskie terminy z `src/lib/domains.ts`),
   aktywne **frazy obserwowane** (`WatchPhrase` — wyszukiwanie w mediach) i aktywne **pozycje nasłuchu social**
   (`SocialWatch` — jedyne źródło zapytań do social media).
2. **Konektory** (każdy pomijany bez klucza/konfiguracji — status `skipped` w logu, to nie błąd).
3. **Zasady dostępu**: uczciwy User-Agent (`TrinityTrustMonitor/1.0 …`), **robots.txt sprawdzany przed każdym
   pobraniem** (`robots.ts`, pamięć 6 h). Odmowa automatom — `Disallow`, 401/403 na robots.txt, strona-wyzwanie
   anty-botowe (Imperva, Cloudflare, SiteGround captcha…) — jest **respektowana, bez obchodzenia**: źródło trafia
   na listę `BLOCKED_SOURCES` i jest pokrywane wyszukiwaniem Google News `site:`.
4. **Klasyfikacja**: dziedzina przypisywana, gdy słowo kluczowe jest w tytule albo ≥ 2 różne słowa kluczowe są
   w tytule + leadzie. Kanały ogólne (`filter: true`) przepuszczają tylko wzmianki pasujące do dziedziny lub frazy.
   Etykieta pozycji nasłuchu przypisana przez konektor nie przesądza o istotności wpisów własnych kont bez dziedziny.
5. **Deduplikacja**: externalId → kanoniczny URL → odcisk tytułu; względem bazy także URL / ten sam tytuł z 7 dni.
   Źródło pierwotne (RSS) wygrywa z Google News.
6. **Zapis**: `MonitoringItem` (`MEDIA`/`SOCIAL`) z `platform`, `author`, `metrics`, `matchedPhrases`,
   **`lang`** i **`region`** (`pl` / `eu`); pola `priority` i `sentiment` dodane na przyszłość (nieużywane).
   Zdarzenie na stronie Alerty: nowa wzmianka z trafioną frazą w mediach albo wpis z pozycji nasłuchu **klienta**
   (pozycje agencji nie tworzą alertów — żeby social nie zalał Alertów).
7. **Uruchamianie**: harmonogram/`POST /api/ingest`/„Odśwież dane” oraz `npx tsx scripts/ingest-media.ts [id…]`.

## Region: Polska domyślnie

- `/media` ma filtr **Region: Polska / UE / Wszystkie**, domyślnie **Polska** (`?region=ue`, `?region=wszystkie`).
  Polska obejmuje też wzmianki sprzed podziału (region pusty — migracja uzupełnia go wstecz).
- Anglojęzyczne wyniki tylko dla **wyraźnie unijnych tematów**: Google News EN pyta wyłącznie o 3 pierwsze terminy
  unijne dziedziny (np. „AI Act”, „Tobacco Products Directive”) i Politico/Euractiv, z limitem
  `GOOGLE_NEWS_EU_MAX_ITEMS_PER_QUERY` (15) na zapytanie; anglojęzyczna prasa branżowa o zasięgu globalnym
  (tytoń) ma filtr `euOnly` — tylko wpisy z kontekstem EU/Europe/Brussels/Poland.

## Źródła — podsumowanie (zweryfikowane na żywo 8–9.12.2026)

| Kategoria | Działające kanały (RSS / news-sitemap / gov.pl) | Przez Google News `site:` (blokada automatów lub brak kanału) |
|---|---|---|
| Agencja PAP | PAP Biznes, PAP MediaRoom, PAP Serwis Samorządowy, PAP Nauka w Polsce (4) | pap.pl (Imperva) |
| Portale ogólne | WP, money.pl, Interia, Interia Biznes, naTemat, Dziennik.pl, Infor.pl (7) | Onet, Gazeta.pl, Fakt (403), Super Express (brak kanału) |
| Radio i TV | Polsat News (+Biznes), TVP Info, RMF24 (+Ekonomia) (5) | TVN24, Radio ZET, TOK FM (403), Polskie Radio / PR24 (robots.txt zabrania /rss) |
| Prasa, biznes, prawo | Rzeczpospolita (+Ekonomia, Prawo), Parkiet, DGP, Forsal, Forbes, Polityka, Tygodnik Powszechny, Krytyka Polityczna, OKO.press, Notes from Poland (EN), 300Gospodarka, wnp.pl, Portal Samorządowy, Prawo.pl (news-sitemap), Bezprawnik, Defence24, Wirtualnemedia, Press.pl (20) | Wyborcza, Puls Biznesu, Business Insider, Newsweek (403), Bankier (Cloudflare), Wprost, Do Rzeczy, wPolityce (403 na RSS i sitemapę), Niezależna (wyzwanie JS), Obserwator Finansowy, ISBnews |
| Branżowe — energetyka | wnp.pl Energia, Rzeczpospolita Energia, WysokieNapiecie, Energetyka24, BiznesAlert, CIRE, Nettg.pl, Globenergia, SmogLab (9) | Gramwzielone (pusty RSS) |
| Branżowe — zdrowie | Rynek Zdrowia, Rzeczpospolita Zdrowie, Termedia (news-sitemap), Medical Press (4) | Puls Medycyny, Medexpress (brak kanału), Medonet, Polityka Zdrowotna (403), mgr.farm (captcha) |
| Branżowe — cyfryzacja | Telko.in, CyberDefence24, InfoSecurity24, Sekurak, Niebezpiecznik, Dobreprogramy, Telepolis, Cashless (8) | Computerworld (robots.txt: Disallow /feed/), Komputer Świat (403) |
| Branżowe — Technologie i AI | Rzeczpospolita Cyfrowa, ITwiz, CRN, ITReseller, wnp.pl Tech, Spider's Web, Antyweb, Chip, Geekweek, Benchmark, Space24 (11) | — |
| Branżowe — handel (i tytoń) | dlahandlu, Wiadomości Handlowe, PortalSpożywczy, Wiadomości Kosmetyczne, Izba Gospodarki Elektronicznej (5) | HandelExtra (brak kanału) |
| Instytucje | KNF, NIK, CERT Polska, PSE (RSS) + 22 strony aktualności gov.pl: KPRM (wydarzenia, komunikaty po RM), MKiŚ, ME, MZ, GIS, MC, MRiT, MAP, MF, KAS, MI, MRiRW, MS, MSWiA, MON, MRPiPS, MFiPR, MSZ, MNiSW, MEN, MKiDN | Sejm (Imperva), Senat (Cloudflare), Prezydent, NBP, AOTMiT (403); UOKiK, URE, UKE, GUS, NFZ, URPL (brak RSS) — zapytanie `site:` bez terminów |
| UE (region `eu`) | EUobserver, Euronews EN/PL, Eunews, KE Press corner, PE komunikaty, Tobacco Journal, Vaping Post (8) | Politico Europe, Euractiv (403), Rada UE (403), Tobacco Reporter (415) |

Razem: **77 polskich kanałów** RSS/news-sitemap + **22 strony gov.pl** = 99 działających polskich źródeł
bezpośrednich, **41 polskich wydawców/instytucji przez Google News** (`BLOCKED_SOURCES`), 8 kanałów UE.
Kanały branżowe (bez filtra) dostają domyślną dziedzinę; ogólne są filtrowane słowami kluczowymi.
Nowe dziedziny: **Technologie i AI** (11 kanałów branżowych + zapytania „sztuczna inteligencja”, „centra danych”,
„AI Act”, „półprzewodniki”), **Tytoń** (media handlowe + Tobacco Journal/Vaping Post z filtrem `euOnly` + zapytania
„wyroby tytoniowe”, „e-papierosy”, „saszetki nikotynowe”, „akcyza na papierosy”; KAS i MF w gov.pl).

Uwaga: część blokad dotyczy klienta Node.js (np. Onet/Gazeta/TVN24 odpowiadają 200 dla curl, a 403 dla naszego
serwera — także na robots.txt). Traktujemy to jako odmowę dostępu automatom i nie obchodzimy (np. zmianą
User-Agenta czy odcisku TLS). Computerworld był wcześniej pobierany wbrew robots.txt — usunięty.
Własne kanały: `MEDIA_EXTRA_FEEDS` (JSON, także `"kind":"sitemap"`), wyłączanie: `MEDIA_FEEDS_DISABLED`.

### Google News — zapytania na przebieg

Po jednym na dziedzinę (PL), grupy ≤ `GOOGLE_NEWS_SITES_PER_QUERY` (10) zablokowanych wydawców
`(terminy) (site:a OR …)`, po jednym `site:<instytucja>` (UOKiK, URE, UKE, NBP, Sejm, Senat, Prezydent, GUS,
NFZ, URPL, AOTMiT), frazy obserwowane wg zasięgu; wariant EN jak w sekcji „Region”. Ok. 60 zapytań na przebieg.

### Wynik przebiegu na żywo (9.12.2026, bez płatnych kluczy)

| Konektor | Pobrane | Istotne / zapisane |
|---|---|---|
| `rss` (77 kanałów PL; 76 odpowiedziało, CRN chwilowo 503) | 2787 | 922 / 895 |
| `rss-eu` (8 kanałów; Eunews chwilowo 503) | 152 | 30 / 30 |
| `govpl` (22 strony) | 190 | 61 / 60 |
| `google-news` | 1481 | 1208 / 1079 (w tym 100 EN) |
| `telegram` / `mastodon` / `bluesky` (nasłuch startowy) | 19 / 20 / 41 | 3 / 9 / 41 |
| YouTube, X API, Apify ×5, Composio ×4 | — | pominięte (brak kluczy) |

Unikalne wzmianki: 2 113 (+4 Bluesky po poprawce). **Udział: 93,7% region PL (93% po polsku), 6,1% region UE,
5,8% po angielsku** (Google News EN 100, kanały UE 18, social 5). Najczęstsi wydawcy przez Google News: Bankier
(116), Puls Biznesu (75), Medonet (54), TVN24 (53), Business Insider (46), Onet (41+17).

## Nasłuch social media — konfiguracja (`SocialWatch`, panel admina → Frazy)

Konektory social media pytają **wyłącznie** o aktywne pozycje nasłuchu, tylko na zaznaczonych platformach i z
limitem wyników pozycji — bez zapytań „dziedzinowych”. Bez pozycji: zero zapytań.

| Pole | Opis |
|---|---|
| typ | `hashtag` (wyszukiwanie #tagu), `phrase` (dokładna fraza), `person`, `institution` (wzmianki z nazwy; z kontem platformy także wzmianki konta i jego wpisy), `account` (tylko wpisy wskazanych kont) |
| wartość | hashtag bez #, imię i nazwisko, nazwa, fraza albo nazwa konta |
| platformy | X, LinkedIn, Facebook, Instagram, TikTok (płatne, Apify) · YouTube (klucz Google) · Bluesky, Mastodon, Telegram (bezpłatne) |
| konta | `platforma:konto`, np. `x:MZ_GOV_PL, linkedin:https://www.linkedin.com/company/…, telegram:kanal` |
| klient / dziedzina | klient: wpisy widoczne dla klienta i tworzą alerty; dziedzina: przypisanie wpisów |
| limit wyników | 1–100 na platformę i przebieg (domyślnie 20) |

Panel pokazuje **szacowany koszt płatnych platform** na przebieg i dobę (ten sam plan co import, cennik aktorów
z 8.12.2026; górna granica) oraz pozycje pominięte przez limity. Liczba wzmianek na pozycję prowadzi do `/media`.

Jak pozycja zamienia się w zapytania:

| Platforma | hashtag / fraza | osoba / instytucja | konto |
|---|---|---|---|
| X (Apify `apidojo/twitter-scraper-lite`; X API v2 lub Composio — opcjonalnie) | `#tag lang:pl -filter:retweets`, `"fraza" lang:pl …` | `("Nazwa" OR @konto OR from:konto)` | `from:konto` |
| LinkedIn (Apify `harvestapi/*`) | `linkedin-post-search` | wyszukiwanie + wpisy profilu (`/in/` → `linkedin-profile-posts`) lub firmy (`/company/` → `linkedin-company-posts`) | wpisy profilu/firmy |
| Facebook (Apify) | `scraper_one/facebook-posts-search` (1 uruchomienie na pozycję) | jak fraza | `apify/facebook-posts-scraper` (strony) |
| Instagram (Apify) | `apify/instagram-hashtag-scraper` (fraza → hashtag) | jak fraza | `apify/instagram-post-scraper` |
| TikTok (Apify `clockworks/tiktok-scraper`) | `hashtags` / `searchQueries` | `searchQueries` | `profiles` |
| Bluesky | `searchPosts` | `searchPosts` (+ `getAuthorFeed`, gdy konto) | `getAuthorFeed` |
| Mastodon | oś hashtagu (z tokenem: wyszukiwanie frazy) | jak fraza | `accounts/lookup` + statuses |
| YouTube | `search.list` | `search.list` | `search.list?channelId=UC…` |
| Telegram | — | — | `t.me/s/<kanał>` |

**Konfiguracja startowa** (migracja `2_media_region_social_watch`, agencja): MZ (`x:MZ_GOV_PL`), MC
(`x:CYFRA_GOV_PL`), UOKiK (`x:UOKiKgovPL`), Ministerstwo Energii (bez konta — do uzupełnienia), #AIAct, #OZE,
„e-papierosy”, „centra danych” (X/LinkedIn/Bluesky/Mastodon wg pozycji) oraz 6 kanałów Telegram dotąd wpisanych
w kod. **Uchwyty kont do weryfikacji przez zespół** przed włączeniem płatnych platform. `TELEGRAM_CHANNELS` nadal
nadpisuje listę kanałów Telegram.

## Apify — szczegóły (domyślna droga dla X, LinkedIna, Facebooka, Instagrama i TikToka)

`POST https://api.apify.com/v2/acts/{owner~actor}/run-sync-get-dataset-items?timeout&maxItems&maxTotalChargeUsd`,
`Authorization: Bearer APIFY_TOKEN`. Aktory, schematy wejścia (`inputSchema`) i przykładowe wyniki (README)
zweryfikowano 8.12.2026 w publicznym API Apify (`GET /v2/acts/{id}`, `GET /v2/actor-builds/{buildId}`) — bez tokenu
i bez płatnych wywołań. Mapowanie testowane na fixtures w kształcie przykładów z README aktorów.

| Tryb (`APIFY_ACTOR_<TRYB>`) | Aktor | Wejście | Cena (Store, 12.2026) |
|---|---|---|---|
| `X` | `apidojo/twitter-scraper-lite` | `searchTerms[]`, `sort: Latest`, `maxItems`, `start`, `includeSearchTerms` | 0,016 USD/zapytanie (≈40 wyników) + 0,0004/wynik ponad; min. 0,02 |
| `LINKEDIN_SEARCH` | `harvestapi/linkedin-post-search` | `searchQueries[]`, `maxPosts`, `postedLimit: week`, `sortBy: date` | 0,002/post |
| `LINKEDIN_PROFILE` | `harvestapi/linkedin-profile-posts` | `targetUrls[]`, `maxPosts`, `postedLimit`, `includeReposts: false` | 0,002/post |
| `LINKEDIN_COMPANY` | `harvestapi/linkedin-company-posts` | jak wyżej | 0,002/post |
| `FACEBOOK_SEARCH` | `scraper_one/facebook-posts-search` | `query`, `resultsCount`, `searchType: latest`, `startDate`, `endDate` | 0,004/wynik |
| `FACEBOOK_PAGES` | `apify/facebook-posts-scraper` | `startUrls[{url}]`, `resultsLimit`, `onlyPostsNewerThan` | 0,004/post + 0,001 start |
| `INSTAGRAM_HASHTAG` | `apify/instagram-hashtag-scraper` | `hashtags[]`, `resultsType: posts`, `resultsLimit` | 0,0023/wynik |
| `INSTAGRAM_PROFILE` | `apify/instagram-post-scraper` | `username[]`, `resultsLimit`, `onlyPostsNewerThan` | 0,0015/post |
| `TIKTOK` | `clockworks/tiktok-scraper` | `hashtags[]`, `searchQueries[]`, `profiles[]`, `resultsPerPage` | 0,003/wynik, **min. opłata 0,50 USD** |

Uwagi: `apidojo/tweet-scraper` (domyślny w wielu poradnikach) wymaga min. 50 wyników na zapytanie i nie działa przez
API na planie darmowym — dlatego domyślny jest wariant „lite” rozliczany za zapytanie (można go zmienić
`APIFY_ACTOR_X`). Aktory apidojo wymagają **płatnego planu Apify** (plan darmowy: tryb demo). `APIFY_ACTOR_<PLATFORMA>`
(dawne zmienne) nadal działa dla podstawowego trybu platformy.

**Kontrola kosztów** (bez automatycznych ponowień; 401/402 przerywa platformę):
`APIFY_MAX_RUNS_PER_RUN` (8 uruchomień na przebieg), `APIFY_MAX_USD_PER_RUN` (1,00 USD na przebieg — suma limitów),
`APIFY_MAX_CHARGE_USD` (0,25 USD na uruchomienie — aktor z wyższą minimalną opłatą, np. TikTok, jest pomijany
z komunikatem), `APIFY_MAX_ITEMS` (100 wyników na uruchomienie), `APIFY_MAX_QUERIES_PER_ACTOR_RUN` (10),
`APIFY_PLATFORMS` (domyślnie `x,linkedin,facebook,instagram,tiktok`). Szacunek konfiguracji startowej: ≤ 0,33 USD
na przebieg (X ≈ 0,13, LinkedIn ≈ 0,20); przy imporcie co godzinę zalecany osobny, rzadszy cron dla płatnych źródeł
(`npx tsx scripts/ingest-media.ts apify`) albo mniejsze limity.

**Co jest potrzebne od agencji**: `APIFY_TOKEN` (konto Apify na płatnym planie, np. Starter), weryfikacja uchwytów
kont w pozycjach startowych i decyzja o limitach budżetu; opcjonalnie `YOUTUBE_API_KEY` (bezpłatny),
`BLUESKY_HANDLE` + `BLUESKY_APP_PASSWORD` (stabilniejsze wyszukiwanie), `MASTODON_ACCESS_TOKEN` (wyszukiwanie fraz),
`X_BEARER_TOKEN` (oficjalne API X — alternatywa dla Apify) lub `COMPOSIO_API_KEY`.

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
Zapytania: narzędzia social (x, facebook, linkedin, tiktok, instagram, youtube) — wyłącznie pozycje nasłuchu social
z daną platformą; `news` (Serper) — frazy obserwowane, potem po jednym na dziedzinę.

**Założenia mapowania (do weryfikacji przy pierwszym płatnym wywołaniu — pole `raw` zachowuje identyfikatory):**
- Facebook (JustOneAPI): schemat Composio opisuje tylko kopertę `{ code, data, message }` — **kształt `data` nie jest
  udokumentowany**. Mapper szuka listy w `data`, `data.results`, `data.posts`, `data.items`, `data.data` i czyta pola
  `post_id|id`, `message|text`, `url|post_url|link`, `author.name`, `timestamp|creation_time`, `reactions_count`…
- LinkedIn/TikTok/Instagram (AnyAPI): `data.output.data.posts|videos[]`; `createdUtc` traktowany jako sekundy
  (wartości > 10¹² jako ms); `data.cost_usd` sumowany w logu.
- Serper: `data.articles[]`, daty względne („3 hours ago”) przeliczane na przybliżony czas.
- X: kształt X API v2 — te same `externalId` (`x:<id>`) co konektor `x.ts`, więc wpisy się deduplikują.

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
- **gov.pl, Telegram t.me/s, mapy news-sitemap**: strony publiczne; robots.txt sprawdzany przy każdym pobraniu; niska
  częstotliwość, opisowy User-Agent. Wydawcy odmawiający dostępu automatom nie są pobierani bezpośrednio (Google News `site:`).
- **Gazeta.pl / Agora**: robots.txt zawiera zastrzeżenie eksploracji tekstów i danych (art. 4 ust. 3 dyrektywy DSM) —
  dodatkowy powód, by nie pobierać ich treści bezpośrednio.
- **Facebook/Instagram/LinkedIn/TikTok**: regulaminy zabraniają automatycznego pozyskiwania danych bez zgody;
  korzystamy z dostawców (Apify, AnyAPI/JustOneAPI przez Composio), którzy biorą na siebie warstwę techniczną,
  ale ryzyko regulaminowe pozostaje — tylko treści publiczne, bez kont prywatnych (mapper pomija `private`).
- **X**: oficjalne API (płatne) — zgodne z regulaminem.

## Niezawodność

- Kanały RSS i Google News: wysoka; pojedyncze błędy kanału nie zatrzymują konektora (lista błędów w logu).
- Blokady botów (Imperva, Cloudflare, odcisk TLS Node.js, captcha) zmieniają się — w ciągu doby zablokowały się
  Niezależna, mgr.farm i Tobacco Reporter. Sprawdzaj „Stan źródeł” na `/media` i `scripts/check-media-sources.ts`;
  zablokowany kanał przenieś do `BLOCKED_SOURCES` (Google News) albo wyłącz `MEDIA_FEEDS_DISABLED`.
- Ścieżki aktualności gov.pl bywają zmieniane (np. MS: `aktualnosci` → `aktualnosci-wydarzenia`); przekierowanie
  na stronę główną jest zgłaszane jako błąd zamiast cichego pobrania złej listy.
- gov.pl: parsowanie HTML — zmiana szablonu spowoduje błąd „brak wiadomości na liście”.
- Telegram: ~20 ostatnich wiadomości na kanał na przebieg.
- Bluesky bez logowania bywa niedostępny (403) — ustaw hasło aplikacji.
