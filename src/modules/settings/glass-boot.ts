// Sem dependências: importado pelo layout (Server Component) e por glass-settings.

export const GLASS_STORAGE_KEY = "codit:glass-prefs:v1";

/** Celular: menor lado da tela abaixo disso (px CSS) e com toque. Tablet e computador ficam sem vidro. */
export const GLASS_PHONE_MAX_SIDE = 600;

/** Script inline do `<head>`: religa o vidro antes do primeiro paint (padrão: ligado). */
export const GLASS_BOOT_SCRIPT = `(function(){var r=document.documentElement;if(!(Math.min(screen.width,screen.height)<${GLASS_PHONE_MAX_SIDE}&&navigator.maxTouchPoints>0))return;try{var g=JSON.parse(localStorage.getItem(${JSON.stringify(
  GLASS_STORAGE_KEY,
)})||"null");if(g&&g.enabled===false)return}catch(e){}r.setAttribute("data-glass","on")})();`;
