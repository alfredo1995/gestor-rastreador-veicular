# RASTOR - API Portal do Cliente

## Documentacao de Integracao para Aplicativos de Rastreamento

**Versao:** 1.1.0
**Data:** 2026-03-07 (revalidado contra o backend Node em 2026-09-16)
**Base URL:** `https://painel.rastor.com.br/api` (em outra instalacao: `<APP_URL>/api`)

> Implementacao: `backend-node/src/modules/client-portal/client-portal.routes.ts`. A URL antiga do cPanel (`trackmax.com.br/sistemas/rastor/rastor_v1/api`) nao responde mais: o backend PHP foi desligado.

---

## 1. Visao Geral

A API Portal do Cliente permite que aplicativos de rastreamento veicular acessem informacoes financeiras dos clientes de forma segura e independente do painel administrativo.

### Funcionalidades disponiveis:
- Autenticacao e resumo financeiro do cliente
- Listagem de faturas com filtros e paginacao
- Detalhes completos da fatura (pagamentos, links, multa/juros)
- Segunda via de boleto, PIX e link de pagamento
- Historico completo de pagamentos
- Dados de assinatura ativa

---

## 2. Autenticacao

A API utiliza autenticacao via **headers HTTP**. Nao ha necessidade de login/senha ou tokens JWT.

### Headers obrigatorios em TODAS as requisicoes:

| Header | Tipo | Descricao |
|--------|------|-----------|
| `X-Tenant-Token` | string (64 chars) | Token unico da empresa, gerado pelo administrador da plataforma |
| `X-Client-Doc` | string | CPF ou CNPJ do cliente (com ou sem formatacao) |

### Exemplo de headers:
```
X-Tenant-Token: a1b2c3d4e5f6...(token de 64 caracteres)
X-Client-Doc: 123.456.789-00
```

O documento pode ser enviado em qualquer formato:
- `123.456.789-00`
- `12345678900`
- `12.345.678/0001-99`
- `12345678000199`

### Erros de autenticacao:

| HTTP Status | Mensagem | Causa |
|-------------|----------|-------|
| 401 | Token e documento do cliente sao obrigatorios. | Headers ausentes |
| 401 | Token invalido ou empresa inativa. | Token nao existe ou empresa suspensa |
| 404 | Cliente nao encontrado ou inativo. | CPF/CNPJ nao cadastrado ou cliente inativo |
| 429 | Muitas tentativas. Tente novamente em 5 minutos. | Mais de 60 requisicoes do mesmo IP em 5 minutos |
| 429 | Muitas tentativas para este token. Tente novamente em 5 minutos. | Mais de 200 requisicoes do mesmo token em 5 minutos |

---

## 3. Formato de Resposta

Todas as respostas seguem o padrao JSON:

### Resposta de sucesso:
```json
{
  "success": true,
  "message": "Mensagem opcional",
  "data": { ... }
}
```

### Resposta de erro:
```json
{
  "success": false,
  "message": "Descricao do erro"
}
```

### Resposta paginada:
```json
{
  "success": true,
  "data": [ ... ],
  "meta": {
    "total": 42,
    "page": 1,
    "current_page": 1,
    "per_page": 15,
    "total": 42,
    "last_page": 3,
    "from": 1,
    "to": 15
  }
}
```

---

## 4. Endpoints

---

### 4.1 POST /portal/auth

Autentica o cliente e retorna seus dados basicos com resumo financeiro. Use este endpoint como "tela inicial" do modulo financeiro no app.

**Request:**
```http
POST /api/portal/auth
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

Nao requer body.

**Response (200):**
```json
{
  "success": true,
  "data": {
    "cliente": {
      "id": 15,
      "nome": "Joao da Silva",
      "documento": "123.456.789-00",
      "email": "joao@email.com",
      "telefone": "(11) 99999-9999"
    },
    "empresa": {
      "nome": "Rastreamento ABC",
      "telefone": "(11) 3333-4444",
      "email": "contato@rastreamentoabc.com.br",
      "logo": "https://rastreamentoabc.com.br/logo.png"
    },
    "resumo_financeiro": {
      "faturas_pendentes": 2,
      "faturas_atrasadas": 1,
      "faturas_pagas": 18,
      "total_pendente": 150.00,
      "total_atrasado": 89.90
    }
  }
}
```

**Campos do resumo_financeiro:**

| Campo | Tipo | Descricao |
|-------|------|-----------|
| faturas_pendentes | int | Quantidade de faturas pendentes (nao vencidas) |
| faturas_atrasadas | int | Quantidade de faturas vencidas e nao pagas |
| faturas_pagas | int | Total de faturas ja pagas |
| total_pendente | float | Soma dos valores pendentes a vencer |
| total_atrasado | float | Soma dos valores vencidos nao pagos |

---

### 4.2 GET /portal/invoices

Lista as faturas do cliente com paginacao e filtro por status.

**Request:**
```http
GET /api/portal/invoices?status=pendente&page=1&per_page=15
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

**Query Parameters:**

| Parametro | Tipo | Obrigatorio | Descricao |
|-----------|------|-------------|-----------|
| status | string | Nao | Filtrar por: `pendente`, `pago`, `atrasado`, `cancelado` |
| page | int | Nao | Pagina (default: 1) |
| per_page | int | Nao | Itens por pagina (default: 15, max: 50) |

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "id": 101,
      "valor": 89.90,
      "vencimento": "2026-03-10",
      "status": "pendente",
      "status_real": "pendente",
      "link_boleto": "https://www.asaas.com/b/pdf/...",
      "qr_code": "00020126...(codigo PIX copia e cola)",
      "pdf": null,
      "provider": "asaas",
      "recorrente": 1,
      "created_at": "2026-03-01 10:00:00",
      "pix_qrcode_imagem": "iVBORw0KGgo...(PNG em base64, sem prefixo data:)",
      "pix_expira_em": "2026-03-10T23:59:59.000Z",
      "linha_digitavel": "23793.38128 ...",
      "descricao": "Mensalidade rastreamento",
      "parcela": null,
      "total_parcelas": null
    },
    {
      "id": 98,
      "valor": 89.90,
      "vencimento": "2026-02-10",
      "status": "pendente",
      "status_real": "atrasado",
      "link_boleto": "https://www.asaas.com/b/pdf/...",
      "qr_code": "00020126...",
      "pdf": null,
      "provider": "asaas",
      "recorrente": 1,
      "created_at": "2026-02-01 10:00:00"
    }
  ],
  "meta": {
    "current_page": 1,
    "per_page": 15,
    "total": 20,
    "last_page": 2,
    "from": 1,
    "to": 15
  }
}
```

Alem dos campos do exemplo, cada item traz `pix_qrcode_imagem`, `pix_expira_em`, `linha_digitavel`, `descricao`, `parcela` e `total_parcelas` (mostrados no primeiro item). Ordenacao: `vencimento` decrescente. O `meta` tambem traz `total` e `page` (ver secao 3).

**Observacao sobre `status_real`:**

O campo `status_real` indica o status efetivo da fatura. Quando uma fatura esta com `status = "pendente"` mas a data de vencimento ja passou, o `status_real` sera `"atrasado"`. Use este campo para exibir badges/cores no app.

| status_real | Cor sugerida | Descricao |
|-------------|-------------|-----------|
| pendente | Amarelo/Laranja | Aguardando pagamento, dentro do prazo |
| atrasado | Vermelho | Vencida, pagamento em atraso |
| pago | Verde | Paga |
| cancelado | Cinza | Cancelada |

---

### 4.3 GET /portal/invoices/{id}

Retorna o detalhe completo de uma fatura, incluindo pagamentos vinculados, links de pagamento e calculo automatico de multa/juros quando aplicavel.

**Request:**
```http
GET /api/portal/invoices/101
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "fatura": {
      "id": 98,
      "tenant_id": 1,
      "client_id": 15,
      "valor": 89.90,
      "vencimento": "2026-02-10",
      "status": "pendente",
      "provider": "asaas",
      "cpf_cliente": "12345678900",
      "telefone_cliente": "11999999999",
      "qr_code": "00020126...",
      "link_boleto": "https://www.asaas.com/b/pdf/...",
      "pdf": null,
      "recorrente": 1,
      "proximo_vencimento": "2026-03-10",
      "created_at": "2026-02-01 10:00:00",
      "updated_at": "2026-02-01 10:00:00",
      "...": "demais colunas da tabela invoices"
    },
    "pagamentos": [
      {
        "id": 45,
        "valor": 89.90,
        "metodo": "pix",
        "status": "aprovado",
        "data_pagamento": "2026-02-12 14:30:00",
        "created_at": "2026-02-12 14:30:00"
      }
    ],
    "links": [
      {
        "id": 12,
        "url": "https://www.asaas.com/c/...",
        "status": "ativo",
        "expires_at": "2026-03-15 23:59:59",
        "created_at": "2026-02-01 10:00:00"
      }
    ],
    "multa_juros": {
      "dias_atraso": 25,
      "multa_percent": 2.0,
      "juros_percent": 0.033,
      "valor_original": 89.90,
      "valor_multa": 1.80,
      "valor_juros": 0.74,
      "total_atualizado": 92.44
    }
  }
}
```

`fatura` traz todas as colunas da fatura, **exceto** `provider_id`, `provider_customer_id` e `notification_id`. Nao ha `cliente_nome` nem `cliente_documento` (o backend Node nao faz esse JOIN; use `POST /portal/auth`).

**Campos de multa_juros (somente quando fatura esta atrasada):**

| Campo | Tipo | Descricao |
|-------|------|-----------|
| dias_atraso | int | Dias desde o vencimento |
| multa_percent | float | Percentual de multa configurado pela empresa |
| juros_percent | float | Percentual de juros diario configurado pela empresa |
| valor_original | float | Valor original da fatura |
| valor_multa | float | Valor da multa calculado |
| valor_juros | float | Valor dos juros calculado |
| total_atualizado | float | Valor total com multa + juros |

Quando a fatura nao esta atrasada, o campo `multa_juros` sera `null`.

---

### 4.4 GET /portal/invoices/{id}/segunda-via

Retorna os dados para pagamento da fatura (segunda via). Inclui boleto, PIX, PDF e link de pagamento. Somente quando a fatura foi emitida pelo **Asaas** (`provider = asaas`) o link do boleto e o link de pagamento sao reconsultados no gateway em tempo real; para os demais gateways (Efi, Cora, Inter, Mercado Pago) os dados vem do que ja esta gravado na fatura.

**Request:**
```http
GET /api/portal/invoices/101/segunda-via
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "fatura_id": 101,
    "valor": 89.90,
    "vencimento": "2026-03-10",
    "descricao": "Mensalidade rastreamento",
    "parcela": null,
    "total_parcelas": null,
    "link_boleto": "https://www.asaas.com/b/pdf/abc123",
    "linha_digitavel": "23793.38128 ...",
    "qr_code_pix": "00020126580014br.gov.bcb.pix0136...",
    "qr_code_imagem": "iVBORw0KGgo...",
    "pix_expira_em": "2026-03-10T23:59:59.000Z",
    "pdf": null,
    "link_pagamento": "https://www.asaas.com/c/abc123",
    "link_expira_em": "2026-03-15 23:59:59"
  }
}
```

**Campos de resposta:**

| Campo | Tipo | Descricao |
|-------|------|-----------|
| fatura_id | int | ID da fatura |
| valor | float | Valor da fatura |
| vencimento | string (date) | Data de vencimento (YYYY-MM-DD) |
| descricao | string/null | Descricao da fatura |
| parcela / total_parcelas | int/null | "3 de 12" quando a fatura e parcela de um carne |
| link_boleto | string/null | URL do boleto em PDF |
| linha_digitavel | string/null | Linha digitavel do boleto |
| qr_code_pix | string/null | Codigo PIX copia e cola |
| qr_code_imagem | string/null | Imagem do QR Code PIX, PNG em base64 **sem** o prefixo `data:image/png;base64,` |
| pix_expira_em | string/null | Expiracao do PIX |
| pdf | string/null | URL de PDF alternativo |
| link_pagamento | string/null | Link de pagamento online (gateway) |
| link_expira_em | string/null | Data/hora de expiracao do link |

**Erros especificos:**

| HTTP Status | Mensagem | Causa |
|-------------|----------|-------|
| 404 | Fatura nao encontrada. | ID invalido ou fatura de outro cliente |
| 422 | Esta fatura ja foi paga. | Fatura com status "pago" |
| 422 | Esta fatura foi cancelada. | Fatura com status "cancelado" |

**Como usar no app:**

1. Se `qr_code_imagem` existir: exiba a imagem (`data:image/png;base64,` + valor); senao, se `qr_code_pix` existir, gere o QR Code a partir da string
2. Se `link_boleto` existir: abra no navegador do celular para visualizar/baixar o boleto
3. Se `link_pagamento` existir: abra no navegador para pagamento online (cartao, PIX, boleto)

---

### 4.5 GET /portal/payments

Retorna o historico completo de pagamentos do cliente, com dados da fatura vinculada.

**Request:**
```http
GET /api/portal/payments?page=1&per_page=15
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

**Query Parameters:**

| Parametro | Tipo | Obrigatorio | Descricao |
|-----------|------|-------------|-----------|
| page | int | Nao | Pagina (default: 1) |
| per_page | int | Nao | Itens por pagina (default: 15, max: 50) |

**Response (200):**
```json
{
  "success": true,
  "data": [
    {
      "id": 50,
      "valor": 89.90,
      "metodo": "pix",
      "status": "aprovado",
      "data_pagamento": "2026-03-05 09:15:00",
      "created_at": "2026-03-05 09:15:00",
      "fatura_id": 101,
      "fatura_vencimento": "2026-03-10",
      "fatura_valor": 89.90
    },
    {
      "id": 45,
      "valor": 89.90,
      "metodo": "boleto",
      "status": "aprovado",
      "data_pagamento": "2026-02-12 14:30:00",
      "created_at": "2026-02-12 14:30:00",
      "fatura_id": 98,
      "fatura_vencimento": "2026-02-10",
      "fatura_valor": 89.90
    }
  ],
  "meta": {
    "current_page": 1,
    "per_page": 15,
    "total": 18,
    "last_page": 2,
    "from": 1,
    "to": 15
  }
}
```

**Metodos de pagamento possiveis:**

| Valor | Descricao |
|-------|-----------|
| pix | Pagamento via PIX |
| boleto | Boleto bancario |
| cartao | Cartao de credito/debito |
| dinheiro | Dinheiro (presencial) |
| transferencia | Transferencia bancaria |

**Status do pagamento:**

| Valor | Descricao |
|-------|-----------|
| pendente | Aguardando confirmacao |
| aprovado | Pagamento confirmado |
| recusado | Pagamento recusado |
| estornado | Pagamento estornado/devolvido |

---

### 4.6 GET /portal/subscription

Retorna os dados da assinatura ativa do cliente (se houver).

**Request:**
```http
GET /api/portal/subscription
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}
```

**Response (200) - Com assinatura:**
```json
{
  "success": true,
  "data": {
    "id": 5,
    "valor": 89.90,
    "periodo": "mensal",
    "status": "ativa",
    "proximo_vencimento": "2026-04-10",
    "created_at": "2025-01-10 10:00:00"
  }
}
```

**Response (200) - Sem assinatura:**
```json
{
  "success": true,
  "message": "Nenhuma assinatura ativa.",
  "data": null
}
```

**Periodos possiveis:**

| Valor | Descricao |
|-------|-----------|
| mensal | Cobranca mensal |
| bimestral | Cobranca a cada 2 meses |
| trimestral | Cobranca a cada 3 meses |
| semestral | Cobranca a cada 6 meses |
| anual | Cobranca anual |

---

## 5. Codigos HTTP

| Codigo | Significado |
|--------|-------------|
| 200 | Sucesso |
| 401 | Nao autorizado (token/documento invalido) |
| 404 | Recurso nao encontrado |
| 429 | Limite de requisicoes excedido (ver secao 9) |
| 422 | Erro de validacao / regra de negocio |
| 500 | Erro interno do servidor |

---

## 6. Exemplos de Integracao

### 6.1 cURL

```bash
# Autenticar e obter resumo
curl -X POST https://painel.rastor.com.br/api/portal/auth \
  -H "X-Tenant-Token: SEU_TOKEN_AQUI" \
  -H "X-Client-Doc: 123.456.789-00"

# Listar faturas pendentes
curl -X GET "https://painel.rastor.com.br/api/portal/invoices?status=pendente" \
  -H "X-Tenant-Token: SEU_TOKEN_AQUI" \
  -H "X-Client-Doc: 123.456.789-00"

# Segunda via da fatura 101
curl -X GET https://painel.rastor.com.br/api/portal/invoices/101/segunda-via \
  -H "X-Tenant-Token: SEU_TOKEN_AQUI" \
  -H "X-Client-Doc: 123.456.789-00"

# Historico de pagamentos
curl -X GET https://painel.rastor.com.br/api/portal/payments \
  -H "X-Tenant-Token: SEU_TOKEN_AQUI" \
  -H "X-Client-Doc: 123.456.789-00"
```

### 6.2 JavaScript / React Native / Expo

```javascript
const API_BASE = 'https://painel.rastor.com.br/api';
const TENANT_TOKEN = 'SEU_TOKEN_AQUI';

const headers = {
  'X-Tenant-Token': TENANT_TOKEN,
  'X-Client-Doc': '123.456.789-00',
  'Content-Type': 'application/json',
};

// Autenticar
const authResponse = await fetch(`${API_BASE}/portal/auth`, {
  method: 'POST',
  headers,
});
const authData = await authResponse.json();
console.log(authData.data.resumo_financeiro);

// Listar faturas atrasadas
const invoicesResponse = await fetch(
  `${API_BASE}/portal/invoices?status=pendente`,
  { headers }
);
const invoicesData = await invoicesResponse.json();

// Segunda via
const segundaVia = await fetch(
  `${API_BASE}/portal/invoices/${faturaId}/segunda-via`,
  { headers }
);
const svData = await segundaVia.json();

// Gerar QR Code PIX (usar biblioteca como react-native-qrcode-svg)
if (svData.data.qr_code_pix) {
  // <QRCode value={svData.data.qr_code_pix} size={250} />
}

// Abrir boleto no navegador
if (svData.data.link_boleto) {
  Linking.openURL(svData.data.link_boleto);
}
```

### 6.3 Kotlin / Android

```kotlin
val client = OkHttpClient()

val request = Request.Builder()
    .url("$API_BASE/portal/invoices?status=pendente")
    .addHeader("X-Tenant-Token", tenantToken)
    .addHeader("X-Client-Doc", clientDoc)
    .build()

client.newCall(request).enqueue(object : Callback {
    override fun onResponse(call: Call, response: Response) {
        val body = response.body?.string()
        val json = JSONObject(body)
        val invoices = json.getJSONArray("data")
        // Processar faturas...
    }
    override fun onFailure(call: Call, e: IOException) {
        // Tratar erro
    }
})
```

### 6.4 Swift / iOS

```swift
var request = URLRequest(url: URL(string: "\(apiBase)/portal/invoices?status=pendente")!)
request.addValue(tenantToken, forHTTPHeaderField: "X-Tenant-Token")
request.addValue(clientDoc, forHTTPHeaderField: "X-Client-Doc")

URLSession.shared.dataTask(with: request) { data, response, error in
    guard let data = data else { return }
    let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    let invoices = json?["data"] as? [[String: Any]]
    // Processar faturas...
}.resume()
```

### 6.5 Flutter / Dart

```dart
final response = await http.get(
  Uri.parse('$apiBase/portal/invoices?status=pendente'),
  headers: {
    'X-Tenant-Token': tenantToken,
    'X-Client-Doc': clientDoc,
  },
);

final data = jsonDecode(response.body);
final invoices = data['data'] as List;
```

---

## 7. Fluxo Recomendado no App

```
1. Tela de Login do App
   |
   v
2. POST /portal/auth (com CPF/CNPJ salvo no app)
   |-- Exibir nome do cliente, empresa, logo
   |-- Exibir cards: Pendentes | Atrasadas | Pagas
   |-- Exibir totais em R$
   |
   v
3. Tela "Minhas Faturas"
   |-- GET /portal/invoices (todas)
   |-- Tabs: Todas | Pendentes | Atrasadas | Pagas
   |-- Cada item mostra: valor, vencimento, status
   |
   v
4. Tela "Detalhe da Fatura" (ao clicar em uma fatura)
   |-- GET /portal/invoices/{id}
   |-- Exibir valor, vencimento, multa/juros se atrasada
   |-- Botao "Pagar" -> abre link_pagamento ou gera QR PIX
   |-- Botao "2a Via Boleto" -> abre link_boleto
   |-- Historico de pagamentos daquela fatura
   |
   v
5. Tela "Segunda Via" (botao dedicado)
   |-- GET /portal/invoices/{id}/segunda-via
   |-- QR Code PIX (gerar imagem a partir do qr_code_pix)
   |-- Botao "Copiar codigo PIX"
   |-- Botao "Abrir Boleto"
   |-- Botao "Link de Pagamento"
   |
   v
6. Tela "Historico de Pagamentos"
   |-- GET /portal/payments
   |-- Lista com: valor, metodo, data, status
   |-- Agrupar por mes (opcional)
   |
   v
7. Tela "Minha Assinatura" (opcional)
   |-- GET /portal/subscription
   |-- Plano, valor, periodo, proximo vencimento
```

---

## 8. Seguranca

- O `X-Tenant-Token` e unico por empresa e deve ser mantido em seguranca no app (nao expor no codigo-fonte publico)
- O `X-Client-Doc` identifica o cliente. Recomenda-se solicitar o CPF/CNPJ uma vez e salvar localmente (SharedPreferences / AsyncStorage / Keychain)
- A API so retorna dados do cliente autenticado. Nao e possivel acessar faturas de outros clientes
- Campos sensiveis (provider_id, notification_id, provider_customer_id) sao removidos das respostas
- Recomenda-se usar HTTPS em todas as requisicoes (o servidor ja esta configurado com SSL)

---

## 9. Rate Limiting

Ha rate limiting em todas as rotas `/portal/*` autenticadas (`backend-node/src/core/security.ts`, contador em tabela):

- **60 requisicoes por IP a cada 5 minutos**
- **200 requisicoes por token a cada 5 minutos**

Acima disso a resposta e **HTTP 429**. Recomendamos:
- Cachear respostas do `/portal/auth` por 5 minutos
- Nao fazer polling em intervalos menores que 30 segundos
- Cachear segunda via por pelo menos 1 minuto

---

## 10. Obtendo o Token

O token (`X-Tenant-Token`) e gerado pelo administrador da plataforma RASTOR:

1. Acessar o painel como Super Admin
2. Menu Empresas > Editar empresa
3. Secao "Portal do Cliente (API App Rastreamento)"
4. Clicar em "Gerar Token"
5. Copiar o token de 64 caracteres gerado — **ele e mostrado uma unica vez**

O sistema guarda apenas o hash SHA-256 do token (`tenants.portal_api_token_hash`); nao ha como consultar o token depois. Rota: `POST /api/admin/tenants/:id/generate-portal-token` (super_admin). Cada empresa tem seu proprio token. Se o token for regenerado, o anterior e invalidado imediatamente.

---

## 11. Contato e Suporte

Para duvidas sobre a integracao ou solicitar acesso:

- **Plataforma:** RASTOR ERP
- **URL:** https://painel.rastor.com.br
- **Suporte tecnico:** Entrar em contato com o administrador da plataforma
