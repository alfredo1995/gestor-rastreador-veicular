import { useState } from 'react'
import CrudPage from '../components/CrudPage'
import PermissoesDoUsuario from '../components/PermissoesDoUsuario'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'email', label: 'Email' },
  { key: 'perfil', label: 'Perfil', chip: 'purple', chipIcone: '🔑' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Dados', secaoIcone: '👤' },
  { key: 'email', label: 'Email', type: 'email', required: true, secao: 'Dados' },
  { key: 'telefone', label: 'Telefone', secao: 'Dados' },
  { key: 'senha', label: 'Senha', type: 'password', secao: 'Acesso', secaoIcone: '🔑' },
  { key: 'perfil', label: 'Perfil', type: 'select', required: true, secao: 'Acesso', options: [
    { value: 'admin', label: 'Administrador' },
    { value: 'financeiro', label: 'Financeiro' },
    { value: 'supervisor', label: 'Supervisor' },
    { value: 'vendedor', label: 'Vendedor' },
    { value: 'instalador', label: 'Instalador' },
    { value: 'suporte', label: 'Suporte' },
  ]},
]

export default function Users() {
  // O usuário cujas permissões estão abertas. As permissões ficam num modal
  // PRÓPRIO, e não no formulário de cadastro: são trinta e tantas telas, e o
  // formulário de nome/e-mail/senha viraria uma página de rolagem.
  const [permissoesDe, setPermissoesDe] = useState(null)
  const [aviso, setAviso] = useState('')

  const rowActions = [
    {
      chave: 'permissoes',
      rotulo: 'Permissões',
      titulo: 'Permissões: o que esta pessoa vê e altera',
      cor: 'var(--color-indigo, #5856D6)',
      soLeitura: true,
      aoClicar: async (item) => { setAviso(''); setPermissoesDe(item) },
    },
  ]

  return (
    <>
      {aviso && <div className="ios-alert" style={{ margin: '12px 20px 0' }}>{aviso}</div>}
      <CrudPage
        title="Usuários"
        pageIcon="👥"
        emptyIcon="👤"
        pageColor="blue"
        endpoint="/users"
        // GRADE de cartoes, e nao uma faixa de largura cheia por conta: nome,
        // e-mail, perfil e status ocupavam o terco da esquerda de uma faixa de
        // 1.200px e o resto ficava branco. 360px (e nao os 320 de Vendedores e
        // Instaladores) porque aqui ha o E-MAIL: num cartao mais estreito
        // "fulano.sobrenome@empresa.com.br" quebra em duas linhas e desalinha a
        // faixa toda.
        grade
        larguraDoCartao={360}
        columns={columns}
        formFields={formFields}
        statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
        rowActions={rowActions}
      />
      {permissoesDe && (
        <PermissoesDoUsuario
          usuario={permissoesDe}
          onFechar={(msg) => { setPermissoesDe(null); if (msg) setAviso(msg) }}
        />
      )}
    </>
  )
}
