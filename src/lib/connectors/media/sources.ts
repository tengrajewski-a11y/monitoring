/**
 * Katalog źródeł mediów (polskich i europejskich): kanały RSS/Atom, mapy Google News
 * (`news-sitemap`), strony aktualności gov.pl oraz wydawcy BLOKUJĄCY automaty, pokrywani przez
 * Google News (`site:`).
 *
 * Zasady (decyzja właściciela, 8.12.2026):
 *  - tylko publicznie oferowane kanały: RSS/Atom, mapy news-sitemap wskazane w robots.txt,
 *    oficjalne API, strony aktualności instytucji (gov.pl nie ma RSS),
 *  - uczciwy User-Agent (`TrinityTrustMonitor/1.0 …`), respektujemy robots.txt (`robots.ts`),
 *  - jeśli wydawca odmawia dostępu automatom (403 / wyzwanie anty-botowe / 403 na robots.txt /
 *    Disallow), NIE obchodzimy tego — źródło ląduje w BLOCKED_SOURCES i jest pokrywane przez
 *    wyszukiwanie Google News z operatorem `site:`.
 *
 * Każdy kanał zweryfikowano na żywo 8.12.2026 z tego serwera (klient Node.js, nasz User-Agent):
 * HTTP 200, poprawny XML, robots.txt pozwala, świeże wpisy (najnowszy < 7 dni). Skrypt
 * kontrolny: `npx tsx scripts/check-media-sources.ts`.
 */
import type { FeedRegion } from "./config";

export type SourceCategory = "agencja" | "portal" | "radio-tv" | "prasa" | "branzowe" | "instytucje" | "ue";

export const SOURCE_CATEGORY_LABEL: Record<SourceCategory, string> = {
  agencja: "Agencja PAP",
  portal: "Portale ogólne",
  "radio-tv": "Radio i TV",
  prasa: "Prasa, biznes, prawo",
  branzowe: "Media branżowe",
  instytucje: "Instytucje",
  ue: "Media i instytucje UE",
};

export type FeedConfig = {
  /** Krótki identyfikator; platforma pozycji = `rss:<id>`. */
  id: string;
  name: string;
  url: string;
  /** Dziedziny przypisywane wszystkim wpisom (kanały branżowe). */
  domains: string[];
  /**
   * true = kanał ogólny: wpis trafia do bazy tylko, jeśli pasuje do słów kluczowych
   * którejś dziedziny lub frazy obserwowanej. false = kanał branżowy (wszystkie wpisy).
   */
  filter: boolean;
  /** "pl" = media polskie (domyślnie), "eu" = media/instytucje europejskie. */
  region?: FeedRegion;
  /** "rss" (RSS/Atom, domyślnie) albo "sitemap" (Google News sitemap z robots.txt). */
  kind?: "rss" | "sitemap";
  /** Język treści (domyślnie "pl" dla regionu pl, "en" dla eu). */
  lang?: string;
  /**
   * Tylko wpisy z wyraźnym kontekstem unijnym/polskim (EU, European, Brussels, Poland…).
   * Dla anglojęzycznych mediów branżowych o zasięgu globalnym — żeby nie zalały monitoringu.
   */
  euOnly?: boolean;
  category?: SourceCategory;
};

const ENERGIA = "energetyka-i-klimat";
const ZDROWIE = "zdrowie-i-farmacja";
const CYFRA = "cyfryzacja-i-telekomunikacja";
const HANDEL = "handel-i-e-commerce";
const TECH = "technologie";
const TYTON = "tyton";

const pl = (category: SourceCategory, feeds: Omit<FeedConfig, "category">[]): FeedConfig[] =>
  feeds.map((f) => ({ ...f, category }));

export const RSS_FEEDS: FeedConfig[] = [
  // --- Agencja PAP (www.pap.pl za Imperva — pokrywamy przez Google News `site:pap.pl`) ---
  ...pl("agencja", [
    { id: "pap-biznes", name: "PAP Biznes", url: "https://biznes.pap.pl/rss", domains: [], filter: true },
    { id: "pap-mediaroom", name: "PAP MediaRoom (komunikaty prasowe)", url: "https://pap-mediaroom.pl/rss.xml", domains: [], filter: true },
    { id: "pap-samorzad", name: "PAP Serwis Samorządowy", url: "https://samorzad.pap.pl/rss.xml", domains: [], filter: true },
    { id: "pap-nauka", name: "PAP Nauka w Polsce", url: "https://naukawpolsce.pl/rss.xml", domains: [], filter: true },
  ]),
  // --- Portale ogólne ---
  ...pl("portal", [
    { id: "wp", name: "Wirtualna Polska – Wiadomości", url: "https://wiadomosci.wp.pl/rss.xml", domains: [], filter: true },
    { id: "money", name: "money.pl", url: "https://www.money.pl/rss/rss.xml", domains: [], filter: true },
    { id: "interia", name: "Interia – Wydarzenia", url: "https://wydarzenia.interia.pl/feed", domains: [], filter: true },
    { id: "interia-biznes", name: "Interia Biznes", url: "https://biznes.interia.pl/feed", domains: [], filter: true },
    { id: "natemat", name: "naTemat", url: "https://natemat.pl/rss/wszystkie", domains: [], filter: true },
    { id: "dziennik", name: "Dziennik.pl", url: "https://wiadomosci.dziennik.pl/.feed", domains: [], filter: true },
    { id: "infor", name: "Infor.pl", url: "https://www.infor.pl/.feed", domains: [], filter: true },
  ]),
  // --- Radio i telewizja ---
  ...pl("radio-tv", [
    { id: "polsatnews", name: "Polsat News", url: "https://www.polsatnews.pl/rss/wszystkie.xml", domains: [], filter: true },
    { id: "polsatnews-biznes", name: "Polsat News – Biznes", url: "https://www.polsatnews.pl/rss/biznes.xml", domains: [], filter: true },
    { id: "tvpinfo", name: "TVP Info", url: "https://www.tvp.info/tvp.info/rss+xml.php", domains: [], filter: true },
    { id: "rmf24", name: "RMF24", url: "https://www.rmf24.pl/feed", domains: [], filter: true },
    { id: "rmf24-ekonomia", name: "RMF24 – Ekonomia", url: "https://www.rmf24.pl/ekonomia/feed", domains: [], filter: true },
  ]),
  // --- Prasa, biznes, prawo, media o mediach ---
  ...pl("prasa", [
    { id: "rp", name: "Rzeczpospolita", url: "https://www.rp.pl/rss_main", domains: [], filter: true },
    { id: "rp-ekonomia", name: "Rzeczpospolita – Ekonomia", url: "https://www.rp.pl/rss/451-ekonomia", domains: [], filter: true },
    { id: "rp-prawo", name: "Rzeczpospolita – Prawo", url: "https://www.rp.pl/rss/671-prawo", domains: [], filter: true },
    { id: "parkiet", name: "Parkiet", url: "https://www.parkiet.com/rss_main", domains: [], filter: true },
    { id: "dgp", name: "Dziennik Gazeta Prawna", url: "https://www.gazetaprawna.pl/.feed", domains: [], filter: true },
    { id: "forsal", name: "Forsal.pl", url: "https://forsal.pl/.feed", domains: [], filter: true },
    { id: "forbes", name: "Forbes Polska", url: "https://www.forbes.pl/.feed", domains: [], filter: true },
    { id: "polityka", name: "Polityka", url: "https://www.polityka.pl/rss/articles.xml?list=517", domains: [], filter: true },
    { id: "tygodnik-powszechny", name: "Tygodnik Powszechny", url: "https://www.tygodnikpowszechny.pl/rss.xml", domains: [], filter: true },
    { id: "krytyka-polityczna", name: "Krytyka Polityczna", url: "https://krytykapolityczna.pl/feed/", domains: [], filter: true },
    { id: "niezalezna", name: "Niezależna.pl", url: "https://niezalezna.pl/feed", domains: [], filter: true },
    { id: "oko-press", name: "OKO.press", url: "https://oko.press/feed", domains: [], filter: true },
    { id: "notesfrompoland", name: "Notes from Poland", url: "https://notesfrompoland.com/feed/", domains: [], filter: true, lang: "en" },
    { id: "300gospodarka", name: "300Gospodarka", url: "https://300gospodarka.pl/feed", domains: [], filter: true },
    { id: "strefainwestorow", name: "Strefa Inwestorów", url: "https://strefainwestorow.pl/rss.xml", domains: [], filter: true },
    { id: "wnp", name: "wnp.pl", url: "https://www.wnp.pl/rss/serwis_rss.xml", domains: [], filter: true },
    { id: "portalsamorzadowy", name: "Portal Samorządowy – gospodarka", url: "https://www.portalsamorzadowy.pl/rss/gospodarka.xml", domains: [], filter: true },
    { id: "prawo-pl", name: "Prawo.pl", url: "https://prawo.pl/sitemap_news.xml", kind: "sitemap", domains: [], filter: true },
    { id: "bezprawnik", name: "Bezprawnik", url: "https://bezprawnik.pl/feed/", domains: [], filter: true },
    { id: "defence24", name: "Defence24", url: "https://defence24.pl/_rss", domains: [], filter: true },
    { id: "wirtualnemedia", name: "Wirtualnemedia.pl", url: "https://www.wirtualnemedia.pl/rss/aktualnosci", domains: [], filter: true },
    { id: "press", name: "Press.pl", url: "https://www.press.pl/rss", domains: [], filter: true },
  ]),
  // --- Media branżowe ---
  ...pl("branzowe", [
    // Energetyka i klimat
    { id: "wnp-energia", name: "wnp.pl – Energia", url: "https://www.wnp.pl/rss/energia_rss.xml", domains: [ENERGIA], filter: false },
    { id: "rp-energia", name: "Rzeczpospolita – Energia", url: "https://energia.rp.pl/rss_main", domains: [ENERGIA], filter: false },
    { id: "wysokienapiecie", name: "WysokieNapiecie.pl", url: "https://wysokienapiecie.pl/feed/", domains: [ENERGIA], filter: false },
    { id: "energetyka24", name: "Energetyka24", url: "https://energetyka24.com/_rss", domains: [ENERGIA], filter: false },
    { id: "biznesalert", name: "BiznesAlert", url: "https://biznesalert.pl/feed/", domains: [ENERGIA], filter: false },
    { id: "cire", name: "CIRE.pl – energetyka", url: "https://www.cire.pl/rss/energetyka.xml", domains: [ENERGIA], filter: false },
    { id: "nettg", name: "Nettg.pl (górnictwo)", url: "https://nettg.pl/rss", domains: [], filter: true },
    { id: "globenergia", name: "Globenergia", url: "https://globenergia.pl/feed/", domains: [ENERGIA], filter: false },
    { id: "smoglab", name: "SmogLab", url: "https://smoglab.pl/feed/", domains: [ENERGIA], filter: false },
    // Zdrowie i farmacja
    { id: "rynekzdrowia", name: "Rynek Zdrowia", url: "https://www.rynekzdrowia.pl/Kanal/all.xml", domains: [ZDROWIE], filter: false },
    { id: "rp-zdrowie", name: "Rzeczpospolita – Zdrowie", url: "https://www.rp.pl/rss/3551-zdrowie", domains: [ZDROWIE], filter: false },
    { id: "termedia", name: "Termedia (Kurier MP)", url: "https://www.termedia.pl/news-sitemap.xml", kind: "sitemap", domains: [ZDROWIE], filter: false },
    { id: "mgrfarm", name: "mgr.farm", url: "https://mgr.farm/feed/", domains: [ZDROWIE], filter: false },
    { id: "medicalpress", name: "Medical Press", url: "https://www.medicalpress.pl/feed/", domains: [ZDROWIE], filter: false },
    // Cyfryzacja i telekomunikacja
    { id: "telko", name: "Telko.in", url: "https://www.telko.in/rss", domains: [CYFRA], filter: false },
    { id: "cyberdefence24", name: "CyberDefence24", url: "https://cyberdefence24.pl/_rss", domains: [CYFRA], filter: false },
    { id: "infosecurity24", name: "InfoSecurity24", url: "https://infosecurity24.pl/_rss", domains: [CYFRA], filter: false },
    { id: "computerworld", name: "Computerworld", url: "https://www.computerworld.pl/feed/", domains: [CYFRA], filter: false },
    { id: "sekurak", name: "Sekurak", url: "https://sekurak.pl/feed/", domains: [CYFRA], filter: false },
    { id: "niebezpiecznik", name: "Niebezpiecznik", url: "https://niebezpiecznik.pl/feed/", domains: [CYFRA], filter: false },
    { id: "dobreprogramy", name: "Dobreprogramy", url: "https://www.dobreprogramy.pl/rss/aktualnosci", domains: [], filter: true },
    { id: "telepolis", name: "Telepolis.pl", url: "https://www.telepolis.pl/rss", domains: [CYFRA], filter: true },
    { id: "cashless", name: "Cashless (płatności)", url: "https://www.cashless.pl/rss", domains: [], filter: true },
    // Technologie i AI
    { id: "rp-cyfrowa", name: "Rzeczpospolita – Cyfrowa", url: "https://cyfrowa.rp.pl/rss_main", domains: [TECH], filter: false },
    { id: "itwiz", name: "ITwiz", url: "https://itwiz.pl/feed/", domains: [TECH], filter: false },
    { id: "crn", name: "CRN Polska", url: "https://crn.pl/feed/", domains: [TECH], filter: false },
    { id: "itreseller", name: "ITReseller", url: "https://itreseller.pl/feed/", domains: [TECH], filter: false },
    { id: "wnp-tech", name: "wnp.pl – Technologie", url: "https://www.wnp.pl/rss/tech_rss.xml", domains: [], filter: true },
    { id: "spidersweb", name: "Spider's Web", url: "https://spidersweb.pl/feed", domains: [], filter: true },
    { id: "antyweb", name: "Antyweb", url: "https://antyweb.pl/feed", domains: [], filter: true },
    { id: "chip", name: "Chip.pl", url: "https://www.chip.pl/feed", domains: [], filter: true },
    { id: "geekweek", name: "Geekweek (Interia)", url: "https://geekweek.interia.pl/feed", domains: [], filter: true },
    { id: "benchmark", name: "Benchmark.pl", url: "https://www.benchmark.pl/rss/aktualnosci-pliki.xml", domains: [], filter: true },
    { id: "space24", name: "Space24", url: "https://space24.pl/_rss", domains: [], filter: true },
    // Handel i e-commerce (oraz rynek wyrobów tytoniowych — media handlowe)
    { id: "dlahandlu", name: "dlahandlu.pl – sieci handlowe", url: "https://www.dlahandlu.pl/rss/hn_sieci.xml", domains: [HANDEL], filter: false },
    { id: "wiadomoscihandlowe", name: "Wiadomości Handlowe", url: "https://www.wiadomoscihandlowe.pl/feed", domains: [HANDEL], filter: false },
    { id: "portalspozywczy", name: "PortalSpożywczy.pl", url: "https://www.portalspozywczy.pl/rss/serwis_rss.xml", domains: [], filter: true },
    { id: "wiadomoscikosmetyczne", name: "Wiadomości Kosmetyczne", url: "https://www.wiadomoscikosmetyczne.pl/feed", domains: [], filter: true },
    { id: "eizba", name: "Izba Gospodarki Elektronicznej", url: "https://eizba.pl/feed/", domains: [HANDEL], filter: false },
  ]),
  // --- Instytucje (oficjalne kanały RSS; resorty z gov.pl — patrz GOVPL_SITES) ---
  ...pl("instytucje", [
    { id: "knf", name: "KNF – komunikaty", url: "https://www.knf.gov.pl/api/rss", domains: [], filter: true },
    { id: "nik", name: "NIK – aktualności", url: "https://www.nik.gov.pl/rss/id,1.html", domains: [], filter: true },
    { id: "cert", name: "CERT Polska", url: "https://cert.pl/rss.xml", domains: [CYFRA], filter: false },
    {
      id: "pse",
      name: "PSE – aktualności",
      url: "https://www.pse.pl/home/-/asset_publisher/sBY9fi0vULd2/rss?safeargs=705f705f63616368656162696c6974793d63616368654c6576656c46756c6c",
      domains: [ENERGIA],
      filter: false,
    },
  ]),

  // --- Media i instytucje europejskie (filtrowane; dopasowanie także po angielskich terminach) ---
  ...pl("ue", [
    { id: "euobserver", name: "EUobserver", url: "https://euobserver.com/feed", domains: [], filter: true, region: "eu" },
    { id: "euronews", name: "Euronews (EN)", url: "https://www.euronews.com/rss", domains: [], filter: true, region: "eu", euOnly: true },
    { id: "euronews-pl", name: "Euronews (PL)", url: "https://pl.euronews.com/rss", domains: [], filter: true, region: "eu", lang: "pl" },
    { id: "eunews", name: "Eunews", url: "https://www.eunews.it/en/feed/", domains: [], filter: true, region: "eu" },
    { id: "ec-presscorner", name: "Komisja Europejska – Press corner", url: "https://ec.europa.eu/commission/presscorner/api/rss?language=en&pagesize=40", domains: [], filter: true, region: "eu" },
    { id: "europarl-press", name: "Parlament Europejski – komunikaty prasowe", url: "https://www.europarl.europa.eu/rss/doc/press-releases/en.xml", domains: [], filter: true, region: "eu" },
    { id: "consilium-press", name: "Rada UE – komunikaty prasowe", url: "https://www.consilium.europa.eu/en/rss/pressreleases.ashx", domains: [], filter: true, region: "eu" },
    // Prasa branżowa tytoniowa (EN, zasięg globalny) — tylko wpisy z kontekstem UE/Polski.
    { id: "tobaccoreporter", name: "Tobacco Reporter", url: "https://tobaccoreporter.com/feed", domains: [TYTON], filter: false, region: "eu", euOnly: true },
    { id: "tobaccojournal", name: "Tobacco Journal International", url: "https://www.tobaccojournal.com/feed/", domains: [TYTON], filter: false, region: "eu", euOnly: true },
    { id: "vapingpost", name: "Vaping Post", url: "https://www.vapingpost.com/feed/", domains: [TYTON], filter: false, region: "eu", euOnly: true },
  ]),
];

/** Wyraźny kontekst unijny/polski w tekście anglojęzycznym (filtr `euOnly`). */
export const EU_CONTEXT = /\b(EU|E\.U\.|European|Europe|Brussels|Commission|MEPs?|TPD|TED|Poland|Polish|Warsaw)\b/;

/**
 * Wydawcy i instytucje, którzy odmawiają dostępu automatom albo nie mają publicznego kanału
 * (stan 8.12.2026) — pokrywani przez Google News z operatorem `site:`:
 *  - `gn: "terms"` — w zapytaniach dziedzinowych `(terminy) (site:a OR site:b …)` (duże portale),
 *  - `gn: "all"` — osobne zapytanie `site:x` bez terminów (instytucje o małym wolumenie;
 *    wpisy filtrowane słowami kluczowymi albo, z `domains`, przypisane do dziedziny).
 */
export type BlockedSource = {
  site: string;
  name: string;
  category: SourceCategory;
  /** "blocked" = odmowa automatom (403/wyzwanie/robots), "no-feed" = brak publicznego kanału. */
  status: "blocked" | "no-feed";
  reason: string;
  gn: "terms" | "all";
  region?: FeedRegion;
  domains?: string[];
};

const R403 = "403 dla klienta automatycznego (także robots.txt)";
const CF = "Cloudflare: wyzwanie anty-botowe (403 cf-mitigated)";

export const BLOCKED_SOURCES: BlockedSource[] = [
  // Agencja / portale / radio-TV
  { site: "pap.pl", name: "PAP", category: "agencja", status: "blocked", reason: "Imperva/Incapsula: strona-wyzwanie zamiast RSS", gn: "terms" },
  { site: "onet.pl", name: "Onet", category: "portal", status: "blocked", reason: R403, gn: "terms" },
  { site: "gazeta.pl", name: "Gazeta.pl", category: "portal", status: "blocked", reason: R403, gn: "terms" },
  { site: "fakt.pl", name: "Fakt", category: "portal", status: "blocked", reason: R403, gn: "terms" },
  { site: "se.pl", name: "Super Express", category: "portal", status: "no-feed", reason: "brak publicznego RSS i news-sitemap", gn: "terms" },
  { site: "tvn24.pl", name: "TVN24", category: "radio-tv", status: "blocked", reason: R403, gn: "terms" },
  { site: "radiozet.pl", name: "Radio ZET", category: "radio-tv", status: "blocked", reason: R403, gn: "terms" },
  { site: "polskieradio.pl", name: "Polskie Radio", category: "radio-tv", status: "blocked", reason: "robots.txt zabrania /rss i news-sitemap (polskieradio24.pl)", gn: "terms" },
  { site: "polskieradio24.pl", name: "Polskie Radio 24", category: "radio-tv", status: "blocked", reason: "robots.txt zabrania /rss i news-sitemap", gn: "terms" },
  { site: "tokfm.pl", name: "TOK FM", category: "radio-tv", status: "blocked", reason: R403, gn: "terms" },
  // Prasa / biznes
  { site: "wyborcza.pl", name: "Gazeta Wyborcza", category: "prasa", status: "blocked", reason: R403, gn: "terms" },
  { site: "pb.pl", name: "Puls Biznesu", category: "prasa", status: "blocked", reason: R403, gn: "terms" },
  { site: "businessinsider.com.pl", name: "Business Insider Polska", category: "prasa", status: "blocked", reason: R403, gn: "terms" },
  { site: "bankier.pl", name: "Bankier.pl", category: "prasa", status: "blocked", reason: CF, gn: "terms" },
  { site: "newsweek.pl", name: "Newsweek Polska", category: "prasa", status: "blocked", reason: R403, gn: "terms" },
  { site: "wprost.pl", name: "Wprost", category: "prasa", status: "blocked", reason: "403 na RSS i news-sitemap", gn: "terms" },
  { site: "dorzeczy.pl", name: "Do Rzeczy", category: "prasa", status: "blocked", reason: "403 na RSS i news-sitemap", gn: "terms" },
  { site: "wpolityce.pl", name: "wPolityce", category: "prasa", status: "blocked", reason: "403 na RSS", gn: "terms" },
  { site: "obserwatorfinansowy.pl", name: "Obserwator Finansowy", category: "prasa", status: "blocked", reason: "403", gn: "terms" },
  { site: "isbnews.pl", name: "ISBnews", category: "prasa", status: "blocked", reason: "503 dla klienta automatycznego", gn: "terms" },
  // Branżowe
  { site: "gramwzielone.pl", name: "Gramwzielone.pl", category: "branzowe", status: "no-feed", reason: "kanał RSS zwraca pustą odpowiedź, brak news-sitemap", gn: "terms" },
  { site: "pulsmedycyny.pl", name: "Puls Medycyny", category: "branzowe", status: "no-feed", reason: "brak RSS i news-sitemap", gn: "terms" },
  { site: "medexpress.pl", name: "Medexpress", category: "branzowe", status: "no-feed", reason: "brak RSS i news-sitemap", gn: "terms" },
  { site: "medonet.pl", name: "Medonet", category: "branzowe", status: "blocked", reason: R403, gn: "terms" },
  { site: "politykazdrowotna.com", name: "Polityka Zdrowotna", category: "branzowe", status: "blocked", reason: "403", gn: "terms" },
  { site: "komputerswiat.pl", name: "Komputer Świat", category: "branzowe", status: "blocked", reason: R403, gn: "terms" },
  { site: "handelextra.pl", name: "HandelExtra", category: "branzowe", status: "no-feed", reason: "brak RSS (strona HTML pod /feed)", gn: "terms" },
  // Instytucje (małe wolumeny — zapytanie `site:` bez terminów)
  { site: "sejm.gov.pl", name: "Sejm RP", category: "instytucje", status: "blocked", reason: "Imperva/Incapsula (www.sejm.gov.pl); dane legislacyjne z api.sejm.gov.pl", gn: "all" },
  { site: "senat.gov.pl", name: "Senat RP", category: "instytucje", status: "blocked", reason: CF, gn: "all" },
  { site: "prezydent.pl", name: "Prezydent RP", category: "instytucje", status: "blocked", reason: R403, gn: "all" },
  { site: "nbp.pl", name: "NBP", category: "instytucje", status: "blocked", reason: "403", gn: "all" },
  { site: "uokik.gov.pl", name: "UOKiK", category: "instytucje", status: "no-feed", reason: "brak RSS", gn: "all", domains: [HANDEL] },
  { site: "ure.gov.pl", name: "URE", category: "instytucje", status: "no-feed", reason: "brak RSS (pusta odpowiedź)", gn: "all", domains: [ENERGIA] },
  { site: "uke.gov.pl", name: "UKE", category: "instytucje", status: "no-feed", reason: "brak RSS", gn: "all", domains: [CYFRA] },
  { site: "stat.gov.pl", name: "GUS", category: "instytucje", status: "no-feed", reason: "brak RSS", gn: "all" },
  { site: "nfz.gov.pl", name: "NFZ", category: "instytucje", status: "no-feed", reason: "brak RSS", gn: "all", domains: [ZDROWIE] },
  { site: "urpl.gov.pl", name: "URPL", category: "instytucje", status: "no-feed", reason: "brak RSS", gn: "all", domains: [ZDROWIE] },
  { site: "aotm.gov.pl", name: "AOTMiT", category: "instytucje", status: "blocked", reason: R403, gn: "all", domains: [ZDROWIE] },
  // Media UE
  { site: "politico.eu", name: "Politico Europe", category: "ue", status: "blocked", reason: "403", gn: "terms", region: "eu" },
  { site: "euractiv.com", name: "Euractiv", category: "ue", status: "blocked", reason: "403 dla klienta Node.js", gn: "terms", region: "eu" },
];

/** Wydawcy pokrywani przez Google News `site:` (zapytania dziedzinowe). */
export const GOOGLE_NEWS_SITES: { site: string; name: string; region: FeedRegion }[] = BLOCKED_SOURCES.filter(
  (s) => s.gn === "terms",
).map((s) => ({ site: s.site, name: s.name, region: s.region ?? "pl" }));

export type GovPlSite = {
  /** Fragment adresu: https://www.gov.pl/web/<slug>/<path> */
  slug: string;
  /** Ścieżka listy aktualności (domyślnie "wiadomosci"). */
  path?: string;
  name: string;
  domains: string[];
  filter: boolean;
};

/**
 * Aktualności resortów z gov.pl (brak RSS — parsowanie listy HTML; robots.txt gov.pl nie
 * zabrania). Ścieżki zweryfikowane 8.12.2026 — część resortów używa „aktualnosci”, a nie
 * „wiadomosci” (nieistniejąca ścieżka przekierowuje na stronę główną gov.pl).
 */
export const GOVPL_SITES: GovPlSite[] = [
  { slug: "premier", path: "wydarzenia", name: "Kancelaria Prezesa Rady Ministrów", domains: [], filter: true },
  { slug: "premier", path: "komunikaty-cir", name: "KPRM – komunikaty po posiedzeniach Rady Ministrów", domains: [], filter: true },
  { slug: "klimat", name: "Ministerstwo Klimatu i Środowiska", domains: [ENERGIA], filter: false },
  { slug: "energia", name: "Ministerstwo Energii", domains: [ENERGIA], filter: false },
  { slug: "zdrowie", name: "Ministerstwo Zdrowia", domains: [ZDROWIE], filter: false },
  { slug: "gis", name: "Główny Inspektorat Sanitarny", domains: [], filter: true },
  { slug: "cyfryzacja", name: "Ministerstwo Cyfryzacji", domains: [CYFRA], filter: false },
  { slug: "rozwoj-technologia", name: "Ministerstwo Rozwoju i Technologii", domains: [], filter: true },
  { slug: "aktywa-panstwowe", name: "Ministerstwo Aktywów Państwowych", domains: [], filter: true },
  { slug: "finanse", name: "Ministerstwo Finansów", domains: [], filter: true },
  { slug: "kas", name: "Krajowa Administracja Skarbowa", domains: [], filter: true },
  { slug: "infrastruktura", path: "aktualnosci", name: "Ministerstwo Infrastruktury", domains: [], filter: true },
  { slug: "rolnictwo", name: "Ministerstwo Rolnictwa i Rozwoju Wsi", domains: [], filter: true },
  { slug: "sprawiedliwosc", path: "aktualnosci", name: "Ministerstwo Sprawiedliwości", domains: [], filter: true },
  { slug: "mswia", path: "aktualnosci", name: "MSWiA", domains: [], filter: true },
  { slug: "obrona-narodowa", path: "aktualnosci5", name: "Ministerstwo Obrony Narodowej", domains: [], filter: true },
  { slug: "rodzina", path: "aktualnosci-wiadomosci", name: "Ministerstwo Rodziny, Pracy i Polityki Społecznej", domains: [], filter: true },
  { slug: "fundusze-regiony", path: "aktualnosci1", name: "Ministerstwo Funduszy i Polityki Regionalnej", domains: [], filter: true },
  { slug: "dyplomacja", path: "aktualnosci", name: "Ministerstwo Spraw Zagranicznych", domains: [], filter: true },
  { slug: "nauka", name: "Ministerstwo Nauki i Szkolnictwa Wyższego", domains: [], filter: true },
  { slug: "edukacja", name: "Ministerstwo Edukacji", domains: [], filter: true },
  { slug: "kultura", path: "aktualnosci", name: "Ministerstwo Kultury i Dziedzictwa Narodowego", domains: [], filter: true },
];

export function govPlSiteKey(site: Pick<GovPlSite, "slug" | "path">): string {
  return site.path && site.path !== "wiadomosci" ? `${site.slug}-${site.path}` : site.slug;
}
