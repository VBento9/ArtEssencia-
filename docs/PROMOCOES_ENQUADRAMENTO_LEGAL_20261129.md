# Campanhas, raspadinhas e vales — Portugal

Consulta em 29/11/2026. Nota de implementação; não substitui a validação do regulamento concreto.

Fontes primárias:
- Lei do Jogo consolidada, Decreto-Lei 422/89, artigos 159.º, 160.º e 161.º: https://diariodarepublica.pt/dr/legislacao-consolidada/decreto-lei/1989-67109378
- Transferência de competências, Decreto-Lei 98/2018: https://diariodarepublica.pt/dr/detalhe/decreto-lei/98-2018-117128624

O artigo 159.º abrange operações oferecidas ao público cuja esperança de ganho dependa da sorte, ou de sorte e perícia, e atribuam coisas com valor económico. O artigo 160.º atribui a autorização ao presidente da câmara competente, consoante a área do evento e a residência/sede do promotor. Não assumir que informação antiga que menciona exclusivamente a Administração Interna define a autoridade atual para o caso.

O artigo 161.º admite determinados concursos publicitários de promoção de bens/serviços por entidades com fins lucrativos, mas contém restrições, incluindo temas característicos dos jogos e a conversão dos prémios em dinheiro. A designação comercial «raspadinha» e a atribuição prévia de prémios não bastam para excluir o regime: um cliente que recebe um cartão oculto com um entre vários prémios pode continuar dependente da sorte. A admissibilidade do formato concreto, eventual ligação a compra, território, comunicação, tributação e regulamento carecem de confirmação.

Interpretação de trabalho: um benefício conhecido, garantido e igual para todos os destinatários, sem componente de sorte, é diferente de um concurso com prémios aleatórios. Esta distinção não constitui autorização administrativa.

Regras da implementação:
- Distribuição aleatória bloqueada no servidor nesta versão.
- Campanhas com prémios diferentes só ativam com referência de validação legal registada. O texto é um registo do proprietário, não uma validação automática da autenticidade da autorização.
- Identificar promotor, campanha, vigência e data limite, prémios e quantidades, elegibilidade, compra mínima, exclusões, acumulação, limite por cliente, forma de resgate e cancelamento.
- Código de utilização única, sem conversão em dinheiro. Vales desta implementação são consumidos integralmente uma vez; não mantêm saldo e o desconto não excede o valor elegível da compra. Explicitar esta condição antes da entrega.
- Não ativar campanha de sorte apenas porque todas as etiquetas já têm prémio impresso. Pedir enquadramento à autoridade competente e apoio profissional sobre o caso específico.
