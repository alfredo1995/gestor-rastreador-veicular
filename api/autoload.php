<?php
/**
 * RASTOR V1.0 - PSR-4 Autoloader (sem Composer)
 *
 * Mapeia namespaces para diretorios:
 *   Core\       -> /api/core/
 *   Models\     -> /api/models/
 *   Controllers\ -> /api/controllers/
 *   Middleware\  -> /api/middleware/
 *   Services\   -> /api/services/
 *   Helpers\    -> /api/helpers/
 */

spl_autoload_register(function (string $class): void {
    $basePath = __DIR__;

    $namespaceMap = [
        'Core\\'        => $basePath . '/core/',
        'Models\\'      => $basePath . '/models/',
        'Controllers\\' => $basePath . '/controllers/',
        'Middleware\\'   => $basePath . '/middleware/',
        'Services\\'    => $basePath . '/services/',
        'Helpers\\'     => $basePath . '/helpers/',
    ];

    foreach ($namespaceMap as $prefix => $dir) {
        $len = strlen($prefix);
        if (strncmp($prefix, $class, $len) === 0) {
            $relativeClass = substr($class, $len);
            $file = $dir . str_replace('\\', '/', $relativeClass) . '.php';

            if (file_exists($file)) {
                require $file;
                return;
            }
        }
    }
});
