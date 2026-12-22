/**
 * assets/js/pedido.js
 * Responsável por:
 *  - Renderizar o resumo do pedido no modal
 *  - Validar o formulário no frontend
 *  - Enviar o pedido ao backend via Api.postPedido()
 *  - Mostrar a confirmação com o link do WhatsApp após salvar

 */

const Pedido = (() => {
  const WHATSAPP_NUM = "5538991415141";

  const CAMPOS = {
    nome: "pedidoNome",
    telefone: "pedidoTelefone",
    endereco: "pedidoEndereco",
  };

  // ── Inicialização ───────────────────────────────
  function init() {
    const overlay = document.getElementById("modalOverlay");

    document.getElementById("fecharModal")?.addEventListener("click", _fecharModal);
    document.getElementById("btnSucessoFechar")?.addEventListener("click", _fecharModal);
    document.getElementById("pedidoForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      _enviar();
    });

    // Fechar clicando fora do modal (Esc é tratado por Camada, em app.js)
    overlay?.addEventListener("click", (e) => {
      if (e.target === overlay) _fecharModal();
    });

    // Limpa o erro assim que o cliente corrige o campo
    Object.values(CAMPOS).forEach((id) => {
      document.getElementById(id)?.addEventListener("input", () => _marcarErro(id, ""));
    });

    // Máscara de telefone
    document
      .getElementById("pedidoTelefone")
      ?.addEventListener("input", _mascaraTelefone);
  }

  // ── Modal ───────────────────────────────────────
  function _abrirModal() {
    const itens = Cart.getItens();

    if (itens.length === 0) {
      UI.toast("⚠️", "Adicione itens ao carrinho primeiro.", "error");
      return;
    }

    const falta = Cart.getFaltaMinimo();
    if (falta > 0) {
      UI.toast("⚠️", `Faltam ${brl(falta)} para o pedido mínimo de ${brl(Cart.REGRAS.minimo)}.`, "error");
      return;
    }

    CartUI.fechar();
    _renderizarResumo(itens);
    _mostrarSucesso(false);
    Camada.abrir(document.getElementById("modalOverlay"), {
      foco: document.getElementById("pedidoNome"),
      aoFechar: _fecharModal,
    });
  }

  function _fecharModal() {
    Camada.fechar(
      document.getElementById("modalOverlay"),
      document.getElementById("cartToggle"),
    );
  }

  /** Alterna o modal entre o formulário e a confirmação. */
  function _mostrarSucesso(sucesso) {
    document.getElementById("pedidoForm").hidden = sucesso;
    document.getElementById("pedidoSucesso").hidden = !sucesso;
    document.getElementById("modalTitulo").textContent = sucesso ? "Pedido recebido" : "Concluir Pedido";
  }

  function _renderizarResumo(itens) {
    const container = document.getElementById("resumoPedido");
    if (!container) return;

    const total = Cart.getTotal();
    const taxa = Cart.getTaxa();

    // createElement + textContent: sem risco de XSS.
    container.innerHTML = "";

    itens.forEach((item) => {
      const row = document.createElement("div");
      row.className = "resumo-item";

      const desc = document.createElement("span");
      desc.textContent = `${item.nome} ×${item.quantidade}`;

      const valor = document.createElement("strong");
      valor.textContent = brl(item.preco * item.quantidade);

      row.appendChild(desc);
      row.appendChild(valor);
      container.appendChild(row);
    });

    // Linha de taxa de entrega
    const rowTaxa = document.createElement("div");
    rowTaxa.className = "resumo-item";
    const lblTaxa = document.createElement("span");
    lblTaxa.textContent = "Taxa de entrega";
    const valTaxa = document.createElement("strong");
    valTaxa.classList.toggle("gratis", taxa === 0);
    valTaxa.textContent = taxa === 0 ? "Grátis 🎉" : brl(taxa);
    rowTaxa.appendChild(lblTaxa);
    rowTaxa.appendChild(valTaxa);
    container.appendChild(rowTaxa);

    // Total
    const rowTotal = document.createElement("div");
    rowTotal.className = "resumo-total";
    const lblTotal = document.createElement("span");
    lblTotal.textContent = "Total do pedido";
    const valTotal = document.createElement("span");
    valTotal.textContent = brl(total + taxa);
    rowTotal.appendChild(lblTotal);
    rowTotal.appendChild(valTotal);
    container.appendChild(rowTotal);
  }

  // ── Envio ───────────────────────────────────────
  async function _enviar() {
    const nome = document.getElementById("pedidoNome")?.value.trim() ?? "";
    const telefone = document.getElementById("pedidoTelefone")?.value.trim() ?? "";
    const endereco = document.getElementById("pedidoEndereco")?.value.trim() ?? "";
    const observacoes = document.getElementById("pedidoObs")?.value.trim() ?? "";

    // Validação frontend: erro ao lado do campo e foco no primeiro inválido
    const erros = _validar({ nome, telefone, endereco });
    Object.entries(CAMPOS).forEach(([campo, id]) => _marcarErro(id, erros[campo] || ""));
    const primeiro = Object.keys(CAMPOS).find((campo) => erros[campo]);
    if (primeiro) {
      document.getElementById(CAMPOS[primeiro])?.focus();
      return;
    }

    const itens = Cart.getItens();
    if (!itens.length) {
      UI.toast("⚠️", "Carrinho está vazio.", "error");
      return;
    }

    const payload = {
      nome_cliente: nome,
      telefone,
      endereco,
      observacoes,
      itens: itens.map((i) => ({
        produto_id: i.produto_id,
        quantidade: i.quantidade,
      })),
    };

    const btn = document.getElementById("btnEnviarPedido");
    _setBtnLoading(btn, true);

    try {
      const resp = await Api.postPedido(payload);

      // Pedido salvo. O link é clicado pelo cliente (abrir sozinho depois do
      // fetch seria barrado como pop-up) e usa os valores do servidor.
      const link = document.getElementById("linkWhatsApp");
      link.href = _linkWhatsApp({ nome, telefone, endereco, observacoes, ...resp });
      document.getElementById("sucessoNumero").textContent = `#${resp.pedido_id}`;
      document.getElementById("sucessoTotal").textContent = brl(resp.total);

      Cart.limpar();
      _limparFormulario();
      _mostrarSucesso(true);
      link.focus();
    } catch (erro) {
      UI.toast("❌", erro.message || "Erro ao enviar pedido.", "error");
    } finally {
      _setBtnLoading(btn, false);
    }
  }

  // ── WhatsApp ────────────────────────────────────
  function _linkWhatsApp({ pedido_id, nome, telefone, endereco, observacoes, itens, taxa, total }) {
    const linhasItens = itens
      .map(
        (i) =>
          `• ${i.nome} ×${i.quantidade} — ${brl(i.preco * i.quantidade)}`,
      )
      .join("\n");

    const msg = [
      `🥙 *PEDIDO #${pedido_id} — Rey da Esfirra*`,
      "",
      `👤 *Cliente:* ${nome}`,
      `📞 *Telefone:* ${telefone}`,
      `📍 *Endereço:* ${endereco}`,
      observacoes ? `📝 *Obs:* ${observacoes}` : null,
      "",
      "🛒 *Itens:*",
      linhasItens,
      "",
      `🛵 *Entrega:* ${taxa === 0 ? "Grátis" : brl(taxa)}`,
      `💰 *Total:* ${brl(total)}`,
    ]
      .filter((l) => l !== null)
      .join("\n");

    return `https://wa.me/${WHATSAPP_NUM}?text=${encodeURIComponent(msg)}`;
  }

  // ── Helpers ─────────────────────────────────────
  function _validar({ nome, telefone, endereco }) {
    const erros = {};
    if (!nome) erros.nome = "Informe seu nome completo.";
    if (!telefone) erros.telefone = "Informe seu WhatsApp.";
    else if (telefone.replace(/\D/g, "").length < 10)
      erros.telefone = "Informe o número com DDD.";
    if (!endereco) erros.endereco = "Informe o endereço de entrega.";
    return erros;
  }

  function _marcarErro(id, mensagem) {
    const campo = document.getElementById(id);
    const aviso = document.getElementById(`${id}Erro`);
    if (campo) campo.setAttribute("aria-invalid", String(Boolean(mensagem)));
    if (aviso) aviso.textContent = mensagem;
  }

  function _mascaraTelefone(e) {
    let v = e.target.value.replace(/\D/g, "").slice(0, 11);
    if (v.length > 6) v = `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
    else if (v.length > 2) v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
    else if (v.length) v = `(${v}`;
    e.target.value = v;
  }

  function _limparFormulario() {
    ["pedidoNome", "pedidoTelefone", "pedidoEndereco", "pedidoObs"].forEach(
      (id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      },
    );
  }

  function _setBtnLoading(btn, loading) {
    if (!btn) return;
    btn.disabled = loading;
    btn.textContent = loading ? "Enviando..." : "Confirmar pedido";
  }

  return {
    init,
    abrirModal: _abrirModal,
    fecharModal: _fecharModal,
  };
})(); 
