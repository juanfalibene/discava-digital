<?php
header('Content-Type: application/json');

$counterFile = __DIR__ . '/visits_counter.json';

if (!file_exists($counterFile)) {
    file_put_contents($counterFile, json_encode([
        'total' => 0,
        'pages' => [],
        'referrers' => [],
        'updated_at' => null,
    ], JSON_PRETTY_PRINT));
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $raw = file_get_contents('php://input');
    $payload = json_decode($raw, true);
    $page = isset($payload['page']) ? basename(strip_tags(trim($payload['page']))) : 'index.html';
    if ($page === '') $page = 'index.html';

    $refHost = 'direct';
    if (!empty($payload['referrer'])) {
        $parsed = parse_url($payload['referrer'], PHP_URL_HOST);
        if ($parsed) $refHost = $parsed;
    }

    $fp = fopen($counterFile, 'c+');
    if ($fp && flock($fp, LOCK_EX)) {
        $content = stream_get_contents($fp);
        $data = json_decode($content, true);
        if (!is_array($data)) {
            $data = ['total' => 0, 'pages' => [], 'referrers' => [], 'updated_at' => null];
        }

        $data['total'] = ($data['total'] ?? 0) + 1;
        $data['pages'][$page] = ($data['pages'][$page] ?? 0) + 1;
        $data['referrers'][$refHost] = ($data['referrers'][$refHost] ?? 0) + 1;
        $data['updated_at'] = date('c');

        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($data, JSON_PRETTY_PRINT));
        fflush($fp);
        flock($fp, LOCK_UN);
        fclose($fp);
    }

    echo json_encode(['ok' => true]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    echo file_get_contents($counterFile);
    exit;
}

