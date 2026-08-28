---
name: mst-awwwards-inspiration
description: Extrai princípios de design de sites premiados (Awwwards SOTD/single-page) para moodboard e direção de arte — inspira, nunca clona marca ou layout.
version: 1.0.0
---

# Inspiração Awwwards (moodboard de princípios)

Use quando for criar ou redesenhar landing/site de marketing e precisar de **direção de arte
premium** antes de implementar. Fontes canônicas:

- Sites of the Day: https://www.awwwards.com/websites/sites_of_the_day/
- Single page: https://www.awwwards.com/websites/single-page/
- Nominees / winners: https://www.awwwards.com/websites/

Se o usuário colar URLs concretas de SOTD, use-as. Se não, use as coleções acima e 3–5
exemplos públicos recentes **do mesmo nicho ou tom** (editorial, product, agency, luxury…).

## O que extrair (princípios, não pixels)

Para cada referência, anote só o que é **transferível** sem copiar identidade:

1. **Narrativa above-the-fold** — o que se entende em ≤3s? (produto, público, promessa)
2. **Tipografia** — escala, contraste de pesos, display vs body, ritmo de títulos
3. **Espaço e grid** — densidade, assimetria, respiro, full-bleed vs colunas
4. **Cor e material** — paleta dominante, acentos, textura/flat/3D (descreva, não copie hex de marca alheia)
5. **Motion** — o que se move e **por quê** (entrada de hero, scroll storytelling, hover); proibido motion decorativo sem função
6. **Prova e CTA** — onde a prova social e o CTA principal aparecem na narrativa
7. **Mobile** — o que sobrevive na primeira tela pequena (muitos SOTD falham aqui — não replique o erro)

## Barra Awwwards (autoavaliação do moodboard)

Antes de fechar a direção, pontue de 1–5 (e diga o porquê):

| Eixo | Pergunta |
|------|----------|
| Design | Hierarquia e acabamento passam sensação de “site de estúdio”, não de template? |
| Usabilidade | Navegação e leitura são óbvias sem tutorial? |
| Criatividade | Há uma escolha ousada **coerente** (tipo, layout ou motion), não confete aleatório? |
| Conteúdo | A mensagem é clara sem depender do efeito visual? |

Média < 3 → revisar direção antes de build.

## Entregável (formato fixo)

```markdown
## Moodboard — princípios (não cópia)

### Referências consultadas
- URL — 1 linha: o que inspira (ex.: "ritmo de scroll + tipo display")

### Princípios adotados (3–7)
1. …
2. …

### Sistema visual proposto
- Tipografia: …
- Paleta (papéis: fundo / texto / acento / estado): …
- Grid / respiro: …
- Motion (só com propósito): …
- Componentes-chave (botão, card, nav): …

### Explicitamente NÃO copiar
- marcas, logos, fotos, ilustrações ou layouts reconhecíveis das refs

### Critério de aceite da direção
- [ ] Hero comunica promessa em ≤3s
- [ ] Mobile-first definido (não "depois ajeita")
- [ ] CTA principal único e óbvio
- [ ] Lista do que é conteúdo real vs placeholder
```

## Regras

- **Inspirar ≠ clonar.** Se o resultado parecer “o site X com outra logo”, recomece.
- Nunca baixe nem reutilize assets de sites de terceiros; gere ou use material do cliente.
- Se não houver acesso à rede para abrir as refs, declare a limitação e trabalhe só com o que
  o usuário descreveu + princípios genéricos de SOTD (tipo ousado, narrativa, respiro, motion útil).
- Esta skill **não implementa** HTML/CSS — só direção. Implementação é do builder depois do gate.
