// Monitor de UTI do topo da página inicial: ECG (DII), pressão arterial invasiva,
// pletismografia (SpO₂) e capnografia. Cada canal é um <canvas> com o cursor que
// apaga um trecho à frente e redesenha, como no monitor de leito.
// Paciente fictício e estável: ritmo sinusal com arritmia sinusal respiratória.

var MONITOR = {
  fc: 72,             // bpm médio
  fr: 15,             // irpm médio
  velocidade: 100,    // px/s da varredura de ECG, PA e pleth
  velocidadeCo2: 32,  // px/s da capnografia (mais lenta, como no monitor)
  folga: 18,          // px apagados à frente do cursor
  aquecimento: 5      // s simulados antes de desenhar, para a PA já estar em regime
};

function gauss(t, centro, largura) { var z = (t - centro) / largura; return Math.exp(-z * z); }
function suave(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

// τ: segundos desde o início do batimento (começo da onda P). Pico R em τ = 0,165 s.
function ondaEcg(tau) {
  if (tau < 0 || tau > 0.7) return 0;
  return 0.11 * gauss(tau, 0.05, 0.022)    // P
       - 0.10 * gauss(tau, 0.148, 0.009)   // Q
       + 1.00 * gauss(tau, 0.165, 0.011)   // R
       - 0.24 * gauss(tau, 0.184, 0.010)   // S
       + 0.28 * gauss(tau, 0.40, 0.05);    // T
}

// τ: segundos desde a abertura da valva aórtica. Somando os pulsos anteriores,
// a cauda exponencial vira a queda diastólica e a curva fica contínua.
function pulsoArterial(tau) {
  if (tau <= 0) return 0;
  var subida = 1 - Math.exp(-Math.pow(tau / 0.05, 2));
  return subida * Math.exp(-tau / 0.42)
       - 0.09 * gauss(tau, 0.29, 0.022)    // incisura dicrótica
       + 0.07 * gauss(tau, 0.34, 0.04);    // onda dicrótica
}

function pulsoPleth(tau) {
  if (tau <= 0) return 0;
  var subida = 1 - Math.exp(-Math.pow(tau / 0.11, 2));
  return subida * Math.exp(-tau / 0.55) + 0.05 * gauss(tau, 0.45, 0.06);
}

// τ: segundos desde o início da expiração; duracao: ciclo respiratório inteiro.
function ondaCapno(tau, duracao) {
  if (tau < 0 || tau >= duracao) return 0;
  var fimExp = 0.6 * duracao;
  var sobe = Math.sqrt(suave(tau / 0.4));                // fase II
  var plato = 0.9 + 0.1 * Math.min(1, tau / fimExp);     // fase III, leve aclive
  var desce = 1 - suave((tau - fimExp) / 0.16);          // inspiração
  return sobe * plato * desce;
}

// Gera batimentos e respirações à medida que o tempo simulado avança.
function criarPaciente(aleatorio) {
  aleatorio = aleatorio || Math.random;
  var periodoResp = 60 / MONITOR.fr;
  var p = { batidas: [0], respiros: [{ inicio: 0, duracao: periodoResp }] };
  p.avancar = function (t) {
    while (p.batidas[p.batidas.length - 1] < t + 2) {
      var ultima = p.batidas[p.batidas.length - 1];
      var rsa = 0.04 * Math.sin(2 * Math.PI * ultima / periodoResp); // arritmia sinusal respiratória
      p.batidas.push(ultima + (60 / MONITOR.fc) * (1 + rsa + 0.02 * (aleatorio() - 0.5)));
    }
    while (p.respiros[p.respiros.length - 1].inicio < t + 2) {
      var r = p.respiros[p.respiros.length - 1];
      p.respiros.push({ inicio: r.inicio + r.duracao, duracao: periodoResp * (1 + 0.06 * (aleatorio() - 0.5)) });
    }
    while (p.batidas.length > 2 && p.batidas[1] < t - 6) p.batidas.shift();
    while (p.respiros.length > 2 && p.respiros[1].inicio < t - 12) p.respiros.shift();
  };
  p.valor = function (canal, t) {
    if (canal === "co2") {
      for (var i = p.respiros.length - 1; i >= 0; i--) {
        if (p.respiros[i].inicio <= t) return ondaCapno(t - p.respiros[i].inicio, p.respiros[i].duracao);
      }
      return 0;
    }
    var soma = 0;
    for (var j = 0; j < p.batidas.length; j++) {
      var tau = t - p.batidas[j];
      if (tau < 0) break;
      if (canal === "ecg") soma += ondaEcg(tau);
      else if (canal === "art") soma += pulsoArterial(tau - 0.20);
      else if (canal === "pleth") soma += pulsoPleth(tau - 0.30);
    }
    return soma;
  };
  return p;
}

// Faixa de valores de cada canal em regime, para escalar a curva na altura do canvas.
function faixaDoCanal(canal) {
  var p = criarPaciente(function () { return 0.5; });
  var min = Infinity, max = -Infinity;
  for (var t = 0; t < 12; t += 0.002) {
    p.avancar(t);
    if (t < 4) continue;
    var v = p.valor(canal, t);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

if (typeof document !== "undefined" && typeof requestAnimationFrame === "function") {
  (function () {
    var monitor = document.querySelector(".monitor");
    if (!monitor) return;
    var calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var paciente = criarPaciente();
    var canais = [].map.call(monitor.querySelectorAll("canvas[data-canal]"), function (cv) {
      var nome = cv.getAttribute("data-canal");
      return {
        nome: nome, cv: cv, ctx: cv.getContext("2d"),
        cor: getComputedStyle(cv).color,
        faixa: faixaDoCanal(nome),
        vel: nome === "co2" ? MONITOR.velocidadeCo2 : MONITOR.velocidade,
        w: 0, h: 0, ultimo: null
      };
    }).filter(function (c) { return c.ctx; });
    if (!canais.length) return;

    function medir(c) {
      var dpr = window.devicePixelRatio || 1;
      c.w = c.cv.clientWidth; c.h = c.cv.clientHeight;
      c.cv.width = Math.round(c.w * dpr); c.cv.height = Math.round(c.h * dpr);
      c.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.ctx.lineWidth = 2; c.ctx.lineJoin = "round"; c.ctx.lineCap = "round"; c.ctx.strokeStyle = c.cor;
      c.ultimo = null;
    }
    function y(c, v) {
      var topo = 16, base = 6, f = c.faixa; // folga em cima para o rótulo do canal
      return c.h - base - (v - f[0]) / (f[1] - f[0]) * (c.h - topo - base);
    }
    // Desenha o canal de d0 até d1 (distância percorrida pelo cursor, em px).
    function tracar(c, d0, d1, t0) {
      if (c.w < 2) return;
      var ctx = c.ctx, passo = 0.25;
      ctx.beginPath();
      if (c.ultimo) ctx.moveTo(c.ultimo[0], c.ultimo[1]);
      for (var d = Math.floor(d0 / passo) * passo + passo; d <= d1; d += passo) {
        var x = d % c.w, py = y(c, paciente.valor(c.nome, t0 + d / c.vel));
        if (c.ultimo && x < c.ultimo[0]) { ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, py); }
        else if (!c.ultimo) ctx.moveTo(x, py);
        else ctx.lineTo(x, py);
        c.ultimo = [x, py];
      }
      ctx.stroke();
    }

    var el = function (k) { return monitor.querySelector('[data-v="' + k + '"]'); };
    var fc = el("fc"), sis = el("pas"), dia = el("pad"), media = el("pam"),
        spo2 = el("spo2"), etco2 = el("etco2"), fr = el("fr"),
        coracao = monitor.querySelector(".coracao"), ponto = document.querySelector(".local .ponto"),
        hora = monitor.querySelector(".monitor-hora");
    function mostrarHora() {
      if (hora) hora.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }
    mostrarHora();
    setInterval(mostrarHora, 15000);

    // Só remede quando o tamanho do canvas muda de fato: no celular, o "resize" também
    // dispara quando a barra de endereço some ao rolar, e remedir apaga o desenho.
    function aoRedimensionar(depois) {
      window.addEventListener("resize", function () {
        var mudou = canais.filter(function (c) { return c.cv.clientWidth !== c.w || c.cv.clientHeight !== c.h; });
        mudou.forEach(medir);
        if (mudou.length && depois) depois();
      });
    }

    if (calmo) {
      // Sem animação: as curvas aparecem inteiras e paradas. Desenha todos os canais
      // juntos, em ordem de tempo, porque o paciente descarta batimentos antigos.
      var desenharParado = function () {
        paciente = criarPaciente();
        var inicio = MONITOR.aquecimento, fim = inicio;
        canais.forEach(function (c) { medir(c); fim = Math.max(fim, inicio + c.w / c.vel); });
        for (var tt = inicio; tt < fim; tt += 0.5) {
          paciente.avancar(tt + 0.5);
          canais.forEach(function (c) {
            var d0 = (tt - inicio) * c.vel, d1 = Math.min((tt + 0.5 - inicio) * c.vel, c.w - 1);
            if (d0 < d1) tracar(c, d0, d1, inicio);
          });
        }
      };
      desenharParado();
      aoRedimensionar(function () { desenharParado(); });
      return;
    }

    // Valores numéricos: pequenas variações, como num paciente estável de verdade.
    var pa = { s: 118, d: 76 }, nBatida = 0;
    function perto(v, alvo, amplitude) {
      var novo = v + Math.round((Math.random() - 0.5) * 2);
      return Math.max(alvo - amplitude, Math.min(alvo + amplitude, novo));
    }
    function aoBater(i) {
      var b = paciente.batidas, rrs = [];
      for (var k = Math.max(1, i - 3); k <= i; k++) rrs.push(b[k] - b[k - 1]);
      if (rrs.length && fc) fc.textContent = Math.round(60 * rrs.length / rrs.reduce(function (a, x) { return a + x; }, 0));
      if (coracao) coracao.animate([{ opacity: 1 }, { opacity: 0.3 }], { duration: 380, easing: "ease-out" });
      if (ponto) ponto.animate([
        { transform: "scale(1.35)", boxShadow: "0 0 0 0 rgba(93, 202, 165, 0.55)" },
        { transform: "scale(1)", boxShadow: "0 0 0 7px rgba(93, 202, 165, 0)" }
      ], { duration: 420, easing: "ease-out" });
      if (++nBatida % 6 === 0) {
        pa.s = perto(pa.s, 118, 3); pa.d = perto(pa.d, 76, 2);
        if (sis) sis.textContent = pa.s;
        if (dia) dia.textContent = pa.d;
        if (media) media.textContent = Math.round(pa.d + (pa.s - pa.d) / 3);
        if (spo2) spo2.textContent = Math.random() < 0.8 ? 98 : 97 + Math.round(Math.random()) * 2;
      }
    }
    function aoRespirar(r) {
      if (fr) fr.textContent = Math.round(60 / r.duracao);
      if (etco2) etco2.textContent = 35 + Math.round((Math.random() - 0.5) * 2);
    }

    var t0 = MONITOR.aquecimento, t = t0, antes = null, quadro = null;
    canais.forEach(medir);
    aoRedimensionar();

    function passo(agora) {
      var dt = antes === null ? 0 : Math.min((agora - antes) / 1000, 0.1); // aba em segundo plano não acumula atraso
      antes = agora;
      var tAnt = t;
      t += dt;
      paciente.avancar(t);
      paciente.batidas.forEach(function (b, i) { var r = b + 0.165; if (r > tAnt && r <= t) aoBater(i); });
      paciente.respiros.forEach(function (r) { if (r.inicio > tAnt && r.inicio <= t) aoRespirar(r); });
      canais.forEach(function (c) {
        var d0 = (tAnt - t0) * c.vel, d1 = (t - t0) * c.vel;
        tracar(c, d0, d1, t0);
        var x = d1 % c.w, ctx = c.ctx;
        ctx.clearRect(x + 1.5, 0, MONITOR.folga, c.h);
        if (x + 1.5 + MONITOR.folga > c.w) ctx.clearRect(0, 0, x + 1.5 + MONITOR.folga - c.w, c.h);
      });
      quadro = requestAnimationFrame(passo);
    }
    function ligar() { if (quadro === null) { antes = null; quadro = requestAnimationFrame(passo); } }
    function desligar() { if (quadro !== null) { cancelAnimationFrame(quadro); quadro = null; } }

    // Fora da tela, o monitor para (economiza bateria) e continua de onde estava ao voltar.
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (e) { e[e.length - 1].isIntersecting ? ligar() : desligar(); }).observe(monitor);
    } else ligar();
  })();
}
