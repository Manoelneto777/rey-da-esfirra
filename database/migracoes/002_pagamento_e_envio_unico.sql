-- Migração 002: forma de pagamento, troco e proteção contra pedido duplicado.
-- Para bancos criados antes desta versão. Rode uma única vez, no phpMyAdmin.

USE reydaesfirra_chatbot;

ALTER TABLE pedidos
  ADD COLUMN forma_pagamento ENUM('pix','cartao','dinheiro') DEFAULT NULL AFTER total,
  ADD COLUMN troco_para DECIMAL(10,2) DEFAULT NULL AFTER forma_pagamento,
  ADD COLUMN chave_envio CHAR(32) DEFAULT NULL AFTER troco_para,
  ADD UNIQUE KEY uq_chave_envio (chave_envio);
