---
name: mst-api-contract
description: Verifica consistência entre o contrato de uma API (rota, payload, schema) e quem a consome — frontend, outro serviço, testes.
version: 1.0.0
---

# API contract check

Use esta skill quando o usuário pedir para revisar se uma API e seus consumidores estão de
acordo, ou antes de alterar um contrato já em uso.

## Passos

1. Levante o contrato real do lado do servidor: rota, método, shape de request/response,
   campos obrigatórios vs. opcionais, códigos de erro possíveis — leia o código/schema, não
   assuma pela documentação (que pode estar desatualizada).
2. Levante cada lugar que consome esse endpoint (chamada no frontend, cliente gerado, outro
   serviço, teste de integração) e confirme que o shape esperado bate com o real.
3. Para cada divergência encontrada, classifique: campo ausente, campo com tipo diferente,
   nome diferente, ou suposição de formato (data, enum) não garantida pelo contrato real.
4. Se a mudança proposta altera o contrato existente, identifique todo consumidor afetado
   antes de aplicar — mudança de contrato sem atualizar consumidor é breaking change silencioso.
5. Prefira tornar campos novos opcionais/aditivos quando possível, para não quebrar
   consumidores que ainda não foram atualizados.

## Checklist

- [ ] Todo campo que o consumidor lê existe de fato na resposta real (não só no exemplo/doc)?
- [ ] Campos obrigatórios do request são validados no servidor, não só assumidos no cliente?
- [ ] Mudanças no contrato foram propagadas para todo consumidor identificado?
- [ ] Erros esperados (4xx/5xx) têm um shape consistente que o consumidor já trata?
