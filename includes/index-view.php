<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Peta Web GIS - Sebaran Fasilitas D.I. Yogyakarta</title>
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" crossorigin="anonymous">
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
    <link rel="stylesheet" href="https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css">
    <link rel="stylesheet" href="assets/css/index.css">

</head>
<body>
<header class="site-header">
    <nav class="navbar navbar-expand-xxl bg-white border-bottom" aria-label="Menu peta">
        <div class="container-fluid px-3 px-lg-4">
            <a class="navbar-brand brand d-flex align-items-center gap-2" href="index.php">
                <img class="brand-logo" src="images/gis-globe-pin-map-logo.png" alt="">
                <span class="brand-title">
                    <strong>Peta Web GIS</strong>
                    <span>Sebaran Fasilitas D.I. Yogyakarta</span>
                </span>
            </a>
            <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#nav-items" aria-controls="nav-items" aria-expanded="false" aria-label="Buka menu">
                <span class="navbar-toggler-icon"></span>
            </button>
            <div class="collapse navbar-collapse" id="nav-items">
                <div class="navbar-nav ms-auto align-items-xxl-center gap-2 py-3 py-xxl-0">
                    <a class="btn btn-primary btn-sm text-nowrap" href="input/input.php">+ Tambah Data</a>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="measure-tool" type="button">Ukur Jarak</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="route-tool" type="button">Cari Rute</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="survey-route-tool" type="button">Rute Survei</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="tracking-tool" type="button">Tracking GPS</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="waypoint-tool" type="button">Tambah Waypoint</button>
                    <a class="btn btn-outline-secondary btn-sm text-nowrap" href="survey.php">Survei Lapangan</a>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="import-tool" type="button">Impor Layer</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="geoserver-tool" type="button">GeoServer WMS</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="legend-tool" type="button" aria-expanded="false">Legenda</button>
                    <button class="btn btn-outline-secondary btn-sm text-nowrap" id="profile-tool" type="button">Profil Pembuat</button>
                </div>
            </div>
        </div>
    </nav>
</header>

<?php if ($message !== ''): ?>
    <div class="notice message"><?php echo escapeHtml($message); ?></div>
<?php endif; ?>
<?php if ($error !== ''): ?>
    <div class="notice error">Terjadi kesalahan: <?php echo escapeHtml($error); ?></div>
<?php endif; ?>

<main>
    <section class="map-wrap" aria-label="Peta interaktif">
        <div id="map"></div>
        <aside class="map-legend" id="map-legend" hidden>
            <h2>Legenda Peta</h2>
            <div class="legend-item"><span class="legend-swatch point"></span><span>Titik fasilitas dari GeoServer BGN</span></div>
            <div class="legend-item"><span class="legend-swatch"></span><span>Poligon/persegi panjang gambar</span></div>
            <div class="legend-item"><span class="legend-swatch route"></span><span>Rute jalan hasil pencarian</span></div>
            <div class="legend-item"><span class="legend-swatch measure"></span><span>Garis ukur jarak</span></div>
            <div id="imported-legend"></div>
            <div id="geoserver-legend"></div>
        </aside>
        <div class="map-status" id="map-status" role="status" aria-live="polite">
            Memuat peta dan data titik...
        </div>
    </section>

    <section class="activity-panel" id="activity-panel" hidden aria-labelledby="activity-title">
        <h2 id="activity-title">Tracking &amp; Aktivitas</h2>
        <p class="activity-warning">Aktivitas yang disimpan dapat dilihat oleh semua pengguna situs. Tracking hanya aktif setelah Anda menekan Mulai dan memberikan izin lokasi. Pastikan Anda nyaman membagikan rute sebelum menyimpan.</p>
        <div class="activity-controls">
            <label class="activity-field" for="activity-name">Nama aktivitas
                <input id="activity-name" type="text" maxlength="120" placeholder="Contoh: Lari pagi">
            </label>
            <label class="activity-field" for="activity-type">Jenis
                <select id="activity-type">
                    <option value="Lari">Lari</option>
                    <option value="Jalan kaki">Jalan kaki</option>
                    <option value="Bersepeda">Bersepeda</option>
                </select>
            </label>
            <button class="button primary" id="start-tracking" type="button">Mulai</button>
            <button class="button secondary" id="pause-tracking" type="button" hidden>Jeda</button>
            <button class="button secondary" id="resume-tracking" type="button" hidden>Lanjutkan</button>
            <button class="button danger" id="finish-tracking" type="button" hidden>Selesai &amp; Simpan</button>
            <button class="button secondary" id="discard-tracking" type="button" hidden>Buang</button>
        </div>
        <div class="activity-stats" aria-label="Statistik aktivitas saat ini">
            <div class="activity-stat"><span>Jarak</span><strong id="track-distance">0 m</strong></div>
            <div class="activity-stat"><span>Durasi</span><strong id="track-duration">00:00:00</strong></div>
            <div class="activity-stat"><span id="track-pace-label">Pace</span><strong id="track-pace">—</strong></div>
            <div class="activity-stat"><span>Titik GPS</span><strong id="track-point-count">0</strong></div>
        </div>
        <p class="activity-status" id="tracking-status" role="status" aria-live="polite">Siap memulai. Perlu izin lokasi perangkat.</p>
        <h3>Aktivitas tersimpan (maks. 100 terbaru)</h3>
        <ul class="activity-history" id="activity-history"><li>Memuat aktivitas...</li></ul>
    </section>

    <details class="records">
        <summary>Daftar Data (<?php echo count($records); ?>)</summary>
        <div class="records-content">
            <?php if (!$error): ?>
                <?php if ($columns): ?>
                    <div class="table-wrap">
                        <table>
                            <thead>
                            <tr>
                                <?php foreach ($columns as $column): ?>
                                    <th><?php echo escapeHtml(getColumnLabel($column['Field'])); ?></th>
                                <?php endforeach; ?>
                                <th>Aksi</th>
                            </tr>
                            </thead>
                            <tbody>
                            <?php if (!$records): ?>
                                <tr><td class="empty" colspan="<?php echo count($columns) + 1; ?>">Belum ada data.</td></tr>
                            <?php else: ?>
                                <?php $displayId = 0; ?>
                                <?php foreach ($records as $record): ?>
                                    <?php
                                    $displayId++;
                                    $keyParameters = [];
                                    foreach ($primaryColumns as $primaryColumn) {
                                        $keyParameters['key[' . $primaryColumn . ']'] = $record[$primaryColumn];
                                    }
                                    $editUrl = 'edit/edit.php?' . http_build_query($keyParameters);
                                    ?>
                                    <tr>
                                        <?php foreach ($columns as $column): ?>
                                            <?php if ($imageColumn && $column['Field'] === $imageColumn['Field']): ?>
                                                <?php $imageUrl = getImageDisplayUrl($record[$column['Field']]); ?>
                                                <td>
                                                    <?php if ($imageUrl !== ''): ?>
                                                        <img class="image-thumb" src="<?php echo escapeHtml($imageUrl); ?>" alt="Gambar data" loading="lazy">
                                                    <?php elseif (!empty($record[$column['Field']])): ?>
                                                        Tautan gambar tidak valid
                                                    <?php else: ?>
                                                        Belum ada gambar
                                                    <?php endif; ?>
                                                </td>
                                            <?php elseif ($column['Field'] === $sequentialIdColumn): ?>
                                                <td><?php echo $displayId; ?></td>
                                            <?php else: ?>
                                                <td><?php echo escapeHtml($record[$column['Field']]); ?></td>
                                            <?php endif; ?>
                                        <?php endforeach; ?>
                                        <td class="actions">
                                            <a class="button secondary" href="<?php echo escapeHtml($editUrl); ?>">Edit</a>
                                            <form action="delete.php" method="post" onsubmit="return confirm('Yakin ingin menghapus data ini?');">
                                                <input type="hidden" name="action" value="delete">
                                                <?php foreach ($primaryColumns as $primaryColumn): ?>
                                                    <input type="hidden" name="key[<?php echo escapeHtml($primaryColumn); ?>]" value="<?php echo escapeHtml($record[$primaryColumn]); ?>">
                                                <?php endforeach; ?>
                                                <button class="button danger" type="submit">Hapus</button>
                                            </form>
                                        </td>
                                    </tr>
                                <?php endforeach; ?>
                            <?php endif; ?>
                            </tbody>
                        </table>
                    </div>
                <?php endif; ?>
            <?php else: ?>
                <p>Daftar data tidak dapat dimuat.</p>
            <?php endif; ?>
        </div>
    </details>
</main>

<dialog class="app-dialog" id="import-modal" aria-labelledby="import-title">
    <div class="app-dialog-content">
        <h2 id="import-title">Impor Data Spasial</h2>
        <p class="import-help">Format yang didukung: GeoJSON, CSV, ZIP shapefile, KML, KMZ, GPX, dan GeoTIFF. Layer vektor disimpan di database (maksimal 5 MB setelah konversi); file GeoTIFF maksimum 25 MB juga disimpan di server.</p>
        <form class="import-form" id="import-form">
            <label for="layer-name">Nama layer
                <input id="layer-name" name="name" type="text" maxlength="120" required>
            </label>
            <label for="layer-file">Pilih file
                <input id="layer-file" name="file" type="file" accept=".geojson,.json,.csv,.zip,.kml,.kmz,.gpx,.tif,.tiff,application/geo+json,application/json,text/csv,application/zip,application/vnd.google-earth.kml+xml,application/gpx+xml,image/tiff" required>
            </label>
            <p class="modal-status" id="import-status" role="status" aria-live="polite"></p>
            <div class="modal-actions">
                <button class="button secondary" id="close-import" type="button">Tutup</button>
                <button class="button primary" id="save-import" type="submit">Impor dan Simpan</button>
            </div>
        </form>
        <h3>Layer tersimpan</h3>
        <ul class="import-layer-list" id="import-layer-list"><li>Memuat layer...</li></ul>
        <h3>GeoTIFF tersimpan</h3>
        <ul class="import-layer-list" id="raster-list"><li>Memuat raster...</li></ul>
        <div class="format-actions">
            <button class="button secondary" id="export-geojson" type="button">Ekspor data GeoJSON</button>
            <button class="button secondary" id="export-kml" type="button">Ekspor data KML</button>
            <button class="button secondary" id="export-kmz" type="button">Ekspor data KMZ</button>
            <button class="button secondary" id="export-gpx" type="button">Ekspor waypoint/rute GPX</button>
        </div>
    </div>
</dialog>

<dialog class="app-dialog" id="geoserver-modal" aria-labelledby="geoserver-title">
    <div class="app-dialog-content">
        <h2 id="geoserver-title">Tampilkan Layer GeoServer</h2>
        <p class="import-help">Layer GeoServer Jalan, Wonosobo, dan sebaran fasilitas BGN dari database bgn_wsb sudah tersedia otomatis. Anda juga dapat menambahkan WMS lain dengan URL layanan dan nama layer (workspace:nama_layer); tambahan disimpan di browser ini.</p>
        <form class="import-form geoserver-form" id="geoserver-form">
            <label for="geoserver-url">URL layanan WMS
                <input id="geoserver-url" type="url" maxlength="2048" placeholder="http://localhost:8080/geoserver/wisata/wms" required>
            </label>
            <label for="geoserver-layer-name">Nama layer (workspace:layer)
                <input id="geoserver-layer-name" type="text" maxlength="255" placeholder="wisata:fasilitas" required>
            </label>
            <label for="geoserver-display-name">Nama tampilan di peta
                <input id="geoserver-display-name" type="text" maxlength="120" placeholder="Fasilitas wisata" required>
            </label>
            <p class="modal-status" id="geoserver-status" role="status" aria-live="polite"></p>
            <div class="modal-actions">
                <button class="button secondary" id="close-geoserver" type="button">Tutup</button>
                <button class="button primary" type="submit">Tampilkan Layer</button>
            </div>
        </form>
        <h3>Layer GeoServer tersedia di peta ini</h3>
        <ul class="import-layer-list" id="geoserver-layer-list"><li>Belum ada layer GeoServer.</li></ul>
    </div>
</dialog>

<dialog class="app-dialog" id="waypoint-modal" aria-labelledby="waypoint-title">
    <div class="app-dialog-content">
        <h2 id="waypoint-title">Tambah Waypoint</h2>
        <p class="import-help">Pilih lokasi dengan klik pada peta atau ambil posisi GPS perangkat. Titik dapat diberi nama dan catatan serta disimpan agar tersedia pada kunjungan berikutnya.</p>
        <form class="import-form" id="waypoint-form">
            <p class="waypoint-coordinates" id="waypoint-coordinates">Pilih lokasi pada peta.</p>
            <button class="button secondary" id="waypoint-gps" type="button">Gunakan lokasi GPS saya</button>
            <label for="waypoint-name">Nama waypoint
                <input id="waypoint-name" type="text" maxlength="120" required>
            </label>
            <label for="waypoint-notes">Catatan
                <textarea id="waypoint-notes" maxlength="1000" rows="3"></textarea>
            </label>
            <p class="modal-status" id="waypoint-status" role="status" aria-live="polite"></p>
            <div class="modal-actions">
                <button class="button secondary" id="close-waypoint" type="button">Tutup</button>
                <button class="button primary" id="save-waypoint" type="submit">Simpan Waypoint</button>
            </div>
        </form>
        <h3>Waypoint tersimpan</h3>
        <ul class="import-layer-list" id="waypoint-list"><li>Memuat waypoint...</li></ul>
    </div>
</dialog>

<dialog class="app-dialog survey-route-dialog" id="survey-route-modal" aria-labelledby="survey-route-title">
    <div class="app-dialog-content">
        <h2 id="survey-route-title">Perencanaan Rute Survei</h2>
        <p class="import-help">Unggah KML/KMZ yang berisi titik survei, pilih titik awal dengan klik peta, lalu bandingkan urutan terdekat dan terjauh. Rute kendaraan dihitung melalui jalan OpenStreetMap dengan OSRM; estimasi tidak mencakup lalu lintas langsung atau kondisi jalan terkini.</p>
        <form class="import-form" id="survey-route-form">
            <label for="survey-route-file">File titik survei (KML/KMZ)
                <input id="survey-route-file" type="file" accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz" required>
            </label>
            <p class="modal-status" id="survey-route-points" role="status" aria-live="polite">Belum ada file titik yang dipilih.</p>
            <div class="survey-route-origin">
                <span id="survey-route-origin">Titik awal belum dipilih.</span>
                <button class="button secondary" id="survey-route-pick-origin" type="button" disabled>Pilih titik awal di peta</button>
            </div>
            <p class="modal-status" id="survey-route-status" role="status" aria-live="polite"></p>
            <div class="survey-route-results" id="survey-route-results" aria-live="polite"></div>
            <div class="modal-actions">
                <button class="button secondary" id="close-survey-route" type="button">Tutup</button>
                <button class="button primary" id="calculate-survey-routes" type="submit" disabled>Bandingkan Rute</button>
            </div>
        </form>
    </div>
</dialog>

<dialog class="app-dialog" id="profile-modal" aria-labelledby="profile-title">
    <div class="app-dialog-content">
        <h2 id="profile-title">Profil Pembuat</h2>
        <p class="profile-name">Ruli Ardiansah</p>
        <p class="profile-details">Program Studi Sarjana Terapan Sistem Informasi Geografis</p>
        <div class="modal-actions">
            <button class="button primary" id="close-profile" type="button">Tutup</button>
        </div>
    </div>
</dialog>

<!-- [LEAFLET] Memuat pustaka Leaflet sebelum kode peta dijalankan. -->
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script src="https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js"></script>
<script src="https://unpkg.com/shpjs@latest/dist/shp.min.js"></script>
<script src="https://unpkg.com/@tmcw/togeojson@5.8.1/dist/togeojson.umd.js"></script>
<script src="https://unpkg.com/jszip@3.10.1/dist/jszip.min.js"></script>
<script src="https://unpkg.com/georaster@1.6.0/dist/georaster.browser.bundle.min.js"></script>
<script src="https://unpkg.com/georaster-layer-for-leaflet@3.10.0/dist/georaster-layer-for-leaflet.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js" integrity="sha384-YvpcrYf0tY3lHB60NNkmXc5s9fDVZLESaAA55NDzOxhy9GkcIdslK1eN7N6jIeHz" crossorigin="anonymous"></script>
<script>window.databasePoints = <?php echo $mapPointsJson; ?>; window.databasePointCount = <?php echo $mapPointCount; ?>; window.hasCoordinateColumns = <?php echo $latitudeColumn && $longitudeColumn ? 'true' : 'false'; ?>;</script>
<script src="assets/js/index.js"></script>
</body>
</html>
