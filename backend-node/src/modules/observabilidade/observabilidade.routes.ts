import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../../middleware/auth.js'
import { requireProfile } from '../../middleware/profile.js'
import { success } from '../../core/response.js'
import { serieDosWorkers, DIAS_MAXIMO } from './observabilidade.service.js'

/**
 * A serie temporal dos workers.
 *
 * ─── Por que `super_admin`, e nao `admin` da empresa ──────────────────
 *
 * Porque `job_runs` **nao tem `tenant_id`** — conferido no schema. O agendador
 * e um so para a instalacao inteira (ha uma unica replica da API, justamente
 * para nao existirem dois agendadores), e as rodadas dele nao pertencem a
 * empresa nenhuma.
 *
 * Servir isto ao admin de uma empresa entregaria a ela a operacao da
 * PLATAFORMA: quantas mensagens a fila de WhatsApp processou para todo mundo,
 * quando a regua de cobranca rodou, quando alguma coisa falhou. Nao e dado de
 * cliente vazando, mas e dado de negocio de quem vende para quem compra — o
 * mesmo raciocinio que moveu `/plates/saldo` de `admin` para `super_admin` na
 * v6.8.5.
 */
export const observabilidadeRouter = Router()

observabilidadeRouter.use('/admin/observabilidade', requireAuth, requireProfile('super_admin'))

const janelaSchema = z.object({
  // O padrao de 14 dias e o meio-termo entre ver tendencia e nao arrastar
  // consulta: a duas semanas ja da para enxergar "esta piorando", e sao ~45
  // mil linhas agregadas no banco.
  dias: z.coerce.number().int().min(1).max(DIAS_MAXIMO).optional().default(14),
})

// GET /admin/observabilidade/workers?dias=14
//
// Responde as duas perguntas que o vigia nao responde: "esta ficando mais
// lento?" e "quando foi que comecou?".
observabilidadeRouter.get('/admin/observabilidade/workers', async (req, res, next) => {
  try {
    const { dias } = janelaSchema.parse(req.query ?? {})
    const workers = await serieDosWorkers(dias)

    success(res, {
      dias,
      // A resposta diz o que ela cobre, e nao so os numeros. Serie vazia num
      // sistema recem-instalado e num sistema quebrado tem a mesma cara; sem
      // este campo, a tela nao teria como distinguir "ainda nao ha historia"
      // de "os workers pararam".
      workers,
      total_rodadas: workers.reduce((s, w) => s + w.rodadas, 0),
      total_falhas: workers.reduce((s, w) => s + w.falhas, 0),
    })
  } catch (e) {
    next(e)
  }
})
