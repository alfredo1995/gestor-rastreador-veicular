# Como gerar o token de API — documento do cliente

> Documento de ENTREGA para a empresa cliente: o que ELA faz para o RASTOR
> alcancar a plataforma de rastreamento dela. Versao publicada (link para
> enviar): https://claude.ai/code/artifact/efc5d910-6534-42ec-b728-23eb1942db36
>
> Escrito em 28/09/2026 a partir do codigo:
> `modules/migration/migration.routes.ts` (catalogo de plataformas e
> `authenticate`), `services/tracking/traccar-client-factory.ts`,
> `services/tracking/traccar-service.ts` (a queda de `all=true` para a consulta
> sem parametro) e a tela `frontend/src/pages/Tenants.jsx`.
>
> **Escopo, de proposito:** so a credencial da PLATAFORMA. O token do Portal do
> Cliente (`X-Tenant-Token`, quem gera e o super_admin em *Empresas > Editar
> Empresa > Portal do Cliente*) e outro assunto, em sentido oposto, e esta
> documentado na tela `API Portal Cliente` do painel — misturar os dois num
> documento so ja confundiu quem ia gerar.

Para o RASTOR mostrar os veiculos e as posicoes, ele precisa de um acesso a
plataforma de rastreamento da empresa — TrackMax ou Traccar. Sem isso a empresa
fica em **modo manual**: tudo e cadastrado a mao e nenhuma posicao aparece.

## O que precisamos receber

| Campo | Exemplo | Observacao |
|---|---|---|
| Plataforma | TrackMax · Traccar v5 · Traccar v6 | na duvida, mande um print do rodape do painel |
| URL do servidor | `https://sistema.exemplo.com.br` | sem `/api` no final |
| Porta | `8082` | em branco se o endereco ja abre no navegador sem porta |
| E-mail | `admin@exemplo.com.br` | conta de administrador ou gerente/revenda |
| Senha | - | por canal separado |
| Token | so no Traccar v6 | alternativa ao e-mail e senha |
| Certificado | - | avise se o servidor usa certificado proprio ou autoassinado |

### O erro que mais atrasa a integracao

A plataforma devolve apenas o que o **dono da credencial** enxerga. Uma conta
comum so ve os proprios aparelhos, e uma conta que nao tem rastreador pendurado
nela mesma devolve **lista vazia**. Ai o teste diz "conectado, 0 dispositivos",
e isso se le como "a base esta vazia" em vez de falta de permissao.

Envie a credencial de uma conta **administrador ou gerente (manager/revenda)**:
e a unica que lista a frota inteira.

## Traccar v6: gerando o token

No Traccar 6 da para trocar e-mail e senha por um token. Use um **ou** outro,
nunca os dois.

1. Entre no painel do Traccar com a conta de administrador.
2. Abra **Configuracoes** (a engrenagem) e depois **Conta** — em algumas
   versoes, *Perfil do usuario*.
3. Procure o campo **Token**, dentro da tela da propria conta.
4. Clique no botao de gerar, o icone de setas circulares.
5. Defina a **validade com folga**, de um ano ou mais. Token vencido derruba a
   sincronizacao em silencio: o painel simplesmente para de atualizar posicao.
6. **Salve** a tela e copie o token gerado.

O TrackMax e o Traccar v5 nao tem esse campo: neles o acesso e sempre por
e-mail e senha.

## Confira antes de enviar

```bash
# e-mail e senha - TrackMax, Traccar v5 e v6
curl -i -c cookie.txt -X POST "https://SEU-SERVIDOR:8082/api/session" \
  -d "email=admin@exemplo.com.br" -d "password=SUA-SENHA"

curl -s -b cookie.txt "https://SEU-SERVIDOR:8082/api/devices?all=true" | head -c 300

# token - somente Traccar v6
curl -s -H "Authorization: Bearer SEU-TOKEN" \
  "https://SEU-SERVIDOR:8082/api/devices?all=true" | head -c 300
```

- **lista de veiculos** - credencial certa, pode enviar.
- **`[]` vazio** - autenticou, mas a conta nao tem permissao para ver a frota;
  troque pela conta de administrador.
- **HTTP 401** - e-mail, senha ou token incorretos.
- **erro de conexao** - endereco ou porta errados, ou o servidor nao aceita
  conexao de fora.

## O que fazemos com a credencial

- **So leitura:** buscamos a lista de rastreadores, os grupos e as posicoes.
- Guardamos a credencial **cifrada**. Ela nunca volta para nenhuma tela — o
  campo de senha aparece vazio ate para quem administra o sistema.
- A plataforma continua dona do rastreador. O RASTOR cuida do negocio: cliente,
  contrato, fatura e ordem de servico.

### Como enviar com seguranca

- Nada de senha ou token em grupo de WhatsApp, e-mail encaminhado ou planilha
  compartilhada.
- Separe os canais: URL, porta e e-mail por um; a senha ou o token por outro,
  direto ao responsavel.
- Se preferir, crie na plataforma uma conta de integracao dedicada — perfil
  administrador ou gerente — so para o RASTOR. Da para revoga-la depois sem
  mexer no acesso de ninguem.
- Trocou a senha ou revogou o token? Avise. A credencial antiga deixa de
  funcionar e a sincronizacao para sem alarde.

## Resumo do envio

- [ ] Plataforma e versao — TrackMax, Traccar v5 ou Traccar v6
- [ ] URL do servidor, sem `/api` no final
- [ ] Porta, ou o aviso de que abre sem porta
- [ ] E-mail da conta administrador ou gerente, e a senha por canal separado
- [ ] Ou, no Traccar v6, o token com validade longa
- [ ] Aviso se o certificado do servidor for proprio ou autoassinado

Com isso em maos, ativamos o **modo API** da empresa e rodamos o teste de
conexao: ele responde em segundos com "Conexao estabelecida" e a quantidade de
rastreadores encontrados.

---

**Armadilha do lado de ca, registrada em 28/09/2026:** URL com esquema e porta
sao dois campos que precisam concordar. A empresa 65 tinha `https://host/` com
porta `8082`, e a 8082 daquele servidor fala HTTP puro — o handshake morria em
`wrong version number`, e a tela aceitou a combinacao sem avisar. Ao cadastrar,
teste os dois formatos antes de concluir que a credencial esta errada.
