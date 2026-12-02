<?php
/**
 * RASTOR - Site institucional
 * Recebe o lead do gate da secao de precos (#precos) e envia por e-mail
 * para o time comercial. Sem dependencia externa: PHP puro + mail().
 *
 * Fluxo: index.html (fetch JSON) -> este arquivo -> mail() -> comercial
 * Copia de seguranca: cada lead tambem e gravado em leads/leads-AAAA-MM.csv
 */

declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

// ============================================================
// CONFIGURACAO
// ============================================================
const LEAD_DESTINO     = 'comercial@trackmax.com.br';
const LEAD_REMETENTE   = 'no-reply@rastor.com.br';   // precisa ser do proprio dominio
const LEAD_NOME_ENVIO  = 'RASTOR Site';
const LEAD_DIR         = __DIR__ . '/leads';
const LEAD_MAX_HORA    = 5;    // envios por IP por hora
const LEAD_MAX_DIA     = 20;   // envios por IP por dia
const LEAD_TEMPO_MIN   = 3;    // segundos minimos de preenchimento (anti-bot)

const PLATAFORMAS = ['TrackMax', 'Traccar', 'Outra', 'Nenhuma'];

const EMAIL_DESCARTAVEL = [
    'mailinator.com', 'tempmail.com', 'temp-mail.org', '10minutemail.com',
    'guerrillamail.com', 'yopmail.com', 'trashmail.com', 'sharklasers.com',
    'getnada.com', 'maildrop.cc', 'dispostable.com', 'throwawaymail.com',
];

const DDDS = [
    '11','12','13','14','15','16','17','18','19','21','22','24','27','28','31','32','33','34','35','37','38',
    '41','42','43','44','45','46','47','48','49','51','53','54','55','61','62','63','64','65','66','67','68',
    '69','71','73','74','75','77','79','81','82','83','84','85','86','87','88','89','91','92','93','94','95',
    '96','97','98','99',
];

// ============================================================
// HELPERS
// ============================================================
function responde(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function erro(string $mensagem, ?string $campo = null, int $status = 400): void
{
    responde($status, ['success' => false, 'message' => $mensagem, 'field' => $campo]);
}

/** Remove quebras de linha (previne header injection) e corta o tamanho. */
function limpa(?string $valor, int $max = 255): string
{
    $valor = (string) ($valor ?? '');
    $valor = str_replace(["\r", "\n", "\0"], ' ', $valor);
    $valor = trim(preg_replace('/\s+/u', ' ', $valor) ?? '');
    return mb_substr($valor, 0, $max);
}

function digitos(string $valor): string
{
    return preg_replace('/\D+/', '', $valor) ?? '';
}

function ipCliente(): string
{
    foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'REMOTE_ADDR'] as $chave) {
        if (!empty($_SERVER[$chave])) {
            $ip = trim(explode(',', (string) $_SERVER[$chave])[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP)) {
                return $ip;
            }
        }
    }
    return '0.0.0.0';
}

/** Garante a pasta de leads protegida contra acesso web. */
function preparaDiretorio(): bool
{
    if (!is_dir(LEAD_DIR) && !@mkdir(LEAD_DIR, 0750, true) && !is_dir(LEAD_DIR)) {
        return false;
    }
    $htaccess = LEAD_DIR . '/.htaccess';
    if (!file_exists($htaccess)) {
        @file_put_contents(
            $htaccess,
            "# Conteudo sensivel: nunca servir via web\n"
            . "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
            . "<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n"
        );
    }
    return true;
}

function arquivoRate(string $ip): string
{
    return LEAD_DIR . '/.rate-' . sha1($ip) . '.json';
}

/** Timestamps de envios aceitos nas ultimas 24h para este IP. */
function marcasRate(string $ip): array
{
    $arquivo = arquivoRate($ip);
    if (!is_file($arquivo)) {
        return [];
    }
    $bruto = @file_get_contents($arquivo);
    $lidos = $bruto ? json_decode($bruto, true) : null;
    if (!is_array($lidos)) {
        return [];
    }
    $corte = time() - 86400;
    return array_values(array_filter(
        array_map('intval', $lidos),
        static fn (int $t): bool => $t > $corte
    ));
}

/**
 * Verifica o limite por IP. Retorna null se liberado ou a mensagem de bloqueio.
 * So conta ENVIOS ACEITOS - erro de digitacao do visitante nao gasta cota.
 */
function rateLimitCheck(string $ip): ?string
{
    if (!preparaDiretorio()) {
        return null; // sem disco gravavel: nao bloqueia o lead legitimo
    }
    $marcas = marcasRate($ip);
    $agora  = time();

    $ultimaHora = count(array_filter($marcas, static fn (int $t): bool => $t > $agora - 3600));
    if ($ultimaHora >= LEAD_MAX_HORA) {
        return 'Muitas consultas deste dispositivo. Tente novamente daqui a pouco ou fale com ' . LEAD_DESTINO . '.';
    }
    if (count($marcas) >= LEAD_MAX_DIA) {
        return 'Limite diario de consultas atingido. Fale direto com ' . LEAD_DESTINO . '.';
    }
    return null;
}

/** Registra um envio aceito na cota do IP. */
function rateLimitRegistra(string $ip): void
{
    if (!preparaDiretorio()) {
        return;
    }
    $marcas   = marcasRate($ip);
    $marcas[] = time();
    @file_put_contents(arquivoRate($ip), json_encode($marcas), LOCK_EX);
}

function gravaCsv(array $lead): void
{
    if (!preparaDiretorio()) {
        return;
    }
    $arquivo = LEAD_DIR . '/leads-' . date('Y-m') . '.csv';
    $novo    = !is_file($arquivo);
    $fh      = @fopen($arquivo, 'a');
    if (!$fh) {
        return;
    }
    if (flock($fh, LOCK_EX)) {
        if ($novo) {
            fputcsv($fh, ['data', 'nome', 'empresa', 'plataforma', 'email', 'whatsapp', 'placas', 'ip', 'origem']);
        }
        fputcsv($fh, [
            date('Y-m-d H:i:s'), $lead['nome'], $lead['empresa'], $lead['plataforma'],
            $lead['email'], $lead['whatsapp'], $lead['qtd_placas'], $lead['ip'], $lead['pagina'],
        ]);
        flock($fh, LOCK_UN);
    }
    fclose($fh);
}

function montaHtml(array $lead): string
{
    $linhas = [
        'Nome'       => $lead['nome'],
        'Empresa'    => $lead['empresa'],
        'Plataforma' => $lead['plataforma'],
        'E-mail'     => $lead['email'],
        'WhatsApp'   => $lead['whatsapp'],
        'Placas'     => $lead['qtd_placas'] !== '' ? $lead['qtd_placas'] : 'Nao informado',
        'Origem'     => $lead['pagina'],
        'IP'         => $lead['ip'],
        'Data'       => date('d/m/Y H:i:s'),
    ];

    $tr = '';
    foreach ($linhas as $rotulo => $valor) {
        $tr .= '<tr>'
            . '<td style="padding:9px 14px;border-bottom:1px solid #eee;color:#86868B;font-size:13px;white-space:nowrap">'
            . htmlspecialchars((string) $rotulo, ENT_QUOTES, 'UTF-8') . '</td>'
            . '<td style="padding:9px 14px;border-bottom:1px solid #eee;font-size:14px;font-weight:600">'
            . htmlspecialchars((string) $valor, ENT_QUOTES, 'UTF-8') . '</td></tr>';
    }

    $whatsLink = 'https://wa.me/55' . digitos($lead['whatsapp']);

    return '<html><body style="margin:0;background:#F2F2F7;font-family:-apple-system,Segoe UI,Roboto,sans-serif">'
        . '<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e5e5ea">'
        . '<div style="background:linear-gradient(135deg,#007AFF,#5856D6);color:#fff;padding:22px 24px">'
        . '<div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:.85">RASTOR · Site</div>'
        . '<div style="font-size:20px;font-weight:700;margin-top:4px">Novo lead na tabela de precos</div></div>'
        . '<table style="width:100%;border-collapse:collapse">' . $tr . '</table>'
        . '<div style="padding:18px 24px;background:#F2F2F7">'
        . '<a href="' . htmlspecialchars($whatsLink, ENT_QUOTES, 'UTF-8') . '" '
        . 'style="display:inline-block;background:#34C759;color:#fff;text-decoration:none;padding:11px 20px;border-radius:999px;font-weight:600;font-size:14px">'
        . 'Chamar no WhatsApp</a> '
        . '<a href="mailto:' . htmlspecialchars($lead['email'], ENT_QUOTES, 'UTF-8') . '" '
        . 'style="display:inline-block;background:#007AFF;color:#fff;text-decoration:none;padding:11px 20px;border-radius:999px;font-weight:600;font-size:14px;margin-left:6px">'
        . 'Responder por e-mail</a></div>'
        . '</div></body></html>';
}

// ============================================================
// REQUISICAO
// ============================================================
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($metodo === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($metodo !== 'POST') {
    erro('Metodo nao permitido.', null, 405);
}

$dados = [];
$tipo  = $_SERVER['CONTENT_TYPE'] ?? '';
if (stripos($tipo, 'application/json') !== false) {
    $bruto   = file_get_contents('php://input') ?: '';
    $decoded = json_decode($bruto, true);
    $dados   = is_array($decoded) ? $decoded : [];
} else {
    $dados = $_POST;
}

// --- Anti-bot: honeypot e tempo de preenchimento ---
if (limpa($dados['site_url'] ?? '') !== '') {
    responde(200, ['success' => true, 'message' => 'Recebido.']); // bot: finge sucesso
}
if ((int) ($dados['tempo'] ?? 0) < LEAD_TEMPO_MIN) {
    erro('Preencha o formulario antes de enviar.', null, 400);
}

// --- Rate limit ---
$ip = ipCliente();
$bloqueio = rateLimitCheck($ip);
if ($bloqueio !== null) {
    responde(429, ['success' => false, 'message' => $bloqueio, 'field' => null]);
}

// --- Campos ---
$nome       = limpa($dados['nome'] ?? '', 120);
$empresa    = limpa($dados['empresa'] ?? '', 120);
$plataforma = limpa($dados['plataforma'] ?? '', 40);
$outra      = limpa($dados['plataforma_outra'] ?? '', 60);
$email      = mb_strtolower(limpa($dados['email'] ?? '', 160));
$whatsapp   = limpa($dados['whatsapp'] ?? '', 20);
$qtdPlacas  = limpa($dados['qtd_placas'] ?? '', 40);
$pagina     = limpa($dados['pagina'] ?? '', 200);

// --- Validacao ---
if (mb_strlen($nome) < 5 || count(array_filter(explode(' ', $nome))) < 2) {
    erro('Informe nome e sobrenome.', 'nome');
}
if (mb_strlen($empresa) < 2) {
    erro('Informe o nome da empresa.', 'empresa');
}
if (!in_array($plataforma, PLATAFORMAS, true)) {
    erro('Selecione a plataforma de rastreamento.', 'plataforma');
}
if ($plataforma === 'Outra') {
    if (mb_strlen($outra) < 2) {
        erro('Informe qual plataforma voce usa.', 'plataforma_outra');
    }
    $plataforma = 'Outra: ' . $outra;
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    erro('Informe um e-mail valido.', 'email');
}
$dominio = substr(strrchr($email, '@') ?: '', 1);
if ($dominio === '' || !str_contains($dominio, '.')) {
    erro('Informe um e-mail valido.', 'email');
}
if (in_array($dominio, EMAIL_DESCARTAVEL, true)) {
    erro('Use um e-mail corporativo ou pessoal permanente.', 'email');
}
if (function_exists('checkdnsrr') && !checkdnsrr($dominio, 'MX') && !checkdnsrr($dominio, 'A')) {
    erro('Nao encontramos este dominio de e-mail. Confira o endereco.', 'email');
}

$fone = digitos($whatsapp);
if (strlen($fone) !== 11) {
    erro('Informe o WhatsApp com DDD e 9 digitos.', 'whatsapp');
}
if (!in_array(substr($fone, 0, 2), DDDS, true)) {
    erro('DDD invalido.', 'whatsapp');
}
if ($fone[2] !== '9') {
    erro('Numero de celular deve comecar com 9 apos o DDD.', 'whatsapp');
}
if (preg_match('/^(\d)\1+$/', substr($fone, 2))) {
    erro('Numero de WhatsApp invalido.', 'whatsapp');
}

$lead = [
    'nome'       => $nome,
    'empresa'    => $empresa,
    'plataforma' => $plataforma,
    'email'      => $email,
    'whatsapp'   => '(' . substr($fone, 0, 2) . ') ' . substr($fone, 2, 5) . '-' . substr($fone, 7),
    'qtd_placas' => $qtdPlacas,
    'ip'         => $ip,
    'pagina'     => $pagina !== '' ? $pagina : 'https://rastor.com.br/#precos',
];

// Lead valido: agora sim consome a cota do IP
rateLimitRegistra($ip);

// Copia local antes do envio: o lead nao se perde se o mail() falhar
gravaCsv($lead);

// --- E-mail ---
$assunto = '[RASTOR] Lead precos: ' . $lead['empresa'] . ' - ' . $lead['nome'];
$corpo   = montaHtml($lead);

$headers = implode("\r\n", [
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'From: ' . LEAD_NOME_ENVIO . ' <' . LEAD_REMETENTE . '>',
    'Reply-To: ' . $lead['nome'] . ' <' . $lead['email'] . '>',
    'X-Mailer: RASTOR-Site',
]);

$enviado = @mail(
    LEAD_DESTINO,
    '=?UTF-8?B?' . base64_encode($assunto) . '?=',
    $corpo,
    $headers,
    '-f' . LEAD_REMETENTE
);

if (!$enviado) {
    error_log('[RASTOR lead] mail() falhou para ' . $lead['email']);
    responde(502, [
        'success' => false,
        'message' => 'Registramos seu contato, mas o envio automatico falhou. Fale com ' . LEAD_DESTINO . '.',
        'field'   => null,
    ]);
}

responde(200, ['success' => true, 'message' => 'Lead enviado.']);
