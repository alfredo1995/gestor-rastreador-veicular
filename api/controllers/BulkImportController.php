<?php

namespace Controllers;

use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class BulkImportController
{
    public function import(Request $request, Router $router): void
    {
        $tenantId = (int)$request->input('tenant_id');
        $entity = $request->input('entity');
        $rows = $request->input('rows');

        if (!$tenantId || !$entity || !is_array($rows) || empty($rows)) {
            Response::error('Dados invalidos. Envie tenant_id, entity e rows.', 422);
        }

        // Verifica se tenant existe
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT id FROM tenants WHERE id = ?");
        $stmt->execute([$tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Empresa nao encontrada.', 404);
        }

        $allowedEntities = ['vehicles', 'clients', 'devices', 'chips'];
        if (!in_array($entity, $allowedEntities)) {
            Response::error('Tipo de entidade invalido.', 422);
        }

        $method = 'import' . ucfirst($entity);
        $result = $this->$method($db, $tenantId, $rows);

        Response::success($result, "Importacao de {$entity} concluida.");
    }

    private function importVehicles(\PDO $db, int $tenantId, array $rows): array
    {
        $allowed = ['placa','marca','modelo','ano','ano_fabricacao','ano_modelo','cor','chassi','tipo_veiculo','combustivel','municipio','uf','renavam','status'];
        $imported = 0;
        $skipped = 0;
        $errors = 0;
        $errorDetails = [];

        foreach ($rows as $i => $row) {
            $line = $i + 2; // +2 porque linha 1 = header
            try {
                $data = $this->filterFields($row, $allowed);
                if (empty($data['placa'])) {
                    $skipped++;
                    continue;
                }

                $data['placa'] = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $data['placa']));

                // Trunca anos
                foreach (['ano', 'ano_fabricacao', 'ano_modelo'] as $f) {
                    if (!empty($data[$f])) $data[$f] = substr((string)$data[$f], 0, 4);
                }
                if (empty($data['ano']) && !empty($data['ano_fabricacao'])) {
                    $data['ano'] = $data['ano_fabricacao'];
                }
                if (empty($data['status'])) $data['status'] = 'ativo';

                // Verifica duplicata por placa no tenant
                $stmt = $db->prepare("SELECT id FROM vehicles WHERE placa = ? AND tenant_id = ?");
                $stmt->execute([$data['placa'], $tenantId]);
                if ($stmt->fetch()) {
                    $skipped++;
                    continue;
                }

                $data['tenant_id'] = $tenantId;
                $cols = array_keys($data);
                $placeholders = array_fill(0, count($cols), '?');
                $sql = "INSERT INTO vehicles (" . implode(',', $cols) . ") VALUES (" . implode(',', $placeholders) . ")";
                $db->prepare($sql)->execute(array_values($data));
                $imported++;
            } catch (\Throwable $e) {
                $errors++;
                $errorDetails[] = ['line' => $line, 'message' => $e->getMessage()];
            }
        }

        return compact('imported', 'skipped', 'errors', 'errorDetails');
    }

    private function importClients(\PDO $db, int $tenantId, array $rows): array
    {
        $allowed = ['nome','cpf_cnpj','email','telefone','endereco','cidade','estado','cep'];
        $imported = 0;
        $skipped = 0;
        $errors = 0;
        $errorDetails = [];

        foreach ($rows as $i => $row) {
            $line = $i + 2;
            try {
                $data = $this->filterFields($row, $allowed);
                if (empty($data['nome'])) {
                    $skipped++;
                    continue;
                }

                // Duplicata por cpf_cnpj
                if (!empty($data['cpf_cnpj'])) {
                    $cpf = preg_replace('/[^0-9]/', '', $data['cpf_cnpj']);
                    $data['cpf_cnpj'] = $cpf;
                    $stmt = $db->prepare("SELECT id FROM clients WHERE cpf_cnpj = ? AND tenant_id = ?");
                    $stmt->execute([$cpf, $tenantId]);
                    if ($stmt->fetch()) {
                        $skipped++;
                        continue;
                    }
                }

                $data['tenant_id'] = $tenantId;
                $data['status'] = 'ativo';
                $cols = array_keys($data);
                $placeholders = array_fill(0, count($cols), '?');
                $sql = "INSERT INTO clients (" . implode(',', $cols) . ") VALUES (" . implode(',', $placeholders) . ")";
                $db->prepare($sql)->execute(array_values($data));
                $imported++;
            } catch (\Throwable $e) {
                $errors++;
                $errorDetails[] = ['line' => $line, 'message' => $e->getMessage()];
            }
        }

        return compact('imported', 'skipped', 'errors', 'errorDetails');
    }

    private function importDevices(\PDO $db, int $tenantId, array $rows): array
    {
        $allowed = ['imei','modelo','numero_serie','status'];
        $imported = 0;
        $skipped = 0;
        $errors = 0;
        $errorDetails = [];

        foreach ($rows as $i => $row) {
            $line = $i + 2;
            try {
                $data = $this->filterFields($row, $allowed);
                if (empty($data['imei'])) {
                    $skipped++;
                    continue;
                }

                // Duplicata por IMEI
                $stmt = $db->prepare("SELECT id FROM devices WHERE imei = ? AND tenant_id = ?");
                $stmt->execute([$data['imei'], $tenantId]);
                if ($stmt->fetch()) {
                    $skipped++;
                    continue;
                }

                if (empty($data['status'])) $data['status'] = 'estoque';
                $data['tenant_id'] = $tenantId;
                $cols = array_keys($data);
                $placeholders = array_fill(0, count($cols), '?');
                $sql = "INSERT INTO devices (" . implode(',', $cols) . ") VALUES (" . implode(',', $placeholders) . ")";
                $db->prepare($sql)->execute(array_values($data));
                $imported++;
            } catch (\Throwable $e) {
                $errors++;
                $errorDetails[] = ['line' => $line, 'message' => $e->getMessage()];
            }
        }

        return compact('imported', 'skipped', 'errors', 'errorDetails');
    }

    private function importChips(\PDO $db, int $tenantId, array $rows): array
    {
        $allowed = ['iccid','numero','operadora','apn','status'];
        $imported = 0;
        $skipped = 0;
        $errors = 0;
        $errorDetails = [];

        foreach ($rows as $i => $row) {
            $line = $i + 2;
            try {
                $data = $this->filterFields($row, $allowed);
                if (empty($data['iccid']) && empty($data['numero'])) {
                    $skipped++;
                    continue;
                }

                // Duplicata por ICCID
                if (!empty($data['iccid'])) {
                    $stmt = $db->prepare("SELECT id FROM chips WHERE iccid = ? AND tenant_id = ?");
                    $stmt->execute([$data['iccid'], $tenantId]);
                    if ($stmt->fetch()) {
                        $skipped++;
                        continue;
                    }
                }

                if (empty($data['status'])) $data['status'] = 'disponivel';
                $data['tenant_id'] = $tenantId;
                $cols = array_keys($data);
                $placeholders = array_fill(0, count($cols), '?');
                $sql = "INSERT INTO chips (" . implode(',', $cols) . ") VALUES (" . implode(',', $placeholders) . ")";
                $db->prepare($sql)->execute(array_values($data));
                $imported++;
            } catch (\Throwable $e) {
                $errors++;
                $errorDetails[] = ['line' => $line, 'message' => $e->getMessage()];
            }
        }

        return compact('imported', 'skipped', 'errors', 'errorDetails');
    }

    private function filterFields(array $row, array $allowed): array
    {
        $filtered = [];
        foreach ($row as $key => $value) {
            if (in_array($key, $allowed) && $value !== '' && $value !== null) {
                $filtered[$key] = trim($value);
            }
        }
        return $filtered;
    }
}
