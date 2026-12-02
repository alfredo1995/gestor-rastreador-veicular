<?php

namespace Core;

use PDO;

/**
 * Model base - abstrai operacoes CRUD com PDO
 * Suporta multi-tenant automatico, paginacao, filtros
 */
class Model
{
    protected string $table;
    protected string $primaryKey = 'id';
    protected bool $multiTenant = true;
    protected array $fillable = [];
    protected array $hidden = [];

    protected PDO $db;

    public function __construct()
    {
        $this->db = Database::getInstance();
    }

    // =========================================================
    // QUERIES
    // =========================================================

    /**
     * Busca por ID (com tenant scope)
     */
    public function find(int $id, ?int $tenantId = null): ?array
    {
        $sql = "SELECT * FROM `{$this->table}` WHERE `{$this->primaryKey}` = ?";
        $bindings = [$id];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        $sql .= " LIMIT 1";

        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        $row = $stmt->fetch();
        Debug::query($sql, $bindings, microtime(true) - $t);

        return $row ? $this->hideFields($row) : null;
    }

    /**
     * Busca por ID ou retorna 404
     */
    public function findOrFail(int $id, ?int $tenantId = null): array
    {
        $row = $this->find($id, $tenantId);
        if (!$row) {
            Response::error('Registro nao encontrado.', 404);
        }
        return $row;
    }

    /**
     * Lista paginada com filtros
     */
    public function paginate(array $options = []): array
    {
        $tenantId = $options['tenant_id'] ?? null;
        $page     = max(1, (int)($options['page'] ?? 1));
        $perPage  = max(1, min(100, (int)($options['per_page'] ?? 15)));
        $where    = $options['where'] ?? [];
        $search   = $options['search'] ?? null;
        $searchColumns = $options['search_columns'] ?? [];
        $orderBy  = $options['order_by'] ?? "{$this->primaryKey} DESC";
        $joins    = $options['joins'] ?? '';
        $select   = $options['select'] ?? "`{$this->table}`.*";

        $conditions = [];
        $bindings = [];

        // Tenant scope
        if ($this->multiTenant && $tenantId) {
            $conditions[] = "`{$this->table}`.tenant_id = ?";
            $bindings[] = $tenantId;
        }

        // Where clauses
        foreach ($where as $clause) {
            if (is_string($clause)) {
                $conditions[] = $clause;
            } elseif (is_array($clause) && count($clause) >= 2) {
                if (count($clause) === 2) {
                    $conditions[] = "`{$this->table}`.`{$clause[0]}` = ?";
                    $bindings[] = $clause[1];
                } elseif (count($clause) === 3) {
                    $conditions[] = "`{$this->table}`.`{$clause[0]}` {$clause[1]} ?";
                    $bindings[] = $clause[2];
                }
            }
        }

        // Search (LIKE em multiplas colunas)
        if ($search && !empty($searchColumns)) {
            $searchClauses = [];
            foreach ($searchColumns as $col) {
                $searchClauses[] = "`{$this->table}`.`{$col}` LIKE ?";
                $bindings[] = "%{$search}%";
            }
            $conditions[] = '(' . implode(' OR ', $searchClauses) . ')';
        }

        $whereStr = !empty($conditions) ? 'WHERE ' . implode(' AND ', $conditions) : '';

        // Count total
        $countSql = "SELECT COUNT(*) FROM `{$this->table}` {$joins} {$whereStr}";
        $t = microtime(true);
        $stmt = $this->db->prepare($countSql);
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();
        Debug::query($countSql, $bindings, microtime(true) - $t);

        // Fetch page
        $offset = ($page - 1) * $perPage;
        $sql = "SELECT {$select} FROM `{$this->table}` {$joins} {$whereStr} ORDER BY {$orderBy} LIMIT {$perPage} OFFSET {$offset}";
        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();
        Debug::query($sql, $bindings, microtime(true) - $t);

        // Hide fields
        $items = array_map([$this, 'hideFields'], $items);

        return [
            'items'   => $items,
            'total'   => $total,
            'page'    => $page,
            'perPage' => $perPage,
        ];
    }

    /**
     * Lista todos (com tenant scope)
     */
    public function all(?int $tenantId = null, string $orderBy = 'id ASC'): array
    {
        $sql = "SELECT * FROM `{$this->table}`";
        $bindings = [];

        if ($this->multiTenant && $tenantId) {
            $sql .= " WHERE tenant_id = ?";
            $bindings[] = $tenantId;
        }

        $sql .= " ORDER BY {$orderBy}";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        $rows = $stmt->fetchAll();

        return array_map([$this, 'hideFields'], $rows);
    }

    /**
     * Busca por condicao especifica
     */
    public function where(array $conditions, ?int $tenantId = null): array
    {
        $sql = "SELECT * FROM `{$this->table}` WHERE 1=1";
        $bindings = [];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        foreach ($conditions as $col => $val) {
            $sql .= " AND `{$col}` = ?";
            $bindings[] = $val;
        }

        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        return array_map([$this, 'hideFields'], $stmt->fetchAll());
    }

    /**
     * Busca um unico registro por condicao
     */
    public function firstWhere(array $conditions, ?int $tenantId = null): ?array
    {
        $sql = "SELECT * FROM `{$this->table}` WHERE 1=1";
        $bindings = [];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        foreach ($conditions as $col => $val) {
            $sql .= " AND `{$col}` = ?";
            $bindings[] = $val;
        }

        $sql .= " LIMIT 1";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        $row = $stmt->fetch();

        return $row ? $this->hideFields($row) : null;
    }

    // =========================================================
    // MUTATIONS
    // =========================================================

    /**
     * Insere registro
     */
    public function create(array $data): array
    {
        $data = $this->filterFillable($data);
        $data['created_at'] = date('Y-m-d H:i:s');
        $data['updated_at'] = date('Y-m-d H:i:s');

        $columns = implode(', ', array_map(fn($c) => "`{$c}`", array_keys($data)));
        $placeholders = implode(', ', array_fill(0, count($data), '?'));

        $sql = "INSERT INTO `{$this->table}` ({$columns}) VALUES ({$placeholders})";
        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $stmt->execute(array_values($data));
        Debug::query($sql, array_values($data), microtime(true) - $t);

        $id = (int)$this->db->lastInsertId();
        return $this->find($id) ?: array_merge($data, ['id' => $id]);
    }

    /**
     * Atualiza registro
     */
    public function update(int $id, array $data, ?int $tenantId = null): array
    {
        $data = $this->filterFillable($data);
        $data['updated_at'] = date('Y-m-d H:i:s');

        $setClauses = array_map(fn($c) => "`{$c}` = ?", array_keys($data));
        $bindings = array_values($data);

        $sql = "UPDATE `{$this->table}` SET " . implode(', ', $setClauses) . " WHERE `{$this->primaryKey}` = ?";
        $bindings[] = $id;

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        Debug::query($sql, $bindings, microtime(true) - $t);

        return $this->find($id, $tenantId) ?: [];
    }

    /**
     * Deleta registro fisicamente
     */
    public function delete(int $id, ?int $tenantId = null): bool
    {
        $sql = "DELETE FROM `{$this->table}` WHERE `{$this->primaryKey}` = ?";
        $bindings = [$id];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        $stmt = $this->db->prepare($sql);
        return $stmt->execute($bindings);
    }

    /**
     * Soft delete via status
     */
    public function softDelete(int $id, ?int $tenantId = null, string $status = 'cancelado'): array
    {
        return $this->update($id, ['status' => $status], $tenantId);
    }

    /**
     * Conta registros
     */
    public function count(array $conditions = [], ?int $tenantId = null): int
    {
        $sql = "SELECT COUNT(*) FROM `{$this->table}` WHERE 1=1";
        $bindings = [];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        foreach ($conditions as $col => $val) {
            if (is_array($val)) {
                // ['operator', 'value']
                $sql .= " AND `{$col}` {$val[0]} ?";
                $bindings[] = $val[1];
            } else {
                $sql .= " AND `{$col}` = ?";
                $bindings[] = $val;
            }
        }

        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        return (int)$stmt->fetchColumn();
    }

    /**
     * Soma de coluna
     */
    public function sum(string $column, array $conditions = [], ?int $tenantId = null): float
    {
        $sql = "SELECT COALESCE(SUM(`{$column}`), 0) FROM `{$this->table}` WHERE 1=1";
        $bindings = [];

        if ($this->multiTenant && $tenantId) {
            $sql .= " AND tenant_id = ?";
            $bindings[] = $tenantId;
        }

        foreach ($conditions as $col => $val) {
            if (is_array($val)) {
                $sql .= " AND `{$col}` {$val[0]} ?";
                $bindings[] = $val[1];
            } else {
                $sql .= " AND `{$col}` = ?";
                $bindings[] = $val;
            }
        }

        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        return (float)$stmt->fetchColumn();
    }

    /**
     * Query SQL direta
     */
    public function raw(string $sql, array $bindings = []): array
    {
        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $stmt->execute($bindings);
        $result = $stmt->fetchAll();
        Debug::query($sql, $bindings, microtime(true) - $t);
        return $result;
    }

    /**
     * Executa SQL sem retorno
     */
    public function execute(string $sql, array $bindings = []): bool
    {
        $t = microtime(true);
        $stmt = $this->db->prepare($sql);
        $result = $stmt->execute($bindings);
        Debug::query($sql, $bindings, microtime(true) - $t);
        return $result;
    }

    // =========================================================
    // HELPERS
    // =========================================================

    protected function filterFillable(array $data): array
    {
        if (empty($this->fillable)) {
            return $data;
        }
        return array_intersect_key($data, array_flip($this->fillable));
    }

    protected function hideFields(array $row): array
    {
        foreach ($this->hidden as $field) {
            unset($row[$field]);
        }
        return $row;
    }

    public function getTable(): string
    {
        return $this->table;
    }

    public function getDb(): PDO
    {
        return $this->db;
    }
}
