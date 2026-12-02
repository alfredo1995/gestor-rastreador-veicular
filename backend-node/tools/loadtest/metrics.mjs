/**
 * Coleta de metricas do teste de carga.
 *
 * Duas responsabilidades separadas:
 *   Recorder      — latencias e contadores das requisicoes (lado cliente)
 *   SystemSampler — CPU/memoria do processo da API e estado do MariaDB
 *                   (lado servidor), amostrados a cada segundo
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

// ────────────────────────────────────────────────────────────
// Recorder: acumula latencias por rotulo (endpoint) e no total
// ────────────────────────────────────────────────────────────

export class Recorder {
  constructor() {
    this.latencias = []            // ms, todas as requisicoes
    this.porRotulo = new Map()     // rotulo -> { lat: [], ok, erro, timeout, bytes }
    this.ok = 0
    this.erro = 0
    this.timeout = 0
    this.bytes = 0
    this.porSegundo = new Map()    // epochSec -> qtd concluidas
    this.errosPorTipo = new Map()  // "HTTP 500" | "ECONNRESET" -> qtd
    this.t0 = null
  }

  iniciar() { this.t0 = Date.now() }

  registrar({ rotulo, ms, ok, timeout = false, bytes = 0, erro = null }) {
    this.latencias.push(ms)
    this.bytes += bytes
    if (timeout) this.timeout++
    if (ok) this.ok++
    else {
      this.erro++
      const chave = erro ?? 'desconhecido'
      this.errosPorTipo.set(chave, (this.errosPorTipo.get(chave) ?? 0) + 1)
    }

    let r = this.porRotulo.get(rotulo)
    if (!r) { r = { lat: [], ok: 0, erro: 0, timeout: 0, bytes: 0 }; this.porRotulo.set(rotulo, r) }
    r.lat.push(ms)
    r.bytes += bytes
    if (timeout) r.timeout++
    if (ok) r.ok++; else r.erro++

    const seg = Math.floor(Date.now() / 1000)
    this.porSegundo.set(seg, (this.porSegundo.get(seg) ?? 0) + 1)
  }

  static percentil(arr, p) {
    if (!arr.length) return 0
    const ord = Float64Array.from(arr).sort()
    const i = Math.min(ord.length - 1, Math.max(0, Math.ceil((p / 100) * ord.length) - 1))
    return Math.round(ord[i] * 100) / 100
  }

  static resumoLatencia(arr) {
    if (!arr.length) return { min: 0, media: 0, p50: 0, p95: 0, p99: 0, max: 0 }
    let soma = 0, min = Infinity, max = -Infinity
    for (const v of arr) { soma += v; if (v < min) min = v; if (v > max) max = v }
    return {
      min: Math.round(min * 100) / 100,
      media: Math.round((soma / arr.length) * 100) / 100,
      p50: Recorder.percentil(arr, 50),
      p95: Recorder.percentil(arr, 95),
      p99: Recorder.percentil(arr, 99),
      max: Math.round(max * 100) / 100,
    }
  }

  resumo(duracaoMs) {
    const total = this.ok + this.erro
    const segundos = duracaoMs / 1000
    return {
      requisicoes: total,
      ok: this.ok,
      erro: this.erro,
      timeouts: this.timeout,
      taxa_sucesso_pct: total ? Math.round((this.ok / total) * 10000) / 100 : 0,
      taxa_erro_pct: total ? Math.round((this.erro / total) * 10000) / 100 : 0,
      rps: Math.round((total / segundos) * 100) / 100,
      dados_mb: Math.round((this.bytes / 1024 / 1024) * 100) / 100,
      latencia: Recorder.resumoLatencia(this.latencias),
      erros_por_tipo: Object.fromEntries(this.errosPorTipo),
      por_endpoint: Object.fromEntries(
        [...this.porRotulo.entries()].map(([k, v]) => [k, {
          requisicoes: v.ok + v.erro,
          ok: v.ok,
          erro: v.erro,
          taxa_erro_pct: (v.ok + v.erro) ? Math.round((v.erro / (v.ok + v.erro)) * 10000) / 100 : 0,
          latencia: Recorder.resumoLatencia(v.lat),
        }])
      ),
    }
  }
}

// ────────────────────────────────────────────────────────────
// SystemSampler: recursos do servidor durante o teste
// ────────────────────────────────────────────────────────────

/** Descobre o PID que escuta em `porta` (Windows: netstat). */
export async function pidNaPorta(porta) {
  try {
    const { stdout } = await exec('netstat', ['-ano', '-p', 'TCP'])
    for (const linha of stdout.split(/\r?\n/)) {
      const m = linha.match(/\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/)
      if (m && Number(m[1]) === porta) return Number(m[2])
    }
  } catch { /* ignora */ }
  return null
}

export class SystemSampler {
  /**
   * @param {number|null} pid            processo da API a monitorar
   * @param {object|null} prisma         client para consultar status do MariaDB
   * @param {number} numCpus             para normalizar CPU% em 0-100
   */
  constructor(pid, prisma, numCpus) {
    this.pid = pid
    this.prisma = prisma
    this.numCpus = numCpus
    this.amostras = []
    this.timer = null
    this._ultimoCpu = null
  }

  async _amostraProcesso() {
    if (!this.pid) return { cpu_pct: null, memoria_mb: null, threads: null }
    try {
      // TotalProcessorTime acumulado -> derivamos o % no intervalo entre amostras
      const { stdout } = await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command',
        `$p = Get-Process -Id ${this.pid} -ErrorAction SilentlyContinue; if ($p) { "{0};{1};{2}" -f $p.TotalProcessorTime.TotalMilliseconds, $p.WorkingSet64, $p.Threads.Count }`])
      const [cpuMs, ws, threads] = stdout.trim().split(';').map(Number)
      if (!Number.isFinite(cpuMs)) return { cpu_pct: null, memoria_mb: null, threads: null }

      const agora = Date.now()
      let cpuPct = null
      if (this._ultimoCpu) {
        const dCpu = cpuMs - this._ultimoCpu.cpuMs
        const dTempo = agora - this._ultimoCpu.t
        if (dTempo > 0) cpuPct = Math.round((dCpu / dTempo / this.numCpus) * 10000) / 100
      }
      this._ultimoCpu = { cpuMs, t: agora }
      return {
        cpu_pct: cpuPct,
        memoria_mb: Math.round((ws / 1024 / 1024) * 100) / 100,
        threads,
      }
    } catch {
      return { cpu_pct: null, memoria_mb: null, threads: null }
    }
  }

  async _amostraBanco() {
    if (!this.prisma) return {}
    try {
      const rows = await this.prisma.$queryRawUnsafe(
        "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running','Queries','Slow_queries','Innodb_row_lock_waits','Aborted_connects','Max_used_connections')"
      )
      const m = {}
      for (const r of rows) m[r.Variable_name] = Number(r.Value)
      return {
        db_conexoes: m.Threads_connected ?? null,
        db_rodando: m.Threads_running ?? null,
        db_queries_acum: m.Queries ?? null,
        db_slow_queries: m.Slow_queries ?? null,
        db_lock_waits: m.Innodb_row_lock_waits ?? null,
        db_conexoes_max: m.Max_used_connections ?? null,
      }
    } catch {
      return {}
    }
  }

  iniciar(intervaloMs = 1000) {
    const tick = async () => {
      const [proc, db] = await Promise.all([this._amostraProcesso(), this._amostraBanco()])
      this.amostras.push({ t: Date.now(), ...proc, ...db })
    }
    tick() // amostra inicial estabelece a base de CPU
    this.timer = setInterval(tick, intervaloMs)
    this.timer.unref?.()
  }

  parar() { if (this.timer) { clearInterval(this.timer); this.timer = null } }

  /** Agrega as amostras coletadas dentro de uma janela [de, ate]. */
  janela(de, ate) {
    const dentro = this.amostras.filter((a) => a.t >= de && a.t <= ate)
    const num = (campo) => dentro.map((a) => a[campo]).filter((v) => typeof v === 'number')
    const media = (v) => v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100 : null
    const max = (v) => v.length ? Math.max(...v) : null

    const queries = num('db_queries_acum')
    const dur = (ate - de) / 1000
    return {
      amostras: dentro.length,
      cpu_medio_pct: media(num('cpu_pct')),
      cpu_pico_pct: max(num('cpu_pct')),
      memoria_media_mb: media(num('memoria_mb')),
      memoria_pico_mb: max(num('memoria_mb')),
      threads_pico: max(num('threads')),
      db_conexoes_media: media(num('db_conexoes')),
      db_conexoes_pico: max(num('db_conexoes')),
      db_rodando_pico: max(num('db_rodando')),
      db_queries_por_seg: queries.length >= 2 && dur > 0
        ? Math.round(((queries[queries.length - 1] - queries[0]) / dur) * 100) / 100
        : null,
      db_slow_queries: queries.length ? (num('db_slow_queries').at(-1) ?? 0) - (num('db_slow_queries')[0] ?? 0) : null,
    }
  }
}
