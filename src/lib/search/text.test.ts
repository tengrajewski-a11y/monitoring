import { describe, expect, it } from "vitest";
import { cleanText, foldWord, matchesStem, queryStems, stemPl, stripHtml, unaccent } from "./text";

describe("normalizacja tekstu", () => {
  it("usuwa HTML z porządku obrad Sejmu, zachowując podziały linii i encje", () => {
    const html =
      '<div class="agenda-indent-0">Rozpatrzenie projektu &quot;o OZE&quot;</div>\n<div class="agenda-indent-1">- referuje&nbsp;minister</div>';
    expect(cleanText(html)).toBe('Rozpatrzenie projektu "o OZE"\n\n- referuje minister');
    expect(stripHtml("a<script>alert(1)</script>b")).toBe("a b");
    expect(stripHtml("&#261;&#x119;")).toBe("ąę");
  });

  it("unaccent usuwa polskie znaki (także ł)", () => {
    expect(unaccent("Zażółć gęślą jaźń ŁÓDŹ")).toBe("Zazolc gesla jazn LODZ");
    expect(foldWord("Łódź")).toBe("lodz");
  });

  it("stemPl obcina typowe końcówki, zachowując min. 3 znaki rdzenia", () => {
    expect(stemPl("energetycznej")).toBe("energetyczn");
    for (const w of ["energia", "energii", "energie", "energia"]) expect(stemPl(w)).toBe("energ");
    expect(stemPl("energetyczny")).toBe("energetyczn");
    expect(stemPl("wiatrowych")).toBe("wiatrow");
    expect(stemPl("wiatrowe")).toBe("wiatrow");
    expect(stemPl("lekow")).toBe("lek");
    expect(stemPl("oze")).toBe("oze");
    expect(stemPl("2026")).toBe("2026");
  });

  it("krótkie rdzenie pasują tylko do form fleksyjnych, długie — prefiksowo", () => {
    expect(matchesStem("leki", "lek")).toBe(true);
    expect(matchesStem("lekow", "lek")).toBe(true);
    expect(matchesStem("lekarz", "lek")).toBe(false);
    expect(matchesStem("energetycznych", "energetyczn")).toBe(true);
    expect(matchesStem("energia", "energetyczn")).toBe(false);
  });

  it("queryStems pomija stopwords i duplikaty", () => {
    expect(queryStems("Jakie są ceny energii i ceny gazu?")).toEqual(["cen", "energ", "gaz"]);
  });
});
