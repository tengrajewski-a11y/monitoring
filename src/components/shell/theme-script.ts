export const THEME_KEY = "omni-theme";

/**
 * Skrypt wstawiany w <head> — ustawia data-theme przed pierwszym malowaniem
 * (bez mignięcia jasnego motywu). Zwykły moduł (nie "use client"), żeby
 * layout serwerowy dostał tekst skryptu, a nie referencję klienta.
 */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var d=p==="dark"||((!p||p==="system")&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")}catch(e){}})();`;
