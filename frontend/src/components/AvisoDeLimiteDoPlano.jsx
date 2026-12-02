/**
 * O aviso de que a empresa passou do plano contratado.
 *
 * ─── Por que ele existe ───────────────────────────────────────────────
 *
 * O teto (`platform_plans.max_veiculos`) sempre esteve no banco, e o Dashboard
 * já mostrava "X / Y veículos" num canto. Mostrar não é avisar: o operador
 * cadastra a placa 102 na tela de Veículos, nada acontece, e o estouro só
 * aparece para quem for ao Dashboard e reparar em dois números pequenos lado
 * a lado. Ninguém repara — e a diferença a acertar cresce em silêncio.
 *
 * ─── Por que um modal, e não uma faixa no topo ────────────────────────
 *
 * Faixa se aprende a não ver em dois dias. Isto aqui interrompe UMA vez e
 * pede uma decisão comercial; para o resto do dia, sai da frente.
 *
 * ─── A regra que impede virar ruído ───────────────────────────────────
 *
 * Alarme que repete a cada carga de página faz parar de ler todos os outros
 * avisos do painel. Então ele volta a aparecer em dois casos, e só:
 *
 *   1. virou o dia;
 *   2. o excesso CRESCEU desde a última vez que foi dispensado.
 *
 * A segunda é a que importa: estourar em 2 placas e estourar em 40 são
 * conversas diferentes, e a segunda não pode ficar escondida atrás de um
 * "Entendi" dado na primeira.
 *
 * ─── Quem vê ──────────────────────────────────────────────────────────
 *
 * Só `admin` e `financeiro` — os dois perfis que podem tratar disso, e os
 * únicos que a rota `/empresa/plano` aceita. Mostrar "aumente seu plano" ao
 * técnico é pedir uma ação que ele não tem como tomar, e ele veria o aviso
 * todo dia sem poder resolvê-lo nunca.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import { useAuth } from '../contexts/AuthContext'
import { jaDispensado, lerDispensa, gravarDispensa } from '../utils/limite-do-plano'

const PERFIS_QUE_PODEM_AGIR = ['admin', 'financeiro']

export default function AvisoDeLimiteDoPlano() {
  const { user } = useAuth()
  const [uso, setUso] = useState(null)

  const podeAgir = PERFIS_QUE_PODEM_AGIR.includes(user?.perfil)

  useEffect(() => {
    if (!podeAgir) return
    let vivo = true
    api.get('/empresa/plano').then(({ data }) => {
      const u = data?.data
      if (!vivo || !u?.estourou) return
      if (jaDispensado(lerDispensa(), u.excedentes)) return
      setUso(u)
    }).catch(() => {
      // Sem plano, sem sessão, sem rede: o painel não pode quebrar por causa
      // de um aviso. Silêncio aqui é a falha correta — o oposto seria um erro
      // vermelho na tela de quem só queria abrir Clientes.
    })
    return () => { vivo = false }
  }, [podeAgir])

  if (!uso) return null

  function dispensar() {
    gravarDispensa(uso.excedentes)
    setUso(null)
  }

  const faixa = uso.min_veiculos > 1
    ? `${uso.min_veiculos} a ${uso.max_veiculos}`
    : `até ${uso.max_veiculos}`

  return (
    <div className="ios-modal-overlay" role="alertdialog" aria-labelledby="titulo-limite-plano">
      <div className="ios-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="ios-modal-header">
          <h2 id="titulo-limite-plano">Limite do plano ultrapassado</h2>
        </div>

        <div style={{ padding: '4px 20px 20px' }}>
          <div style={{
            display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14,
            padding: '14px 16px', borderRadius: 12,
            border: '1px solid var(--color-orange)',
            background: 'color-mix(in srgb, var(--color-orange) 10%, transparent)',
          }}>
            <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1, color: 'var(--color-orange)' }}>
              {uso.usados}
            </span>
            <span style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
              placas cadastradas, de <strong>{uso.max_veiculos}</strong> contratadas
            </span>
          </div>

          <p style={{ margin: '0 0 10px', fontSize: 15, lineHeight: 1.5 }}>
            Seu plano <strong>{uso.plano_nome}</strong> cobre a faixa de <strong>{faixa} placas</strong>, e
            você está com <strong>{uso.excedentes} {uso.excedentes === 1 ? 'placa' : 'placas'} acima</strong> dela.
          </p>
          <p style={{ margin: '0 0 18px', fontSize: 14, lineHeight: 1.5, color: 'var(--color-text-secondary)' }}>
            Nada foi bloqueado e nenhuma placa parou de rastrear. Para continuar
            crescendo sem surpresa na fatura, fale com a RASTOR e suba para a
            faixa seguinte.
          </p>

          <button type="button" className="ios-btn ios-btn-primary"
            style={{ width: '100%' }} onClick={dispensar}>
            Entendi
          </button>
          <p style={{
            margin: '10px 0 0', fontSize: 12, textAlign: 'center',
            color: 'var(--color-text-secondary)',
          }}>
            Este aviso volta amanhã, ou antes se o excesso aumentar.
          </p>
        </div>
      </div>
    </div>
  )
}
