import { useState, useRef, useEffect, useCallback } from 'react'
import GerarContrato from '../components/GerarContrato'
import PageSizeSelect from '../components/PageSizeSelect'
import PageHeader from '../components/PageHeader'
import TextoDoContrato from '../components/TextoDoContrato'
import ListaEmGrade from '../components/ListaEmGrade'
import StatusFilterCards from '../components/StatusFilterCards'
import useCrud from '../hooks/useCrud'
import api, { carregarTodos } from '../services/api'

/**
 * AS VARIÁVEIS VÊM DO SERVIDOR, E NÃO DE UMA CÓPIA AQUI.
 *
 * Havia duas listas nesta altura do arquivo — `templateVars` (o painel, o
 * Analisar) e `sampleData` (o Visualizar) —, as duas escritas à mão, com 21
 * chaves cada. A geração, do outro lado, entregava mais de 100: as de empresa
 * são derivadas do catálogo do Cadastro da Empresa desde a v6.3.0, e esta
 * cópia ficou parada nas duas que existiam antes dela (nome e CNPJ).
 *
 * Medido em 10/09/2026, no contrato PADRÃO do próprio sistema: o Analisar
 * acusava **13 variáveis "inválidas"** que a geração entrega normalmente
 * — {multa_atraso}, {juros_atraso}, {foro}, {empresa_endereco}… — e o
 * Visualizar as mostrava cruas na pré-visualização. As duas telas mandando
 * consertar um documento que estava certo, que é pior que não avisar nada.
 *
 * Agora as três coisas saem de `GET /contracts/variaveis`, que responde a
 * partir do MESMO objeto que a geração usa para gravar. Não há como uma
 * variável entrar na geração sem aparecer aqui, nem o contrário.
 *
 * **Não reintroduza uma lista de reserva para "funcionar offline".** Ela seria
 * exatamente a cópia que envelheceu e produziu este defeito. Sem a lista, o
 * Analisar se recusa a opinar — ver `analyzeContract`.
 */

const cardStyle = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 20px' }
const sectionTitle = { fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)', padding: '14px 0 6px', textTransform: 'uppercase', letterSpacing: 0.5 }
const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  red:    { cor: '#FF3B30',                     fundo: 'rgba(255,59,48,0.12)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

/** Cabeçalho de seção: ícone + título, no formato do resto do painel. */
function Secao({ icone, titulo, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
      </div>
      {children}
    </div>
  )
}

/* `toolBtn` SAIU em 09/10/2026: eram oito botoes de contorno, cada um de uma
   cor (verde, azul, verde de novo, roxo, laranja, dois sem cor e vermelho),
   com tamanho proprio escrito aqui — `padding` e `fontSize` dentro do botao
   sao exatamente o que a vistoria reprova, e foi assim que o painel chegou a
   ter tres tamanhos de botao ao mesmo tempo. Agora e o botao padrao
   (`ios-btn-secondary`), e a cor so no Excluir. */

export default function Contracts() {
  const crud = useCrud('/contracts')
  const [view, setView] = useState('list')
  const [editing, setEditing] = useState(null)
  const [formData, setFormData] = useState({ nome: '', referencia: '', conteudo: '' })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState(null)
  const [showVarsPanel, setShowVarsPanel] = useState(true)
  const [uploadMsg, setUploadMsg] = useState('')

  /**
   * As variáveis que a geração entrega — pedidas ao servidor, nunca copiadas.
   * Ver o comentário no topo do arquivo.
   *
   * `null` = ainda não sei quais são. É diferente de "lista vazia", e a
   * diferença importa: com `null` o Analisar não opina, em vez de chamar de
   * inválida toda variável do contrato.
   */
  const [grupos, setGrupos] = useState(null)
  const [erroVars, setErroVars] = useState('')

  useEffect(() => {
    let vivo = true
    api.get('/contracts/variaveis')
      .then(({ data }) => { if (vivo) setGrupos(data?.data?.grupos ?? []) })
      .catch(() => { if (vivo) setErroVars('Não foi possível carregar a lista de variáveis.') })
    return () => { vivo = false }
  }, [])

  /** `{chave}` -> valor de exemplo, para a pré-visualização. */
  const exemplos = (grupos ?? []).reduce((acc, g) => {
    for (const v of g.variaveis) acc[`{${v.chave}}`] = v.exemplo
    return acc
  }, {})

  /**
   * Gerar e acompanhar — o meio do fluxo, que não existia.
   *
   * A tela cuidava de MODELOS e parava aí. `POST /contracts/:id/generate` e
   * `.../send-whatsapp` existiam desde a v4.3 sem nenhuma tela, e
   * `GET /contracts/signed` também: dava para gerar por `curl` e não dava para
   * ver o que tinha sido gerado. Achados em 25/08/2026 pela guarda de contrato
   * de rotas.
   */
  const [gerandoDe, setGerandoDe] = useState(null)
  const [emitidos, setEmitidos] = useState([])
  const [carregandoEmitidos, setCarregandoEmitidos] = useState(false)
  /**
   * O filtro dos emitidos CONTA, e conta tambem o que o servidor nao sabe.
   *
   * Era um `<select>` de tres opcoes (Todos / Pendentes / Assinados) que ia
   * ao servidor por `status`. Duas coisas ficavam de fora: quantos ha em cada
   * situacao (numa lista de 80 contratos, achar os 4 parados e rolar a tela) e
   * o LINK EXPIRADO, que nao e status gravado — e `expires_at` no passado,
   * calculado aqui. Era justamente a situacao que precisa de acao: o cliente
   * recebeu um link que hoje devolve 410.
   */
  const [filtroEmitidos, setFiltroEmitidos] = useState('todos')

  /**
   * REENVIO A PARTIR DA LISTA.
   *
   * Sem isto, o envio só existia no instante da geração, dentro do modal:
   * fechou a janela, o contrato ficava com um link vivo e nenhuma tela por
   * onde mandá-lo. O caso comum — "o cliente disse que não recebeu" — não
   * tinha resposta, e a saída era gerar um SEGUNDO contrato para o mesmo
   * cliente só para reaproveitar o botão.
   */
  const [enviandoId, setEnviandoId] = useState(null)
  const [entregaPorId, setEntregaPorId] = useState({})

  async function enviarContrato(c) {
    setEnviandoId(c.id)
    try {
      // Corpo vazio: os destinos saem do cadastro do cliente.
      const r = await api.post(`/contracts/${c.id}/enviar`, {})
      setEntregaPorId((m) => ({ ...m, [c.id]: r.data.data }))
    } catch (err) {
      setEntregaPorId((m) => ({
        ...m,
        [c.id]: { erro: err.response?.data?.message || 'Não foi possível enviar.' },
      }))
    } finally {
      setEnviandoId(null)
    }
  }

  const carregarEmitidos = useCallback(async () => {
    setCarregandoEmitidos(true)
    try {
      // Tudo de uma vez: o contador so e honesto se contar a lista inteira.
      // Com a pagina de 20 do servidor, "2 aguardando" significaria "2 nesta
      // pagina" — numero que parece resposta e nao e.
      setEmitidos(await carregarTodos('/contracts/signed'))
    } catch {
      setEmitidos([])
    } finally {
      setCarregandoEmitidos(false)
    }
  }, [])

  useEffect(() => { if (view === 'emitidos') carregarEmitidos() }, [view, carregarEmitidos])
  const textareaRef = useRef(null)
  const fileInputRef = useRef(null)
  const searchTimer = useRef(null)

  function openCreate() {
    setEditing(null)
    setFormData({ nome: '', referencia: '', conteudo: '' })
    setFormError('')
    setUploadMsg('')
    setView('editor')
  }

  function openEdit(item) {
    setEditing(item)
    setFormData({ nome: item.nome, referencia: item.referencia || '', conteudo: item.conteudo || '' })
    setFormError('')
    setUploadMsg('')
    setView('editor')
  }

  function insertVar(varKey) {
    const textarea = textareaRef.current
    if (!textarea) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const text = formData.conteudo
    const newText = text.substring(0, start) + varKey + text.substring(end)
    setFormData(prev => ({ ...prev, conteudo: newText }))
    setTimeout(() => {
      textarea.focus()
      textarea.selectionStart = textarea.selectionEnd = start + varKey.length
    }, 0)
  }

  // Upload de arquivo texto
  function handleFileUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return

    const ext = file.name.split('.').pop().toLowerCase()
    const allowedText = ['txt', 'text', 'md', 'csv', 'rtf', 'html', 'htm', 'xml']
    const allowedDoc = ['doc', 'docx']
    const maxSize = 5 * 1024 * 1024 // 5MB

    if (file.size > maxSize) {
      setUploadMsg('Arquivo muito grande (max 5MB)')
      return
    }

    if (allowedText.includes(ext)) {
      // Arquivos texto puro
      const reader = new FileReader()
      reader.onload = (ev) => {
        let text = ev.target.result
        // Se for HTML, extrair texto
        if (ext === 'html' || ext === 'htm') {
          const doc = new DOMParser().parseFromString(text, 'text/html')
          text = doc.body.innerText || doc.body.textContent || text
        }
        // Se for RTF, limpar tags RTF basicas
        if (ext === 'rtf') {
          text = text.replace(/\{\\[^{}]*\}/g, '').replace(/\\[a-z]+\d*\s?/gi, '').replace(/[{}]/g, '').trim()
        }
        setFormData(prev => ({
          ...prev,
          conteudo: prev.conteudo ? prev.conteudo + '\n\n--- IMPORTADO: ' + file.name + ' ---\n\n' + text : text,
          nome: prev.nome || file.name.replace(/\.[^.]+$/, ''),
        }))
        setUploadMsg(`"${file.name}" carregado (${text.length} caracteres)`)
      }
      reader.readAsText(file, 'UTF-8')
    } else if (allowedDoc.includes(ext)) {
      // DOCX: extrair texto do XML interno
      const reader = new FileReader()
      reader.onload = async (ev) => {
        try {
          const arrayBuffer = ev.target.result
          const blob = new Blob([arrayBuffer])

          if (ext === 'docx') {
            // DOCX e um ZIP com XML dentro
            const JSZip = window.JSZip
            if (typeof JSZip === 'undefined') {
              // Fallback: ler como texto bruto e limpar
              const textReader = new FileReader()
              textReader.onload = (te) => {
                // Extrair texto visivel do XML
                let raw = te.target.result
                // Tentar extrair conteudo de tags <w:t>
                const matches = raw.match(/<w:t[^>]*>([^<]*)<\/w:t>/g)
                let text = ''
                if (matches) {
                  text = matches.map(m => m.replace(/<[^>]+>/g, '')).join('')
                  // Adicionar quebras em paragrafos
                  text = raw.replace(/<\/w:p>/g, '\n').replace(/<w:t[^>]*>/g, '').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim()
                } else {
                  text = raw.replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim()
                }
                setFormData(prev => ({
                  ...prev,
                  conteudo: prev.conteudo ? prev.conteudo + '\n\n--- IMPORTADO: ' + file.name + ' ---\n\n' + text : text,
                  nome: prev.nome || file.name.replace(/\.[^.]+$/, ''),
                }))
                setUploadMsg(`"${file.name}" carregado (texto extraído do DOCX)`)
              }
              textReader.readAsText(blob, 'UTF-8')
              return
            }
          }

          // DOC: ler como texto e limpar
          const textReader = new FileReader()
          textReader.onload = (te) => {
            // A faixa de caracteres de controle e o ALVO, e nao um descuido:
            // isto e um sanitizador de arquivo importado. Sem ele o conteudo
            // do contrato carrega bytes que nenhum leitor mostra e que quebram
            // a impressao SHA-256 usada para conferir o documento assinado.
            // eslint-disable-next-line no-control-regex
            let text = te.target.result.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim()
            setFormData(prev => ({
              ...prev,
              conteudo: prev.conteudo ? prev.conteudo + '\n\n--- IMPORTADO: ' + file.name + ' ---\n\n' + text : text,
              nome: prev.nome || file.name.replace(/\.[^.]+$/, ''),
            }))
            setUploadMsg(`"${file.name}" carregado (formato DOC - revise o conteúdo)`)
          }
          textReader.readAsText(blob, 'UTF-8')
        } catch {
          setUploadMsg('Erro ao processar arquivo. Tente .txt ou .html.')
        }
      }
      reader.readAsArrayBuffer(file)
    } else {
      setUploadMsg(`Formato .${ext} não suportado. Use: .txt, .html, .rtf, .docx, .doc`)
    }

    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // Limpar conteudo
  function clearContent() {
    if (!confirm('Deseja limpar todo o conteúdo do editor?')) return
    setFormData(prev => ({ ...prev, conteudo: '' }))
    setUploadMsg('')
  }

  async function handleSave() {
    if (!formData.nome?.trim()) { setFormError('Nome obrigatório'); return }
    if (!formData.conteudo?.trim()) { setFormError('Conteúdo obrigatório'); return }
    setSaving(true)
    setFormError('')
    try {
      const result = editing
        ? await crud.update(editing.id, formData)
        : await crud.create(formData)
      if (result.success) setView('list')
      else setFormError(result.message || 'Erro ao salvar')
    } catch (err) {
      setFormError(err.response?.data?.message || 'Erro ao salvar')
    } finally { setSaving(false) }
  }

  async function handleDelete(item) {
    if (!confirm(`Deseja excluir o modelo "${item.nome}"?`)) return
    await crud.remove(item.id)
  }

  function handleSearch(value) {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => { crud.setPage(1); crud.setSearch(value) }, 400)
  }

  function renderPreview(conteudo) {
    let text = conteudo || ''
    Object.entries(exemplos).forEach(([key, val]) => { text = text.split(key).join(val) })
    return text
  }

  function analyzeContract(conteudo) {
    const text = conteudo || ''
    const results = []
    const allVars = (grupos ?? []).flatMap(g => g.variaveis.map(v => `{${v.chave}}`))

    /**
     * Sem a lista, o Analisar NÃO opina sobre validade.
     *
     * Opinar com lista incompleta é o defeito que esta tela cometeu por meses:
     * ela chamava de inválida a variável que a geração entrega, e mandava
     * consertar contrato que estava certo. Não saber e dizer que não sabe é
     * melhor que um diagnóstico errado num documento que alguém assina.
     */
    if (allVars.length === 0) {
      return {
        usedVars: [], unusedVars: [], invalidVars: [],
        charCount: text.length,
        lineCount: text.split('\n').length,
        wordCount: text.split(/\s+/).filter(Boolean).length,
        clausulas: [],
        semLista: true,
        results: [{
          type: 'warning',
          msg: erroVars
            ? `${erroVars} Sem ela não dá para dizer se uma variável é válida — recarregue a página.`
            : 'Carregando a lista de variáveis do servidor...',
        }],
      }
    }

    const usedVars = allVars.filter(v => text.includes(v))
    const unusedVars = allVars.filter(v => !text.includes(v))
    const foundVars = text.match(/\{[a-z_]+\}/g) || []
    const invalidVars = [...new Set(foundVars.filter(v => !allVars.includes(v)))]
    const charCount = text.length
    const lineCount = text.split('\n').length
    const wordCount = text.split(/\s+/).filter(Boolean).length
    const clausulas = text.split('\n').filter(l => /^(CLAUSULA|Clausula|clausula|CL[AÁ]USULA|\d+[.)]\s)/.test(l.trim()))

    if (charCount < 200) results.push({ type: 'warning', msg: 'Contrato muito curto (menos de 200 caracteres)' })
    if (usedVars.length === 0) results.push({ type: 'warning', msg: 'Nenhuma variável dinâmica utilizada' })
    if (!text.includes('{cliente_nome}')) results.push({ type: 'info', msg: 'Variável {cliente_nome} não encontrada' })
    if (!text.includes('{cpf_cnpj}')) results.push({ type: 'info', msg: 'Variável {cpf_cnpj} não encontrada' })
    if (!text.includes('{data_atual}') && !text.includes('{data_extenso}')) results.push({ type: 'info', msg: 'Nenhuma variável de data encontrada' })
    if (!text.includes('{valor_mensal}')) results.push({ type: 'info', msg: 'Variável {valor_mensal} não encontrada' })
    if (invalidVars.length > 0) results.push({ type: 'error', msg: `Variáveis não reconhecidas: ${invalidVars.join(', ')}` })
    if (clausulas.length === 0) results.push({ type: 'info', msg: 'Nenhuma cláusula numerada detectada' })
    if (clausulas.length > 0) results.push({ type: 'success', msg: `${clausulas.length} cláusula(s) detectada(s)` })
    if (usedVars.length > 0) results.push({ type: 'success', msg: `${usedVars.length} variável(is) dinâmica(s) em uso` })
    if (charCount >= 200) results.push({ type: 'success', msg: `Tamanho adequado (${charCount} caracteres)` })

    return { usedVars, unusedVars, invalidVars, charCount, lineCount, wordCount, clausulas, results }
  }

  function generateChecklist(conteudo) {
    const text = conteudo || ''
    const items = []
    text.split('\n').forEach(line => {
      const trimmed = line.trim()
      if (/^(CLAUSULA|Clausula|clausula|CL[AÁ]USULA|\d+[.)]\s)/.test(trimmed) && trimmed.length > 10) {
        items.push({ text: trimmed })
      }
    })
    const defaultItems = [
      'Verificar dados do cliente (nome, CPF/CNPJ, endereço)',
      'Confirmar veículo (placa, marca, modelo, cor)',
      'Verificar dispositivo rastreador instalado',
      'Testar comunicação do rastreador',
      'Verificar posição GPS no mapa',
      'Coletar assinatura do cliente',
      'Fotografar instalação do equipamento',
      'Entregar via do contrato ao cliente',
      'Registrar ordem de serviço como concluída',
    ]
    defaultItems.forEach(text => items.push({ text }))
    return items
  }

  function exportPDF(conteudo, nome) {
    const preview = renderPreview(conteudo)
    const win = window.open('', '_blank')
    win.document.write(`<!DOCTYPE html><html><head><title>${nome}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:40px 50px;line-height:1.8;color:#333;max-width:800px;margin:0 auto}
        h1{text-align:center;font-size:18px;margin-bottom:30px;text-transform:uppercase;letter-spacing:1px}
        p{text-align:justify;margin-bottom:10px;font-size:13px}
        .footer{margin-top:80px;display:flex;justify-content:space-between}
        .sig{border-top:1px solid #333;width:220px;text-align:center;padding-top:8px;font-size:12px}
        .date{text-align:center;margin-top:40px;font-size:12px;color:#666}
        @media print{body{padding:20px 30px}}
      </style></head><body>
      <h1>${nome}</h1>
      ${preview.split('\n').map(l => l.trim() ? `<p>${l}</p>` : '').join('')}
      <div class="date">${exemplos['{cidade}']} - ${exemplos['{estado}']}, ${exemplos['{data_extenso}']}</div>
      <div class="footer"><div class="sig">CONTRATANTE</div><div class="sig">CONTRATADA</div></div>
      </body></html>`)
    win.document.close()
    setTimeout(() => win.print(), 500)
  }

  function exportExcel(conteudo, nome) {
    const preview = renderPreview(conteudo)
    const lines = preview.split('\n').filter(l => l.trim())
    let html = `<html><head><meta charset="utf-8"></head><body>
      <table border="1" style="border-collapse:collapse;width:100%">
      <tr><th colspan="2" style="background:#007AFF;color:#fff;padding:12px;font-size:16px">${nome}</th></tr>
      <tr><th style="background:#f0f0f0;padding:8px;width:60px">#</th><th style="background:#f0f0f0;padding:8px">Conteúdo</th></tr>`
    lines.forEach((line, i) => {
      const bg = i % 2 === 0 ? '#fff' : '#f9f9f9'
      html += `<tr style="background:${bg}"><td style="padding:6px;text-align:center;color:#666">${i + 1}</td><td style="padding:8px;font-size:13px">${line}</td></tr>`
    })
    html += '</table></body></html>'
    const blob = new Blob([html], { type: 'application/vnd.ms-excel' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${nome.replace(/\s+/g, '_')}.xls`
    a.click()
    URL.revokeObjectURL(url)
  }

  function exportChecklistPDF(items, nome) {
    const win = window.open('', '_blank')
    win.document.write(`<!DOCTYPE html><html><head><title>Checklist - ${nome}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:40px;color:#333;max-width:700px;margin:0 auto}
        h1{font-size:18px;margin-bottom:4px}
        h2{font-size:13px;color:#888;margin-bottom:24px;font-weight:normal}
        .item{display:flex;align-items:flex-start;gap:12px;padding:10px 0;border-bottom:1px solid #eee}
        .cb{width:16px;height:16px;border:2px solid #333;border-radius:3px;flex-shrink:0;margin-top:2px}
        .tx{font-size:13px;line-height:1.5}
        .sig{margin-top:60px;display:flex;justify-content:space-between}
        .sl{border-top:1px solid #333;width:200px;text-align:center;padding-top:6px;font-size:11px}
        .ft{margin-top:30px;font-size:11px;color:#aaa;text-align:center}
        @media print{body{padding:20px}}
      </style></head><body>
      <h1>Checklist de Instalação / Vistoria</h1>
      <h2>Modelo: ${nome}</h2>
      ${items.map((it, i) => `<div class="item"><div class="cb"></div><div class="tx"><strong>${i + 1}.</strong> ${it.text}</div></div>`).join('')}
      <div class="sig"><div class="sl">Técnico Responsável</div><div class="sl">Cliente / Responsável</div></div>
      <div class="ft">RASTOR - Gerado em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}</div>
      </body></html>`)
    win.document.close()
    setTimeout(() => win.print(), 500)
  }

  // ===================== LIST VIEW =====================
  if (view === 'list') {
    return (
      <div>
        <PageHeader
          title="Modelos de Contrato"
          icon="📜"
          color="indigo"
          subtitle="O texto que vira contrato: escreva uma vez, gere para cada cliente."
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('emitidos')}>
                Contratos emitidos
              </button>
              <button className="ios-btn ios-btn-primary" onClick={openCreate}>+ Novo Modelo</button>
            </div>
          }
        />

        <div className="ios-search">
          <span className="ios-search-icon">🔍</span>
          <input type="text" placeholder="Buscar modelos..." defaultValue={crud.search} onChange={e => handleSearch(e.target.value)} />
        </div>

        {crud.loading ? (
          <div className="ios-loading"><div className="ios-spinner" /></div>
        ) : crud.items.length === 0 ? (
          <div className="ios-empty">
            {/* Era a sigla "CT" a 30% de opacidade: parecia erro de
                carregamento, não ilustração de estado vazio. */}
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>📄</div>
            <div className="ios-empty-title">Nenhum modelo de contrato</div>
            <div className="ios-empty-text" style={{ marginBottom: 16 }}>
              Crie um modelo do zero ou carregue um arquivo que você já usa.
            </div>
            <button className="ios-btn ios-btn-primary" onClick={openCreate}>+ Criar Modelo</button>
          </div>
        ) : (
          <ListaEmGrade min={340}>
            {crud.items.map(item => {
              const charCount = (item.conteudo || '').length
              const wordCount = (item.conteudo || '').split(/\s+/).filter(Boolean).length
              // Modelo sem texto não gera contrato nenhum — e isso precisa ser
              // visível na lista, não só ao abrir o editor e achar a página em
              // branco. Borda laranja em vez de azul.
              const vazio = charCount === 0
              return (
                <div key={item.id} className="ios-card" style={{
                  padding: 14, paddingLeft: 16,
                  borderLeft: `4px solid ${vazio ? 'var(--color-orange)' : 'var(--color-indigo, #5856D6)'}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                    <span style={{
                      width: 34, height: 34, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      background: 'rgba(88,86,214,0.14)', fontSize: 17, flexShrink: 0,
                    }}>📄</span>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>{item.nome}</span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {item.referencia ? <Chip cor="gray" icone="🏷️">{item.referencia}</Chip> : null}
                    {vazio
                      ? <Chip cor="orange" icone="⚠️">sem texto ainda</Chip>
                      : <Chip cor="blue" icone="📝">{wordCount.toLocaleString('pt-BR')} palavras</Chip>}
                    {!vazio && <Chip cor="gray">{charCount.toLocaleString('pt-BR')} caracteres</Chip>}
                    {item.created_at && <Chip cor="gray" icone="📅">{new Date(item.created_at).toLocaleDateString('pt-BR')}</Chip>}
                  </div>

                  {item.conteudo && (
                    <div style={{
                      fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 12,
                      maxHeight: 48, overflow: 'hidden', lineHeight: 1.5,
                      padding: '8px 12px', background: 'var(--color-surface-secondary)', borderRadius: 10,
                    }}>
                      {item.conteudo.substring(0, 250)}{item.conteudo.length > 250 ? '...' : ''}
                    </div>
                  )}

                  <div className="acoes-cartao" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {/* Primeiro da fila porque é a ação que o modelo existe
                        para servir: as outras cuidam do modelo, esta produz o
                        contrato de um cliente. */}
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setGerandoDe(item)}>Gerar contrato</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEdit(item)}>Editar</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => { setSelectedTemplate(item); setView('preview') }}>Visualizar</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => { setSelectedTemplate(item); setView('analyze') }}>Analisar</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => { setSelectedTemplate(item); setView('checklist') }}>Checklist</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => exportPDF(item.conteudo, item.nome)}>PDF</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => exportExcel(item.conteudo, item.nome)}>Excel</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }} onClick={() => handleDelete(item)}>Excluir</button>
                  </div>
                </div>
              )
            })}
          </ListaEmGrade>
        )}

        {gerandoDe && (
          <GerarContrato modelo={gerandoDe} aoFechar={() => setGerandoDe(null)} />
        )}

        {crud.meta && crud.meta.total > 0 && (
          <div className="ios-pagination">
            <span>{crud.meta.from}-{crud.meta.to} de {crud.meta.total}</span>
            <div className="ios-pagination-buttons">
              <PageSizeSelect value={crud.perPage} onChange={crud.setPerPage} />
              {crud.meta.last_page > 1 && (<>
                <button className="ios-pagination-btn" disabled={crud.meta.current_page <= 1} onClick={() => crud.setPage(crud.meta.current_page - 1)}>Anterior</button>
                <button className="ios-pagination-btn" disabled={crud.meta.current_page >= crud.meta.last_page} onClick={() => crud.setPage(crud.meta.current_page + 1)}>Próximo</button>
              </>)}
            </div>
          </div>
        )}
      </div>
    )
  }

  // ===================== EMITIDOS VIEW =====================
  //
  // `GET /contracts/signed` existia e nenhuma tela o chamava. Sem ele, gerar
  // um contrato era um ato sem retorno: ninguem via o que tinha sido gerado,
  // se o cliente assinou, nem quando o link expira.
  if (view === 'emitidos') {
    const quando = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
    const venceu = (c) => c.status !== 'assinado' && c.expires_at && new Date(c.expires_at) < new Date()
    const situacaoDe = (c) => (c.status === 'assinado' ? 'assinado' : venceu(c) ? 'expirado' : 'aguardando')
    const contagem = emitidos.reduce(
      (acc, c) => ({ ...acc, todos: acc.todos + 1, [situacaoDe(c)]: (acc[situacaoDe(c)] ?? 0) + 1 }),
      { todos: 0, aguardando: 0, assinado: 0, expirado: 0 },
    )
    const visiveis = filtroEmitidos === 'todos' ? emitidos : emitidos.filter((c) => situacaoDe(c) === filtroEmitidos)

    return (
      <div>
        <PageHeader
          title="Contratos emitidos"
          icon="📄"
          color="indigo"
          subtitle="O que já foi gerado para um cliente, e quem assinou."
          right={
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('list')}>Voltar</button>
            </div>
          }
        />

        {emitidos.length > 0 && (
          <StatusFilterCards
            filters={[
              { key: 'todos', label: 'Todos', color: '#007AFF' },
              { key: 'aguardando', label: 'Aguardando', color: '#FF9500' },
              { key: 'assinado', label: 'Assinados', color: '#34C759' },
              { key: 'expirado', label: 'Link expirado', color: '#FF3B30' },
            ]}
            active={filtroEmitidos}
            counts={contagem}
            onChange={setFiltroEmitidos}
          />
        )}

        {carregandoEmitidos ? (
          <div className="ios-loading"><div className="ios-spinner" /></div>
        ) : emitidos.length === 0 ? (
          <div className="ios-empty">
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>✍️</div>
            <div className="ios-empty-title">Nenhum contrato emitido</div>
            <div className="ios-empty-text">Toque em <strong>Gerar contrato</strong> num modelo para produzir o primeiro.</div>
          </div>
        ) : visiveis.length === 0 ? (
          /* Filtro que nao acha nada precisa dizer isso: lista vazia sem
             explicacao parece erro de carregamento. */
          <div className="ios-empty">
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔍</div>
            <div className="ios-empty-title">Nenhum contrato nesta situação</div>
            <div className="ios-empty-text">
              Toque em <strong>Todos</strong> para ver os {contagem.todos} contratos emitidos.
            </div>
          </div>
        ) : (
          <ListaEmGrade min={330}>
            {visiveis.map((c) => {
              // Situação com cor: assinado (verde), link expirado (vermelho),
              // aguardando (laranja) — a mesma leitura de relance dos cartões.
              const sit = c.status === 'assinado'
                ? { cor: '#34C759', rotulo: 'assinado' }
                : venceu(c)
                  ? { cor: '#FF3B30', rotulo: 'link expirado' }
                  : { cor: '#FF9500', rotulo: 'aguardando' }
              return (
                <div key={c.id} className="ios-card" style={{
                  padding: 14, paddingLeft: 16, borderLeft: `4px solid ${sit.cor}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>{c.client_nome || `Cliente ${c.client_id}`}</span>
                    <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>#{c.id}</span>
                    <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3, color: sit.cor, background: `${sit.cor}1A` }}>{sit.rotulo}</span>
                  </div>
                  {/* Os atributos como CHIPS, cada um na cor do seu tipo:
                      o modelo é categoria (roxo), a data é tempo (cinza) e a
                      assinatura é o desfecho (verde). Em "rótulo: valor"
                      empilhado, os três tinham o mesmo peso e a assinatura —
                      a informação que encerra o contrato — era a última. */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {c.template_nome && <Chip cor="purple" icone="📄">{c.template_nome}</Chip>}
                    <Chip cor="gray" icone="📅">gerado {quando(c.created_at)}</Chip>
                    {c.assinatura_nome && (
                      <Chip cor="green" icone="✍️">
                        {c.assinatura_nome}{c.assinado_em ? ` · ${quando(c.assinado_em)}` : ''}
                      </Chip>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                    {c.token && (
                        <a
                          className="ios-btn ios-btn-secondary ios-btn-sm"
                          href={`/portal/contrato/${c.token}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ textDecoration: 'none' }}
                        >
                          Abrir
                        </a>
                      )}
                      {/*
                        O PDF vale para assinado E para pendente: o assinado e
                        o documento de arquivo, e o pendente e o que se manda
                        para o cliente ler antes. O proprio PDF diz, em letra
                        grande, qual dos dois ele e — entao nao ha risco de
                        alguem confundir um pelo outro.

                        `token` na URL, e nao o id: e a mesma porta publica que
                        o cliente usa, e assim a empresa baixa exatamente o
                        arquivo que o cliente recebe. Duas geracoes divergindo
                        seria o pior defeito possivel num documento assinado.
                      */}
                      {c.token && (
                        <a
                          className="ios-btn ios-btn-secondary ios-btn-sm"
                          href={`/api/contracts/sign/${c.token}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ textDecoration: 'none' }}
                          title="Abre o PDF do contrato, com a impressao do conteudo no rodape"
                        >
                          PDF
                        </a>
                      )}
                      {/*
                        Só para quem ainda pode assinar. Reenviar um contrato
                        já assinado mandaria o cliente de volta a uma página
                        que não aceita mais assinatura; num link expirado,
                        mandaria para um 410. Nos dois casos ele receberia uma
                        mensagem dizendo "assine aqui" e bateria numa porta
                        fechada — pior do que não ter o botão.
                      */}
                      {c.status !== 'assinado' && !venceu(c) && (
                        <button
                          className="ios-btn ios-btn-sm"
                          onClick={() => enviarContrato(c)}
                          disabled={enviandoId === c.id}
                          title="Manda o link para o WhatsApp e o e-mail do cadastro"
                        >
                          {enviandoId === c.id ? 'Enviando...' : 'Enviar'}
                        </button>
                      )}
                  </div>
                  {/*
                    O desfecho POR CANAL, na própria linha. "Enviado" sem
                    dizer por onde esconderia que o e-mail falhou enquanto
                    o WhatsApp foi — e quem opera só descobriria pelo
                    cliente ligando para dizer que não recebeu.
                  */}
                  {entregaPorId[c.id] && (
                    <div style={{ fontSize: 11, lineHeight: 1.5, marginTop: 8 }}>
                      {entregaPorId[c.id].erro ? (
                        <span style={{ color: 'var(--color-red)' }}>{entregaPorId[c.id].erro}</span>
                      ) : (
                        <>
                          <div style={{ color: entregaPorId[c.id].whatsapp?.ok ? 'var(--color-green)' : 'var(--color-text-secondary)' }}>
                            {entregaPorId[c.id].whatsapp?.ok ? '✓' : '—'} WhatsApp{' '}
                            {entregaPorId[c.id].destinos?.whatsapp || ''}
                          </div>
                          <div style={{ color: entregaPorId[c.id].email?.ok ? 'var(--color-green)' : 'var(--color-text-secondary)' }}>
                            {entregaPorId[c.id].email?.ok ? '✓' : '—'} E-mail{' '}
                            {entregaPorId[c.id].destinos?.email || ''}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </ListaEmGrade>
        )}
      </div>
    )
  }

  // ===================== EDITOR VIEW =====================
  if (view === 'editor') {
    const stats = {
      chars: formData.conteudo.length,
      words: formData.conteudo.split(/\s+/).filter(Boolean).length,
      lines: formData.conteudo.split('\n').length,
      vars: (formData.conteudo.match(/\{[a-z_]+\}/g) || []).length,
    }

    return (
      <div>
        <PageHeader
          title={editing ? 'Editar Modelo' : 'Novo Modelo'}
          icon="✏️"
          color="indigo"
          subtitle={editing ? editing.nome : 'O texto-base que vira contrato de cada cliente.'}
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('list')}>← Voltar</button>
              {editing && (
                <button className="ios-btn ios-btn-secondary" onClick={() => { setSelectedTemplate({ ...editing, ...formData }); setView('preview') }}>
                  Preview
                </button>
              )}
              <button className="ios-btn ios-btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          }
        />

        {formError && (
          <div style={{ padding: '10px 14px', marginBottom: 14, background: 'rgba(255,59,48,0.08)', borderRadius: 8, fontSize: 14, color: 'var(--color-red)' }}>
            {formError}
          </div>
        )}

        <div className="stack-on-mobile" style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          {/* Editor principal */}
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Nome e referencia */}
            <div className="ios-list-header" style={{ padding: '0 2px 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
              <span style={{ fontSize: 15 }}>🏷️</span>Identificação do modelo
            </div>
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div className="stack-on-mobile" style={{ display: 'flex', gap: 12 }}>
                <div style={{ flex: 2 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>Nome do Modelo *</label>
                  <input type="text" placeholder="Ex: Contrato de Rastreamento Veicular"
                    value={formData.nome} onChange={e => setFormData(prev => ({ ...prev, nome: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--color-separator)', fontSize: 14 }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>Referência</label>
                  <input type="text" placeholder="Ex: CTR-001"
                    value={formData.referencia} onChange={e => setFormData(prev => ({ ...prev, referencia: e.target.value }))}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--color-separator)', fontSize: 14 }} />
                </div>
              </div>
            </div>

            {/* Toolbar do editor */}
            <div style={{
              ...cardStyle, marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '8px 16px',
              borderBottom: 'none',
            }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="file" ref={fileInputRef} style={{ display: 'none' }}
                  accept=".txt,.text,.md,.html,.htm,.rtf,.doc,.docx"
                  onChange={handleFileUpload} />
                <button className="ios-btn ios-btn-secondary" onClick={() => fileInputRef.current?.click()}>
                  Carregar Arquivo
                </button>
                <button className="ios-btn ios-btn-secondary" onClick={() => setShowVarsPanel(!showVarsPanel)}>
                  {showVarsPanel ? 'Ocultar Variáveis' : 'Variáveis'}
                </button>
                <button className="ios-btn ios-btn-secondary" onClick={clearContent}>Limpar</button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', display: 'flex', gap: 12 }}>
                <span>{stats.chars} chars</span>
                <span>{stats.words} palavras</span>
                <span>{stats.lines} linhas</span>
                <span>{stats.vars} vars</span>
              </div>
            </div>

            {/* Upload feedback */}
            {uploadMsg && (
              <div style={{
                padding: '8px 16px', fontSize: 13, borderLeft: '1px solid var(--color-separator)',
                borderRight: '1px solid var(--color-separator)',
                background: 'rgba(52,199,89,0.08)', color: 'var(--color-green)',
              }}>
                {uploadMsg}
              </div>
            )}

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              value={formData.conteudo}
              onChange={e => setFormData(prev => ({ ...prev, conteudo: e.target.value }))}
              placeholder={"Digite ou cole o conteúdo do contrato aqui...\n\nOu clique em \"Carregar Arquivo\" para importar de:\n  .txt  .html  .rtf  .docx  .doc\n\nUse variáveis como {cliente_nome}, {cpf_cnpj}, {placa}\npara preencher dados dinamicamente.\n\nExemplo:\nCONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RASTREAMENTO VEICULAR\n\nCLÁUSULA 1 - DO OBJETO\nO presente contrato tem por objeto a prestação de serviços\nde rastreamento veicular para o veículo {veiculo_marca} {veiculo_modelo},\nplaca {placa}, de propriedade de {cliente_nome}, CPF/CNPJ {cpf_cnpj}."}
              style={{
                width: '100%', minHeight: 500, padding: '16px 18px', fontSize: 14, lineHeight: 1.7,
                border: '1px solid var(--color-separator)', borderTop: 'none',
                borderBottomLeftRadius: 12, borderBottomRightRadius: 12,
                background: 'var(--color-bg, #fff)', resize: 'vertical',
                fontFamily: "'SF Mono', 'Cascadia Code', 'Fira Code', monospace",
              }}
            />

            {/* Formatos suportados */}
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8, padding: '0 4px' }}>
              Formatos suportados: .txt, .html, .htm, .rtf, .doc, .docx, .md (max 5MB)
            </div>
          </div>

          {/* Painel de variaveis */}
          {showVarsPanel && (
            <div style={{ width: 260, flexShrink: 0 }}>
              <div style={{ ...cardStyle, position: 'sticky', top: 16, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto' }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ fontSize: 15 }}>🔤</span>Variáveis
                </div>
                <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
                  Toque para inserir na posição do cursor. <strong style={{ color: 'var(--color-green)' }}>Verde</strong> = já está no texto.
                </div>
                {grupos === null && !erroVars && (
                  <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Carregando...</div>
                )}
                {erroVars && (
                  <div style={{ fontSize: 12, color: 'var(--color-red)' }}>
                    {erroVars} Recarregue a página — digitar a variável à mão sem conferir a
                    grafia é como ela acaba literal no contrato assinado.
                  </div>
                )}
                {(grupos ?? []).map(group => (
                  <div key={group.grupo} style={{ marginBottom: 14 }}>
                    <div style={sectionTitle}>{group.grupo}</div>
                    {group.variaveis.map(v => {
                      const marcador = `{${v.chave}}`
                      const emUso = formData.conteudo.includes(marcador)
                      return (
                        <div key={marcador} onClick={() => insertVar(marcador)}
                          /* O exemplo no title: no grupo Empresa ele é o valor REAL
                             da empresa, então passar o mouse mostra o que vai sair
                             no contrato — e denuncia campo do cadastro em branco. */
                          title={v.exemplo ? `${v.rotulo} — sai como: ${v.exemplo}` : `${v.rotulo} — em branco no cadastro da empresa`}
                          style={{
                            padding: '5px 8px', marginBottom: 2, borderRadius: 6, cursor: 'pointer',
                            fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6,
                            background: emUso ? 'rgba(52,199,89,0.1)' : 'var(--color-bg-secondary, #f5f5f7)',
                            border: emUso ? '1px solid rgba(52,199,89,0.3)' : '1px solid transparent',
                            transition: 'all 0.15s',
                          }}
                        >
                          {/* O marcador nunca encolhe: é ele que se copia.
                              O rótulo cede e vira reticências — com 130 variáveis,
                              rótulo longo quebrando em três linhas faz a lista
                              deixar de ser varrível, que é para o que ela serve.
                              O texto inteiro, e o valor de exemplo, estão no title. */}
                          <code style={{ color: emUso ? 'var(--color-green)' : 'var(--color-blue)', fontWeight: 600, fontSize: 10, flexShrink: 0 }}>{marcador}</code>
                          <span style={{
                            color: 'var(--color-text-secondary)', fontSize: 10, textAlign: 'right',
                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                          }}>{v.rotulo}</span>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ===================== PREVIEW VIEW =====================
  if (view === 'preview' && selectedTemplate) {
    const preview = renderPreview(selectedTemplate.conteudo || '')
    return (
      <div>
        <PageHeader
          title="Visualizar"
          icon="👁️"
          color="green"
          subtitle={`${selectedTemplate.nome} — com valores de exemplo no lugar das variáveis.`}
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('list')}>← Voltar</button>
              <button className="ios-btn ios-btn-secondary" onClick={() => openEdit(selectedTemplate)}>Editar</button>
              <button className="ios-btn ios-btn-secondary" onClick={() => exportPDF(selectedTemplate.conteudo, selectedTemplate.nome)}>Imprimir / PDF</button>
              <button className="ios-btn ios-btn-secondary" onClick={() => exportExcel(selectedTemplate.conteudo, selectedTemplate.nome)}>Excel</button>
            </div>
          }
        />

        <div style={{ ...cardStyle, padding: '48px 56px', maxWidth: 800, margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 36, borderBottom: '2px solid var(--color-separator)', paddingBottom: 20 }}>
            <div style={{ fontSize: 20, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>{selectedTemplate.nome}</div>
            {selectedTemplate.referencia && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 6 }}>Referência: {selectedTemplate.referencia}</div>}
          </div>
          {/* A previa mostra o que o CLIENTE vai ver — entao ela desenha o
              Markdown como a pagina de assinatura e o PDF desenham. Antes era
              uma linha por `<p>` com negrito por heuristica ("a linha comeca
              com CLAUSULA ou com numero"), o que acertava os titulos por sorte
              e errava tudo o mais: as tabelas de mensalidade e vencimento
              viravam linhas de `|`, e os 262 negritos do modelo padrao — que
              marcam justamente o que a lei manda destacar — apareciam como
              asteriscos. Conferir o modelo numa previa que mente e pior do que
              nao ter previa. */}
          <div style={{ lineHeight: 1.9, fontSize: 14 }}>
            <TextoDoContrato texto={preview} />
          </div>
          <div style={{ textAlign: 'center', marginTop: 50, fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {exemplos['{cidade}']} - {exemplos['{estado}']}, {exemplos['{data_extenso}']}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 70 }}>
            <div style={{ borderTop: '1px solid #333', width: 220, textAlign: 'center', paddingTop: 8, fontSize: 13 }}>CONTRATANTE</div>
            <div style={{ borderTop: '1px solid #333', width: 220, textAlign: 'center', paddingTop: 8, fontSize: 13 }}>CONTRATADA</div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 14, fontSize: 12, color: 'var(--color-text-secondary)' }}>
          * Preview com dados de exemplo. As variáveis serão substituídas pelos dados reais do cliente.
        </div>
      </div>
    )
  }

  // ===================== ANALYZE VIEW =====================
  if (view === 'analyze' && selectedTemplate) {
    const analysis = analyzeContract(selectedTemplate.conteudo || '')
    const typeColors = { success: 'var(--color-green)', warning: 'var(--color-orange)', error: '#FF3B30', info: 'var(--color-blue)' }
    // Era ✓ ! X i — letra fazendo papel de ícone, o mesmo que o painel
    // deixou de usar hoje. Aqui o símbolo é a informação toda da linha.
    const typeIcons = { success: '✅', warning: '⚠️', error: '❌', info: 'ℹ️' }

    return (
      <div>
        <PageHeader
          title="Analisar"
          icon="🔍"
          color="purple"
          subtitle={`${selectedTemplate.nome} — o que falta, o que sobra e as variáveis que o sistema não conhece.`}
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('list')}>← Voltar</button>
              <button className="ios-btn ios-btn-secondary" onClick={() => openEdit(selectedTemplate)}>Corrigir no Editor</button>
            </div>
          }
        />

        <Secao icone="📐" titulo="Tamanho do documento">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            {[
              { label: 'Caracteres', value: analysis.charCount, color: 'var(--color-blue)' },
              { label: 'Palavras', value: analysis.wordCount, color: 'var(--color-green)' },
              { label: 'Linhas', value: analysis.lineCount, color: 'var(--color-purple)' },
              { label: 'Cláusulas', value: analysis.clausulas.length, color: 'var(--color-orange)' },
            ].map(m => (
              <div key={m.label} className="ios-card" style={{ textAlign: 'center', padding: '14px 16px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{m.label}</div>
                <div style={{ fontSize: 24, fontWeight: 700, color: m.color, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                  {Number(m.value).toLocaleString('pt-BR')}
                </div>
              </div>
            ))}
          </div>
        </Secao>

        {/* Cada achado num cartão com borda na cor do que ele é: verde passou,
            laranja merece olhar, vermelho impede. Em lista corrida separada
            por linha fina, um erro tinha o mesmo peso visual de um "ok". */}
        <Secao icone="🩺" titulo="Diagnóstico">
          {analysis.results.map((r, i) => (
            <div key={i} className="ios-card" style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 14px', marginBottom: 8,
              borderLeft: `4px solid ${typeColors[r.type]}`,
            }}>
              <span style={{ fontSize: 16, flexShrink: 0 }}>{typeIcons[r.type]}</span>
              <span style={{ fontSize: 14 }}>{r.msg}</span>
            </div>
          ))}
        </Secao>

        <Secao icone="🔤" titulo="Variáveis">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            <div className="ios-card" style={{ padding: 14, borderLeft: '4px solid var(--color-green)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, fontWeight: 700 }}>Em uso</span>
                <Chip cor="green" icone="✅">{analysis.usedVars.length}</Chip>
              </div>
              {analysis.usedVars.length === 0
                ? <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Nenhuma variável em uso — o contrato sairá igual para todo cliente.</div>
                : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {analysis.usedVars.map(v => <Chip key={v} cor="green">{v}</Chip>)}
                  </div>
                )
              }
            </div>

            <div className="ios-card" style={{ padding: 14, borderLeft: '4px solid var(--color-text-tertiary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, fontWeight: 700 }}>Disponíveis, não usadas</span>
                <Chip cor="gray">{analysis.unusedVars.length}</Chip>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {analysis.unusedVars.map(v => <Chip key={v} cor="gray">{v}</Chip>)}
              </div>
            </div>

            {/* Esta é a que faz o contrato sair com `{xyz}` cru no documento
                assinado. Vermelha, e separada das outras duas de propósito. */}
            {analysis.invalidVars.length > 0 && (
              <div className="ios-card" style={{ padding: 14, borderLeft: '4px solid #FF3B30' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14, fontWeight: 700 }}>O sistema não conhece</span>
                  <Chip cor="red" icone="❌">{analysis.invalidVars.length}</Chip>
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 8 }}>
                  Saem cruas no contrato assinado, exatamente como estão escritas.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {analysis.invalidVars.map(v => <Chip key={v} cor="red">{v}</Chip>)}
                </div>
              </div>
            )}
          </div>
        </Secao>
      </div>
    )
  }
  // ===================== CHECKLIST VIEW =====================
  if (view === 'checklist' && selectedTemplate) {
    const items = generateChecklist(selectedTemplate.conteudo || '')
    return (
      <div>
        <PageHeader
          title="Checklist"
          icon="☑️"
          color="orange"
          subtitle={`${selectedTemplate.nome} — cláusulas do contrato viradas em itens de conferência em campo.`}
          right={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="ios-btn ios-btn-secondary" onClick={() => setView('list')}>← Voltar</button>
              <button className="ios-btn ios-btn-secondary" onClick={() => exportChecklistPDF(items, selectedTemplate.nome)}>Imprimir Checklist</button>
            </div>
          }
        />

        <Secao icone="☑️" titulo="Instalação / Vistoria">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            <Chip cor="orange" icone="📋">{items.length} itens</Chip>
            <Chip cor="gray" icone="📄">{selectedTemplate.nome}</Chip>
          </div>

          {items.length === 0 ? (
            <div className="ios-card" style={{ textAlign: 'center', padding: '28px 20px' }}>
              <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>☑️</div>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nada a conferir ainda</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                O checklist nasce das cláusulas do modelo — escreva o contrato primeiro.
              </div>
            </div>
          ) : (
            /* Um cartão por item, com a numeração num círculo laranja. Em
               lista corrida separada por linha fina o técnico perdia a linha
               no meio do papel, que é onde ele lê isto. */
            <div style={{ maxWidth: 760 }}>
              {items.map((item, i) => (
                <div key={i} className="ios-card" style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12,
                  padding: '12px 14px', marginBottom: 8,
                  borderLeft: '4px solid var(--color-orange)',
                }}>
                  <div style={{
                    width: 26, height: 26, borderRadius: 999, flexShrink: 0, marginTop: 1,
                    background: 'rgba(255,149,0,0.16)', color: 'var(--color-orange)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 12, fontWeight: 700,
                  }}>{i + 1}</div>
                  <div style={{ fontSize: 14, lineHeight: 1.5 }}>{item.text}</div>
                </div>
              ))}
            </div>
          )}
        </Secao>

        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
          Cláusulas extraídas do contrato + itens padrão. Toque em <strong>Imprimir Checklist</strong> para levar ao campo.
        </div>
      </div>
    )
  }

  return null
}
