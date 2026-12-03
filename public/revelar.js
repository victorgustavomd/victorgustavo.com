// Cards que estão abaixo da dobra ao carregar a página esperam escondidos
// e só sobem quando entram na tela. Os que já aparecem de cara continuam
// com a animação de carregamento do CSS. Sem JavaScript, tudo fica como antes.
if (typeof window !== "undefined" && "IntersectionObserver" in window &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  (function () {
    var abaixo = [].filter.call(document.querySelectorAll(".card"), function (card) {
      return card.getBoundingClientRect().top >= window.innerHeight;
    });
    if (!abaixo.length) return;
    var observador = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.remove("espera");
        observador.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -12% 0px" });
    abaixo.forEach(function (card) {
      card.classList.add("espera");
      observador.observe(card);
    });
  })();
}
