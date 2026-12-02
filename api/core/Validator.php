<?php

namespace Core;

/**
 * Validador de dados de entrada
 * Suporta: required, string, email, numeric, integer, min, max, in, date, boolean, unique, exists, sometimes
 */
class Validator
{
    private array $errors = [];
    private array $data;
    private array $rules;

    public function __construct(array $data, array $rules)
    {
        $this->data = $data;
        $this->rules = $rules;
    }

    public static function make(array $data, array $rules): self
    {
        $validator = new self($data, $rules);
        $validator->validate();
        return $validator;
    }

    public function validate(): bool
    {
        $this->errors = [];

        foreach ($this->rules as $field => $ruleString) {
            $rules = is_array($ruleString) ? $ruleString : explode('|', $ruleString);
            $value = $this->data[$field] ?? null;
            $hasField = array_key_exists($field, $this->data);

            // 'sometimes' = so valida se o campo foi enviado
            if (in_array('sometimes', $rules) && !$hasField) {
                continue;
            }

            // 'nullable' = se for null/vazio, pula as outras validacoes
            if (in_array('nullable', $rules) && ($value === null || $value === '')) {
                continue;
            }

            // Se tem regra 'string', marca para tratar min/max como tamanho de texto
            $isStringField = in_array('string', $rules);

            foreach ($rules as $rule) {
                if ($rule === 'sometimes' || $rule === 'nullable') {
                    continue;
                }

                $this->applyRule($field, $value, $rule, $isStringField);
            }
        }

        return empty($this->errors);
    }

    private function applyRule(string $field, $value, string $rule, bool $isStringField = false): void
    {
        // Regras com parametro: min:6, max:255, in:a,b,c
        $param = null;
        if (strpos($rule, ':') !== false) {
            [$rule, $param] = explode(':', $rule, 2);
        }

        $label = str_replace('_', ' ', $field);

        switch ($rule) {
            case 'required':
                if ($value === null || $value === '' || $value === []) {
                    $this->addError($field, "O campo {$label} e obrigatorio.");
                }
                break;

            case 'string':
                if ($value !== null && !is_string($value)) {
                    $this->addError($field, "O campo {$label} deve ser texto.");
                }
                break;

            case 'email':
                if ($value !== null && $value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
                    $this->addError($field, "Informe um e-mail valido.");
                }
                break;

            case 'numeric':
                if ($value !== null && $value !== '' && !is_numeric($value)) {
                    $this->addError($field, "O campo {$label} deve ser numerico.");
                }
                break;

            case 'integer':
                if ($value !== null && $value !== '' && !filter_var($value, FILTER_VALIDATE_INT) && $value !== 0) {
                    $this->addError($field, "O campo {$label} deve ser inteiro.");
                }
                break;

            case 'boolean':
                if ($value !== null && !is_bool($value) && !in_array($value, [0, 1, '0', '1', true, false], true)) {
                    $this->addError($field, "O campo {$label} deve ser verdadeiro ou falso.");
                }
                break;

            case 'date':
                if ($value !== null && $value !== '') {
                    $d = \DateTime::createFromFormat('Y-m-d', $value);
                    if (!$d || $d->format('Y-m-d') !== $value) {
                        // Tenta datetime
                        $d = \DateTime::createFromFormat('Y-m-d H:i:s', $value);
                        if (!$d) {
                            $this->addError($field, "O campo {$label} deve ser uma data valida (YYYY-MM-DD).");
                        }
                    }
                }
                break;

            case 'min':
                if ($isStringField || (is_string($value) && !is_numeric($value))) {
                    if (is_string($value) && strlen($value) < (int)$param) {
                        $this->addError($field, "O campo {$label} deve ter no minimo {$param} caracteres.");
                    }
                } elseif (is_numeric($value) && $value < (float)$param) {
                    $this->addError($field, "O campo {$label} deve ser no minimo {$param}.");
                }
                break;

            case 'max':
                if ($isStringField || (is_string($value) && !is_numeric($value))) {
                    if (is_string($value) && strlen($value) > (int)$param) {
                        $this->addError($field, "O campo {$label} deve ter no maximo {$param} caracteres.");
                    }
                } elseif (is_numeric($value) && $value > (float)$param) {
                    $this->addError($field, "O campo {$label} deve ser no maximo {$param}.");
                }
                break;

            case 'in':
                $allowed = explode(',', $param);
                if ($value !== null && $value !== '' && !in_array((string)$value, $allowed, true)) {
                    $this->addError($field, "O campo {$label} deve ser um dos valores: {$param}.");
                }
                break;

            case 'unique':
                // Formato: unique:table,column ou unique:table,column,ignoreId
                $parts = explode(',', $param);
                $table = $parts[0];
                $column = $parts[1] ?? $field;
                $ignoreId = $parts[2] ?? null;

                if ($value !== null && $value !== '') {
                    $db = Database::getInstance();
                    $sql = "SELECT COUNT(*) FROM `{$table}` WHERE `{$column}` = ?";
                    $bindings = [$value];

                    if ($ignoreId) {
                        $sql .= " AND id != ?";
                        $bindings[] = $ignoreId;
                    }

                    $stmt = $db->prepare($sql);
                    $stmt->execute($bindings);
                    if ((int)$stmt->fetchColumn() > 0) {
                        $this->addError($field, "Este valor ja esta cadastrado.");
                    }
                }
                break;

            case 'exists':
                // Formato: exists:table,column
                $parts = explode(',', $param);
                $table = $parts[0];
                $column = $parts[1] ?? 'id';

                if ($value !== null && $value !== '') {
                    $db = Database::getInstance();
                    $stmt = $db->prepare("SELECT COUNT(*) FROM `{$table}` WHERE `{$column}` = ?");
                    $stmt->execute([$value]);
                    if ((int)$stmt->fetchColumn() === 0) {
                        $this->addError($field, "O valor informado para {$label} nao existe.");
                    }
                }
                break;
        }
    }

    private function addError(string $field, string $message): void
    {
        if (!isset($this->errors[$field])) {
            $this->errors[$field] = [];
        }
        $this->errors[$field][] = $message;
    }

    public function fails(): bool
    {
        return !empty($this->errors);
    }

    public function errors(): array
    {
        return $this->errors;
    }

    /**
     * Valida e retorna erro automaticamente se falhar
     */
    public static function check(array $data, array $rules): array
    {
        $v = self::make($data, $rules);
        if ($v->fails()) {
            Response::error('Erro de validacao.', 422, $v->errors());
        }
        return $data;
    }
}
