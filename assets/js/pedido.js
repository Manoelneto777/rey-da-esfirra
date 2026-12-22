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

  const PAGAMENTOS = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" };

  const CAMPOS = {
    nome: "pedidoNome",
    telefone: "pedidoTelefone",
    bairro: "pedidoBairro",
    endereco: "pedidoEndereco",
    pagamento: "pedidoPagamento",
    troco: "pedidoTroco",
  };

  // Último envio: { chave, resumo }. Repetir o mesmo pedido (ex.: a internet
  // caiu antes da resposta) reusa a chave, e o servidor não grava duas vezes.
  let ultimoEnvio = null;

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

    document.getElementById("pedidoBairro")?.addEventListener("change", _aplicarBairro);

    // O troco só faz sentido em dinheiro
    document.getElementById("pedidoPagamento")?.addEventListener("change", _alternarTroco);

    // Máscara de telefone
    document
      .getElementById("pedidoTelefone")
      ?.addEventListener("input", _mascaraTelefone);
  }

  // ── Modal ───────────────────────────────────────
  function _abrirModal() {
    const itens = Cart.getItens();

    if (!Loja.atual().aberta) {
      UI.toast("⚠️", Loja.atual().texto, "error");
      return;
    }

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
    _preencherBairros();
    _renderizarResumo(itens);
    Loja.atualizar().then(_preencherBairros);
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

  // ── Bairro e taxa de entrega ────────────────────
  /** Monta a lista de bairros sem perder o que já foi escolhido. */
  function _preencherBairros() {
    const campo = document.getElementById("pedidoBairro");
    const escolhido = campo.value;
    campo.replaceChildren(
      new Option("Escolha o bairro", ""),
      ...Object.entries(Loja.atual().bairros).map(([nome, taxa]) => new Option(`${nome} — ${brl(taxa)}`, nome)),
    );
    campo.value = escolhido;
    if (campo.selectedIndex < 0) campo.value = "";
    _aplicarBairro();
  }

  function _aplicarBairro() {
    const bairro = document.getElementById("pedidoBairro").value;
    Cart.definirTaxaBairro(Loja.atual().bairros[bairro] ?? null);
    _renderizarResumo(Cart.getItens());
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
    valTaxa.textContent = taxa === 0 ? "Grátis 🎉" : taxa === null ? "escolha o bairro" : brl(taxa);
    rowTaxa.appendChild(lblTaxa);
    rowTaxa.appendChild(valTaxa);
    container.appendChild(rowTaxa);

    // Total
    const rowTotal = document.createElement("div");
    rowTotal.className = "resumo-total";
    const lblTotal = document.createElement("span");
    lblTotal.textContent = taxa === null ? "Total sem entrega" : "Total do pedido";
    const valTotal = document.createElement("span");
    valTotal.textContent = brl(total + (taxa ?? 0));
    rowTotal.appendChild(lblTotal);
    rowTotal.appendChild(valTotal);
    container.appendChild(rowTotal);
  }

  // ── Envio ───────────────────────────────────────
  async function _enviar() {
    const nome = document.getElementById("pedidoNome")?.value.trim() ?? "";
    const telefone = document.getElementById("pedidoTelefone")?.value.trim() ?? "";
    const endereco = document.getElementById("pedidoEndereco")?.value.trim() ?? "";
    const bairro = document.getElementById("pedidoBairro")?.value ?? "";
    const observacoes = document.getElementById("pedidoObs")?.value.trim() ?? "";
    const pagamento = _pagamentoEscolhido();
    const trocoTexto = pagamento === "dinheiro" ? document.getElementById("pedidoTroco").value.trim() : "";
    const troco = trocoTexto ? _lerValor(trocoTexto) : null;

    // Validação frontend: erro ao lado do campo e foco no primeiro inválido
    const erros = _validar({ nome, telefone, bairro, endereco, pagamento, troco });
    Object.entries(CAMPOS).forEach(([campo, id]) => _marcarErro(id, erros[campo] || ""));
    const primeiro = Object.keys(CAMPOS).find((campo) => erros[campo]);
    if (primeiro) {
      const campo = document.getElementById(CAMPOS[primeiro]);
      (campo?.querySelector("input") || campo)?.focus();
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
      bairro,
      observacoes,
      itens: itens.map((i) => ({
        produto_id: i.produto_id,
        quantidade: i.quantidade,
      })),
      forma_pagamento: pagamento,
      troco_para: troco,
      total_visto: Number((Cart.getTotal() + Cart.getTaxa()).toFixed(2)),
    };
    payload.chave_envio = _chaveEnvio(payload);

    const btn = document.getElementById("btnEnviarPedido");
    _setBtnLoading(btn, true);

    try {
      const resp = await Api.postPedido(payload);

      // Pedido salvo. O link é clicado pelo cliente (abrir sozinho depois do
      // fetch seria barrado como pop-up) e usa os valores do servidor.
      const link = document.getElementById("linkWhatsApp");
      link.href = _linkWhatsApp({ nome, telefone, endereco, observacoes, ...resp });
      ultimoEnvio = null;
      document.getElementById("sucessoNumero").textContent = `#${resp.pedido_id}`;
      document.getElementById("sucessoTotal").textContent = brl(resp.total);

      Cart.limpar();
      _limparFormulario();
      _mostrarSucesso(true);
      link.focus();
    } catch (erro) {
      if (erro.codigo === "loja_fechada") Loja.atualizar();
      if (erro.codigo === "total_mudou") {
        Cart.atualizarProdutos(await Api.getProdutos().catch(() => []));
        await Loja.atualizar();
        _preencherBairros();
        document.getElementById("resumoPedido")?.scrollIntoView({ block: "nearest" });
      }
      // TypeError = o fetch nem completou: não sabemos se o pedido chegou.
      const semConexao = erro instanceof TypeError;
      UI.toast(
        "❌",
        semConexao
          ? "Sem conexão. Tente de novo: seu pedido não será duplicado."
          : erro.message || "Erro ao enviar pedido.",
        "error",
      );
    } finally {
      _setBtnLoading(btn, false);
    }
  }

  // ── WhatsApp ────────────────────────────────────
  function _linkWhatsApp({ pedido_id, nome, telefone, endereco, bairro, observacoes, itens, taxa, total, forma_pagamento, troco_para }) {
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
      `📍 *Endereço:* ${endereco} — ${bairro}`,
      observacoes ? `📝 *Obs:* ${observacoes}` : null,
      "",
      "🛒 *Itens:*",
      linhasItens,
      "",
      `🛵 *Entrega:* ${taxa === 0 ? "Grátis" : brl(taxa)}`,
      `💰 *Total:* ${brl(total)}`,
      `💳 *Pagamento:* ${PAGAMENTOS[forma_pagamento]}${troco_para ? ` (troco para ${brl(troco_para)})` : ""}`,
    ]
      .filter((l) => l !== null)
      .join("\n");

    return `https://wa.me/${WHATSAPP_NUM}?text=${encodeURIComponent(msg)}`;
  }

  // ── Helpers ─────────────────────────────────────
  const _pagamentoEscolhido = () =>
    document.querySelector('#pedidoPagamento input:checked')?.value ?? "";

  function _alternarTroco() {
    document.getElementById("campoTroco").hidden = _pagamentoEscolhido() !== "dinheiro";
  }

  /** "1.000,50" → 1000.5; NaN se não for um valor. */
  function _lerValor(texto) {
    const limpo = texto.replace(/R\$|\s/g, "");
    if (!/^\d+(\.\d{3})*([.,]\d{1,2})?$/.test(limpo)) return NaN;
    const [, inteiro, centavos = "0"] = limpo.match(/^(.*?)(?:[.,](\d{1,2}))?$/);
    return Number(`${inteiro.replace(/\./g, "")}.${centavos}`);
  }

  function _chaveEnvio(payload) {
    const resumo = JSON.stringify(payload);
    if (ultimoEnvio?.resumo !== resumo) {
      // getRandomValues funciona também em http (randomUUID exige https)
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const chave = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      ultimoEnvio = { chave, resumo };
    }
    return ultimoEnvio.chave;
  }

  function _validar({ nome, telefone, bairro, endereco, pagamento, troco }) {
    const erros = {};
    if (!nome) erros.nome = "Informe seu nome completo.";
    if (!telefone) erros.telefone = "Informe seu WhatsApp.";
    else if (telefone.replace(/\D/g, "").length < 10)
      erros.telefone = "Informe o número com DDD.";
    if (!bairro) erros.bairro = "Escolha o bairro.";
    if (!endereco) erros.endereco = "Informe o endereço de entrega.";
    if (!pagamento) erros.pagamento = "Escolha a forma de pagamento.";
    if (troco !== null) {
      const total = Cart.getTotal() + Cart.getTaxa();
      if (!Number.isFinite(troco)) erros.troco = "Informe um valor, como 50 ou 50,00.";
      else if (troco < total) erros.troco = `Informe um valor a partir de ${brl(total)}.`;
      else if (troco > 1000) erros.troco = "O valor máximo é R$ 1.000,00.";
    }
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
    document.getElementById("pedidoForm")?.reset();
    _aplicarBairro();
    _alternarTroco();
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
