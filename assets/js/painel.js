/**
 * assets/js/painel.js
 * Painel da loja: pedidos em tempo quase real, cardápio e pausa.
 * Fala só com backend/painel.php. Todo texto vindo do banco entra por
 * textContent, nunca como HTML.
 */
(() => {
  const INTERVALO = 10000; // ms entre consultas; o alarme toca no mesmo ritmo

  const $ = (id) => document.getElementById(id);
  const brl = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  // Rótulo de cada etapa, próxima ação e etapa anterior.
  const ETAPAS = {
    novo: { nome: "Novo", proxima: "confirmado", acao: "Confirmar pedido" },
    confirmado: { nome: "Confirmado", proxima: "em_preparo", acao: "Iniciar preparo", anterior: "novo" },
    em_preparo: { nome: "Em preparo", proxima: "saiu", acao: "Saiu para entrega", anterior: "confirmado" },
    saiu: { nome: "Saiu para entrega", proxima: "entregue", acao: "Marcar como entregue", anterior: "em_preparo" },
    entregue: { nome: "Entregue", anterior: "saiu" },
    cancelado: { nome: "Cancelado", anterior: "novo" },
  };
  const PAGAMENTOS = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" };
  const MENSAGENS = {
    novo: "recebemos seu pedido",
    confirmado: "seu pedido foi confirmado",
    em_preparo: "seu pedido está em preparo",
    saiu: "seu pedido saiu para entrega",
    entregue: "seu pedido foi entregue. Bom apetite!",
    cancelado: "precisamos falar sobre o seu pedido",
  };

  let timer = null;
  let versao = 0; // descarta consultas que começaram antes de uma ação
  let novos = 0;
  let conhecidos = null; // ids já vistos; null = primeira carga

  // ── Utilidades ──────────────────────────────────
  function el(tag, props = {}, ...filhos) {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...filhos.filter((f) => f !== null && f !== undefined));
    return n;
  }

  function avisar(texto) {
    const t = el("div", { className: "toast p-toast show", textContent: texto });
    $("avisos").append(t);
    setTimeout(() => t.remove(), 4500);
  }

  async function api(acao, dados = {}) {
    const res = await fetch("backend/painel.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acao, ...dados }),
    });
    const json = await res.json();
    if (res.status === 401) mostrarLogin();
    if (!json.sucesso) throw Object.assign(new Error(json.erro || "Erro inesperado."), { status: res.status, campos: json.campos });
    return json;
  }

  /** Executa uma ação de botão: trava o botão, trata o erro e atualiza a lista. */
  async function executar(botao, tarefa) {
    versao++;
    botao.disabled = true;
    try {
      await tarefa();
    } catch (erro) {
      avisar(erro instanceof TypeError ? "Sem conexão. Tente de novo em instantes." : erro.message);
    } finally {
      botao.disabled = false;
      versao++;
    }
  }

  /** Ações que não devem acontecer por engano pedem um segundo toque. */
  function doisToques(botao, acao) {
    const rotulo = botao.textContent;
    let volta;
    const desarmar = () => {
      clearTimeout(volta);
      delete botao.dataset.certeza;
      botao.textContent = rotulo;
    };
    botao.addEventListener("click", () => {
      if (botao.dataset.certeza) {
        desarmar();
        acao();
        return;
      }
      botao.dataset.certeza = "1";
      botao.textContent = "Toque para confirmar";
      volta = setTimeout(desarmar, 4000);
    });
  }

  // ── Som ─────────────────────────────────────────
  const Som = (() => {
    let ctx = null;
    let ligado = false;

    async function ligar() {
      try {
        ctx ??= new AudioContext();
        await ctx.resume();
        ligado = ctx.state === "running";
      } catch {
        ligado = false;
      }
      _mostrar();
    }

    function alternar() {
      if (ligado) {
        ligado = false;
        _mostrar();
      } else {
        ligar().then(tocar);
      }
    }

    function tocar() {
      if (!ligado) return;
      [880, 1175, 880].forEach((freq, i) => {
        const inicio = ctx.currentTime + i * 0.22;
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.frequency.value = freq;
        vol.gain.setValueAtTime(0.0001, inicio);
        vol.gain.exponentialRampToValueAtTime(0.5, inicio + 0.02);
        vol.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.2);
        osc.connect(vol).connect(ctx.destination);
        osc.start(inicio);
        osc.stop(inicio + 0.21);
      });
    }

    function _mostrar() {
      $("btnSom").textContent = ligado ? "Som ligado" : "Ativar som";
      $("btnSom").setAttribute("aria-pressed", String(ligado));
    }

    return { ligar, alternar, tocar };
  })();

  /** Mantém a tela acesa, onde o navegador permite (exige https). */
  async function manterTelaAcesa() {
    try {
      await navigator.wakeLock?.request("screen");
    } catch {
      /* opcional */
    }
  }

  // ── Acesso ──────────────────────────────────────
  function mostrarLogin(configurada = true) {
    clearInterval(timer);
    timer = null;
    novos = 0;
    conhecidos = null;
    document.title = "Painel — Rey da Esfirra";
    // Não deixa dados de clientes na página depois de sair
    ["listaNovos", "listaAndamento", "listaEncerrados"].forEach((id) => $(id).replaceChildren());
    if ($("dialogoProduto").open) $("dialogoProduto").close();
    $("telaPainel").hidden = true;
    $("telaLogin").hidden = false;
    $("loginAviso").hidden = configurada;
    $("loginCampos").hidden = !configurada;
    if (configurada) $("senha").focus();
  }

  function mostrarPainel() {
    $("telaLogin").hidden = true;
    $("telaPainel").hidden = false;
    manterTelaAcesa();
    atualizar();
    clearInterval(timer);
    timer = setInterval(() => {
      atualizar();
      if (novos > 0) Som.tocar();
    }, INTERVALO);
  }

  $("formLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const botao = e.submitter ?? e.target.querySelector("button");
    $("loginErro").textContent = "";
    Som.ligar(); // o navegador só libera áudio a partir de um toque
    botao.disabled = true;
    try {
      await api("entrar", { senha: $("senha").value });
      mostrarPainel();
    } catch (erro) {
      $("loginErro").textContent = erro instanceof TypeError ? "Sem conexão." : erro.message;
      $("senha").focus();
    } finally {
      $("senha").value = "";
      botao.disabled = false;
    }
  });

  $("btnSair").addEventListener("click", (e) =>
    executar(e.currentTarget, async () => {
      await api("sair");
      mostrarLogin();
    }),
  );
  $("btnSom").addEventListener("click", Som.alternar);

  // ── Atualização ─────────────────────────────────
  async function atualizar() {
    const minha = versao;
    try {
      const dados = await api("resumo");
      $("avisoConexao").hidden = true;
      if (minha !== versao || !timer) return;
      renderizarLoja(dados.loja);
      renderizarPedidos(dados.pedidos);
    } catch (erro) {
      if (erro.status !== 401) $("avisoConexao").hidden = false;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !timer) return;
    manterTelaAcesa();
    atualizar();
  });

  // ── Loja: aberta, fechada ou pausada ────────────
  function renderizarLoja({ aberta, texto, pausada }) {
    $("loja").classList.toggle("fechada", !aberta);
    if ($("lojaTexto").textContent !== texto) $("lojaTexto").textContent = texto;
    $("lojaPausar").hidden = pausada;
    $("btnRetomar").hidden = !pausada;
  }

  $("lojaPausar").addEventListener("click", (e) => {
    const botao = e.target.closest("[data-pausa]");
    if (!botao) return;
    const por = botao.dataset.pausa === "hoje" ? "hoje" : Number(botao.dataset.pausa);
    executar(botao, async () => {
      renderizarLoja((await api("pausar", { por })).loja);
      $("btnRetomar").focus();
    });
  });
  $("btnRetomar").addEventListener("click", (e) =>
    executar(e.currentTarget, async () => {
      renderizarLoja((await api("retomar")).loja);
      $("lojaPausar").querySelector("button").focus();
    }),
  );

  // ── Pedidos ─────────────────────────────────────
  function renderizarPedidos(pedidos) {
    const grupos = { Novos: [], Andamento: [], Encerrados: [] };
    pedidos.forEach((p) => {
      if (p.status === "novo") grupos.Novos.push(p);
      else if (p.status === "entregue" || p.status === "cancelado") grupos.Encerrados.unshift(p);
      else grupos.Andamento.push(p);
    });

    const cards = new Map([...document.querySelectorAll(".p-card")].map((c) => [c.dataset.id, c]));
    Object.entries(grupos).forEach(([nome, lista]) => {
      $(`conta${nome}`).textContent = lista.length;
      $(`vazio${nome}`).hidden = lista.length > 0;
      const destino = $(`lista${nome}`);
      lista.forEach((p, i) => {
        // Só refaz o card que mudou, para não perder foco nem toque em curso.
        const marca = JSON.stringify(p);
        let card = cards.get(String(p.id));
        cards.delete(String(p.id));
        if (!card || card.dataset.marca !== marca) {
          const novo = criarCard(p);
          novo.dataset.marca = marca;
          card?.remove();
          card = novo;
        }
        card.querySelector(".p-tempo").textContent = haQuanto(p.criado_em);
        if (destino.children[i] !== card) destino.insertBefore(card, destino.children[i] ?? null);
      });
    });
    cards.forEach((c) => c.remove());

    novos = grupos.Novos.length;
    document.title = novos ? `(${novos}) Pedido novo — Painel` : "Painel — Rey da Esfirra";

    const chegaram = conhecidos ? grupos.Novos.filter((p) => !conhecidos.has(p.id)) : [];
    if (chegaram.length) {
      $("avisoNovos").textContent = `Pedido novo: ${chegaram.map((p) => `número ${p.id}`).join(", ")}`;
      Som.tocar();
    }
    conhecidos = new Set(pedidos.map((p) => p.id));
  }

  function haQuanto(segundos) {
    const min = Math.max(0, Math.floor((Date.now() / 1000 - segundos) / 60));
    if (min < 1) return "agora";
    if (min < 60) return `há ${min} min`;
    const h = Math.floor(min / 60);
    return h < 24 ? `há ${h} h ${min % 60} min` : `há ${Math.floor(h / 24)} dia(s)`;
  }

  function criarCard(p) {
    const etapa = ETAPAS[p.status];
    const hora = new Date(p.criado_em * 1000).toLocaleTimeString("pt-BR", {
      hour: "2-digit", minute: "2-digit", timeZone: "America/Bahia",
    });

    const card = el("article", { className: `p-card p-${p.status}` },
      el("header", {},
        el("h3", { textContent: `#${p.id}` }),
        el("span", { className: "p-etapa", textContent: etapa.nome }),
        el("span", { className: "p-hora" }, `${hora} · `, el("span", { className: "p-tempo" })),
      ),
      el("ul", { className: "p-itens" },
        ...p.itens.map((i) => el("li", {}, el("strong", { textContent: `${i.quantidade}×` }), ` ${i.nome}`)),
      ),
      p.observacoes ? el("p", { className: "p-obs", textContent: p.observacoes }) : null,
      el("p", { className: "p-pagamento" },
        el("strong", { textContent: brl(p.total) }),
        ` · ${PAGAMENTOS[p.forma_pagamento] ?? "Pagamento a combinar"}`,
        p.troco_para ? el("span", { className: "p-troco", textContent: `Troco para ${brl(p.troco_para)}: levar ${brl(p.troco_para - p.total)}` }) : null,
      ),
      el("address", {}, el("strong", { textContent: p.nome_cliente }), el("span", { textContent: p.bairro ? `${p.endereco} — ${p.bairro}` : p.endereco })),
      acoesDoCard(p, etapa),
    );
    card.dataset.id = p.id;
    card.setAttribute("aria-label", `Pedido ${p.id}, ${p.nome_cliente}`);
    return card;
  }

  function acoesDoCard(p, etapa) {
    const area = el("div", { className: "p-acoes" });

    const mudar = (botao, para) =>
      executar(botao, async () => {
        try {
          await api("status", { id: p.id, de: p.status, para });
        } finally {
          versao++;
          await atualizar();
        }
        document.querySelector(`.p-card[data-id="${p.id}"] .p-acoes button`)?.focus({ preventScroll: true });
      });

    if (etapa.proxima) {
      const b = el("button", { type: "button", className: "p-principal", textContent: etapa.acao });
      b.addEventListener("click", () => mudar(b, etapa.proxima));
      area.append(b);
    }

    const texto = `Olá, ${p.nome_cliente}! Aqui é do Rey da Esfirra: ${MENSAGENS[p.status]} (pedido #${p.id}).`;
    area.append(el("a", {
      href: `https://wa.me/55${p.telefone.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`,
      target: "_blank", rel: "noopener noreferrer", textContent: `WhatsApp ${p.telefone}`,
    }));

    if (etapa.anterior) {
      const b = el("button", { type: "button", textContent: etapa.proxima ? "Voltar etapa" : "Reabrir" });
      b.addEventListener("click", () => mudar(b, etapa.anterior));
      area.append(b);
    }

    if (etapa.proxima) {
      const b = el("button", { type: "button", className: "p-cancelar", textContent: "Cancelar" });
      doisToques(b, () => mudar(b, "cancelado"));
      area.append(b);
    }
    return area;
  }

  // ── Abas e cardápio ─────────────────────────────
  document.querySelector(".p-abas").addEventListener("click", (e) => {
    const botao = e.target.closest("[data-aba]");
    if (!botao) return;
    document.querySelectorAll(".p-abas button").forEach((b) => b.setAttribute("aria-pressed", String(b === botao)));
    $("abaPedidos").hidden = botao.dataset.aba !== "pedidos";
    $("abaCardapio").hidden = botao.dataset.aba !== "cardapio";
    if (botao.dataset.aba === "cardapio") carregarProdutos();
  });

  async function carregarProdutos() {
    try {
      const { produtos, categorias } = await api("produtos");
      if ($("prodCategoria").options.length === 0) {
        $("prodCategoria").append(new Option("Escolha…", ""), ...categorias.map((c) => new Option(c, c)));
      }
      const grupos = new Map(categorias.map((c) => [c, []]));
      produtos.forEach((p) => grupos.set(p.categoria, [...(grupos.get(p.categoria) ?? []), p]));
      $("listaProdutos").replaceChildren(
        ...[...grupos].filter(([, itens]) => itens.length).map(([categoria, itens]) =>
          el("section", {}, el("h2", { textContent: categoria }), el("ul", { className: "p-produtos" }, ...itens.map(linhaProduto))),
        ),
      );
    } catch (erro) {
      if (erro.status !== 401) avisar("Não foi possível carregar o cardápio.");
    }
  }

  function linhaProduto(p) {
    const botao = el("button", { type: "button", className: "p-chave" });
    const editar = el("button", { type: "button", className: "p-editar", textContent: "Editar" });
    editar.dataset.editar = p.id;
    editar.setAttribute("aria-label", `Editar ${p.nome}, ${brl(p.preco)}`);
    editar.addEventListener("click", () => abrirProduto(p));
    const linha = el("li", {},
      el("img", { src: fotoDe(p.imagem, true), alt: "", width: 64, height: 48, loading: "lazy" }),
      el("div", {},
        el("strong", { textContent: p.nome }),
        el("span", { textContent: `${brl(p.preco)}${p.descricao ? ` · ${p.descricao}` : ""}` }),
      ),
      el("div", { className: "p-item-acoes" }, editar, botao),
    );
    const mostrar = () => {
      linha.classList.toggle("esgotado", !p.disponivel);
      botao.textContent = p.disponivel ? "Disponível" : "Esgotado";
      botao.setAttribute("aria-label", `${p.nome}, ${brl(p.preco)}: disponível no site`);
      botao.setAttribute("role", "switch");
      botao.setAttribute("aria-checked", String(p.disponivel));
    };
    botao.addEventListener("click", () =>
      executar(botao, async () => {
        await api("produto", { id: p.id, disponivel: !p.disponivel });
        p.disponivel = !p.disponivel;
        mostrar();
      }),
    );
    mostrar();
    return linha;
  }

  const fotoDe = (imagem, pequena) => `assets/images/${pequena ? "480/" : ""}${imagem || "carne.webp"}`;

  // ── Formulário de produto ───────────────────────
  const CAMPOS_PRODUTO = {
    nome: "prodNome", preco: "prodPreco", categoria: "prodCategoria", descricao: "prodDescricao", foto: "prodFoto",
  };
  let editando = null; // produto aberto no formulário, ou null se for novo
  let foto = null; // { grande, pequena } em base64, já reduzidas

  function abrirProduto(p = null) {
    editando = p;
    foto = null;
    $("formProduto").reset();
    mostrarErros();
    $("tProduto").textContent = p ? "Editar produto" : "Novo produto";
    $("prodFotoDica").textContent = p ? "(deixe em branco para manter)" : "*";
    $("btnExcluirProduto").hidden = !p;
    $("prodPrevia").hidden = !p;
    if (p) {
      $("prodNome").value = p.nome;
      $("prodPreco").value = p.preco.toFixed(2).replace(".", ",");
      $("prodCategoria").value = p.categoria;
      $("prodDescricao").value = p.descricao ?? "";
      $("prodPrevia").src = fotoDe(p.imagem);
    }
    $("dialogoProduto").showModal();
  }

  function mostrarErros(campos = {}, geral = "") {
    Object.entries(CAMPOS_PRODUTO).forEach(([campo, id]) => {
      $(`${id}Erro`).textContent = campos[campo] ?? "";
      $(id).setAttribute("aria-invalid", String(Boolean(campos[campo])));
    });
    $("prodErro").textContent = geral;
    const primeiro = Object.keys(CAMPOS_PRODUTO).find((c) => campos[c]);
    if (primeiro) $(CAMPOS_PRODUTO[primeiro]).focus();
  }

  /** "1.250,00", "7,5" ou "7.50" → número; NaN se não for um valor. */
  function lerPreco(texto) {
    const t = texto.replace(/R\$|\s/g, "");
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t) || /^\d+(,\d{1,2})?$/.test(t)) {
      return Number(t.replace(/\./g, "").replace(",", "."));
    }
    return /^\d+\.\d{1,2}$/.test(t) ? Number(t) : NaN;
  }

  /** Reduz a foto no navegador; também descarta dados como a localização. */
  async function reduzir(imagem, largura) {
    const escala = Math.min(1, largura / imagem.width);
    const tela = el("canvas", {
      width: Math.max(1, Math.round(imagem.width * escala)),
      height: Math.max(1, Math.round(imagem.height * escala)),
    });
    const ctx = tela.getContext("2d");
    ctx.fillStyle = "#ffffff"; // fundo de fotos transparentes
    ctx.fillRect(0, 0, tela.width, tela.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imagem, 0, 0, tela.width, tela.height);

    const gerar = (tipo) => new Promise((ok) => tela.toBlob(ok, tipo, 0.82));
    let blob = await gerar("image/webp");
    if (blob?.type !== "image/webp") blob = await gerar("image/jpeg"); // Safari não gera WebP
    return new Promise((ok, falha) => {
      const leitor = new FileReader();
      leitor.onload = () => ok(leitor.result);
      leitor.onerror = falha;
      leitor.readAsDataURL(blob);
    });
  }

  $("prodFoto").addEventListener("change", async (e) => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    foto = null;
    $("btnSalvarProduto").disabled = true; // evita salvar antes de a foto ficar pronta
    try {
      const imagem = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
      if (imagem.height > imagem.width * 2.9) throw new Error("proporção");
      const grande = await reduzir(imagem, 960);
      const pequena = await reduzir(imagem, 480);
      imagem.close();
      foto = { grande: grande.split(",")[1], pequena: pequena.split(",")[1] };
      $("prodPrevia").src = grande;
      $("prodPrevia").hidden = false;
      $("prodFotoErro").textContent = "";
    } catch {
      e.target.value = "";
      $("prodPrevia").hidden = !editando;
      if (editando) $("prodPrevia").src = fotoDe(editando.imagem);
      $("prodFotoErro").textContent = "Não consegui abrir esta imagem. Tente uma foto JPG ou PNG.";
    } finally {
      $("btnSalvarProduto").disabled = false;
    }
  });

  $("formProduto").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = editando?.id;
    const preco = lerPreco($("prodPreco").value);
    mostrarErros();
    executar($("btnSalvarProduto"), async () => {
      try {
        await api("salvar_produto", {
          ...(id ? { id } : {}),
          nome: $("prodNome").value,
          descricao: $("prodDescricao").value,
          categoria: $("prodCategoria").value,
          preco: Number.isFinite(preco) ? preco : null,
          foto,
        });
      } catch (erro) {
        if (erro.status === 401) return;
        mostrarErros(erro.campos, erro instanceof TypeError ? "Sem conexão. Tente de novo em instantes." : erro.message);
        return;
      }
      await fecharProduto(id ? "Produto atualizado." : "Produto adicionado ao cardápio.", id);
    });
  });

  doisToques($("btnExcluirProduto"), () =>
    executar($("btnExcluirProduto"), async () => {
      try {
        await api("excluir_produto", { id: editando.id });
      } catch (erro) {
        if (erro.status === 401) return;
        mostrarErros({}, erro instanceof TypeError ? "Sem conexão. Tente de novo em instantes." : erro.message);
        return;
      }
      await fecharProduto("Produto excluído.");
    }),
  );

  async function fecharProduto(mensagem, id) {
    $("dialogoProduto").close();
    avisar(mensagem);
    await carregarProdutos();
    (document.querySelector(`[data-editar="${id}"]`) ?? $("btnNovoProduto")).focus();
  }

  $("btnNovoProduto").addEventListener("click", () => abrirProduto());
  $("btnFecharProduto").addEventListener("click", () => $("dialogoProduto").close());

  // ── Início ──────────────────────────────────────
  api("sessao")
    .then(({ logada, configurada }) => (logada ? mostrarPainel() : mostrarLogin(configurada)))
    .catch(() => {
      mostrarLogin();
      $("loginErro").textContent = "Não foi possível conectar. Recarregue a página.";
    });
})();
