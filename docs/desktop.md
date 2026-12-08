# Omnitoring — aplikacja desktopowa (Windows i macOS)

Omnitoring można zainstalować jako zwykły program na komputerze z **Windows 10/11 (64-bit)**
albo **macOS 11 Big Sur lub nowszym** (Mac z procesorem Apple M1/M2/M3/M4 oraz Mac z procesorem Intel).

Aplikacja działa w jednym z dwóch trybów, wybieranym przy pierwszym uruchomieniu:

| Tryb | Dla kogo | Gdzie są dane |
| --- | --- | --- |
| **Serwer agencji** (zalecany) | Zespół pracujący na wspólnych danych. Aplikacja jest „oknem” na serwer Omnitoring agencji (VPS). | Na serwerze agencji |
| **Ten komputer (tryb lokalny)** | Jedna osoba, praca bez serwera, testy. Aplikacja uruchamia na komputerze własną bazę PostgreSQL i serwer aplikacji. | W folderze danych aplikacji na tym komputerze |

Tryb można w każdej chwili zmienić: menu **Aplikacja → Zmień tryb pracy / serwer…**
(na Macu: menu **Omnitoring → Zmień tryb pracy / serwer…**). Zmiana trybu nie usuwa danych trybu lokalnego.

---

## 1. Pobranie i instalacja

| System | Plik |
| --- | --- |
| Windows 10/11 (64-bit) | `Omnitoring-Setup-<wersja>-x64.exe` |
| macOS — Apple Silicon (M1/M2/M3/M4) | `Omnitoring-<wersja>-arm64.dmg` |
| macOS — Intel | `Omnitoring-<wersja>-x64.dmg` |

Nie wiesz, jaki masz procesor? Na Macu:  → **Ten Mac** → pole „Układ” (Apple M…) lub „Procesor” (Intel…).

> Aplikacja nie jest jeszcze podpisana certyfikatem wydawcy (patrz [Ograniczenia](#8-ograniczenia)),
> dlatego system przy pierwszym uruchomieniu wyświetli ostrzeżenie. To oczekiwane — poniżej, jak je pominąć.

### Windows

1. Uruchom `Omnitoring-Setup-…-x64.exe`.
2. Jeśli pojawi się niebieskie okno **„System Windows ochronił ten komputer”** (SmartScreen):
   kliknij **Więcej informacji**, a następnie **Uruchom mimo to**.
3. Wybierz folder instalacji (domyślnie tylko dla bieżącego użytkownika, bez uprawnień administratora) i kliknij **Zainstaluj**.
4. Omnitoring pojawi się w menu Start i na pulpicie.

### macOS

1. Otwórz plik `.dmg` i przeciągnij ikonę **Omnitoring** na folder **Applications** (Programy).
2. Pierwsze uruchomienie:
   - **macOS 11–14:** w Finderze kliknij aplikację **prawym przyciskiem** (lub z klawiszem Control) → **Otwórz** → w oknie ostrzeżenia ponownie **Otwórz**.
   - **macOS 15 Sequoia i nowsze:** spróbuj otworzyć aplikację, zamknij ostrzeżenie, przejdź do
     **Ustawienia systemowe → Prywatność i ochrona**, przewiń w dół i kliknij **Otwórz mimo to** przy „Omnitoring”, potwierdź hasłem.
3. Jeśli macOS twierdzi, że aplikacja jest **„uszkodzona”** albo tryb lokalny nie może uruchomić bazy danych,
   usuń atrybut kwarantanny w Terminalu i uruchom ponownie:

   ```bash
   xattr -cr /Applications/Omnitoring.app
   ```

Zgoda jest zapamiętywana — kolejne uruchomienia odbywają się bez ostrzeżeń.

---

## 2. Pierwsze uruchomienie

Po starcie pojawia się okno **„Jak chcesz korzystać z Omnitoring?”** z dwiema opcjami.

### Serwer agencji (zalecane)

1. Kliknij **Serwer agencji**.
2. Wpisz adres otrzymany od administratora, np. `https://omnitoring.twojafirma.pl` (samo `omnitoring.twojafirma.pl` też zadziała — aplikacja dopisze `https://`).
3. Kliknij **Sprawdź i połącz**. Aplikacja sprawdza adres `…/api/health`; jeśli serwer nie odpowiada lub to nie jest Omnitoring, zobaczysz komunikat z przyczyną.
4. Zaloguj się kontem, które nadał Ci administrator. Sesja jest zapamiętywana między uruchomieniami.

Linki do zewnętrznych stron (Sejm, EUR-Lex, artykuły) otwierają się w przeglądarce systemowej.

### Ten komputer (tryb lokalny)

1. Kliknij **Ten komputer (tryb lokalny)**.
2. Podaj e-mail i hasło administratora (min. 12 znaków) — to konto do logowania w aplikacji.
3. Kliknij **Utwórz bazę i uruchom**. Aplikacja (zwykle w kilka–kilkanaście sekund):
   tworzy bazę PostgreSQL, zakłada strukturę (migracje), dodaje 5 dziedzin monitoringu
   (Energetyka i klimat, Zdrowie i farmacja, Cyfryzacja i telekomunikacja, Handel i e-commerce,
   Tytoń i wyroby nikotynowe) i konto administratora, a potem uruchamia serwer.
4. Zaloguj się podanym e-mailem i hasłem.
5. W prawym dolnym rogu pojawi się komunikat **„Pobieram dane…”** — pierwszy import z Sejmu, RCL,
   EUR-Lex i mediów trwa kilka minut. Możesz w tym czasie korzystać z aplikacji; po zakończeniu kliknij **Odśwież widok**.

Dane są potem odświeżane automatycznie co 3 godziny, dopóki aplikacja jest otwarta
(oraz przyciskiem **Odśwież dane** na pulpicie). Komputer musi mieć dostęp do internetu.

Wyszukiwarka w trybie lokalnym działa pełnotekstowo (bez wyszukiwania „po znaczeniu”, które wymaga
rozszerzenia pgvector dostępnego na serwerze agencji).

---

## 3. Gdy coś pójdzie nie tak

Każdy błąd uruchomienia kończy się oknem **„Nie udało się uruchomić aplikacji”** z opisem problemu,
ostatnimi wpisami z logu i przyciskami:

- **Spróbuj ponownie** — ponawia start (np. po przywróceniu połączenia z internetem),
- **Otwórz folder logów** — pliki do przesłania administratorowi,
- **Kopiuj szczegóły** — kopiuje opis błędu i fragmenty logów do schowka,
- **Zmień tryb pracy** — np. przejście z trybu lokalnego na serwer agencji.

Logi znajdziesz też w menu **Aplikacja → Otwórz folder logów**.

---

## 4. Gdzie są dane i logi

| | Windows | macOS |
| --- | --- | --- |
| Folder danych | `%APPDATA%\Omnitoring` (np. `C:\Users\Jan\AppData\Roaming\Omnitoring`) | `~/Library/Application Support/Omnitoring` |
| Program | `%LOCALAPPDATA%\Programs\Omnitoring` | `/Applications/Omnitoring.app` |

W folderze danych:

| Plik / folder | Zawartość |
| --- | --- |
| `config.json` | wybrany tryb, adres serwera agencji, porty trybu lokalnego |
| `secrets.json` | wygenerowane hasła bazy i klucze sesji (AUTH_SECRET, INGEST_SECRET) — **nie udostępniaj** |
| `pgdata/` | baza danych trybu lokalnego (PostgreSQL 17) |
| `logs/` | `main.log` (aplikacja), `server.log` (serwer Omnitoring), `postgres.log`, `initdb.log` |
| `server.env` | (opcjonalnie, tworzysz sam) dodatkowe ustawienia serwera trybu lokalnego, np. `OPENAI_API_KEY=…` lub klucze konektorów mediów — format jak `.env`, patrz `docs/media-sources.md` |

Tryb lokalny działa wyłącznie na `127.0.0.1` — baza i serwer nie są dostępne z sieci.

---

## 5. Kopia zapasowa (tryb lokalny)

Najprościej: **zamknij aplikację** (menu Aplikacja → Zakończ — baza zostanie poprawnie zatrzymana)
i skopiuj cały folder danych (`Omnitoring`) w bezpieczne miejsce. Przywrócenie = zamknięcie aplikacji
i podmiana folderu. Kopia zawiera `secrets.json`, więc przechowuj ją jak hasła.

Dane z trybu lokalnego można też przenieść na serwer agencji narzędziami PostgreSQL
(`pg_dump`/`pg_restore`) — port i hasła są w `config.json`/`secrets.json`; w razie potrzeby poproś administratora.

---

## 6. Aktualizacja

Pobierz nowszą wersję i zainstaluj ją „na” poprzednią (Windows: uruchom nowy instalator; macOS: przeciągnij
nową aplikację do Applications i zastąp starą). Dane i ustawienia zostają; przy pierwszym starcie
tryb lokalny automatycznie zastosuje nowe migracje bazy. Automatycznych aktualizacji na razie nie ma.

---

## 7. Odinstalowanie

- **Windows:** Ustawienia → Aplikacje → Omnitoring → Odinstaluj. Dane zostają w `%APPDATA%\Omnitoring` — usuń ten folder ręcznie, jeśli nie są już potrzebne.
- **macOS:** przenieś `Omnitoring.app` do Kosza; dane usuń z `~/Library/Application Support/Omnitoring`.

---

## 8. Ograniczenia

- **Brak certyfikatów podpisu kodu.** Stąd ostrzeżenia SmartScreen i Gatekeepera przy pierwszym uruchomieniu.
  Aby je usunąć, potrzebne są: konto **Apple Developer Program** (ok. 99 USD rocznie; podpis „Developer ID”
  + notaryzacja Apple) oraz certyfikat **podpisu kodu dla Windows** (OV/EV, kilkaset zł–kilka tys. zł rocznie,
  ew. Azure Trusted Signing). Aplikacja na macOS ma podpis ad-hoc (wymagany przez Apple Silicon), ale to nie zastępuje Developer ID.
- **macOS 11 Big Sur:** aplikacja i tryb „Serwer agencji” działają; wbudowany PostgreSQL jest budowany dla macOS 12+,
  więc tryb lokalny na macOS 11 może się nie uruchomić (aplikacja ostrzega o tym w oknie konfiguracji).
  Electron 37 to ostatnia wersja wspierająca macOS 11 — dlatego aplikacja używa tej linii Electrona.
- **Tryb lokalny = jeden użytkownik, jeden komputer.** Brak współdzielenia danych i powiadomień e-mail z serwera;
  import działa tylko wtedy, gdy aplikacja jest otwarta. Wyszukiwanie semantyczne wyłączone (FTS działa).
- Tryb lokalny nie działa z konta `root`/administratora systemu na Linuksie (ograniczenie PostgreSQL).
- Brak automatycznych aktualizacji.

---

## 9. Budowanie (dla zespołu technicznego)

Wymagania: Node.js 22, `npm ci`. Polecenia (wynik w `release/`, pliki pośrednie w `dist/desktop/`):

| Polecenie | Wynik |
| --- | --- |
| `npm run desktop:build` | `dist/desktop/`: serwer Next.js (`NEXT_OUTPUT=standalone`), proces główny (esbuild), migracje, ikony, PostgreSQL dla bieżącej platformy |
| `npm run desktop:dev` | jw. + uruchomienie aplikacji z `dist/desktop/app` (dane w folderze „Omnitoring (dev)”) |
| `npm run desktop:dist:win` | `release/Omnitoring-Setup-<wersja>-x64.exe` (NSIS) |
| `npm run desktop:dist:mac` | `release/Omnitoring-<wersja>-arm64.dmg` i `…-x64.dmg` |
| `npm run desktop:dist:linux` | `release/Omnitoring-<wersja>-x86_64.AppImage` |
| `npm run desktop:verify:linux` | test end-to-end spakowanej aplikacji (Playwright, `xvfb-run`; zwykły użytkownik, nie root) |
| `npm run desktop:verify:packages` | kontrola zawartości `.exe`/`.dmg`/`.AppImage` (struktura, architektura, podpisy) |

Gdzie budować:

- **Windows `.exe`** — na Windows natywnie albo na Linuksie z Wine 9 (`apt-get install wine64 wine32:i386`,
  wymaga `dpkg --add-architecture i386`) i 7-Zip. Skrypt sam usuwa zmienną `TMPDIR`, przy której Wine 9 z Ubuntu 24.04 się wywraca.
- **macOS `.dmg`** — na Macu `npm run desktop:dist:mac` używa electron-builder (hdiutil, podpis ad-hoc).
  Na Linuksie ten sam skrypt składa `.app` z oficjalnych paczek Electrona (`@electron/packager`), podpisuje ad-hoc
  narzędziem `rcodesign` (pobierane automatycznie) i tworzy `.dmg` narzędziami `mkfs.hfsplus` (pakiet `hfsprogs`)
  + `libdmg-hfsplus` (budowane automatycznie: potrzebne `git`, `cmake`, `gcc`, zlib/bzip2/openssl-dev) oraz `llvm-objdump`/`llvm-lipo` (pakiet `llvm`).
- **Wszystkie platformy naraz:** GitHub → Actions → **Desktop (Windows / macOS / Linux)** → *Run workflow*
  (`.github/workflows/desktop.yml`). Każdy job buduje pakiet na natywnym systemie, uruchamia test trybu lokalnego
  i udostępnia plik w zakładce *Artifacts*.

Budowanie na Macu krok po kroku (np. gdy potrzebny jest `.dmg` zbudowany natywnie):

1. Zainstaluj Xcode Command Line Tools (`xcode-select --install`) i Node.js 22 (np. z nodejs.org).
2. `git clone …` repozytorium, `cd` do katalogu projektu, `npm ci`.
3. `npm run desktop:dist:mac` — po kilku minutach pliki `.dmg` będą w `release/`.
4. (Opcjonalnie) test: `npm install --no-save playwright@1.63.0 && node scripts/desktop/verify-linux.mjs --app=release/mac-arm64/Omnitoring.app/Contents/MacOS/Omnitoring`.
5. Z certyfikatem Developer ID: ustaw `CSC_NAME`/`CSC_LINK` oraz dane notaryzacji (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`)
   i usuń `-c.mac.identity=-` w `scripts/desktop/build-mac.mjs` — electron-builder podpisze i znotaryzuje aplikację.

Architektura w skrócie:

- `electron/main.mjs` — proces główny (tryby, okna, menu, diagnostyka), `electron/lib/*` — PostgreSQL (`pg_ctl`),
  migracje zgodne z tabelą `_prisma_migrations`, dane startowe (dziedziny z `src/lib/domains.ts`), serwer Next.js
  uruchamiany plikiem Electrona w trybie Node (`ELECTRON_RUN_AS_NODE=1`, `127.0.0.1`, wolny port).
- `electron/ui/*` — okna konfiguracji, postępu, diagnostyki i komunikatu „Pobieram dane…”.
- `scripts/desktop/*` — budowanie (`build.mjs`, `fetch-postgres.mjs`, `icons.mjs`, `dist.mjs`, `build-mac.mjs`,
  `after-pack.cjs`) i weryfikacja (`verify-linux.mjs`, `verify-packages.mjs`). Konfiguracja: `electron-builder.yml`.
- Binaria PostgreSQL 17 pochodzą z pakietów npm `@embedded-postgres/<platforma>` (wersja w `fetch-postgres.mjs`);
  do pakietu trafia tylko wariant danej platformy, a na Windows także biblioteki Visual C++ (vcruntime140/msvcp140).
