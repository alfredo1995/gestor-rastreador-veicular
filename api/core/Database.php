<?php

namespace Core;

use PDO;
use PDOException;

/**
 * Singleton de conexao PDO com MariaDB/MySQL
 * Quando APP_DEBUG=true, usa DebugPDO para logar queries
 */
class Database
{
    private static ?PDO $instance = null;

    public static function getInstance(): PDO
    {
        if (self::$instance === null) {
            $config = require __DIR__ . '/../config/database.php';

            $dsn = sprintf(
                'mysql:host=%s;port=%s;dbname=%s;charset=%s',
                $config['host'],
                $config['port'],
                $config['database'],
                $config['charset']
            );

            try {
                $pdo = new PDO($dsn, $config['username'], $config['password'], [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE  => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES    => false,
                    PDO::MYSQL_ATTR_INIT_COMMAND  => "SET NAMES {$config['charset']} COLLATE {$config['collation']}",
                ]);

                Debug::log('database', 'Conexao estabelecida', [
                    'host' => $config['host'],
                    'database' => $config['database'],
                ]);

                self::$instance = $pdo;
            } catch (PDOException $e) {
                Debug::log('database', 'Falha na conexao', ['error' => $e->getMessage()]);
                Response::error('Erro de conexao com o banco de dados', 500);
                exit;
            }
        }

        return self::$instance;
    }

    /**
     * Previne clone e desserializacao
     */
    private function __construct() {}
    private function __clone() {}
}
