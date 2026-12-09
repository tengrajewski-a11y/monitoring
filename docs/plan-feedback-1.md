# Plan wdrożenia — feedback #1 (8.12.2026)

## Zrobione od razu (lead)
- [x] Nowa dziedzina **Technologie i AI** (centra danych, AI / AI Act, chmura, półprzewodniki, superkomputery, kwanty, robotyka, drony). AI przeniesione z „Cyfryzacji”.
- [x] Krótkie etykiety zdarzeń: zamiast „Nowa pozycja w monitoringu: …” — pole `ItemEvent.type` (`new` / `stage` / `status` / `source`) + krótka treść; UI rysuje typ jako znaczek (migracja `1_event_type`).

## Runda ekspertów
| # | Ekspert | Zakres |
|---|---|---|
| F | UI/UX | Mniej „AI” w wyglądzie: odejście od fioletu/orbity jako dominanty, więcej koloru; **wariant „Pełny kolor”** obok stonowanego; **globalny filtr branż** (omni) w powłoce — widoczny na pulpicie, zapamiętywany, działa na wszystkich stronach; znaczki typów zdarzeń; ekran startowy/logowanie bardziej „agencja PA”, mniej „AI”. |
| S | Sejm i interesariusze | Naprawa „Interesariusze się nie wczytują”; pełna lista posłów kadencji (także wygasłe mandaty) + przypisanie do komisji — import szybki i niezależny od stenogramów, uruchamiany jako pierwszy; strona **Stan danych** (kompletność: dni bez stenogramu, posiedzenia bez zapisu, błędy API). |
| B | Media PL + social | Znacznie więcej **polskich mediów** (RSS/API: portale ogólne, biznes, branżowe, radio/TV, agencje), PL jako domyślny region; konfiguracja nasłuchu social (hashtagi / osoby / instytucje, per platforma, limity) — żeby nie zaciągać za dużo; X i LinkedIn gotowe przez Apify (klucz agencji). |
| N | Dziennik agencji | Ręczne wpisy zespołu: notatki, zdjęcia, spotkania posłów i interesariuszy, wydarzenia (PL/USA/UE), protesty, **procesy legislacyjne śledzone ręcznie** (np. AI od stycznia) z kamieniami milowymi; **interesariusze spoza Sejmu** (politycy, partie, organizacje, firmy, ruchy protestujące) — cały ekosystem; powiązania z dziedzinami/klientami/posłami; widoczne na osi czasu i w wyszukiwarce. **Karta klienta / search pod brand**: jedno miejsce z wszystkim o kliencie — wzmianki o marce (frazy klienta), jego branże, istotne zdarzenia legislacyjne, posiedzenia, wpisy z dziennika, interesariusze; wyszukiwarka zawężona do klienta. |

## Dodane w trakcie (9.12)
- **Nadchodzące posiedzenia komisji** — wszystkie planowane posiedzenia (z porządkiem, godziną, salą, transmisją), częste odświeżanie, wysoko na pulpicie i na karcie klienta (S + F + N).
- **Kluczowe akty prawne** — osobna sekcja na pulpicie: ustawy/projekty/rozporządzenia w toku lub ze zmianą etapu, bez „szumu” (obwieszczenia); możliwość oznaczenia aktu jako kluczowego (F).

## Później (świadomie odłożone)
- Wagi, priorytety, sentyment wzmianek.
- Funkcje AI na Claude (sprawdzanie kompletności „pytaniem”, briefy) — po decyzji o kosztach.
- Portal klienta, alerty e-mail.
