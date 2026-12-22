-- Migração 004: bairro da entrega, que define a taxa.
-- Para bancos criados antes desta versão. Rode uma única vez, no phpMyAdmin.

USE reydaesfirra_chatbot;

ALTER TABLE pedidos
  ADD COLUMN bairro VARCHAR(60) DEFAULT NULL AFTER endereco;
