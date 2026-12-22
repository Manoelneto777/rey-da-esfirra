# rey-da-esfirra
Construção da aplicação Web Rey da Esfirra como parte do projeto da disciplina de dev.Web e Engenharia de Software.

## Instalação

1. Coloque o projeto em `htdocs` e inicie Apache e MySQL no XAMPP.
2. Banco novo: importe `database/estrutura.sql` no phpMyAdmin.
   Banco já existente: rode os arquivos de `database/migracoes/` que ainda não foram aplicados, em ordem.
3. Para usar a IA do chatbot ou outra senha de banco, copie `backend/Core/Config.local.example.php`
   para `backend/Core/Config.local.php` e preencha. Esse arquivo não vai para o Git.

## Privacidade

A IA do chat, a gravação da conversa e o mapa do Google só funcionam se a pessoa aceitar
(módulo `Privacidade` em `assets/js/app.js`). Ao mudar o uso de dados, atualize `privacidade.html`
e aumente `VERSAO` nesse módulo para pedir a escolha de novo.

## Fotos dos produtos

Cada foto precisa de duas versões com o mesmo nome, em `.webp`: 960px de largura em `assets/images/`
e 480px em `assets/images/480/`. Sem a segunda, o site usa a primeira.

## Regras do pedido

Taxa de entrega, frete grátis, pedido mínimo e limites ficam em `backend/Models/Pedido.php`.
Ao alterá-los, atualize também `REGRAS` em `assets/js/cart.js`.

O horário de funcionamento fica em `GRADE`, em `backend/Core/Loja.php`. Fora dele o site não aceita
pedidos. Para testar a qualquer hora, use `'IGNORAR_HORARIO' => true` no seu `Config.local.php`
(nunca no servidor).

## Testes

`php tests/chatbot.php` confere como o chatbot entende as mensagens e o horário da loja.
Não usa banco nem IA.
