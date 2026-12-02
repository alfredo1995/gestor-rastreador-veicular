---
name: Sidebar - padrao visual aprovado
description: Padrao Cupertino iPhone com pills/capsules para o menu lateral do RASTOR. Tentativas falhadas e o que ficou.
type: feedback
---

# Sidebar - decisao visual

## Padrao final (2026-05-08, em iteracao)

**Categoria** = pill (capsule) cinza com texto preto uppercase.
**Item** = pill colorida (tint da cor da categoria) + icone circular colorido a esquerda.
**Item ativo** = pill azul preenchida, texto branco, icone branco translucido.

CSS chave em `frontend/src/styles/cupertino.css`:

- `.app-sidebar-section-title`: `border-radius: 9999px`, `background: rgba(120,120,128,0.12)`, `padding: 9px 16px`, peso 700, uppercase, letter-spacing 0.6.
- `.app-sidebar-item`: `border-radius: 9999px`, `background: color-mix(in srgb, var(--item-color) 10%, transparent)`, padding 7px 14px 7px 6px.
- `.app-sidebar-item.active`: `background: var(--color-blue)`, `color: white`, peso 600. Icone fica `rgba(255,255,255,0.22)`.

JSX em `Sidebar.jsx`: a cor por item vem do `iconColors[item.icon]` injetada inline como custom property `--item-color`. Icone do item virou circulo (`borderRadius: 13` em 26x26).

## Tentativas que NAO ficaram

**Tentativa 1**: badge sigla 28x28 ao lado do nome da categoria, peso 700, cor preta. Reprovada como "muito agressiva, parece Material/Bootstrap, nao Cupertino".

**Tentativa 2**: macOS Finder Sidebar puro - cabecalho cinza minusculo `#8E8E93` 11px peso 600 sem badge. Reprovada como "horrivel, pouco intuitivo" (Cupertino Finder e deliberadamente discreto, choca com o pedido de "destaque").

**Tentativa 3**: Apple Music Mac sidebar - texto preto 14px peso 600 nao-uppercase. Tambem reprovada (faltava destaque visual nas categorias).

**Tentativa 4 (atual)**: pills/capsules iPhone-style. Em validacao.

## Why

> Why: o usuario reage a "destaque" como visual presente, identificavel a relance. Cupertino macOS e iOS Settings sao discretos por design. O que casa com "destaque + Cupertino" e o estilo capsule do iOS (Health, Apple Music, App Store, Reminders), que tem pills coloridas como elemento de UI.

## How to apply

> How to apply: ao mexer em sidebar/menu deste projeto, manter:
> 1. Capsule total (`border-radius: 9999px`) na categoria E nos itens.
> 2. Tint da cor por categoria nos itens (10-15% alpha de fundo).
> 3. Item ativo: pill azul SOLIDO + texto branco. Nunca texto azul + bg azul (Apple usa um ou outro).
> 4. Icone redondo perfeito (`borderRadius: 50%`), nao rounded-square, para coerencia com o pill capsule.
> 5. NAO colocar badge/sigla no header da categoria (ja foi reprovado). Texto basta.
> 6. Antes de iterar de novo, pedir referencia concreta de app Apple e/ou print do que esta incomodando, em vez de chutar.
