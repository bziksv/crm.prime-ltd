<?php

if (!function_exists('telegram_write_log')) {

    function telegram_write_log($data)
    {
        $log_file = dirname(__DIR__, 3) . '/writable/logs/telegram_notifications.log';

        $date = date('Y-m-d H:i:s');

        if (is_array($data) || is_object($data)) {
            $data = print_r($data, true);
        }

        $message = "[$date] " . $data . PHP_EOL;

        file_put_contents($log_file, $message, FILE_APPEND);
    }
}
