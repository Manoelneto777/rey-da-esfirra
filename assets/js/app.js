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
      el.style.transition = "opacity .3s, transform .3s";
      el.style.opacity = "0";
      el.style.transform = "translateX(20px)";
      setTimeout(() => el.remove(), 320);
    }, 4200);
  }

  function initScrollReveal() {
    if (!("IntersectionObserver" in window)) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.style.opacity = "1";
          e.target.style.transform = "translateY(0)";
          obs.unobserve(e.target);
        });
      },
      { threshold: 0.1 },
    );
    document
      .querySelectorAll(".feat-item, .info-item, .review-card, .sb")
      .forEach((el, i) => {
        el.style.opacity = "0";
        el.style.transform = "translateY(20px)";
        el.style.transition = `opacity .5s ease ${i * 0.08}s, transform .5s ease ${i * 0.08}s`;
        obs.observe(el);
      });
  }
  return { toast, initScrollReveal };
})();

// ── Cardápio ────────────────────────────────────
const Cardapio = (() => {
  let todosProdutos = [];

  async function carregar() {
    try {
      todosProdutos = await Api.getProdutos();
      renderizar(todosProdutos);
    } catch (err) {
      const grid = document.getElementById("produtosGrid");
      if (!grid) return;
      grid.innerHTML = `<div class="loading-state" style="color:#ff6b4a">⚠️ Erro ao carregar o cardápio.</div>`;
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
      card.style.animationDelay = `${i * 0.04}s`;
      // Valores do banco são escapados com esc() antes de entrar no HTML.
      const nome = esc(p.nome);
      const desc = esc(p.descricao || "");
      const img = esc(p.imagem || "carne.webp");
      card.innerHTML = `
        <div class="produto-img-wrap">
          <img src="assets/images/${img}" alt="${nome}" loading="lazy" onerror="this.onerror=null; this.src='assets/images/carne.webp';">
          <div class="produto-img-overlay"></div>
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
      ?.addEventListener("click", async (e) => {
        const btn = e.target.closest(".cat-pill");
        if (!btn) return;
        document
          .querySelectorAll(".cat-pill")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const cat = btn.dataset.cat;
        const filtrados =
          cat === "Todos"
            ? todosProdutos
            : todosProdutos.filter((p) => p.categoria === cat);
        renderizar(filtrados);
        document
          .getElementById("categoriasScroll")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
  }
  return { carregar, initFiltros };
})();

// ── Sidebar do carrinho ─────────────────────────
const CartUI = (() => {
  function init() {
  document.getElementById("cartToggle")?.addEventListener("click", abrir);
  document.getElementById("cartClose")?.addEventListener("click", fechar);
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

  // A lista é recriada a cada mudança; devolve o foco ao mesmo botão.
  function _restaurarFoco(acao, id) {
    const alvo =
      document.querySelector(`#cartItems [data-acao="${acao}"][data-id="${id}"]`) ||
      document.getElementById("cartClose");
    alvo?.focus({ preventScroll: true });
  }

  function _renderizar({ itens, total, unidades }) {
    const badge = document.getElementById("cartBadge");
    if (badge) badge.textContent = unidades;
    document
      .getElementById("cartToggle")
      ?.setAttribute("aria-label", `Abrir carrinho, ${unidades} ${unidades === 1 ? "item" : "itens"}`);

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

    const focado = itemsEl.contains(document.activeElement)
      ? { ...document.activeElement.dataset }
      : null;
    const rolagem = itemsEl.scrollTop;

    itemsEl.innerHTML = "";

    // 2. O miolo do carrinho quando está totalmente zerado
    if (!itens.length) {
      itemsEl.innerHTML = `
        <div class="cart-empty" style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 20px; text-align: center;">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#cccccc" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" style="margin-bottom: 16px;">
            <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <path d="M16 10a4 4 0 0 1-8 0"></path>
          </svg>
          <p style="color: var(--text-main); font-weight: 800; font-size: 1.2rem; margin-bottom: 4px;">Bateu a fome? 🍕</p>
          <small style="color: var(--text-muted); font-size: 0.95rem; margin-bottom: 16px;">Escolha suas esfirras favoritas para começarmos!</small>
          <button type="button" class="btn-voltar-compras" id="btnVoltarVazio">&larr; Ver Cardápio</button>
        </div>`;

      document
        .getElementById("btnVoltarVazio")
        ?.addEventListener("click", fechar);

      if (footerEl) footerEl.style.display = "none";
      if (focado) document.getElementById("cartClose")?.focus({ preventScroll: true });
      return;
    }

    itens.forEach((item) => {
      const el = document.createElement("div");
      el.className = "cart-item";
      const nome = esc(item.nome);
      const img = esc(item.imagem || "carne.webp");
      // Botões usam data-acao/data-id; o clique é tratado por delegação.
      el.innerHTML = `
        <div class="ci-img">
          <img src="assets/images/${img}" onerror="this.onerror=null; this.src='assets/images/carne.webp'" alt="${nome}">
        </div>
        <div class="ci-info">
          <div class="ci-nome">${nome}</div>
          <div class="ci-preco">${brl(item.preco * item.quantidade)}</div>
        </div>
        <div class="ci-controls">
          <button class="ci-btn" data-acao="dec" data-id="${item.produto_id}" aria-label="Diminuir quantidade de ${nome}">−</button>
          <span class="ci-qty">${item.quantidade}</span>
          <button class="ci-btn" data-acao="inc" data-id="${item.produto_id}" aria-label="Aumentar quantidade de ${nome}">+</button>
          <button class="ci-del" data-acao="del" data-id="${item.produto_id}" aria-label="Remover ${nome}">✕</button>
        </div>`;

      itemsEl.appendChild(el);
    });

    if (footerEl) {
      footerEl.style.display = "block";

      const taxa = Cart.getTaxa();
      const falta = Cart.getFaltaMinimo();
      const { freteGratis, minimo } = Cart.REGRAS;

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
          ${taxa === 0 ? '<strong class="gratis">Grátis 🎉</strong>' : `<strong>${brl(taxa)}</strong>`}
        </div>
        <div class="cart-total-row"><span>Total</span><span>${brl(total + taxa)}</span></div>
        ${falta > 0
          ? `<p class="cart-minimo" id="cartMinimo">Pedido mínimo de ${brl(minimo)}. Faltam <strong>${brl(falta)}</strong>.</p>`
          : ""}
        <button type="button" class="btn-finalizar" id="btnFinalizarPedido"
          ${falta > 0 ? 'disabled aria-describedby="cartMinimo"' : ""}>Finalizar pedido &rarr;</button>
        <button type="button" class="btn-voltar-compras" id="btnVoltarCompras">&larr; Continuar comprando</button>
      `;
    }

    itemsEl.scrollTop = rolagem;
    if (focado?.acao) _restaurarFoco(focado.acao, focado.id);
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
          el.scrollIntoView({ behavior: "smooth" });
        }
      });
    });
  }
  return { init };
})();

// ── Módulo LGPD (Cookies) ────────────────────────
const LGPD = (() => {
  function init() {
    const banner = document.getElementById("cookieBanner");
    const btnAceitar = document.getElementById("aceitarCookies");
    const btnRecusar = document.getElementById("recusarCookies");
    const chatLabel = document.querySelector(".chat-label");
    const chatWidget = document.getElementById("chatbotWidget");

    if (!banner) return;

    // 1. Verifica se já respondeu antes
    const consentimento = localStorage.getItem("cookiesAceitos");
    
    if (consentimento) {
        // Se já respondeu, esconde o banner e libera o chatbot
        banner.style.display = "none";
        if (chatLabel) chatLabel.style.display = "block";
        if (chatWidget) chatWidget.classList.add("show");
        return;
    }

    // 2. Se nunca respondeu, garante que o banner apareça e esconde o chat
    banner.style.display = "block";
    if (chatLabel) chatLabel.style.display = "none";

    // 3. Função única para processar o clique
    function processarEscolha(escolha) {
        localStorage.setItem("cookiesAceitos", escolha);
        banner.style.display = "none";
        
        // Libera a interface do chat após a escolha
        if (chatLabel) chatLabel.style.display = "block";
        if (chatWidget) chatWidget.classList.add("show");

        // Dá um feedback visual se o usuário recusou
        if (escolha === "false") {
            UI.toast("🛡️", "Preferências de privacidade atualizadas.", "info");
        }
    }

    // 4. Conecta os botões à função
    btnAceitar?.addEventListener("click", () => processarEscolha("true"));
    btnRecusar?.addEventListener("click", () => processarEscolha("false"));
  }

  return { init };
})();

// ── Bootstrap ────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  Navbar.init();
  CartUI.init();
  LGPD.init();

  Pedido.init();
  Cardapio.initFiltros();
  Cardapio.carregar();
  UI.initScrollReveal();

  document
    .querySelector(".mapa-card")
    ?.addEventListener("click", () =>
      window.open("https://www.google.com/maps", "_blank", "noopener")
    ); 

});