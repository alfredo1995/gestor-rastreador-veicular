<?php

namespace Core;

/**
 * Router simples e performatico para API REST
 * Suporta: GET, POST, PUT, PATCH, DELETE
 * Parametros dinamicos: /users/{id}
 * Grupos com prefixo e middleware
 */
class Router
{
    private array $routes = [];
    private array $groupStack = [];
    private array $params = [];

    /**
     * Registra rota
     */
    public function add(string $method, string $uri, $handler, array $middleware = []): self
    {
        $prefix = $this->currentPrefix();
        $groupMiddleware = $this->currentMiddleware();

        $this->routes[] = [
            'method'     => strtoupper($method),
            'uri'        => $prefix . $uri,
            'handler'    => $handler, // [ControllerClass, 'method']
            'middleware'  => array_merge($groupMiddleware, $middleware),
        ];

        return $this;
    }

    public function get(string $uri, $handler, array $middleware = []): self
    {
        return $this->add('GET', $uri, $handler, $middleware);
    }

    public function post(string $uri, $handler, array $middleware = []): self
    {
        return $this->add('POST', $uri, $handler, $middleware);
    }

    public function put(string $uri, $handler, array $middleware = []): self
    {
        return $this->add('PUT', $uri, $handler, $middleware);
    }

    public function patch(string $uri, $handler, array $middleware = []): self
    {
        return $this->add('PATCH', $uri, $handler, $middleware);
    }

    public function delete(string $uri, $handler, array $middleware = []): self
    {
        return $this->add('DELETE', $uri, $handler, $middleware);
    }

    /**
     * Registra CRUD completo (apiResource)
     * GET    /resource          -> index
     * POST   /resource          -> store
     * GET    /resource/{id}     -> show
     * PUT    /resource/{id}     -> update
     * DELETE /resource/{id}     -> destroy
     */
    public function apiResource(string $uri, string $controller, array $middleware = []): self
    {
        $this->get($uri, [$controller, 'index'], $middleware);
        $this->post($uri, [$controller, 'store'], $middleware);
        $this->get($uri . '/{id}', [$controller, 'show'], $middleware);
        $this->put($uri . '/{id}', [$controller, 'update'], $middleware);
        $this->delete($uri . '/{id}', [$controller, 'destroy'], $middleware);

        return $this;
    }

    /**
     * Agrupa rotas com prefixo e middleware comuns
     */
    public function group(array $options, callable $callback): self
    {
        $this->groupStack[] = $options;
        $callback($this);
        array_pop($this->groupStack);

        return $this;
    }

    private function currentPrefix(): string
    {
        $prefix = '';
        foreach ($this->groupStack as $group) {
            if (isset($group['prefix'])) {
                $prefix .= $group['prefix'];
            }
        }
        return $prefix;
    }

    private function currentMiddleware(): array
    {
        $middleware = [];
        foreach ($this->groupStack as $group) {
            if (isset($group['middleware'])) {
                $mw = is_array($group['middleware']) ? $group['middleware'] : [$group['middleware']];
                $middleware = array_merge($middleware, $mw);
            }
        }
        return $middleware;
    }

    /**
     * Retorna parametros da rota matchada
     */
    public function getParams(): array
    {
        return $this->params;
    }

    public function getParam(string $key, $default = null)
    {
        return $this->params[$key] ?? $default;
    }

    /**
     * Resolve a rota e executa
     */
    public function dispatch(Request $request): void
    {
        $method = $request->method();
        $uri = parse_url($request->uri(), PHP_URL_PATH);

        // Remove base path (para funcionar em subdiretorio)
        $basePath = $this->detectBasePath();
        if ($basePath && strpos($uri, $basePath) === 0) {
            $uri = substr($uri, strlen($basePath));
        }

        // Normaliza URI
        $uri = '/' . trim($uri, '/');

        // Handle OPTIONS (CORS preflight)
        if ($method === 'OPTIONS') {
            $this->handleCors();
            http_response_code(204);
            exit;
        }

        // Procura match
        foreach ($this->routes as $route) {
            if ($route['method'] !== $method) {
                continue;
            }

            $pattern = $this->uriToRegex($route['uri']);
            if (preg_match($pattern, $uri, $matches)) {
                // Extrai parametros nomeados
                $this->params = array_filter($matches, 'is_string', ARRAY_FILTER_USE_KEY);

                // Debug: registra rota matchada
                if ($route['handler'] instanceof \Closure) {
                    $handlerName = 'Closure';
                } else {
                    $handlerName = $route['handler'][0] . '::' . $route['handler'][1];
                }
                Debug::setRoute($method, $route['uri'], $handlerName);

                // Executa middlewares
                $this->runMiddleware($route['middleware'], $request);

                Debug::addTimeline('controller_start', "Executando {$handlerName}");

                // Executa handler (closure ou [Controller, method])
                if ($route['handler'] instanceof \Closure) {
                    ($route['handler'])($request, $this);
                } else {
                    $controllerClass = $route['handler'][0];
                    $methodName = $route['handler'][1];
                    $controller = new $controllerClass();
                    $controller->$methodName($request, $this);
                }

                return;
            }
        }

        // Nenhuma rota encontrada
        Response::error('Rota nao encontrada.', 404);
    }

    /**
     * Converte URI pattern em regex
     * /users/{id} -> /^\/users\/(?P<id>[^\/]+)$/
     */
    private function uriToRegex(string $uri): string
    {
        $uri = '/' . trim($uri, '/');
        $pattern = preg_replace('/\{(\w+)\}/', '(?P<$1>[^\/]+)', $uri);
        return '#^' . $pattern . '$#';
    }

    /**
     * Executa pilha de middlewares
     */
    private function runMiddleware(array $middlewares, Request $request): void
    {
        foreach ($middlewares as $middleware) {
            // Middleware pode ter parametros: 'profile:admin,financeiro'
            $params = [];
            if (strpos($middleware, ':') !== false) {
                [$middleware, $paramStr] = explode(':', $middleware, 2);
                $params = explode(',', $paramStr);
            }

            $middlewareClass = $this->resolveMiddleware($middleware);
            Debug::addMiddleware($middleware, 'executing');
            $instance = new $middlewareClass();
            $instance->handle($request, $params);
            Debug::addMiddleware($middleware, 'passed');
        }
    }

    /**
     * Mapeia alias de middleware para classe
     */
    private function resolveMiddleware(string $name): string
    {
        $map = [
            'auth'    => \Middleware\AuthMiddleware::class,
            'tenant'  => \Middleware\TenantMiddleware::class,
            'profile' => \Middleware\ProfileMiddleware::class,
        ];

        return $map[$name] ?? $name;
    }

    private function detectBasePath(): string
    {
        $scriptName = $_SERVER['SCRIPT_NAME'] ?? '';
        $dir = dirname($scriptName);
        return $dir === '/' || $dir === '\\' ? '' : $dir;
    }

    private function handleCors(): void
    {
        $config = require __DIR__ . '/../config/app.php';
        $cors = $config['cors'];

        header('Access-Control-Allow-Origin: ' . implode(', ', $cors['allowed_origins']));
        header('Access-Control-Allow-Methods: ' . implode(', ', $cors['allowed_methods']));
        header('Access-Control-Allow-Headers: ' . implode(', ', $cors['allowed_headers']));
        header('Access-Control-Max-Age: ' . $cors['max_age']);
    }
}
