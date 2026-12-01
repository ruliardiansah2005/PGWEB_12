<?php
require_once __DIR__ . '/includes/database.php';

$columns = [];
$primaryColumns = [];
$imageColumn = null;
$records = [];
$mapPoints = [];
$mapPointCount = 0;
$error = '';
$message = isset($_GET['message']) ? (string) $_GET['message'] : '';
$latitudeColumn = null;
$longitudeColumn = null;
$sequentialIdColumn = null;

try {
    $connection = dbConnection();
    $columns = getTableColumns($connection);
    if (!$columns) {
        throw new RuntimeException('Tabel tidak memiliki kolom yang dapat dibaca.');
    }

    $primaryColumns = getPrimaryColumns($columns);
    $imageColumn = getImageColumn($columns);
    $columnNames = [];
    foreach ($columns as $column) {
        if ($column['Key'] === 'PRI' && stripos($column['Extra'], 'auto_increment') !== false) {
            $sequentialIdColumn = $column['Field'];
        }
        $normalized = strtolower(preg_replace('/[^a-z0-9]/i', '', $column['Field']));
        $columnNames[$normalized] = $column['Field'];
    }

    foreach (['latitude', 'lat', 'lintang'] as $candidate) {
        if (isset($columnNames[$candidate])) {
            $latitudeColumn = $columnNames[$candidate];
            break;
        }
    }
    foreach (['longitude', 'longtitude', 'long', 'lon', 'lng', 'bujur'] as $candidate) {
        if (isset($columnNames[$candidate])) {
            $longitudeColumn = $columnNames[$candidate];
            break;
        }
    }

    $orderBy = [];
    foreach ($primaryColumns as $primaryColumn) {
        $orderBy[] = quoteIdentifier($primaryColumn) . ' ASC';
    }
    $records = $connection->query(
        'SELECT * FROM ' . quoteIdentifier(DB_TABLE) . ' ORDER BY ' . implode(', ', $orderBy)
    )->fetch_all(MYSQLI_ASSOC);

    $recordNumber = 0;
    if ($latitudeColumn && $longitudeColumn) {
        foreach ($records as $record) {
            $recordNumber++;
            $latitude = $record[$latitudeColumn];
            $longitude = $record[$longitudeColumn];
            if (!is_numeric($latitude) || !is_numeric($longitude)
                || (float) $latitude < -90 || (float) $latitude > 90
                || (float) $longitude < -180 || (float) $longitude > 180) {
                continue;
            }

            $label = isset($record['Nama']) && $record['Nama'] !== ''
                ? (string) $record['Nama']
                : 'Titik ' . ($mapPointCount + 1);
            $popup = [];
            foreach ($columns as $column) {
                $field = $column['Field'];
                if (($imageColumn && $field === $imageColumn['Field'])
                    || $field === $latitudeColumn || $field === $longitudeColumn
                    || !isset($record[$field]) || $record[$field] === '') {
                    continue;
                }
                $popup[] = [
                    'label' => getColumnLabel($field),
                    'value' => $field === $sequentialIdColumn
                        ? (string) $recordNumber
                        : (string) $record[$field],
                ];
            }
            $mapPoints[] = [
                'latitude' => (float) $latitude,
                'longitude' => (float) $longitude,
                'label' => $label,
                'popup' => $popup,
                'imageUrl' => $imageColumn
                    ? getImageDisplayUrl($record[$imageColumn['Field']])
                    : '',
            ];
            $mapPointCount++;
        }
    }
} catch (Throwable $exception) {
    $error = $exception->getMessage();
}

$mapPointsJson = json_encode(
    $mapPoints,
    JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE
);
if ($mapPointsJson === false) {
    $mapPointsJson = '[]';
    $error = 'Data titik tidak dapat ditampilkan pada peta.';
}

require __DIR__ . '/includes/index-view.php';
