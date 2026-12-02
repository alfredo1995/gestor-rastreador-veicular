<?php
/**
 * RASTOR - Ferramenta de Criptografia AES-256-CBC
 * Acesse: /api/encrypt-tool.php
 *
 * Gera APP_KEY e criptografa valores para o .env
 * PROTEGIDO: exige senha master para acessar
 */

error_reporting(E_ALL);
ini_set('display_errors', 0);
date_default_timezone_set('America/Sao_Paulo');

require_once __DIR__ . '/autoload.php';

// Carregar .env
$envPath = dirname(__DIR__) . '/.env';
\Core\Env::load($envPath);

// Senha de protecao da ferramenta (hash bcrypt de "RastorCrypto@2025")
$toolPasswordHash = '$2y$12$CEjvnE63r0UAhrvP2x5.B.sZ2/8RfWAjTOxM/lvNSaTohVuZsufr2';

$authenticated = false;
$error = '';
$result = '';
$action = $_POST['action'] ?? '';
$password = $_POST['password'] ?? '';

// Verificar senha
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $password) {
    if (password_verify($password, $toolPasswordHash)) {
        $authenticated = true;
    } else {
        $error = 'Senha incorreta.';
    }
}

// Processar acoes
if ($authenticated) {
    $appKey = \Core\Env::get('APP_KEY', '');

    if ($action === 'generate_key') {
        $result = \Core\Crypto::generateKey();
    } elseif ($action === 'encrypt') {
        $value = $_POST['value'] ?? '';
        $keyToUse = $_POST['app_key'] ?? $appKey;
        if (!$value) {
            $error = 'Informe o valor para criptografar.';
        } elseif (!$keyToUse) {
            $error = 'APP_KEY nao encontrada. Gere uma primeiro.';
        } else {
            try {
                $result = \Core\Crypto::encrypt($value, $keyToUse);
            } catch (\Exception $e) {
                $error = 'Erro: ' . $e->getMessage();
            }
        }
    } elseif ($action === 'decrypt') {
        $value = $_POST['value'] ?? '';
        $keyToUse = $_POST['app_key'] ?? $appKey;
        if (!$value) {
            $error = 'Informe o valor para descriptografar.';
        } elseif (!$keyToUse) {
            $error = 'APP_KEY nao encontrada.';
        } else {
            try {
                $result = \Core\Crypto::decrypt($value, $keyToUse);
            } catch (\Exception $e) {
                $error = 'Erro: ' . $e->getMessage();
            }
        }
    } elseif ($action === 'encrypt_env') {
        // Gera todas as linhas criptografadas de uma vez
        $keyToUse = $_POST['app_key'] ?? $appKey;
        if (!$keyToUse) {
            $error = 'APP_KEY necessaria.';
        } else {
            $sensitiveKeys = ['DB_PASSWORD', 'JWT_SECRET', 'PLATE_API_TOKEN'];
            $lines = [];
            foreach ($sensitiveKeys as $sk) {
                $rawValue = \Core\Env::get($sk, '');
                if ($rawValue && !\Core\Crypto::isEncrypted($rawValue)) {
                    try {
                        $enc = \Core\Crypto::encrypt($rawValue, $keyToUse);
                        $lines[] = "{$sk}={$enc}";
                    } catch (\Exception $e) {
                        $lines[] = "# ERRO {$sk}: " . $e->getMessage();
                    }
                } else {
                    $lines[] = "# {$sk}: ja criptografado ou vazio";
                }
            }
            $result = implode("\n", $lines);
        }
    }
}

$currentAppKey = $authenticated ? \Core\Env::get('APP_KEY', '(nao definida)') : '';
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>RASTOR - Encrypt Tool</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f5f5f7; color: #1d1d1f; padding: 20px; }
        .container { max-width: 700px; margin: 0 auto; }
        h1 { font-size: 24px; font-weight: 700; margin-bottom: 8px; }
        .subtitle { color: #86868b; font-size: 14px; margin-bottom: 24px; }
        .card { background: #fff; border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
        .card h2 { font-size: 17px; font-weight: 600; margin-bottom: 12px; }
        label { display: block; font-size: 13px; font-weight: 600; color: #86868b; margin-bottom: 4px; }
        input, textarea { width: 100%; padding: 10px 12px; border: 1px solid #d2d2d7; border-radius: 8px; font-size: 14px; font-family: 'SF Mono', 'Menlo', monospace; margin-bottom: 12px; }
        textarea { resize: vertical; min-height: 60px; }
        .btn { display: inline-block; padding: 10px 20px; border-radius: 8px; border: none; font-size: 14px; font-weight: 600; cursor: pointer; margin-right: 8px; margin-bottom: 8px; }
        .btn-blue { background: #007aff; color: #fff; }
        .btn-green { background: #34c759; color: #fff; }
        .btn-orange { background: #ff9500; color: #fff; }
        .btn-red { background: #ff3b30; color: #fff; }
        .error { background: #fff0f0; border: 1px solid #ffcdd2; color: #c62828; padding: 12px; border-radius: 8px; margin-bottom: 16px; font-size: 14px; }
        .result { background: #f0f9ff; border: 1px solid #bbdefb; padding: 12px; border-radius: 8px; margin-bottom: 16px; }
        .result pre { font-family: 'SF Mono', 'Menlo', monospace; font-size: 13px; word-break: break-all; white-space: pre-wrap; user-select: all; }
        .warn { background: #fff8e1; border: 1px solid #ffe082; padding: 12px; border-radius: 8px; font-size: 13px; color: #795548; margin-bottom: 16px; }
        .info { font-size: 13px; color: #86868b; margin-top: 8px; }
        .tag { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: 600; }
        .tag-green { background: #e8f5e9; color: #2e7d32; }
        .tag-red { background: #ffebee; color: #c62828; }
    </style>
</head>
<body>
<div class="container">
    <h1>RASTOR Encrypt Tool</h1>
    <p class="subtitle">AES-256-CBC | Criptografia de credenciais sensiveis</p>

    <?php if (!$authenticated): ?>
        <div class="card">
            <h2>Autenticacao</h2>
            <?php if ($error): ?><div class="error"><?= htmlspecialchars($error) ?></div><?php endif; ?>
            <form method="POST">
                <label>Senha da ferramenta</label>
                <input type="password" name="password" placeholder="Digite a senha..." autofocus required>
                <input type="hidden" name="action" value="">
                <button type="submit" class="btn btn-blue">Entrar</button>
            </form>
            <div class="info">Acesso restrito. Contate o administrador.</div>
        </div>
    <?php else: ?>
        <?php if ($error): ?><div class="error"><?= htmlspecialchars($error) ?></div><?php endif; ?>
        <?php if ($result): ?>
            <div class="result">
                <label>Resultado:</label>
                <pre><?= htmlspecialchars($result) ?></pre>
            </div>
        <?php endif; ?>

        <div class="card">
            <h2>Status</h2>
            <p>APP_KEY: <?= $currentAppKey !== '(nao definida)'
                ? '<span class="tag tag-green">Configurada</span>'
                : '<span class="tag tag-red">Nao definida</span>' ?>
            </p>
            <p class="info" style="margin-top: 8px;">OpenSSL: <?= extension_loaded('openssl') ? 'OK' : 'AUSENTE' ?> | Cipher: aes-256-cbc</p>
        </div>

        <!-- Gerar APP_KEY -->
        <div class="card">
            <h2>1. Gerar APP_KEY</h2>
            <p class="info" style="margin-bottom: 12px;">Gera uma chave mestra aleatoria (256 bits). Adicione ao .env como APP_KEY=valor</p>
            <form method="POST">
                <input type="hidden" name="password" value="<?= htmlspecialchars($password) ?>">
                <input type="hidden" name="action" value="generate_key">
                <button type="submit" class="btn btn-green">Gerar Nova APP_KEY</button>
            </form>
        </div>

        <!-- Criptografar valor -->
        <div class="card">
            <h2>2. Criptografar Valor</h2>
            <form method="POST">
                <input type="hidden" name="password" value="<?= htmlspecialchars($password) ?>">
                <input type="hidden" name="action" value="encrypt">
                <label>APP_KEY (deixe vazio para usar do .env)</label>
                <input type="text" name="app_key" placeholder="base64:..." value="">
                <label>Valor para criptografar</label>
                <textarea name="value" placeholder="Cole aqui o valor sensivel..." required></textarea>
                <button type="submit" class="btn btn-blue">Criptografar</button>
            </form>
        </div>

        <!-- Descriptografar valor -->
        <div class="card">
            <h2>3. Verificar (Descriptografar)</h2>
            <form method="POST">
                <input type="hidden" name="password" value="<?= htmlspecialchars($password) ?>">
                <input type="hidden" name="action" value="decrypt">
                <label>APP_KEY (deixe vazio para usar do .env)</label>
                <input type="text" name="app_key" placeholder="base64:..." value="">
                <label>Valor criptografado (ENC:...)</label>
                <textarea name="value" placeholder="ENC:..." required></textarea>
                <button type="submit" class="btn btn-orange">Descriptografar</button>
            </form>
        </div>

        <!-- Criptografar todas sensiveis do .env atual -->
        <div class="card">
            <h2>4. Criptografar Todas as Credenciais</h2>
            <p class="info" style="margin-bottom: 12px;">Gera as linhas criptografadas para DB_PASSWORD, JWT_SECRET e PLATE_API_TOKEN de uma vez.</p>
            <form method="POST">
                <input type="hidden" name="password" value="<?= htmlspecialchars($password) ?>">
                <input type="hidden" name="action" value="encrypt_env">
                <label>APP_KEY (deixe vazio para usar do .env)</label>
                <input type="text" name="app_key" placeholder="base64:..." value="">
                <button type="submit" class="btn btn-red">Criptografar Credenciais do .env</button>
            </form>
        </div>

        <div class="warn">
            <strong>Importante:</strong> Apos criptografar, substitua os valores no .env do servidor manualmente.
            Nunca compartilhe a APP_KEY. Se perder a APP_KEY, os valores criptografados nao podem ser recuperados.
        </div>
    <?php endif; ?>
</div>
</body>
</html>
