-- Migração 001: token por conversa e limite de requisições.
-- Para bancos criados antes desta versão (instalações novas já recebem
-- estas estruturas por estrutura.sql). Rode uma única vez, no phpMyAdmin.

USE reydaesfirra_chatbot;

ALTER TABLE chat_conversations
  ADD COLUMN token_hash CHAR(64) DEFAULT NULL AFTER usuario_id,
  ADD UNIQUE KEY uq_token_hash (token_hash);

CREATE TABLE IF NOT EXISTS limites_uso (
  chave CHAR(64) NOT NULL,
  janela INT UNSIGNED NOT NULL,
  total INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (chave, janela),
  INDEX idx_janela (janela)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
