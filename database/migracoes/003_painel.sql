-- Migração 003: ajustes que a loja muda pelo painel (ex.: pausa nos pedidos).
-- Para bancos criados antes desta versão. Rode uma única vez, no phpMyAdmin.

USE reydaesfirra_chatbot;

CREATE TABLE IF NOT EXISTS configuracoes (
  chave VARCHAR(60) PRIMARY KEY,
  valor VARCHAR(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
