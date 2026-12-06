/* Registra el service worker de Reymero 3D.
   Cachea assets e imágenes para acelerar visitas repetidas; los datos de
   Supabase no se cachean. */
(function () {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(function () { /* sin soporte o bloqueado */ });
  });
})();
