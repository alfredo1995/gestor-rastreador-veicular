/* eslint-disable no-useless-escape --
 * Esta tela mostra EXEMPLOS DE CODIGO em Kotlin, Dart e JavaScript para quem
 * vai integrar. O `\$` dentro deles produz `$`, que nessas linguagens e
 * interpolacao — o exemplo esta certo como esta, e quem copia depende disso.
 *
 * A barra e redundante para o JavaScript DESTE arquivo, e so. Tentar
 * remove-la em 14/09/2026 apagou tambem os `\${...}`, que sao OBRIGATORIOS
 * (escapam a interpolacao do template literal) — o exemplo passou a interpolar
 * variaveis inexistentes. Nao vale o risco por uma barra invisivel.
 */
import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import TableScroller from '../components/TableScroller'
import PageHeader from '../components/PageHeader'

/**
 * Cabecalho de secao, no padrao do painel: icone + titulo ACIMA da caixa.
 *
 * A tela tinha nove `<h3>` dentro de nove `ios-card`, todos do mesmo tamanho e
 * sem icone: era uma pilha de caixas brancas iguais, e achar "Codigos HTTP" no
 * meio dela exigia ler todas. E uma pagina de consulta — quem abre esta
 * procurando UMA coisa.
 */
function SecaoD({ icone, titulo, descricao, children, acao }) {
  return (
    <>
      <div className="ios-list-header" style={{
        padding: '16px 2px 8px', display: 'flex', alignItems: 'flex-start',
        gap: 8, flexWrap: 'wrap', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 1 220px', minWidth: 0 }}>
          <span style={{ fontSize: 16, lineHeight: 1.2 }} aria-hidden="true">{icone}</span>
          <span style={{ minWidth: 0 }}>
            {titulo}
            {descricao && (
              <span style={{
                display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
                textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
                color: 'var(--color-text-secondary)',
              }}>{descricao}</span>
            )}
          </span>
        </div>
        {acao}
      </div>
      <div className="ios-card" style={{ padding: 18 }}>{children}</div>
    </>
  )
}

/** Chip colorido por tipo de informacao (padrao do painel). */
function ChipD({ cor, fundo, icone, children, title, mono }) {
  return (
    <span title={title} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999,
      fontSize: 12, fontWeight: 600, lineHeight: 1.4,
      fontFamily: mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined,
      color: cor ?? 'var(--color-text-secondary)',
      background: fundo ?? 'var(--color-surface-tertiary)',
    }}>
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

const endpoints = [
  {
    method: 'POST',
    path: '/portal/auth',
    title: 'Autenticar Cliente',
    desc: 'Autentica o cliente e retorna dados basicos com resumo financeiro.',
    request: `POST /api/portal/auth
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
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
      "email": "contato@empresa.com.br",
      "logo": "https://empresa.com.br/logo.png"
    },
    "resumo_financeiro": {
      "faturas_pendentes": 2,
      "faturas_atrasadas": 1,
      "faturas_pagas": 18,
      "total_pendente": 150.00,
      "total_atrasado": 89.90
    }
  }
}`,
  },
  {
    method: 'GET',
    path: '/portal/invoices',
    title: 'Listar Faturas',
    desc: 'Lista faturas do cliente com paginacao e filtro por status.',
    params: [
      { name: 'status', type: 'string', desc: 'pendente | pago | atrasado | cancelado' },
      { name: 'page', type: 'int', desc: 'Página (default: 1)' },
      { name: 'per_page', type: 'int', desc: 'Itens por página (default: 20, max: 1000)' },
    ],
    request: `GET /api/portal/invoices?status=pendente&page=1
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
  "success": true,
  "data": [
    {
      "id": 101,
      "valor": 89.90,
      "vencimento": "2026-03-10",
      "status": "pendente",
      "status_real": "pendente",
      "link_boleto": "https://...",
      "qr_code": "00020126...",
      "provider": "asaas",
      "recorrente": 1,
      "created_at": "2026-03-01 10:00:00"
    }
  ],
  "meta": {
    "current_page": 1,
    "per_page": 20,
    "total": 20,
    "last_page": 2
  }
}`,
  },
  {
    method: 'GET',
    path: '/portal/invoices/{id}',
    title: 'Detalhe da Fatura',
    desc: 'Retorna detalhe completo: fatura, pagamentos vinculados, links de pagamento e calculo de multa/juros.',
    request: `GET /api/portal/invoices/101
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
  "success": true,
  "data": {
    "fatura": {
      "id": 101,
      "valor": 89.90,
      "vencimento": "2026-03-10",
      "status": "pendente",
      "qr_code": "00020126...",
      "link_boleto": "https://...",
      "recorrente": 1,
      "cliente_nome": "Joao da Silva"
    },
    "pagamentos": [
      {
        "id": 45,
        "valor": 89.90,
        "metodo": "pix",
        "status": "aprovado",
        "data_pagamento": "2026-02-12 14:30:00"
      }
    ],
    "links": [
      {
        "url": "https://...",
        "status": "ativo",
        "expires_at": "2026-03-15 23:59:59"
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
}`,
  },
  {
    method: 'GET',
    path: '/portal/invoices/{id}/segunda-via',
    title: 'Segunda Via',
    desc: 'Retorna boleto, PIX QR Code, PDF e link de pagamento para segunda via. Busca dados atualizados do gateway quando disponível.',
    request: `GET /api/portal/invoices/101/segunda-via
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
  "success": true,
  "data": {
    "fatura_id": 101,
    "valor": 89.90,
    "vencimento": "2026-03-10",
    "link_boleto": "https://...",
    "qr_code_pix": "00020126580014br.gov.bcb.pix...",
    "pdf": null,
    "link_pagamento": "https://...",
    "link_expira_em": "2026-03-15 23:59:59"
  }
}`,
  },
  {
    method: 'GET',
    path: '/portal/payments',
    title: 'Histórico de Pagamentos',
    desc: 'Retorna histórico completo de pagamentos do cliente com dados da fatura vinculada.',
    params: [
      { name: 'page', type: 'int', desc: 'Página (default: 1)' },
      { name: 'per_page', type: 'int', desc: 'Itens por página (default: 20, max: 1000)' },
    ],
    request: `GET /api/portal/payments?page=1
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
  "success": true,
  "data": [
    {
      "id": 50,
      "valor": 89.90,
      "metodo": "pix",
      "status": "aprovado",
      "data_pagamento": "2026-03-05 09:15:00",
      "fatura_id": 101,
      "fatura_vencimento": "2026-03-10",
      "fatura_valor": 89.90
    }
  ],
  "meta": { "current_page": 1, "per_page": 20, "total": 18, "last_page": 2 }
}`,
  },
  {
    method: 'GET',
    path: '/portal/subscription',
    title: 'Assinatura Ativa',
    desc: 'Retorna dados da assinatura ativa do cliente (se houver).',
    request: `GET /api/portal/subscription
X-Tenant-Token: {token}
X-Client-Doc: {cpf_ou_cnpj}`,
    response: `{
  "success": true,
  "data": {
    "id": 5,
    "valor": 89.90,
    "periodo": "mensal",
    "status": "ativa",
    "proximo_vencimento": "2026-04-10",
    "created_at": "2025-01-10 10:00:00"
  }
}`,
  },
]

const codeExamples = {
  curl: {
    label: 'cURL',
    code: `# Autenticar cliente
curl -X POST {BASE}/api/portal/auth \\
  -H "X-Tenant-Token: {TOKEN}" \\
  -H "X-Client-Doc: 123.456.789-00"

# Listar faturas pendentes
curl -X GET "{BASE}/api/portal/invoices?status=pendente" \\
  -H "X-Tenant-Token: {TOKEN}" \\
  -H "X-Client-Doc: 123.456.789-00"

# Segunda via da fatura 101
curl -X GET {BASE}/api/portal/invoices/101/segunda-via \\
  -H "X-Tenant-Token: {TOKEN}" \\
  -H "X-Client-Doc: 123.456.789-00"

# Historico de pagamentos
curl -X GET {BASE}/api/portal/payments \\
  -H "X-Tenant-Token: {TOKEN}" \\
  -H "X-Client-Doc: 123.456.789-00"`,
  },
  javascript: {
    label: 'JavaScript / React Native',
    code: `const API = '{BASE}/api';
const TOKEN = '{TOKEN}';
const DOC = '123.456.789-00';

const headers = {
  'X-Tenant-Token': TOKEN,
  'X-Client-Doc': DOC,
  'Content-Type': 'application/json',
};

// Autenticar
const auth = await fetch(\`\${API}/portal/auth\`, { method: 'POST', headers });
const authData = await auth.json();

// Listar faturas
const inv = await fetch(\`\${API}/portal/invoices?status=pendente\`, { headers });
const invData = await inv.json();

// Segunda via
const sv = await fetch(\`\${API}/portal/invoices/\${faturaId}/segunda-via\`, { headers });
const svData = await sv.json();

// QR Code PIX
if (svData.data.qr_code_pix) {
  // Usar lib: react-native-qrcode-svg
  // <QRCode value={svData.data.qr_code_pix} size={250} />
}

// Abrir boleto
if (svData.data.link_boleto) {
  Linking.openURL(svData.data.link_boleto);
}`,
  },
  kotlin: {
    label: 'Kotlin / Android',
    code: `val client = OkHttpClient()

fun portalRequest(path: String): Request {
    return Request.Builder()
        .url("{BASE}/api\$path")
        .addHeader("X-Tenant-Token", TOKEN)
        .addHeader("X-Client-Doc", clientDoc)
        .build()
}

// Listar faturas
client.newCall(portalRequest("/portal/invoices?status=pendente"))
    .enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            val json = JSONObject(response.body?.string())
            val invoices = json.getJSONArray("data")
            // Processar faturas...
        }
        override fun onFailure(call: Call, e: IOException) {}
    })

// Segunda via
client.newCall(portalRequest("/portal/invoices/\$id/segunda-via"))
    .enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            val data = JSONObject(response.body?.string())
                .getJSONObject("data")
            val pixCode = data.optString("qr_code_pix")
            val boleto = data.optString("link_boleto")
            // Gerar QR ou abrir boleto...
        }
        override fun onFailure(call: Call, e: IOException) {}
    })`,
  },
  swift: {
    label: 'Swift / iOS',
    code: `func portalRequest(_ path: String) -> URLRequest {
    var req = URLRequest(url: URL(string: "{BASE}/api\\(path)")!)
    req.addValue(tenantToken, forHTTPHeaderField: "X-Tenant-Token")
    req.addValue(clientDoc, forHTTPHeaderField: "X-Client-Doc")
    return req
}

// Listar faturas
URLSession.shared.dataTask(with: portalRequest("/portal/invoices?status=pendente")) {
    data, _, _ in
    guard let data = data,
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let invoices = json["data"] as? [[String: Any]] else { return }
    // Processar faturas...
}.resume()

// Segunda via
URLSession.shared.dataTask(with: portalRequest("/portal/invoices/\\(id)/segunda-via")) {
    data, _, _ in
    guard let data = data,
          let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let result = json["data"] as? [String: Any] else { return }
    let pixCode = result["qr_code_pix"] as? String
    let boleto = result["link_boleto"] as? String
    // Gerar QR ou abrir boleto...
}.resume()`,
  },
  flutter: {
    label: 'Flutter / Dart',
    code: `import 'dart:convert';
import 'package:http/http.dart' as http;

final apiBase = '{BASE}/api';
final headers = {
  'X-Tenant-Token': token,
  'X-Client-Doc': clientDoc,
};

// Autenticar
final auth = await http.post(
  Uri.parse('\$apiBase/portal/auth'),
  headers: headers,
);
final authData = jsonDecode(auth.body);

// Listar faturas
final inv = await http.get(
  Uri.parse('\$apiBase/portal/invoices?status=pendente'),
  headers: headers,
);
final invData = jsonDecode(inv.body);

// Segunda via
final sv = await http.get(
  Uri.parse('\$apiBase/portal/invoices/\$faturaId/segunda-via'),
  headers: headers,
);
final svData = jsonDecode(sv.body);

// QR Code PIX (usar qr_flutter)
if (svData['data']['qr_code_pix'] != null) {
  // QrImageView(data: svData['data']['qr_code_pix'], size: 250)
}`,
  },
}

const methodColors = {
  GET: { bg: 'rgba(52,199,89,0.12)', color: '#34C759' },
  POST: { bg: 'rgba(0,122,255,0.12)', color: '#007AFF' },
}

export default function ApiDocs() {
  const { user } = useAuth()
  const [expandedEndpoint, setExpandedEndpoint] = useState(null)
  const [activeTab, setActiveTab] = useState('curl')
  const [copied, setCopied] = useState(null)

  // ─── Sem o caminho do cPanel ──────────────────────────────────────
  //
  // Ate 30/08/2026 esta linha era `window.location.origin +
  // '/sistemas/rastor/rastor_v1'`, o caminho de quando o sistema morava numa
  // subpasta do cPanel. Desde a v6.0.0 ele roda em dominio raiz e a API
  // atende em `/api`.
  //
  // Medido: um POST ao caminho documentado devolve **405** — ele nem chega na
  // API, cai no fallback do SPA e o servidor recusa POST num arquivo estatico.
  // O caminho certo devolve 401, que e a API respondendo. Quem integrasse
  // seguindo esta tela nao conectava, e o erro nao diria por que.
  //
  // `origin` sem sufixo nenhum: assim a tela vale em qualquer instalacao, e
  // nao so nesta. Escrever o dominio aqui seria o defeito que a guarda de
  // portabilidade (config/portabilidade.test.ts) existe para impedir.
  const baseUrl = window.location.origin
  const isSuperAdmin = user?.perfil === 'super_admin'

  function copyToClipboard(text, key) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(null), 2000)
    })
  }

  return (
    <div>
      <PageHeader
        title="API do Portal do Cliente"
        icon="🔌"
        color="teal"
        subtitle="Para quem vai ligar um aplicativo de rastreamento ao financeiro do RASTOR."
      />

      <SecaoD
        icone="📘"
        titulo="O que esta API faz"
        descricao="Dá ao aplicativo acesso ao financeiro do cliente final: faturas, cobranças, link de pagamento, segunda via e histórico."
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          {[
            { icone: '🌐', label: 'Base URL',      value: `${baseUrl}/api`, cor: '#007AFF' },
            { icone: '📦', label: 'Formato',       value: 'REST · JSON',    cor: '#5856D6' },
            { icone: '🔑', label: 'Autenticação',  value: 'Dois cabeçalhos HTTP', cor: '#FF9500' },
            { icone: '🛣', label: 'Endpoints',     value: `${endpoints.length} rotas`, cor: '#34C759' },
          ].map(item => (
            <div key={item.label} style={{
              padding: '12px 14px', borderRadius: 12,
              background: 'var(--color-surface-tertiary)',
              borderLeft: `4px solid ${item.cor}`,
            }}>
              <div style={{
                fontSize: 11, color: 'var(--color-text-tertiary)',
                textTransform: 'uppercase', fontWeight: 700, letterSpacing: 0.4,
              }}>
                <span aria-hidden="true" style={{ marginRight: 5 }}>{item.icone}</span>{item.label}
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4, wordBreak: 'break-all' }}>{item.value}</div>
            </div>
          ))}
        </div>
      </SecaoD>

      <SecaoD
        icone="🔑"
        titulo="Autenticação"
        descricao="Dois cabeçalhos em toda requisição. Não há JWT, nem login e senha — o token identifica a EMPRESA e o documento identifica o cliente dentro dela."
      >
        {/* Eram DUAS linhas numa tabela de tres colunas, que no celular
            rolava para o lado — e a coluna que explica o cabecalho e a
            ultima. Dois cartoes cabem na tela. */}
        <div style={{ display: 'grid', gap: 10 }}>
          {[
            {
              nome: 'X-Tenant-Token', tipo: '64 caracteres', cor: '#FF9500', icone: '🏢',
              oque: 'Identifica a EMPRESA',
              desc: isSuperAdmin
                ? 'Gerado no painel, em Empresas › editar › Portal do Cliente.'
                : 'Peça ao administrador da plataforma.',
            },
            {
              nome: 'X-Client-Doc', tipo: 'CPF ou CNPJ', cor: '#007AFF', icone: '👤',
              oque: 'Identifica o CLIENTE dentro dela',
              desc: 'Aceita com ou sem pontuação.',
            },
          ].map((h) => (
            <div key={h.nome} style={{
              padding: '12px 14px', borderRadius: 10,
              background: 'var(--color-surface-tertiary)',
              borderLeft: `4px solid ${h.cor}`,
            }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <ChipD mono cor={h.cor} fundo={`${h.cor}1A`} icone={h.icone}>{h.nome}</ChipD>
                <ChipD>{h.tipo}</ChipD>
              </div>
              <div style={{ fontSize: 13, marginTop: 7, fontWeight: 600 }}>{h.oque}</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2, lineHeight: 1.5 }}>{h.desc}</div>
            </div>
          ))}
        </div>
        <div style={{
          marginTop: 12, padding: '10px 14px', borderRadius: 8,
          background: 'rgba(0,122,255,0.06)', fontSize: 13, color: 'var(--color-text-secondary)',
        }}>
          <strong>💡 </strong>
          {isSuperAdmin
            ? 'O token sai em Empresas › editar a empresa › Portal do Cliente (API App Rastreamento) › Gerar token.'
            : 'Peça o token ao administrador da plataforma. Cada empresa tem o seu, e ele vale só para ela.'}
        </div>
      </SecaoD>

      <SecaoD
        icone="🛣"
        titulo="Endpoints"
        descricao="Toque em qualquer linha para ver o que ela recebe e o que devolve, com exemplo pronto para copiar."
      >

        <div style={{ display: 'grid', gap: 10 }}>
          {endpoints.map((ep, i) => (
            <div key={i} style={{
              border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden',
            }}>
              <div
                onClick={() => setExpandedEndpoint(expandedEndpoint === i ? null : i)}
                style={{
                  padding: '12px 16px', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: 10,
                  background: expandedEndpoint === i ? 'var(--color-bg-secondary)' : 'transparent',
                }}
              >
                <span style={{
                  padding: '3px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700,
                  background: methodColors[ep.method]?.bg,
                  color: methodColors[ep.method]?.color,
                  minWidth: 42, textAlign: 'center',
                }}>
                  {ep.method}
                </span>
                <code style={{ fontSize: 13, fontWeight: 500, flex: 1 }}>{ep.path}</code>
                <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{ep.title}</span>
                <span style={{ fontSize: 12 }}>{expandedEndpoint === i ? '\u25B2' : '\u25BC'}</span>
              </div>

              {expandedEndpoint === i && (
                <div style={{ padding: 16, borderTop: '1px solid var(--color-border)' }}>
                  <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--color-text-secondary)' }}>
                    {ep.desc}
                  </p>

                  {ep.params && (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, textTransform: 'uppercase', color: 'var(--color-text-tertiary)' }}>Parametros</div>
                      <div style={{ marginBottom: 12 }}>
                        {/* Tres colunas num espaco que ja esta DENTRO de um
                            acordeao dentro de um cartao: no celular sobravam
                            uns 300px, e a descricao — a unica coluna que
                            ensina algo — ficava espremida. */}
                        <div style={{ display: 'grid', gap: 8 }}>
                          {ep.params.map(p => (
                            <div key={p.name} style={{
                              padding: '9px 12px', borderRadius: 9,
                              background: 'var(--color-surface-tertiary)',
                            }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                <ChipD mono cor="#5856D6" fundo="rgba(88,86,214,0.12)">{p.name}</ChipD>
                                <ChipD>{p.type}</ChipD>
                              </div>
                              <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 5, lineHeight: 1.5 }}>
                                {p.desc}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', marginBottom: 6,
                      }}>
                        <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: 'var(--color-text-tertiary)' }}>Request</span>
                        <button
                          className="ios-btn ios-btn-plain"
                          
                          onClick={() => copyToClipboard(ep.request, `req-${i}`)}
                        >
                          {copied === `req-${i}` ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>
                      <pre style={{
                        padding: 12, borderRadius: 8, fontSize: 11, lineHeight: 1.5,
                        background: '#1a1a2e', color: '#e0e0e0', overflow: 'auto', margin: 0,
                        maxHeight: 300, whiteSpace: 'pre-wrap',
                      }}>{ep.request}</pre>
                    </div>
                    <div>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', marginBottom: 6,
                      }}>
                        <span style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', color: 'var(--color-text-tertiary)' }}>Response</span>
                        <button
                          className="ios-btn ios-btn-plain"
                          
                          onClick={() => copyToClipboard(ep.response, `res-${i}`)}
                        >
                          {copied === `res-${i}` ? 'Copiado!' : 'Copiar'}
                        </button>
                      </div>
                      <pre style={{
                        padding: 12, borderRadius: 8, fontSize: 11, lineHeight: 1.5,
                        background: '#1a1a2e', color: '#e0e0e0', overflow: 'auto', margin: 0,
                        maxHeight: 300, whiteSpace: 'pre-wrap',
                      }}>{ep.response}</pre>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </SecaoD>

      {/* `1fr 1fr` fixo: num celular de 360px cada coluna ficava com 160px e
          "Aguardando pagamento, dentro do prazo" virava cinco linhas. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 16 }}>
        <div>
          <SecaoD icone="🧾" titulo="Status da fatura" descricao="O que vem no campo `status`.">
            <div style={{ display: 'grid', gap: 10 }}>
              {[
                { status: 'pendente',  cor: '#FF9500', icone: '⏳', desc: 'Aguardando pagamento, dentro do prazo' },
                { status: 'atrasado',  cor: '#FF3B30', icone: '⚠️', desc: 'Vencida, pagamento em atraso' },
                { status: 'pago',      cor: '#34C759', icone: '✅', desc: 'Pagamento confirmado' },
                { status: 'cancelado', cor: '#8E8E93', icone: '🚫', desc: 'Fatura cancelada' },
              ].map(s => (
                <div key={s.status} style={{
                  display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap',
                  paddingLeft: 10, borderLeft: `3px solid ${s.cor}`,
                }}>
                  <ChipD mono cor={s.cor} fundo={`${s.cor}1A`} icone={s.icone}>{s.status}</ChipD>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{s.desc}</span>
                </div>
              ))}
            </div>
          </SecaoD>
        </div>

        <div>
          <SecaoD icone="💳" titulo="Meios de pagamento" descricao="O que vem no campo `metodo`.">
            <div style={{ display: 'grid', gap: 10 }}>
              {[
                { metodo: 'pix',           icone: '⚡', desc: 'PIX' },
                { metodo: 'boleto',        icone: '🧾', desc: 'Boleto bancário' },
                { metodo: 'cartao',        icone: '💳', desc: 'Cartão de crédito ou débito' },
                { metodo: 'dinheiro',      icone: '💵', desc: 'Dinheiro, presencial' },
                { metodo: 'transferencia', icone: '🏦', desc: 'Transferência bancária' },
              ].map(m => (
                <div key={m.metodo} style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <ChipD mono icone={m.icone}>{m.metodo}</ChipD>
                  <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{m.desc}</span>
                </div>
              ))}
            </div>
          </SecaoD>
        </div>
      </div>

      <SecaoD
        icone="🚦"
        titulo="Códigos HTTP"
        descricao="O corpo sempre traz `success` e `message` — inclusive no erro."
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {[
            { code: 200, label: 'Sucesso',            cor: '#34C759', icone: '✅' },
            { code: 401, label: 'Não autorizado',     cor: '#FF3B30', icone: '🔒' },
            { code: 404, label: 'Não encontrado',     cor: '#FF9500', icone: '🔍' },
            { code: 422, label: 'Erro de validação',  cor: '#FF9500', icone: '⚠️' },
            { code: 500, label: 'Erro interno',       cor: '#FF3B30', icone: '💥' },
          ].map(c => (
            <ChipD key={c.code} cor={c.cor} fundo={`${c.cor}1A`} icone={c.icone}>
              <strong style={{ marginRight: 3 }}>{c.code}</strong> {c.label}
            </ChipD>
          ))}
        </div>
      </SecaoD>

      <SecaoD
        icone="💻"
        titulo="Exemplos de integração"
        descricao="Prontos para copiar, já com a URL desta instalação."
      >

        <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
          {Object.entries(codeExamples).map(([key, ex]) => (
            <button
              key={key}
              className={`ios-btn ${activeTab === key ? 'ios-btn-primary' : 'ios-btn-secondary'} ios-btn-sm`}
              onClick={() => setActiveTab(key)}
            >
              {ex.label}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative' }}>
          <button
            className="ios-btn ios-btn-plain"
            style={{ position: 'absolute', top: 8, right: 12, color: '#e0e0e0', zIndex: 1 }}
            onClick={() => copyToClipboard(
              codeExamples[activeTab].code.replace(/\{BASE\}/g, baseUrl).replace(/\{TOKEN\}/g, 'SEU_TOKEN_AQUI'),
              'code'
            )}
          >
            {copied === 'code' ? 'Copiado!' : 'Copiar'}
          </button>
          <pre style={{
            padding: 16, borderRadius: 10, fontSize: 12, lineHeight: 1.6,
            background: '#1a1a2e', color: '#e0e0e0', overflow: 'auto', margin: 0,
            maxHeight: 500, whiteSpace: 'pre-wrap',
          }}>
            {codeExamples[activeTab].code.replace(/\{BASE\}/g, baseUrl).replace(/\{TOKEN\}/g, 'SEU_TOKEN_AQUI')}
          </pre>
        </div>
      </SecaoD>

      <SecaoD
        icone="🧭"
        titulo="Fluxo recomendado no app"
        descricao="A ordem que funciona: autentica uma vez, depois lê o que precisa."
      >
        <div style={{ display: 'grid', gap: 8 }}>
          {[
            { step: 1, title: 'Tela de Login', desc: 'Cliente informa CPF/CNPJ (salvar no app)', endpoint: '' },
            { step: 2, title: 'Home / Resumo', desc: 'Exibir cards: Pendentes, Atrasadas, Pagas + totais R$', endpoint: 'POST /portal/auth' },
            { step: 3, title: 'Minhas Faturas', desc: 'Lista com tabs: Todas | Pendentes | Atrasadas | Pagas', endpoint: 'GET /portal/invoices' },
            { step: 4, title: 'Detalhe da Fatura', desc: 'Valor, vencimento, multa/juros, botoes Pagar e 2a Via', endpoint: 'GET /portal/invoices/{id}' },
            { step: 5, title: 'Segunda Via', desc: 'QR Code PIX, Boleto PDF, Link de Pagamento', endpoint: 'GET /portal/invoices/{id}/segunda-via' },
            { step: 6, title: 'Historico', desc: 'Lista: valor, metodo, data, status', endpoint: 'GET /portal/payments' },
            { step: 7, title: 'Minha Assinatura', desc: 'Plano, valor, período, próximo vencimento', endpoint: 'GET /portal/subscription' },
          ].map(s => (
            /* O `whiteSpace: nowrap` do endereco com `display: flex` sem
               quebra empurrava o passo inteiro para fora da tela num celular:
               "GET /portal/invoices/{id}/segunda-via" tem 38 caracteres. */
            <div key={s.step} style={{
              padding: '12px 14px', borderRadius: 10, background: 'var(--color-surface-tertiary)',
              display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap',
              borderLeft: '4px solid var(--color-blue)',
            }}>
              <span style={{
                width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                background: 'var(--color-blue)', color: 'white',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 13, fontWeight: 700,
              }}>{s.step}</span>
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{s.title}</div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2, lineHeight: 1.45 }}>{s.desc}</div>
                {s.endpoint && (
                  <div style={{ marginTop: 7 }}>
                    <ChipD mono cor="#5856D6" fundo="rgba(88,86,214,0.12)">{s.endpoint}</ChipD>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </SecaoD>

      <SecaoD
        icone="🛡"
        titulo="Segurança e boas práticas"
        descricao="O token vale por uma empresa inteira: quem o tiver vê o financeiro de todos os clientes dela."
      >
        <div style={{ display: 'grid', gap: 10 }}>
          {[
            { icone: '🔑', texto: <>O <strong>X-Tenant-Token</strong> é único por empresa. Guarde em segurança — nunca dentro do código publicado do aplicativo.</> },
            { icone: '📱', texto: <>Peça o CPF/CNPJ uma vez e guarde no aparelho (SharedPreferences, AsyncStorage ou Keychain).</> },
            { icone: '🔒', texto: <>A API devolve apenas o que é do cliente autenticado. Não há como alcançar dados de outro cliente.</> },
            { icone: '🧹', texto: <>Campos internos (<code>provider_id</code>, <code>notification_id</code>) saem removidos das respostas.</> },
            { icone: '🌐', texto: <>Sempre HTTPS. O servidor já tem certificado configurado.</> },
            { icone: '⏱️', texto: <>Guarde o <code>/portal/auth</code> por uns 5 minutos, e não consulte em intervalo menor que 30 segundos.</> },
          ].map((item, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 15, lineHeight: 1.5, flexShrink: 0 }} aria-hidden="true">{item.icone}</span>
              <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>{item.texto}</span>
            </div>
          ))}
        </div>
      </SecaoD>
    </div>
  )
}
