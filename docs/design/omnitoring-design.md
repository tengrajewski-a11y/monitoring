# Omnitoring — kierunek projektowy i system wizualny

> **Omnitoring** · *All Channels. One Intelligence.*
> Produkt Trinity Trust Corporate Counsel — monitoring legislacji, komisji
> sejmowych, mediów i social mediów w jednym miejscu.

Ten dokument opisuje zasady, markę i system projektowy aplikacji. Kod systemu
znajduje się w `src/app/globals.css` (tokeny), `src/components/ui/`
(prymitywy), `src/components/brand/` (znak), `src/components/shell/`
(nawigacja) i `src/lib/channels.ts` (kanały i ich kolory).

---

## 1. Zasady

1. **Lekko, ale poważnie.** Dużo światła i powietrza, cienkie linie — ale
   charakter produktu public affairs / legal intelligence, nie „aplikacji AI”
   (feedback #1: bez fioletu, poświat, orbit i powitań). Skalę pokazujemy
   *danymi*: pasek „Zasięg źródeł” z liczbami per kanał, a na samej górze
   pulpitu to, co najważniejsze — nadchodzące posiedzenia komisji i kluczowe
   akty prawne.
2. **Jedna inteligencja, wiele kanałów.** Każdy element ma kanał (skąd
   pochodzi) i dziedzinę (czego dotyczy). Kanał = ikona + kolor kanału;
   dziedzina = kropka w kolorze dziedziny. Te dwa kody są spójne w całej
   aplikacji.
3. **Najpierw zmiana, potem archiwum.** Ekrany zaczynają się od tego, co
   nowe i co się zmieniło („Co się zmieniło”, „Nowe dziś”), pełne listy są
   krok dalej.
4. **Spokojna hierarchia.** Atrament (granat) dla głównej akcji i stanu
   aktywnego, mosiądz jako jedyny ciepły akcent wyróżnień (nowości, rdzeń
   znaku). Kolory kanałów i dziedzin niosą kodowanie treści; wariant „Pełny
   kolor” używa ich śmielej.
5. **Telefon to pełnoprawny ekran.** Dolny pasek z pięcioma celami, arkusz
   „Więcej”, karty zamiast tabel, cele dotykowe ≥ 44 px.
6. **Dostępność jest domyślna.** Kontrast AA, widoczny fokus, pełna obsługa
   klawiaturą, `prefers-reduced-motion`, kolor nigdy nie jest jedynym nośnikiem
   informacji (zawsze ikona/etykieta).

## 2. Marka

### Symbol
Pierścień z **pięciu segmentów** (kanały: legislacja, parlament, media,
social, analiza) wokół **jednego rdzenia**. Czyta się jako litera „O” (Omni)
i pieczęć. Rdzeń jest zawsze w **mosiądzu** (`--brass`), segmenty w kolorze
tekstu.

- Źródła: `public/brand/omnitoring-symbol.svg` (+ `-dark`, `-mono`).
- W kodzie: `<BrandMark />` (`src/components/brand/BrandMark.tsx`) — rysowany
  inline, dziedziczy kolory z tokenów, więc działa w obu motywach.
- Minimalny rozmiar: 16 px (favicon używa wersji na kaflu).
- Pole ochronne: ¼ szerokości symbolu z każdej strony.

### Wordmark
„Omnitoring” w kroju **Newsreader** (500, optyczny rozmiar display) — szeryf
o nowoczesnym, redakcyjnym charakterze; nawiązuje do szeryfowego logotypu
Trinity Trust, ale jest lżejszy i bardziej otwarty. Wersje z tekstem
zamienionym na ścieżki: `omnitoring-wordmark.svg`, `-dark.svg`,
`omnitoring-lockup.svg` (z taglinem). W aplikacji: `<Wordmark />`.

### Tagline
**„All Channels. One Intelligence.”** — zawsze po angielsku, zawsze w tej
pisowni (wielkie litery, dwie kropki). Druga część może być wyróżniona
akcentem. Miejsca: ekran logowania, nagłówek pulpitu, obraz OG, instalator.
Nie używamy go w nagłówkach list ani w komunikatach.

### Ikona aplikacji
Kafel z gradientem atramentu (`#2A4F86 → #14233F`), biały pierścień,
mosiężny rdzeń (`#D9A54A`), promień 22% boku. Obraz OG: wordmark + spis
źródeł (bez konstelacji). Źródło `public/brand/omnitoring-app-icon.svg`, PNG 1024/512/192
w `public/brand/`, favicon i apple-icon w `src/app/`. Generatory:
`scripts/brand/`.

### Rekomendacja Trinity Trust
Logo Trinity Trust (`public/brand/trinity-trust-logo.webp`) pełni rolę
**endorsementu**: „by Trinity Trust Corporate Counsel” — na ekranie
logowania, w stopce paska bocznego i w arkuszu „Więcej”. Nigdy jako główny
znak aplikacji, nigdy większe niż wordmark. W ciemnym motywie logo jest
odwracane (`invert` + `mix-blend-mode: screen`), w jasnym łączone przez
`multiply`, żeby białe tło pliku zniknęło. Komponent: `<TrinityEndorsement />`.

## 3. Typografia

| Rola | Krój | Uwagi |
|---|---|---|
| Interfejs, dane, treść | **Inter** (zmienny, `latin` + `latin-ext`) | pełne polskie znaki, cyfry tabelaryczne (`tabular-nums`) w liczbach i tabelach |
| Marka, tytuły stron | **Newsreader** (zmienny, oś `opsz`) | tylko `h1` stron, wordmark, duże liczby na pulpicie nie — te są w Inter |

Obie czcionki ładowane przez `next/font/google` (samohostowane w buildzie,
bez zapytań do Google w przeglądarce; zgodne z CSP `font-src 'self'`).
*Uwaga dla instalatora:* build wymaga dostępu do `fonts.googleapis.com`
przy pierwszym `next build`; przy budowaniu offline podmienić na
`next/font/local`.

Skala (rem): 0.75 (etykiety) · 0.8125 (meta) · 0.875 (treść UI) · 1 · 1.125 ·
1.375 (tytuł sekcji) · 1.75 / 2.25 (tytuł strony, Newsreader). Interlinia
treści 1.55, tytułów 1.15. Etykiety sekcji: 0.75 rem, 600, `uppercase`,
tracking 0.08em, kolor `muted`.

## 4. Kolor

### Neutralne (chłodne, jasne)
| Token | Jasny | Ciemny | Użycie |
|---|---|---|---|
| `background` | `#F7F8FB` | `#0A0C14` | tło aplikacji |
| `surface` | `#FFFFFF` | `#121522` | karty, panele |
| `sunken` | `#F1F3F7` | `#0E1019` | pola, wiersze hover, tła sekcji |
| `raised` | `#FFFFFF` | `#1A1E2E` | menu, arkusze, toasty |
| `foreground` | `#0E1120` | `#E9EBF3` | tekst główny |
| `secondary` | `#3A4052` | `#C2C7D6` | tekst drugoplanowy |
| `muted` | `#5D6478` | `#959CB0` | meta, etykiety (≥ 5.3:1 / 6.0:1) |
| `subtle` | `#868DA0` | `#6B7287` | tylko dekoracja i osie, nie tekst |
| `border` | `#E3E6EE` | `#232839` | obramowania |
| `border-strong` | `#C5CAD6` | `#353C55` | pola formularzy, separatory aktywne |

### Paleta „Atrament i mosiądz” (feedback #1)
Neutralne są lekko ciepłe: tło `#F7F6F3`, `sunken #F0EFEA`, obramowania
`#E4E2DC`, tekst `#121826`, `muted #5B6372` (5.6:1 na tle). Ciemny: tło
`#0C111B`, powierzchnia `#131A26`, `muted #97A0AE` (6.6:1).

Akcent — **atrament**: `accent #1E3A64` (biały tekst 11.4:1), `accent-soft
#E9EEF6`; w ciemnym `accent #33598F` (biały 7.1:1), `accent-text #A9C1E8`
(9.5:1). Akcent = stan aktywny, główna akcja, fokus (`accent-text`).
**Mosiądz**: `brass #B7862E` (znak, linie), `brass-text #8C5E17` (5.6:1 —
„+N w tym tygodniu”, „za 7 dni”, druga część taglinu), ciemny `#E0B366`.

### Wariant „Pełny kolor”
Atrybut `data-palette="full"` na `<html>` (localStorage `omni-palette`,
przełącznik „Stonowany / Pełny kolor” w menu użytkownika obok motywu; działa w
jasnym i ciemnym). Zmienia: powłokę (pasek boczny i górny) na atramentową
(`.shell-ink` nadpisuje tokeny lokalnie), kafelki kanałów i dziedzin na
pełne kolory, nagłówki grup kanałów (`.fc-head`), tonowane karty dziedzin
(`.dm-card`), kafle KPI i sparkline w kolorze serii (`.stat-tint`, `--s`),
szynę w kolorze kanału na osiach czasu (`.ch-rail`), wypełnione znaczniki
typów zdarzeń. Układ i treść bez zmian — tylko CSS.

### Statusy (zarezerwowane)
sukces `#15803D` / `#4ADE80`, ostrzeżenie `#B45309` / `#FBBF24`, błąd
`#B91C1C` / `#F87171`, info = akcent. Zawsze z ikoną lub etykietą.

### Dziedziny
Kolory dziedzin pochodzą z bazy (edytowalne w panelu admina), więc system
traktuje je jako **dowolny hex**: kropka w pełnym kolorze, tło chipu
`color-mix(… 10%, transparent)`, **tekst zawsze w tokenie tekstu** (nie w
kolorze dziedziny — gwarancja kontrastu). Wartości domyślne (dopracowane):
Energetyka i klimat `#1E6F5C`, Zdrowie i farmacja `#8E3B46`, Cyfryzacja i
telekomunikacja `#2A4B8D`, Technologie i AI `#6B3FA0`, Handel i e-commerce
`#B8722A`, Tytoń i wyroby nikotynowe `#6E6A2F` (oliwkowy). Ikony dziedzin
(`<DomainIcon />`, klucz `Domain.icon`): bolt → Zap, cross → HeartPulse,
cpu → MonitorSmartphone, sparkles → **Microchip** (iskry zarezerwowane dla
funkcji AI), shopping-bag → ShoppingBag, leaf → Leaf. Siatki dziedzin są niezależne od liczby dziedzin
(`repeat(auto-fit, minmax(…))`) — dodanie kolejnej nie wymaga zmian w UI.
W ciemnym motywie kropka dziedziny jest rozjaśniana (`color-mix` z bielą),
więc ciemne kolory (oliwkowy, granatowy) pozostają czytelne.

### Kanały
Zdefiniowane w `src/lib/channels.ts` — każdy kanał ma etykietę, ikonę, kolor
i grupę. Kolor kanału występuje wyłącznie w ikonie/kafelku ikony i w
kropkach konstelacji; tekst etykiety pozostaje w tokenach tekstu.

| Grupa | Kanały |
|---|---|
| Legislacja | Sejm `#C2283B`, RCL `#2563EB`, Dz.U. `#5E4B8B`, Monitor Polski `#9A6A2F`, EUR-Lex `#1D4ED8` |
| Parlament | Komisje `#EA580C`, Posiedzenia Sejmu `#BE185D` |
| Media | Media `#0F766E` |
| Social | X `#111827`, Facebook `#0866FF`, LinkedIn `#0A66C2`, Telegram `#0EA5E9`, YouTube `#E11D48`, Mastodon `#6364FF`, Bluesky `#1185FE` |

W ciemnym motywie kafelki ikon używają tła `color-mix(kolor 22%, surface)`
i jaśniejszej wersji glifu (mieszanie z bielą), więc ciemne kolory (X)
pozostają widoczne.

## 5. Motywy

Jasny jest domyślny. Ciemny: z `prefers-color-scheme` **lub** z
przełącznika (Jasny / Ciemny / Systemowy) w menu użytkownika; wybór zapisany
w `localStorage` (`omni-theme`), stosowany skryptem w `<head>` przed
pierwszym malowaniem (bez mignięcia). Niezależnie: kolorystyka Stonowany /
Pełny kolor (`omni-palette`, `data-palette`) — ten sam skrypt. Atrybut `data-theme` na `<html>`;
wariant Tailwind `dark:` jest z nim powiązany. `theme-color` ustawiony dla
obu schematów.

## 6. Odstępy, promienie, cienie

- Siatka 4 px. Odstępy w kartach 16–20 px (telefon 16), między sekcjami
  32–40 px, między kartami 12 px.
- Szerokość treści: maks. 1200 px, margines boczny 16 px (telefon) / 24 /
  32 px.
- Promienie: `sm 6px` (chipy kwadratowe, pola), `md 10px` (przyciski,
  pola), `lg 14px` (karty), `xl 20px` (panele hero, arkusze), `full` (chipy
  dziedzin, awatary).
- Cienie (subtelne, chłodne): `shadow-xs` dla kart (prawie
  niewidoczny), `shadow-sm` na hover, `shadow-lg` tylko dla warstw
  nakładanych (menu, arkusz, toast). W ciemnym motywie cienie zastępuje
  obramowanie + jaśniejsza powierzchnia.

## 7. Ruch

Powściągliwy i funkcjonalny: 120–200 ms, `cubic-bezier(.2,.8,.2,1)`.
Przejścia kolorów i cieni na hover, wsunięcie arkuszy (200 ms), pojawienie
toastu. Bez animacji dekoracyjnych (konstelację usunięto w feedbacku #1).
Wszystko wyłączone przy `prefers-reduced-motion: reduce`.

## 8. Ikonografia

**lucide-react** (linia 1.75 px, rozmiar 16/18/20 px) dla interfejsu i
kanałów instytucjonalnych (Sejm = `Landmark`, RCL = `FileText`, Dz.U. =
`BookOpen`, Monitor Polski = `ScrollText`, EUR-Lex = `Euro`, Komisje =
`Users`, Posiedzenia = `Mic`, Media = `Newspaper`). Znaki serwisów
społecznościowych jako proste glify SVG (ścieżki z Simple Icons, CC0;
LinkedIn jako neutralny monogram „in”) w `src/components/ui/ChannelIcon.tsx`.
Ikony dekoracyjne mają `aria-hidden`, ikony-przyciski — `aria-label`.

## 9. Wizualizacja danych

- Bez bibliotek wykresów: ręczne SVG renderowane na serwerze.
- **Kafel KPI**: etykieta (zdanie, bez dwukropka), wartość (Inter 600,
  `tabular-nums`), opcjonalnie zmiana vs okres i **sparkline 14 dni**
  — linia 1.5–2 px w odcieniu wyciszonym, ostatni punkt w akcencie; hover
  pokazuje wartość dnia (`<title>`).
- Liczby i etykiety zawsze w tokenach tekstu, kolor serii tylko na znaku.
- Jedna oś, brak wykresów 3D, brak tęczy. Udziały dziedzin jako cienki
  pasek segmentowy (8 px, 2 px przerwy) z legendą.
- Każdy wykres ma alternatywę tekstową (`aria-label` z wartościami).

## 10. Dostępność

- Kontrast tekstu ≥ 4.5:1 (sprawdzone dla wszystkich par tokenów w obu
  motywach), elementy UI ≥ 3:1 dla fokusu i stanów.
- Fokus: pierścień 2 px w akcencie + 2 px odstępu (`:focus-visible`),
  nigdy `outline: none` bez zamiennika.
- Link „Przejdź do treści” na początku strony; `<nav aria-label>`,
  `aria-current="page"` w nawigacji, arkusz „Więcej” jako dialog z
  pułapką fokusu i zamykaniem `Esc`.
- Skrót `⌘K` / `Ctrl+K` oraz `/` otwierają wyszukiwanie.
- Cele dotykowe ≥ 44 px na telefonie, brak poziomego przewijania strony.
- `lang="pl"`, daty i liczby formatowane `pl-PL`.

## 11. Globalny filtr branż

Wybór branż (dziedzin) jest jeden dla całej aplikacji: kontrolka „Branże” w
pasku bocznym (desktop) i w górnym pasku (telefon, arkusz), chipy na pulpicie,
w monitoringu, alertach i komisjach. Zapis: Server Action
`src/app/actions/domain-filter.ts` → ciasteczko `omni-branze` (1 rok) →
odświeżenie widoku; stan optymistyczny w `DomainFilterProvider`.
Serwer: `getDomainFilter(viewer, urlSlug)` (`src/lib/domain-filter.server.ts`)
— parametr `?dziedzina=` ma pierwszeństwo (nota „Dziedzina z linku” z linkiem
powrotu), slugi z ciasteczka są przecinane z dziedzinami użytkownika, a
warunek (`domainFilterWhere`) zawsze łączony AND z zakresem widoczności —
filtr nie poszerza zakresu klienta. Działa na: pulpit (pozycje, zdarzenia,
karty, posiedzenia, akty), /monitoring, /alerty, /media, /szukaj (gdy w
formularzu „Wg filtra branż”), /komisje (statyczne przypisanie komisji do
branż: `src/lib/committee-domains.ts`).

## 12. Znaczniki zdarzeń

`ItemEvent.type` → `<EventTypeBadge />`: **Nowe** (zielony, CirclePlus),
**Etap** (niebieski, Milestone), **Status** (bursztyn, RefreshCcw),
**Historia** (szary, History; także wiersze bez typu). Etykieta zdarzenia w
jednej przyciętej linii obok znacznika i daty.

## 13. Wytyczne dla nowych ekranów

Nowe strony (np. `/sejm`, `/ludzie`, `/szukaj`, `/social`) budujemy wyłącznie z prymitywów `src/components/ui`:

```tsx
<PageHeader eyebrow="Legislacja" title="Sejm" description="…" actions={…} />
<Section title="Najnowsze" action={<Link …>Wszystkie</Link>}>
  <Card>…</Card> / <List>…</List> / <EmptyState … />
</Section>
```

- Pozycję z kanałem pokazuj przez `<ChannelChip channel="X" />` lub
  `<ChannelIcon />`; dziedzinę przez `<DomainChip />`; status przez
  `<StatusBadge />`.
- Wpis nawigacji dodaj w `src/lib/nav.ts` (jedno miejsce) i usuń go z
  listy `PENDING_ROUTES`, gdy strona istnieje.
- Dodaj `loading.tsx` ze `<Skeleton…>` o kształcie docelowej treści.
- Funkcje AI (Zapytaj AI, Briefy) są na razie wstrzymane przez właściciela;
  po ich powrocie oznaczać je ikoną `Sparkles` i akcentem.
