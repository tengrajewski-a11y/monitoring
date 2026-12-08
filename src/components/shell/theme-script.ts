export const THEME_KEY = "omni-theme";
/** Wariant kolorystyczny: brak wpisu = stonowany (domyślny), "full" = „Pełny kolor”. */
export const PALETTE_KEY = "omni-palette";

/**
 * Skrypt wstawiany w <head> — ustawia data-theme (i data-palette) przed
 * pierwszym malowaniem (bez mignięcia). Zwykły moduł (nie "use client"), żeby
 * layout serwerowy dostał tekst skryptu, a nie referencję klienta.
 */
export const THEME_SCRIPT = `(function(){try{var r=document.documentElement;var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||((!p||p==="system")&&matchMedia("(prefers-color-scheme: dark)").matches);r.setAttribute("data-theme",d?"dark":"light");if(localStorage.getItem("${PALETTE_KEY}")==="full")r.setAttribute("data-palette","full")}catch(e){}})();`;
