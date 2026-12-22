/**
 * assets/js/app.js
 * Orquestrador principal da aplicação.
 *
 * Ajustes da revisão:
 *  - esc(): escapa dados antes de ir para innerHTML (anti-XSS no cardápio/carrinho)
 *  - carrinho: botões via delegação de eventos (sem onclick inline)
 *  - removido o bloco morto do #heroAddBtn (o hero agora usa um link <a>)
 */

// ── Utilitário anti-XSS ──────────────────────────
// Escapa caracteres perigosos antes de inserir via innerHTML.
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ── Formatação de preço ──────────────────────────
function brl(valor) {
  return `R$ ${Number(valor).toFixed(2).replace(".", ",")}`;
}

// ── Fotos dos produtos ───────────────────────────
// Cada foto existe em duas larguras: assets/images/ (até 1024px) e
// assets/images/480/. `sizes` usa a largura real da foto, que é maior que a
// do quadro porque object-fit: cover corta as laterais.
function fotoProduto(imagem, alt, sizes) {
  const arquivo = esc(imagem || "carne.webp");
  return `<img src="assets/images/${arquivo}"
    srcset="assets/images/480/${arquivo} 480w, assets/images/${arquivo} 960w" sizes="${sizes}"
    width="960" height="540" alt="${esc(alt)}" loading="lazy" decoding="async" onerror="fotoReserva(this)">`;
}

/** Sem a versão de 480px, usa a original; sem ela, a foto padrão. */
function fotoReserva(img) {
  if (img.hasAttribute("srcset")) {
    img.removeAttribute("srcset");
    return;
  }
  img.onerror = null;
  img.src = "assets/images/carne.webp";
}

// ── Camadas modais (carrinho e checkout) ─────────
// Enquanto uma camada está aberta: o resto da página fica inerte (sem foco
// nem clique), o scroll do fundo trava e Esc fecha. Só uma por vez.
const Camada = (() => {
  let ativa = null; // { el, aoFechar, inertes }

  function abrir(el, { foco, aoFechar }) {
    if (!el || ativa?.el === el) return;
    if (ativa) ativa.aoFechar();

    const livres = [el, document.getElementById("cartOverlay"), document.getElementById("toastContainer")];
    const inertes = [...document.body.children].filter(
      (filho) => !livres.includes(filho) && filho.tagName !== "SCRIPT" && !filho.inert,
    );
    inertes.forEach((filho) => { filho.inert = true; });

    const barra = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.paddingRight = barra ? `${barra}px` : "";
    document.body.classList.add("sem-scroll");

    el.inert = false;
    el.classList.add("open");
    ativa = { el, aoFechar, inertes };
    foco?.focus({ preventScroll: true });
  }

  function fechar(el, devolverFocoPara) {
    if (!el || ativa?.el !== el) return;
    ativa.inertes.forEach((filho) => { filho.inert = false; });
    ativa = null;
    el.classList.remove("open");
    document.body.classList.remove("sem-scroll");
    document.body.style.paddingRight = "";
    devolverFocoPara?.focus({ preventScroll: true });
    el.inert = true;
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && ativa) ativa.aoFechar();
  });

  return { abrir, fechar, temAtiva: () => ativa !== null };
})();

// ── Namespace UI (utilitários compartilhados) ────
const UI = (() => {
  const movimentoReduzido = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** Valor de `behavior` para scroll feito por JS (o CSS não o controla). */
  const rolagem = () => (movimentoReduzido.matches ? "auto" : "smooth");

  /**
   * Anima com a Web Animations API. Resolve ao terminar; se a pessoa prefere
   * menos movimento, resolve na hora sem animar.
   */
  function animar(el, quadros, { duracao = 240, easing = "cubic-bezier(0.22, 1, 0.36, 1)", ...resto } = {}) {
    if (!el?.animate || movimentoReduzido.matches) return Promise.resolve();
    return el.animate(quadros, { duration: duracao, easing, ...resto }).finished.catch(() => {});
  }

  function toast(icon, mensagem, tipo = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast ${tipo}`;
    const iconEl = document.createElement("span");
    iconEl.className = "toast-icon";
    iconEl.textContent = icon;
    const body = document.createElement("div");
    body.className = "toast-body";
    const txt = document.createElement("span");
    txt.textContent = mensagem;
    body.appendChild(txt);
    el.appendChild(iconEl);
    el.appendChild(body);
    container.appendChild(el);
    setTimeout(() => {
      animar(el, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-12px)" }], {
        duracao: 160,
        easing: "cubic-bezier(0.4, 0, 1, 1)",
        fill: "forwards",
      }).then(() => el.remove());
    }, 4200);
  }

  function initScrollReveal() {
    if (!("IntersectionObserver" in window) || movimentoReduzido.matches) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach(({ isIntersecting, target }) => {
          if (!isIntersecting) return;
          obs.unobserve(target);
          target.classList.add("is-visible");
          // Depois de revelado, devolve o elemento às transições normais (hover).
          target.addEventListener("transitionend", (e) => {
            if (e.target === target && e.propertyName === "transform")
              target.classList.remove("reveal", "is-visible");
          });
        });
      },
      { threshold: 0.1 },
    );
    document
      .querySelectorAll(".header-moderno, .cta-inner, .info-item, .review-card")
      .forEach((el) => {
        const irmaos = [...el.parentElement.children].filter((f) => f.className === el.className);
        el.style.setProperty("--i", irmaos.indexOf(el));
        el.classList.add("reveal");
        obs.observe(el);
      });
  }

  /** Vídeo do hero: parado fora da tela, com economia de dados
   *  ou para quem prefere menos movimento. */
  function initVideo() {
    const video = document.querySelector(".bg-video");
    if (!video) return;
    const economia = navigator.connection?.saveData === true;
    let naTela = true;
    const atualizar = () => {
      if (naTela && !economia && !movimentoReduzido.matches) video.play().catch(() => {});
      else video.pause();
    };
    movimentoReduzido.addEventListener("change", atualizar);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => {
        naTela = e.isIntersecting;
        atualizar();
      }).observe(video);
    } else atualizar();
  }

  return { toast, animar, rolagem, initScrollReveal, initVideo };
})();

// ── Cardápio ────────────────────────────────────
const Cardapio = (() => {
  let todosProdutos = [];

  async function carregar() {
    try {
      todosProdutos = await Api.getProdutos();
      Cart.atualizarProdutos(todosProdutos);
      renderizar(todosProdutos);
    } catch (err) {
      const grid = document.getElementById("produtosGrid");
      if (!grid) return;
      grid.innerHTML = `
        <div class="loading-state" role="alert">
          <p>Não foi possível carregar o cardápio.</p>
          <button type="button" class="btn btn-primary" id="btnRecarregar">Tentar de novo</button>
        </div>`;
      document.getElementById("cardapioCount").textContent = "Cardápio indisponível";
      document.getElementById("btnRecarregar").addEventListener("click", carregar);
    }
  }

  function renderizar(produtos) {
    const grid = document.getElementById("produtosGrid");
    const countEl = document.getElementById("cardapioCount");
    if (!grid) return;
    const catAtiva =
      document.querySelector(".cat-pill.active")?.dataset.cat || "Todos";
    if (countEl) {
      countEl.textContent = `${produtos.length} ${produtos.length === 1 ? "item" : "itens"}${catAtiva !== "Todos" ? ` em ${catAtiva}` : " disponíveis"}`;
    }
    grid.innerHTML = "";
    if (!produtos.length) {
      grid.innerHTML = `<div class="loading-state">🔍 Nenhum item nessa categoria.</div>`;
      return;
    }
    produtos.forEach((p, i) => {
      const preco = parseFloat(p.preco).toFixed(2).replace(".", ",");
      const card = document.createElement("div");
      card.className = "produto-card";
      if (i < 6) {
        card.classList.add("entra");
        card.style.setProperty("--i", i);
      }
      // Valores do banco são escapados com esc() antes de entrar no HTML.
      const nome = esc(p.nome);
      const desc = esc(p.descricao || "");
      card.innerHTML = `
        <div class="produto-img-wrap">
          ${fotoProduto(p.imagem, p.nome, "445px")}
          <div class="produto-preco-overlay">R$ ${preco}</div>
        </div>
        <div class="produto-body">
          <div class="produto-nome">${nome}</div>
          <div class="produto-desc">${desc}</div>
          <div class="produto-footer">
            <button class="btn-add-cart">+ Adicionar</button>
          </div>
        </div>
      `;
      const btnAdd = card.querySelector(".btn-add-cart");
      let timerAdd;
      btnAdd.addEventListener("click", () => {
        Cart.adicionar({
          produto_id: parseInt(p.id),
          nome: p.nome,
          preco: parseFloat(p.preco),
          imagem: p.imagem,
        });
        btnAdd.textContent = "✓ Adicionado";
        btnAdd.classList.add("adicionado");
        clearTimeout(timerAdd);
        timerAdd = setTimeout(() => {
          btnAdd.textContent = "+ Adicionar";
          btnAdd.classList.remove("adicionado");
        }, 1500);
      });
      grid.appendChild(card);
    });
  }

  function initFiltros() {
    document
      .getElementById("categoriasInner")
      ?.addEventListener("click", (e) => {
        const btn = e.target.closest(".cat-pill");
        if (!btn) return;
        document
          .querySelectorAll(".cat-pill")
          .forEach((b) => {
            b.classList.toggle("active", b === btn);
            b.setAttribute("aria-pressed", String(b === btn));
          });
        // Centraliza a pílula escolhida na faixa (só há rolagem no celular)
        const faixa = e.currentTarget;
        faixa.scrollTo({
          left: btn.offsetLeft - (faixa.clientWidth - btn.offsetWidth) / 2,
          behavior: UI.rolagem(),
        });
        const cat = btn.dataset.cat;
        const filtrados =
          cat === "Todos"
            ? todosProdutos
            : todosProdutos.filter((p) => p.categoria === cat);
        renderizar(filtrados);
        document
          .getElementById("produtosGrid")
          ?.scrollIntoView({ behavior: UI.rolagem(), block: "start" });
      });
  }
  return { carregar, initFiltros };
})();

// ── Funcionamento da loja ───────────────────────
// Sem resposta do servidor, vale "aberta": quem decide é o backend, no envio.
const Loja = (() => {
  let situacao = { aberta: true, texto: "", bairros: {} };

  async function atualizar() {
    try {
      const nova = await Api.getLoja();
      const mudou = JSON.stringify(nova) !== JSON.stringify(situacao);
      situacao = nova;
      if (mudou) Cart.sincronizar(); // redesenha o rodapé do carrinho
    } catch (erro) {
      console.warn("Loja:", erro.message);
    }
    return situacao;
  }

  return { atualizar, atual: () => situacao };
})();

// ── Sidebar do carrinho ─────────────────────────
const CartUI = (() => {
  function init() {
  document.getElementById("cartToggle")?.addEventListener("click", abrir);
  document.getElementById("cartBar")?.addEventListener("click", abrir);
  document.getElementById("cartClose")?.addEventListener("click", fechar);
  document.getElementById("btnVoltarVazio")?.addEventListener("click", fechar);
  document.getElementById("cartOverlay")?.addEventListener("click", fechar);
  window.addEventListener("cart:update", (e) => _renderizar(e.detail));

  document
    .getElementById("cartItems")
    ?.addEventListener("click", _onItemClick);

  document.getElementById("cartFooter")?.addEventListener("click", (e) => {
    const btnFinalizar = e.target.closest("#btnFinalizarPedido");
    if (btnFinalizar) {
      e.preventDefault();
      Pedido.abrirModal();
      return;
    }

    const btnVoltar = e.target.closest("#btnVoltarCompras");
    if (btnVoltar) {
      e.preventDefault();
      fechar();
    }
  });

  // Mostra o carrinho salvo no localStorage após recarregar a página.
  Cart.sincronizar();
}

  // Lê data-acao / data-id do botão clicado e chama o Cart.
  function _onItemClick(e) {
    const btn = e.target.closest("[data-acao]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    switch (btn.dataset.acao) {
      case "inc": Cart.alterarQuantidade(id, 1); break;
      case "dec": Cart.alterarQuantidade(id, -1); break;
      case "del": Cart.remover(id); break;
    }
  }

  function abrir() {
    Loja.atualizar();
    document.getElementById("cartOverlay")?.classList.add("open");
    Camada.abrir(document.getElementById("cartSidebar"), {
      foco: document.getElementById("cartClose"),
      aoFechar: fechar,
    });
  }

  function fechar() {
    document.getElementById("cartOverlay")?.classList.remove("open");
    Camada.fechar(
      document.getElementById("cartSidebar"),
      document.getElementById("cartToggle"),
    );
  }

  // ── Lista: cria, atualiza ou remove só o que mudou ──
  const _aberto = () =>
    document.getElementById("cartSidebar")?.classList.contains("open");

  function _criarItem(item) {
    const el = document.createElement("div");
    el.className = "cart-item";
    el.dataset.item = item.produto_id;
    const nome = esc(item.nome);
    const id = Number(item.produto_id);
    // Botões usam data-acao/data-id; o clique é tratado por delegação.
    el.innerHTML = `
      <div class="ci-img">
        ${fotoProduto(item.imagem, "", "142px")}
      </div>
      <div class="ci-info">
        <div class="ci-nome">${nome}</div>
        <div class="ci-preco"></div>
      </div>
      <div class="ci-controls">
        <button type="button" class="ci-btn" data-acao="dec" data-id="${id}" aria-label="Diminuir quantidade de ${nome}">−</button>
        <span class="ci-qty"></span>
        <button type="button" class="ci-btn" data-acao="inc" data-id="${id}" aria-label="Aumentar quantidade de ${nome}">+</button>
        <button type="button" class="ci-del" data-acao="del" data-id="${id}" aria-label="Remover ${nome}">✕</button>
      </div>`;
    return el;
  }

  function _atualizarItem(el, item) {
    const qtd = el.querySelector(".ci-qty");
    const mudou = qtd.textContent && qtd.textContent !== String(item.quantidade);
    qtd.textContent = item.quantidade;
    el.querySelector(".ci-nome").textContent = item.nome;
    el.querySelector(".ci-preco").textContent = brl(item.preco * item.quantidade);
    if (mudou && _aberto())
      UI.animar(qtd, [{ transform: "scale(1.3)" }, { transform: "none" }], { duracao: 160 });
  }

  /** Tira o item da lista: ele sai de lado e os de baixo sobem até o lugar. */
  function _removerItem(lista, el) {
    if (el.contains(document.activeElement)) {
      // Ignora itens que também estão saindo: eles não aceitam foco.
      const itens = [...lista.querySelectorAll(".cart-item:not(.saindo)")];
      const pos = itens.indexOf(el);
      const vizinho = itens[pos + 1] || itens[pos - 1];
      (vizinho?.querySelector(".ci-del") || document.getElementById("cartClose"))
        ?.focus({ preventScroll: true });
    }
    if (!_aberto()) {
      el.remove();
      return;
    }
    el.classList.add("saindo");
    el.inert = true;
    UI.animar(el, [{ opacity: 1 }, { opacity: 0, transform: "translateX(24px)" }], {
      duracao: 160,
      easing: "cubic-bezier(0.4, 0, 1, 1)",
      fill: "forwards",
    }).then(() => {
      const restantes = [...lista.querySelectorAll(".cart-item:not(.saindo)")];
      const antes = restantes.map((r) => r.getBoundingClientRect().top);
      el.remove();
      const deltas = restantes.map((r, i) => antes[i] - r.getBoundingClientRect().top);
      restantes.forEach((r, i) => {
        if (deltas[i])
          UI.animar(r, [{ transform: `translateY(${deltas[i]}px)` }, { transform: "none" }]);
      });
      _atualizarVazio(lista);
    });
  }

  function _atualizarVazio(lista) {
    const vazio = document.getElementById("cartVazio");
    if (vazio) vazio.hidden = lista.querySelector(".cart-item") !== null;
  }

  let _unidadesAntes = null;

  /** Badge da navbar e barra do celular. */
  function _atualizarIndicadores(unidades, total) {
    const badge = document.getElementById("cartBadge");
    const texto = `${unidades} ${unidades === 1 ? "item" : "itens"}`;
    if (badge) badge.textContent = unidades;
    document.getElementById("cartToggle")?.setAttribute("aria-label", `Abrir carrinho, ${texto}`);
    document.body.classList.toggle("tem-itens", unidades > 0);

    if (unidades > 0) {
      document.getElementById("cartBarQtd").textContent = unidades;
      document.getElementById("cartBarTotal").textContent = brl(total);
      document.getElementById("cartBar").setAttribute("aria-label", `Ver pedido, ${texto}, ${brl(total)}`);
    }
    // Só comemora quando algo entra; não no carregamento da página.
    if (_unidadesAntes !== null && unidades > _unidadesAntes) {
      const pop = [{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(1)" }];
      UI.animar(badge, pop);
      UI.animar(document.getElementById("cartBarQtd"), pop);
    }
    _unidadesAntes = unidades;
  }

  function _renderizar({ itens, total, unidades }) {
    _atualizarIndicadores(unidades, total);

    // 1. O Subtítulo do topo (Logo abaixo do título principal)
    const sub = document.getElementById("cartHeaderSub");
    if (sub) {
      sub.textContent = unidades
        ? `${unidades} ${unidades === 1 ? "item" : "itens"}`
        : "Nenhuma esfiha por aqui ainda..."; 
    }

    const itemsEl = document.getElementById("cartItems");
    const footerEl = document.getElementById("cartFooter");
    if (!itemsEl) return;

    const porId = new Map(
      [...itemsEl.querySelectorAll(".cart-item:not(.saindo)")].map((el) => [el.dataset.item, el]),
    );
    itens.forEach((item) => {
      const id = String(item.produto_id);
      const el = porId.get(id) || itemsEl.appendChild(_criarItem(item));
      _atualizarItem(el, item);
      porId.delete(id);
    });
    porId.forEach((el) => _removerItem(itemsEl, el)); // sobrou = saiu do carrinho
    _atualizarVazio(itemsEl);

    if (!itens.length) {
      if (footerEl) footerEl.style.display = "none";
      return;
    }

    if (footerEl) {
      footerEl.style.display = "block";

      const taxa = Cart.getTaxa();
      const falta = Cart.getFaltaMinimo();
      const { freteGratis, minimo } = Cart.REGRAS;
      const menorTaxa = Math.min(...Object.values(Loja.atual().bairros));
      const loja = Loja.atual();
      const motivos = [!loja.aberta && "cartFechada", falta > 0 && "cartMinimo"].filter(Boolean);

      // Os cliques são tratados por delegação em init().
      footerEl.innerHTML = `
        <div class="cart-aviso">
          ${taxa === 0
            ? "🎉 Parabéns! Você ganhou <strong>frete grátis</strong>!"
            : `💡 Frete grátis em pedidos a partir de ${brl(freteGratis)}`}
        </div>
        <div class="resumo-item"><span>Subtotal</span><strong>${brl(total)}</strong></div>
        <div class="resumo-item">
          <span>Taxa de entrega</span>
          ${taxa === 0
            ? '<strong class="gratis">Grátis 🎉</strong>'
            : `<strong>${taxa !== null ? brl(taxa) : Number.isFinite(menorTaxa) ? `a partir de ${brl(menorTaxa)}` : "conforme o bairro"}</strong>`}
        </div>
        <div class="cart-total-row"><span>${taxa === null ? "Total sem entrega" : "Total"}</span><span>${brl(total + (taxa ?? 0))}</span></div>
        ${falta > 0
          ? `<p class="cart-minimo" id="cartMinimo">Pedido mínimo de ${brl(minimo)}. Faltam <strong>${brl(falta)}</strong>.</p>`
          : ""}
        ${loja.aberta
          ? ""
          : `<p class="cart-minimo" id="cartFechada"><strong>${esc(loja.texto)}</strong> Seus itens ficam salvos aqui.</p>`}
        <button type="button" class="btn-finalizar" id="btnFinalizarPedido"
          ${motivos.length ? `disabled aria-describedby="${motivos.join(" ")}"` : ""}>Finalizar pedido &rarr;</button>
        <button type="button" class="btn-voltar-compras" id="btnVoltarCompras">&larr; Continuar comprando</button>
      `;
    }
  }

  // ── O fechamento correto e o retorno do módulo ──
  return { init, abrir, fechar };
})();

// ── Navbar ──────────────────────────────────────
const Navbar = (() => {
  function init() {
    const navbar = document.getElementById("navbar");
    const hamburger = document.getElementById("hamburger");
    const navLinks = document.getElementById("navLinks");
    window.addEventListener(
      "scroll",
      () => navbar?.classList.toggle("scrolled", window.scrollY > 50),
      { passive: true },
    );
    function alternarMenu(aberto) {
      navLinks?.classList.toggle("nav-open", aberto);
      if (!hamburger) return;
      hamburger.textContent = aberto ? "✕" : "☰";
      hamburger.setAttribute("aria-expanded", String(aberto));
      hamburger.setAttribute("aria-label", aberto ? "Fechar menu" : "Abrir menu");
    }
    const menuAberto = () => navLinks?.classList.contains("nav-open");

    hamburger?.addEventListener("click", () => alternarMenu(!menuAberto()));
    navLinks?.addEventListener("click", (e) => {
      if (e.target.closest(".nav-link")) alternarMenu(false);
    });
    document.addEventListener("click", (e) => {
      if (menuAberto() && !navbar.contains(e.target)) alternarMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menuAberto()) {
        alternarMenu(false);
        hamburger?.focus();
      }
    });
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener("click", (e) => {
        const id = link.getAttribute("href").slice(1);
        const el = document.getElementById(id);
        if (el) {
          e.preventDefault();
          el.scrollIntoView({ behavior: UI.rolagem() });
        }
      });
    });
  }
  return { init };
})();

// ── Privacidade (LGPD) ───────────────────────────
// Recursos opcionais: IA e gravação da conversa no chat, e mapa do Google.
// Sem escolha registrada, vale o mesmo que recusar.
const Privacidade = (() => {
  const STORAGE_KEY = "rey_privacidade";
  const VERSAO = 1; // aumente quando a política mudar o que é autorizado

  let escolha = _carregar(); // true, false ou null (ainda não escolheu)

  function _carregar() {
    try {
      const salvo = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return salvo?.versao === VERSAO && typeof salvo.opcionais === "boolean" ? salvo.opcionais : null;
    } catch {
      return null;
    }
  }

  const permiteOpcionais = () => escolha === true;

  function init() {
    localStorage.removeItem("cookiesAceitos"); // formato antigo, sem política publicada

    document.getElementById("aceitarCookies")?.addEventListener("click", () => _definir(true));
    document.getElementById("recusarCookies")?.addEventListener("click", () => _definir(false));
    document.getElementById("abrirPreferencias")?.addEventListener("click", abrir);
    document.getElementById("btnCarregarMapa")?.addEventListener("click", _carregarMapa);

    _aplicar();
    // O link da política aponta para index.html#preferencias
    if (location.hash === "#preferencias") abrir();
    else if (escolha === null) _mostrarBanner(true);
  }

  function abrir() {
    _mostrarBanner(true);
    document.getElementById("cookieBanner")?.focus();
  }

  function _mostrarBanner(visivel) {
    const banner = document.getElementById("cookieBanner");
    if (banner) banner.hidden = !visivel;
    document.body.classList.toggle("banner-aberto", visivel);
  }

  function _definir(opcionais) {
    escolha = opcionais;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ versao: VERSAO, opcionais, data: new Date().toISOString() }),
      );
    } catch {
      console.warn("Privacidade: não foi possível salvar a escolha.");
    }
    _mostrarBanner(false);
    _aplicar();
    UI.toast(
      "🛡️",
      opcionais ? "Recursos opcionais ativados." : "Só o essencial está ativo: sem IA, sem gravar o chat e sem mapa.",
      "info",
    );
  }

  /** Liga ou desliga o que depende da escolha. */
  function _aplicar() {
    if (permiteOpcionais()) {
      _carregarMapa();
    } else {
      _removerMapa();
      Reibot.esquecer();
    }
  }

  function _carregarMapa() {
    const card = document.getElementById("mapaCard");
    if (!card || card.querySelector("iframe")) return;
    const mapa = document.createElement("iframe");
    mapa.src = card.dataset.src;
    mapa.title = "Mapa da localização do Rey da Esfirra";
    mapa.loading = "lazy";
    mapa.allowFullscreen = true;
    mapa.referrerPolicy = "no-referrer-when-downgrade";
    card.querySelector(".mapa-aviso").hidden = true;
    card.appendChild(mapa);
  }

  function _removerMapa() {
    const card = document.getElementById("mapaCard");
    if (!card) return;
    card.querySelector("iframe")?.remove();
    card.querySelector(".mapa-aviso").hidden = false;
  }

  return { init, abrir, permiteOpcionais };
})();

// ── Bootstrap ────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  Navbar.init();
  CartUI.init();
  Loja.atualizar();
  Privacidade.init();

  Pedido.init();
  Cardapio.initFiltros();
  Cardapio.carregar();
  UI.initScrollReveal();
  UI.initVideo();

});
