/**
 * assets/js/cart.js
 * Gerencia o carrinho de compras.
 * Persiste no localStorage para sobreviver a recarregamentos.
 * Não tem dependência de outros módulos.
 */

const Cart = (() => {
  const STORAGE_KEY = 'rei_esfirra_cart';

  // Espelho das regras de backend/Models/Pedido.php (o servidor é quem decide).
  // As taxas por bairro vêm de backend/loja.php.
  const REGRAS = { freteGratis: 50, minimo: 25, maxQuantidade: 99 };

  // ── Estado interno ──────────────────────────────
  let itens = _carregar();
  let taxaBairro = null; // null = bairro ainda não escolhido

  // ── Persistência ───────────────────────────────
  function _salvar() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(itens));
    } catch {
      console.warn('Cart: não foi possível salvar no localStorage.');
    }
  }

  function _carregar() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  // ── Operações ───────────────────────────────────

  /**
   * Adiciona um produto ou incrementa a quantidade.
   * @param {{ produto_id, nome, preco, imagem }} produto
   * @param {number} quantidade
   */
  function adicionar(produto, quantidade = 1) {
    if (!produto.produto_id || produto.preco <= 0) return;

    const idx = itens.findIndex(i => i.produto_id === produto.produto_id);

    if (idx >= 0) {
      itens[idx].quantidade = Math.min(itens[idx].quantidade + quantidade, REGRAS.maxQuantidade);
    } else {
      itens.push({
        produto_id: produto.produto_id,
        nome:       produto.nome,
        preco:      produto.preco,
        imagem:     produto.imagem || '',
        quantidade,
      });
    }

    _salvar();
    _emitirAtualizacao();
  }

  /**
   * Altera a quantidade de um item.
   * Remove o item se a nova quantidade for <= 0.
   */
  function alterarQuantidade(produto_id, delta) {
    const idx = itens.findIndex(i => i.produto_id === produto_id);
    if (idx < 0) return;

    itens[idx].quantidade = Math.min(itens[idx].quantidade + delta, REGRAS.maxQuantidade);

    if (itens[idx].quantidade <= 0) {
      itens.splice(idx, 1);
    }

    _salvar();
    _emitirAtualizacao();
  }

  /** Remove um item do carrinho pelo produto_id. */
  function remover(produto_id) {
    itens = itens.filter(i => i.produto_id !== produto_id);
    _salvar();
    _emitirAtualizacao();
  }

  /** Aplica nome, preço e foto atuais do cardápio aos itens já escolhidos. */
  function atualizarProdutos(produtos) {
    const porId = new Map(produtos.map((p) => [Number(p.id), p]));
    let mudou = false;
    itens = itens.map((i) => {
      const p = porId.get(i.produto_id);
      if (!p || (p.nome === i.nome && p.preco === i.preco && p.imagem === i.imagem)) return i;
      mudou = true;
      return { ...i, nome: p.nome, preco: p.preco, imagem: p.imagem };
    });
    if (!mudou) return;
    _salvar();
    _emitirAtualizacao();
  }

  /** Esvazia o carrinho. */
  function limpar() {
    itens = [];
    _salvar();
    _emitirAtualizacao();
  }

  /** Retorna cópia dos itens (imutável externamente). */
  function getItens() {
    return [...itens];
  }

  /** Retorna o total somado de todos os itens. */
  function getTotal() {
    return itens.reduce((acc, i) => acc + i.preco * i.quantidade, 0);
  }

  /** Taxa do bairro escolhido no pedido, ou null. */
  function definirTaxaBairro(taxa) {
    if (taxa === taxaBairro) return;
    taxaBairro = taxa;
    _emitirAtualizacao();
  }

  /** Taxa para o subtotal atual; null se depende do bairro e ele não foi escolhido. */
  function getTaxa() {
    return getTotal() >= REGRAS.freteGratis ? 0 : taxaBairro;
  }

  /** Quanto falta (em R$) para atingir o pedido mínimo; 0 se já atingiu. */
  function getFaltaMinimo() {
    return Math.max(0, REGRAS.minimo - getTotal());
  }

  /** Retorna a quantidade total de unidades no carrinho. */
  function getTotalUnidades() {
    return itens.reduce((acc, i) => acc + i.quantidade, 0);
  }

  // ── Evento customizado para notificar a UI ──────
  function _emitirAtualizacao() {
    window.dispatchEvent(new CustomEvent('cart:update', {
      detail: { itens: getItens(), total: getTotal(), unidades: getTotalUnidades() },
    }));
  }

  // `sincronizar` é chamado por CartUI.init() quando a UI já está escutando.
  return { sincronizar: _emitirAtualizacao, adicionar, alterarQuantidade, remover, atualizarProdutos, limpar, getItens, getTotal, getTaxa, definirTaxaBairro, getFaltaMinimo, getTotalUnidades, REGRAS };
})();
