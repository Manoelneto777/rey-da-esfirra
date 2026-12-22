/**
 * assets/js/chatbot.js
 * Interface do chatbot (backend/chatbot_response.php).
 *
 * Na 1ª mensagem o token vai nulo; o backend cria a conversa e devolve um
 * token, que reenviamos nas próximas para manter o contexto.
 *
 * Sem permissão para os recursos opcionais (Privacidade, em app.js), o
 * backend só dá respostas prontas: não grava a conversa nem chama a IA.
 */

const Reibot = (() => {
  const ENDPOINT = "backend/chatbot_response.php";
  const STORAGE_KEY = "reibot_token";
  const DIGITACAO_MINIMA = 400; // ms: evita que o indicador só pisque

  let token = sessionStorage.getItem(STORAGE_KEY);
  let enviando = false;
  let chatAberto = false;

  function init() {
    document.getElementById("chatbotToggle")?.addEventListener("click", _toggle);
    document.getElementById("chatSend")?.addEventListener("click", _enviar);

    document.getElementById("chatInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        _enviar();
      }
    });

    // Esc fecha o chat, salvo se o carrinho ou o checkout estiver por cima.
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !chatAberto || Camada.temAtiva()) return;
      _toggle();
      document.getElementById("chatbotToggle")?.focus();
    });
  }

  function _toggle() {
    chatAberto = !chatAberto;

    document.getElementById("chatbotWindow")?.classList.toggle("open", chatAberto);
    document.body.classList.toggle("chat-aberto", chatAberto);

    const botao = document.getElementById("chatbotToggle");
    botao?.setAttribute("aria-expanded", String(chatAberto));
    botao?.setAttribute("aria-label", chatAberto ? "Fechar chat" : "Abrir chat");

    const iconOpen = document.getElementById("chatIconOpen");
    const iconClose = document.getElementById("chatIconClose");

    if (iconOpen) iconOpen.style.display = chatAberto ? "none" : "inline";
    if (iconClose) iconClose.style.display = chatAberto ? "inline" : "none";

    const msgs = document.getElementById("chatMessages");

    // Mensagem de boas-vindas só na primeira abertura.
    if (chatAberto && msgs && msgs.children.length === 0) {
      setTimeout(
        () =>
          _renderBotMsg({
            tipo: "bot",
            texto: "Olá! Bem-vindo ao *Rey da Esfirra*! Como posso te ajudar?",
            botoes: ["Cardápio", "Horários", "Localização", "Preços", "Delivery", "Pagamento"],
          }),
        350,
      );
    }
  }

  async function _enviar() {
    const input = document.getElementById("chatInput");
    const texto = input?.value.trim();

    if (!texto || enviando) return;

    enviando = true;
    input.value = "";
    _renderUserMsg(texto);
    _mostrarTyping();
    const espera = new Promise((ok) => setTimeout(ok, DIGITACAO_MINIMA));

    let resposta;
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensagem: texto, token, opcionais: Privacidade.permiteOpcionais() }),
      });
      resposta = await res.json();

      // Confere de novo: a pessoa pode ter recusado enquanto a resposta vinha.
      if (resposta.token && Privacidade.permiteOpcionais()) {
        token = resposta.token;
        sessionStorage.setItem(STORAGE_KEY, token);
      }
    } catch (error) {
      console.error("[Reibot]", error);
      resposta = {
        tipo: "bot",
        texto: "Não consegui me conectar agora. Tente de novo ou chame no WhatsApp.",
        whatsapp: true,
      };
    }

    await espera;
    _removerTyping();
    _renderBotMsg({ ...resposta, texto: resposta.texto || "Tive um probleminha. Tente de novo. 🙏" });
    enviando = false;
  }

  // Permite que os botões de ação rápida "digitem" por você.
  window.chatClicar = function (texto) {
    if (enviando) return;
    const input = document.getElementById("chatInput");
    if (input) input.value = texto;
    _enviar();
  };

  function _renderUserMsg(texto) {
    // Só a última resposta mantém os botões de ação rápida.
    document.querySelectorAll("#chatMessages .msg-botoes").forEach((b) => b.remove());

    const el = document.createElement("div");
    el.className = "msg user";
    // textContent impede execução de HTML vindo do usuário (anti-XSS).
    el.textContent = texto;
    _append(el);
  }

  function _renderBotMsg(data) {
    const isAi = data.tipo === "ai";

    const el = document.createElement("div");
    el.className = "msg bot";

    if (isAi) {
      el.style.borderLeft = "3px solid var(--secondary)";
    }

    // innerHTML é usado porque queremos markdown mínimo, mas o conteúdo
    // é escapado ANTES em _mdLite() — então não há injeção de HTML real.
    el.innerHTML = _mdLite(data.texto || "");

    _append(el);
    _renderAcoes(data);

    if (Array.isArray(data.botoes) && data.botoes.length) {
      const wrap = document.createElement("div");
      wrap.className = "msg-botoes";

      data.botoes.forEach((b) => {
        const btn = document.createElement("button");
        btn.className = "msg-btn";
        btn.textContent = b;
        btn.addEventListener("click", () => window.chatClicar(b));
        wrap.appendChild(btn);
      });

      _append(wrap);
    }

    if (isAi) {
      const badge = document.createElement("span");
      badge.style.cssText =
        "font-size:0.68rem;color:var(--secondary);margin-left:4px";
      badge.textContent = "✨ via IA";
      el.appendChild(badge);
    }
  }

  /** Botões que agem na página: adicionar item ao carrinho e abrir o WhatsApp. */
  function _renderAcoes({ produtos, whatsapp }) {
    const wrap = document.createElement("div");
    wrap.className = "msg-acoes";

    (Array.isArray(produtos) ? produtos : []).forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "msg-add";
      btn.textContent = `+ ${p.nome} · ${brl(p.preco)}`;
      btn.setAttribute("aria-label", `Adicionar ${p.nome}, ${brl(p.preco)}, ao pedido`);
      btn.addEventListener("click", () => {
        Cart.adicionar(p);
        UI.toast("🛒", `${p.nome} no seu pedido.`, "success");
      });
      wrap.appendChild(btn);
    });

    const contato = document.querySelector(".whatsapp-float");
    if (whatsapp && contato) {
      const link = document.createElement("a");
      link.className = "msg-whats";
      link.href = contato.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Falar no WhatsApp";
      wrap.appendChild(link);
    }

    if (wrap.children.length) _append(wrap);
  }

  function _mostrarTyping() {
    const el = document.createElement("div");
    el.className = "typing-indicator";
    el.setAttribute("aria-label", "Rey Bot está digitando");
    el.id = "chatTyping";

    for (let i = 0; i < 3; i++) {
      const d = document.createElement("div");
      d.className = "typing-dot";
      el.appendChild(d);
    }

    _append(el);
  }

  function _removerTyping() {
    document.getElementById("chatTyping")?.remove();
  }

  function _append(el) {
    const container = document.getElementById("chatMessages");
    if (!container) return;

    container.appendChild(el);
    container.scrollTo({ top: container.scrollHeight, behavior: UI.rolagem() });
  }

  /**
   * Sanitização leve contra XSS:
   * 1. Escapa todo o HTML.
   * 2. Só depois aplica markdown controlado (*negrito* e quebras de linha).
   * 3. Nunca permite tags HTML reais vindas da IA/usuário.
   */
  function _mdLite(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;")
      .replace(/(\*\*?)(.+?)\1/g, "<strong>$2</strong>")
      .replace(/\n/g, "<br>");
  }

  /** Apaga deste aparelho o vínculo com a conversa gravada. */
  function esquecer() {
    token = null;
    sessionStorage.removeItem(STORAGE_KEY);
  }

  return { init, esquecer };
})();
