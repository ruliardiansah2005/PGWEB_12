    (function () {
        'use strict';

        var status = document.getElementById('map-status');
        var databasePoints = window.databasePoints;

        // [LEAFLET] Inisialisasi peta, layer dasar, kontrol layer, dan pane urutan tampilan.
        var map = L.map('map').setView([-7.677567, 110.406899], 12);
        var imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            attribution: 'Tiles &copy; Esri',
            maxZoom: 19
        });
        var street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors',
            maxZoom: 19
        });
        imagery.addTo(map);
        var layerControl = L.control.layers({'Esri Imagery': imagery, 'OpenStreetMap': street}, null, {collapsed: true}).addTo(map);
        var legendControl = L.control({position: 'topright'});
        legendControl.onAdd = function () {
            var container = L.DomUtil.create('div', 'map-legend-control');
            var toggle = L.DomUtil.create('button', 'map-legend-toggle', container);
            toggle.type = 'button';
            toggle.id = 'map-legend-toggle';
            toggle.textContent = 'Legenda';
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('aria-controls', 'map-legend');
            container.appendChild(document.getElementById('map-legend'));
            L.DomEvent.disableClickPropagation(container);
            L.DomEvent.disableScrollPropagation(container);
            toggle.addEventListener('click', toggleMapLegend);
            return container;
        };
        legendControl.addTo(map);
        L.control.scale({maxWidth: 150, position: 'bottomright'}).addTo(map);
        map.createPane('geoserver-background').style.zIndex = '250';
        map.createPane('geoserver-overlay').style.zIndex = '450';
        map.createPane('facility-markers').style.zIndex = '650';

        var waypointGroup = L.featureGroup().addTo(map);
        var databaseFacilityMarkers = L.featureGroup();
        var waypointRecords = [];
        var rasterLayers = [];
        var pendingWaypointLocation = null;
        var waypointLayerList = document.getElementById('waypoint-list');
        var waypointModal = document.getElementById('waypoint-modal');
        var waypointStatus = document.getElementById('waypoint-status');
        function renderWaypoints() {
            waypointGroup.clearLayers();
            waypointLayerList.replaceChildren();
            if (!waypointRecords.length) {
                var empty = document.createElement('li');
                empty.textContent = 'Belum ada waypoint tersimpan.';
                waypointLayerList.appendChild(empty);
                return;
            }
            waypointRecords.forEach(function (waypoint) {
                var marker = L.marker([waypoint.latitude, waypoint.longitude]);
                var popup = document.createElement('div');
                var heading = document.createElement('strong');
                heading.textContent = waypoint.name;
                popup.appendChild(heading);
                if (waypoint.notes) {
                    var note = document.createElement('div');
                    note.className = 'popup-row';
                    note.textContent = waypoint.notes;
                    popup.appendChild(note);
                }
                marker.bindPopup(popup).addTo(waypointGroup);

                var row = document.createElement('li');
                var label = document.createElement('span');
                label.textContent = waypoint.name + ' · ' + Number(waypoint.latitude).toFixed(5)
                    + ', ' + Number(waypoint.longitude).toFixed(5);
                var remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'button danger';
                remove.textContent = 'Hapus';
                remove.addEventListener('click', function () {
                    if (!window.confirm('Hapus waypoint "' + waypoint.name + '"?')) {
                        return;
                    }
                    remove.disabled = true;
                    fetch('waypoints.php', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({action: 'delete', id: waypoint.id})
                    }).then(function (response) {
                        return response.json().then(function (payload) {
                            if (!response.ok) {
                                throw new Error(payload.error || 'Waypoint gagal dihapus.');
                            }
                            waypointRecords = waypointRecords.filter(function (item) {
                                return item.id !== waypoint.id;
                            });
                            renderWaypoints();
                            setStatus(payload.message, false);
                        });
                    }).catch(function (error) {
                        remove.disabled = false;
                        setStatus(error.message, true);
                    });
                });
                row.appendChild(label);
                row.appendChild(remove);
                waypointLayerList.appendChild(row);
            });
        }
        function loadWaypoints() {
            fetch('waypoints.php').then(function (response) {
                return response.json().then(function (payload) {
                    if (!response.ok || !Array.isArray(payload.waypoints)) {
                        throw new Error(payload.error || 'Daftar waypoint tidak valid.');
                    }
                    waypointRecords = payload.waypoints;
                    renderWaypoints();
                });
            }).catch(function (error) {
                waypointLayerList.replaceChildren();
                var failure = document.createElement('li');
                failure.textContent = 'Waypoint gagal dimuat: ' + error.message;
                waypointLayerList.appendChild(failure);
                setStatus(error.message, true);
            });
        }
        loadWaypoints();
        var importedLayers = [];
        var importedLegend = document.getElementById('imported-legend');
        var importedLayerList = document.getElementById('import-layer-list');
        var rasterList = document.getElementById('raster-list');
        var layerColors = ['#7c3aed', '#ea580c', '#0891b2', '#be123c', '#4d7c0f'];
        function downloadTextFile(filename, content, mimeType) {
            downloadBlobFile(filename, new Blob([content], {type: mimeType}));
        }
        function downloadBlobFile(filename, blob) {
            var link = document.createElement('a');
            var url = URL.createObjectURL(blob);
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        }
        async function exportFieldData(format) {
            if (!waypointRecords.length && !importedLayers.length
                && !(drawnItems && drawnItems.getLayers().length)
                && !(activityRecords && activityRecords.length)) {
                setStatus('Belum ada waypoint, layer, atau rute untuk diekspor.', true);
                return;
            }
            function xmlEscape(value) {
                return String(value).replace(/[&<>"']/g, function (character) {
                    return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[character];
                });
            }
            var features = [];
            importedLayers.forEach(function (item) {
                item.geojson.features.forEach(function (feature) {
                    var copy = JSON.parse(JSON.stringify(feature));
                    copy.properties = Object.assign({}, copy.properties || {}, {layer_name: item.name});
                    features.push(copy);
                });
            });
            waypointRecords.forEach(function (waypoint) {
                features.push({
                    type: 'Feature',
                    properties: {name: waypoint.name, notes: waypoint.notes, layer_name: 'Waypoints'},
                    geometry: {type: 'Point', coordinates: [waypoint.longitude, waypoint.latitude]}
                });
            });
            if (drawnItems) {
                drawnItems.toGeoJSON().features.forEach(function (feature) {
                    var copy = JSON.parse(JSON.stringify(feature));
                    copy.properties = Object.assign({}, copy.properties || {}, {layer_name: 'Objek gambar'});
                    features.push(copy);
                });
            }
            if (activityRecords) {
                activityRecords.forEach(function (activity) {
                    if (activity.route && activity.route.geometry) {
                        var copy = JSON.parse(JSON.stringify(activity.route));
                        copy.properties = Object.assign({}, copy.properties || {}, {
                            name: activity.name,
                            layer_name: 'Aktivitas ' + activity.type
                        });
                        features.push(copy);
                    }
                });
            }
            if (format === 'geojson') {
                var geojson = {
                    type: 'FeatureCollection',
                    features: features
                };
                downloadTextFile('field-data.geojson', JSON.stringify(geojson, null, 2), 'application/geo+json');
            } else if (format === 'kml' || format === 'kmz') {
                function kmlCoordinates(coordinates) {
                    return coordinates.map(function (coordinate) {
                        return xmlEscape(coordinate[0]) + ',' + xmlEscape(coordinate[1])
                            + ',' + xmlEscape(coordinate[2] || 0);
                    }).join(' ');
                }
                function kmlGeometry(geometry) {
                    if (!geometry) return '';
                    if (geometry.type === 'Point') {
                        return '<Point><coordinates>' + kmlCoordinates([geometry.coordinates]) + '</coordinates></Point>';
                    }
                    if (geometry.type === 'MultiPoint') {
                        return '<MultiGeometry>' + geometry.coordinates.map(function (point) {
                            return kmlGeometry({type: 'Point', coordinates: point});
                        }).join('') + '</MultiGeometry>';
                    }
                    if (geometry.type === 'LineString') {
                        return '<LineString><coordinates>' + kmlCoordinates(geometry.coordinates) + '</coordinates></LineString>';
                    }
                    if (geometry.type === 'MultiLineString') {
                        return '<MultiGeometry>' + geometry.coordinates.map(function (line) {
                            return kmlGeometry({type: 'LineString', coordinates: line});
                        }).join('') + '</MultiGeometry>';
                    }
                    if (geometry.type === 'Polygon') {
                        var rings = geometry.coordinates.map(function (ring, index) {
                            return '<' + (index === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs')
                                + '><LinearRing><coordinates>' + kmlCoordinates(ring) + '</coordinates></LinearRing></'
                                + (index === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs') + '>';
                        }).join('');
                        return '<Polygon>' + rings + '</Polygon>';
                    }
                    if (geometry.type === 'MultiPolygon') {
                        return '<MultiGeometry>' + geometry.coordinates.map(function (polygon) {
                            return kmlGeometry({type: 'Polygon', coordinates: polygon});
                        }).join('') + '</MultiGeometry>';
                    }
                    if (geometry.type === 'GeometryCollection') {
                        return '<MultiGeometry>' + geometry.geometries.map(kmlGeometry).join('') + '</MultiGeometry>';
                    }
                    return '';
                }
                var placemarks = features.map(function (feature) {
                    var properties = feature.properties || {};
                    var name = properties.name || properties.Name || properties.layer_name || 'Fitur';
                    var description = properties.notes || properties.description || '';
                    return '<Placemark><name>' + xmlEscape(name) + '</name><description>'
                        + xmlEscape(description) + '</description>' + kmlGeometry(feature.geometry) + '</Placemark>';
                }).join('');
                var kml = '<?xml version="1.0" encoding="UTF-8"?>'
                    + '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' + placemarks
                    + '</Document></kml>';
                if (format === 'kmz') {
                    if (!window.JSZip) {
                        setStatus('Pustaka kompresi KMZ gagal dimuat.', true);
                        return;
                    }
                    var archive = new window.JSZip();
                    archive.file('doc.kml', kml);
                    downloadBlobFile('field-data.kmz', await archive.generateAsync({type: 'blob'}));
                } else {
                    downloadTextFile('field-data.kml', kml, 'application/vnd.google-earth.kml+xml');
                }
            } else {
                var pointsXml = waypointRecords.map(function (waypoint) {
                    return '<wpt lat="' + Number(waypoint.latitude) + '" lon="' + Number(waypoint.longitude)
                        + '"><name>' + xmlEscape(waypoint.name) + '</name><desc>'
                        + xmlEscape(waypoint.notes || '') + '</desc></wpt>';
                }).join('');
                var tracksXml = features.map(function (feature) {
                    var geometry = feature.geometry;
                    if (!geometry || !['LineString', 'MultiLineString'].includes(geometry.type)) {
                        return '';
                    }
                    var flatCoordinates = geometry.type === 'LineString'
                        ? geometry.coordinates
                        : geometry.coordinates.reduce(function (all, line) { return all.concat(line); }, []);
                    var trackPoints = flatCoordinates.map(function (coordinate) {
                        return '<trkpt lat="' + xmlEscape(coordinate[1]) + '" lon="'
                            + xmlEscape(coordinate[0]) + '"></trkpt>';
                    }).join('');
                    var name = feature.properties && (feature.properties.name || feature.properties.layer_name)
                        ? feature.properties.name || feature.properties.layer_name
                        : 'Rute';
                    return '<trk><name>' + xmlEscape(name) + '</name><trkseg>'
                        + trackPoints + '</trkseg></trk>';
                }).join('');
                downloadTextFile('field-data.gpx', '<?xml version="1.0" encoding="UTF-8"?>'
                    + '<gpx version="1.1" creator="Web GIS" xmlns="http://www.topografix.com/GPX/1/1">'
                    + pointsXml + tracksXml + '</gpx>', 'application/gpx+xml');
            }
            setStatus('Data lapangan berhasil diekspor ke ' + format.toUpperCase() + '.', false);
        }
        ['geojson', 'kml', 'kmz', 'gpx'].forEach(function (format) {
            document.getElementById('export-' + format).addEventListener('click', function () {
                exportFieldData(format).catch(function (error) {
                    setStatus('Ekspor ' + format.toUpperCase() + ' gagal: ' + error.message, true);
                });
            });
        });
        function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, function (character) {
                return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
            });
        }
        function normalizeGeoJson(data) {
            var features = [];
            function append(value) {
                if (!value || typeof value !== 'object') {
                    throw new Error('Struktur GeoJSON tidak dikenali.');
                }
                if (value.type === 'FeatureCollection' && Array.isArray(value.features)) {
                    features = features.concat(value.features);
                } else if (value.type === 'Feature' && value.geometry) {
                    features.push(value);
                } else if (typeof value.type === 'string' && value.coordinates) {
                    features.push({type: 'Feature', properties: {}, geometry: value});
                } else {
                    throw new Error('File harus berisi fitur GeoJSON yang valid.');
                }
            }
            if (Array.isArray(data)) {
                data.forEach(append);
            } else if (data && data.type) {
                append(data);
            } else if (data && typeof data === 'object') {
                Object.keys(data).forEach(function (key) { append(data[key]); });
            } else {
                throw new Error('Data spasial kosong atau tidak valid.');
            }
            if (!features.length) {
                throw new Error('Tidak ada fitur spasial yang dapat ditampilkan.');
            }
            return {type: 'FeatureCollection', features: features};
        }
        function addImportedLayer(layerInfo) {
            var color = layerColors[importedLayers.length % layerColors.length];
            var geoLayer = L.geoJSON(layerInfo.geojson, {
                style: function () {
                    return {color: color, weight: 2, fillColor: color, fillOpacity: 0.2};
                },
                pointToLayer: function (feature, latlng) {
                    return L.circleMarker(latlng, {
                        radius: 7, color: color, weight: 2, fillColor: color, fillOpacity: 0.8
                    });
                },
                onEachFeature: function (feature, featureLayer) {
                    var properties = feature.properties || {};
                    var content = document.createElement('div');
                    var heading = document.createElement('strong');
                    heading.textContent = layerInfo.name;
                    content.appendChild(heading);
                    Object.keys(properties).slice(0, 20).forEach(function (key) {
                        var row = document.createElement('div');
                        row.className = 'popup-row';
                        var label = document.createElement('strong');
                        label.textContent = key + ': ';
                        row.appendChild(label);
                        row.appendChild(document.createTextNode(String(properties[key] === null ? '' : properties[key])));
                        content.appendChild(row);
                    });
                    featureLayer.bindPopup(content);
                }
            });
            if (!geoLayer.getLayers().length) {
                throw new Error('Layer tidak memiliki geometri yang dapat ditampilkan.');
            }
            var item = {
                id: layerInfo.id,
                name: layerInfo.name,
                color: color,
                geojson: layerInfo.geojson,
                layer: geoLayer
            };
            importedLayers.push(item);
            layerControl.addOverlay(geoLayer, escapeHtml(item.name));
            geoLayer.addTo(map);
            renderImportedLayers();
        }
        function renderImportedLayers() {
            importedLayerList.replaceChildren();
            importedLegend.replaceChildren();
            if (!importedLayers.length) {
                var empty = document.createElement('li');
                empty.textContent = 'Belum ada layer impor tersimpan.';
                importedLayerList.appendChild(empty);
                return;
            }
            importedLayers.forEach(function (item) {
                var row = document.createElement('li');
                var name = document.createElement('span');
                name.textContent = item.name;
                var remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'button danger';
                remove.textContent = 'Hapus';
                remove.addEventListener('click', function () {
                    if (!window.confirm('Hapus layer "' + item.name + '" dari database?')) {
                        return;
                    }
                    remove.disabled = true;
                    fetch('layers.php', {
                        method: 'POST',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({action: 'delete', id: item.id})
                    }).then(function (response) {
                        return response.json().then(function (payload) {
                            if (!response.ok) {
                                throw new Error(payload.error || 'Layer gagal dihapus.');
                            }
                            map.removeLayer(item.layer);
                            layerControl.removeLayer(item.layer);
                            importedLayers = importedLayers.filter(function (candidate) {
                                return candidate.id !== item.id;
                            });
                            renderImportedLayers();
                            setStatus(payload.message, false);
                        });
                    }).catch(function (error) {
                        remove.disabled = false;
                        setStatus(error.message, true);
                    });
                });
                row.appendChild(name);
                row.appendChild(remove);
                importedLayerList.appendChild(row);

                var legendRow = document.createElement('div');
                legendRow.className = 'legend-item';
                var swatch = document.createElement('span');
                swatch.className = 'legend-swatch';
                swatch.style.borderColor = item.color;
                swatch.style.backgroundColor = item.color + '33';
                var legendName = document.createElement('span');
                legendName.textContent = item.name;
                legendRow.appendChild(swatch);
                legendRow.appendChild(legendName);
                importedLegend.appendChild(legendRow);
            });
        }
        function loadImportedLayers() {
            fetch('layers.php').then(function (response) {
                return response.json().then(function (payload) {
                    if (!response.ok) {
                        throw new Error(payload.error || 'Layer tersimpan tidak dapat dimuat.');
                    }
                    if (!Array.isArray(payload.layers)) {
                        throw new Error('Respons daftar layer tidak valid.');
                    }
                    payload.layers.forEach(addImportedLayer);
                    renderImportedLayers();
                });
            }).catch(function (error) {
                importedLayerList.replaceChildren();
                var failure = document.createElement('li');
                failure.textContent = error.message;
                importedLayerList.appendChild(failure);
                setStatus('Layer database gagal dimuat: ' + error.message, true);
            });
        }
        renderImportedLayers();

        var drawnItems = new L.FeatureGroup().addTo(map);
        var storageKey = 'pgweb9-drawn-features';
        function setStatus(message, isError) {
            status.textContent = message;
            status.style.color = isError ? '#991b1b' : '#475569';
        }
        function renderDatabaseFacilityMarkers() {
            databaseFacilityMarkers.clearLayers();
            databasePoints.forEach(function (point) {
                var marker = L.circleMarker([point.latitude, point.longitude], {
                    pane: 'facility-markers',
                    radius: 8,
                    color: '#fff',
                    weight: 2,
                    fillColor: '#2563eb',
                    fillOpacity: 0.95,
                    className: 'facility-point-marker'
                });
                var content = document.createElement('div');
                var heading = document.createElement('h3');
                heading.className = 'popup-title';
                heading.textContent = point.label;
                content.appendChild(heading);
                if (point.imageUrl) {
                    var image = document.createElement('img');
                    image.className = 'popup-image';
                    image.src = point.imageUrl;
                    image.alt = 'Foto ' + point.label;
                    image.addEventListener('error', function () {
                        image.remove();
                    });
                    content.appendChild(image);
                }
                point.popup.forEach(function (item) {
                    var row = document.createElement('div');
                    var label = document.createElement('strong');
                    label.textContent = item.label + ': ';
                    row.className = 'popup-row';
                    row.appendChild(label);
                    row.appendChild(document.createTextNode(item.value));
                    content.appendChild(row);
                });
                var locationRow = document.createElement('div');
                var locationLabel = document.createElement('strong');
                locationLabel.textContent = 'Lokasi: ';
                locationRow.className = 'popup-row';
                locationRow.appendChild(locationLabel);
                locationRow.appendChild(document.createTextNode(
                    'Latitude ' + Number(point.latitude).toFixed(7)
                    + ', Longitude ' + Number(point.longitude).toFixed(7)
                ));
                content.appendChild(locationRow);

                marker.bindTooltip(point.label, {direction: 'top', offset: [0, -8]});
                marker.bindPopup(content);
                marker.on('mouseover', function () {
                    this.setStyle({radius: 10});
                });
                marker.on('mouseout', function () {
                    this.setStyle({radius: 8});
                });
                marker.addTo(databaseFacilityMarkers);
            });
        }
        // [GEOSERVER] URL layanan WMS dan nama layer bawaan; sesuaikan dengan publikasi GeoServer.
        var geoserverStorageKey = 'pgweb9-geoserver-wms';
        var geoserverDefaultConfigs = [
            {
                url: 'http://localhost:8080/geoserver/pgweb_tes/wms',
                layer: 'pgweb_tes:jalan',
                name: 'Jalan'
            },
            {
                url: 'http://localhost:8080/geoserver/pgweb_tes/wms',
                layer: 'pgweb_tes:fixx',
                name: 'Wonosobo'
            },
            {
                url: 'http://localhost:8080/geoserver/pgweb_12/wms',
                layer: 'pgweb_12:nama_fasilitas',
                name: 'Sebaran Fasilitas BGN',
                visibleByDefault: false,
                bounds: [[-7.805831, 110.34334], [-7.7504, 110.4181]]
            }
        ];
        var geoserverLayers = [];
        var geoserverModal = document.getElementById('geoserver-modal');
        var geoserverForm = document.getElementById('geoserver-form');
        var geoserverStatus = document.getElementById('geoserver-status');
        var geoserverLayerList = document.getElementById('geoserver-layer-list');
        var geoserverLegend = document.getElementById('geoserver-legend');
        function setGeoServerStatus(message, isError) {
            geoserverStatus.textContent = message;
            geoserverStatus.classList.toggle('error-text', !!isError);
            geoserverStatus.classList.toggle('success-text', !isError);
        }
        function isValidGeoServerConfig(config) {
            if (!config || typeof config.url !== 'string' || typeof config.layer !== 'string'
                || typeof config.name !== 'string' || config.name.trim() === ''
                || config.layer.trim() === '' || config.name.length > 120 || config.layer.length > 255) {
                return false;
            }
            try {
                var url = new URL(config.url);
                return (url.protocol === 'http:' || url.protocol === 'https:')
                    && url.username === '' && url.password === '';
            } catch (error) {
                return false;
            }
        }
        function escapeLeafletLabel(value) {
            return String(value).replace(/[&<>"']/g, function (character) {
                return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
            });
        }
        function createGeoServerLegendUrl(config) {
            var url = new URL(config.url);
            url.searchParams.set('service', 'WMS');
            url.searchParams.set('version', '1.1.1');
            url.searchParams.set('request', 'GetLegendGraphic');
            url.searchParams.set('format', 'image/png');
            url.searchParams.set('layer', config.layer);
            return url.toString();
        }
        function renderGeoServerLegend() {
            geoserverLegend.replaceChildren();
            geoserverLayers.forEach(function (item) {
                var section = document.createElement('section');
                section.className = 'geoserver-legend-section';
                var heading = document.createElement('h3');
                heading.textContent = item.name;
                var image = document.createElement('img');
                image.className = 'geoserver-legend-image';
                image.alt = 'Legenda ' + item.name + ' dari GeoServer';
                image.src = createGeoServerLegendUrl(item);
                image.addEventListener('error', function () {
                    var message = document.createElement('p');
                    message.className = 'geoserver-legend-error';
                    message.textContent = 'Legenda GeoServer untuk layer ini tidak tersedia.';
                    section.replaceChildren(heading, message);
                });
                section.appendChild(heading);
                section.appendChild(image);
                geoserverLegend.appendChild(section);
            });
        }
        // [GEOSERVER + LEAFLET] Membuat layer WMS; ini adalah permintaan peta ke GeoServer.
        function createGeoServerLayer(config) {
            var layer = L.tileLayer.wms(config.url, {
                layers: config.layer,
                format: 'image/png',
                transparent: true,
                version: '1.1.1',
                pane: config.layer === 'pgweb_tes:fixx'
                    ? 'geoserver-background'
                    : 'geoserver-overlay'
            });
            layer.on('tileerror', function () {
                setStatus('Layer GeoServer "' + config.name + '" gagal dimuat. Periksa URL WMS, nama layer, akses server, dan CRS.', true);
            });
            return layer;
        }
        function renderGeoServerLayerList() {
            geoserverLayerList.replaceChildren();
            renderGeoServerLegend();
            if (!geoserverLayers.length) {
                var empty = document.createElement('li');
                empty.textContent = 'Belum ada layer GeoServer tersimpan.';
                geoserverLayerList.appendChild(empty);
                return;
            }
            geoserverLayers.forEach(function (item) {
                var row = document.createElement('li');
                var label = document.createElement('span');
                label.textContent = item.name + ' · ' + item.layer;
                var remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'button danger';
                remove.textContent = 'Hapus';
                remove.addEventListener('click', function () {
                    if (map.hasLayer(item.leafletLayer)) {
                        map.removeLayer(item.leafletLayer);
                    }
                    layerControl.removeLayer(item.leafletLayer);
                    geoserverLayers = geoserverLayers.filter(function (candidate) {
                        return candidate !== item;
                    });
                    renderGeoServerLayerList();
                    persistGeoServerLayers();
                    setStatus('Layer GeoServer "' + item.name + '" dihapus dari peta.', false);
                });
                row.appendChild(label);
                row.appendChild(remove);
                geoserverLayerList.appendChild(row);
            });
        }
        function persistGeoServerLayers() {
            try {
                localStorage.setItem(geoserverStorageKey, JSON.stringify({
                    version: 1,
                    configs: geoserverLayers.map(function (item) {
                        return {url: item.url, layer: item.layer, name: item.name};
                    })
                }));
                return true;
            } catch (error) {
                setStatus('Layer tampil, tetapi pengaturan GeoServer gagal disimpan di browser: ' + error.message, true);
                return false;
            }
        }
        function addGeoServerLayer(config) {
            var duplicate = geoserverLayers.some(function (item) {
                return item.url === config.url && item.layer === config.layer;
            });
            if (duplicate) {
                throw new Error('Layer WMS ini sudah ditambahkan.');
            }
            var layer = createGeoServerLayer(config);
            var item = {
                url: config.url,
                layer: config.layer,
                name: config.name.trim(),
                leafletLayer: layer
            };
            if (config.url === 'http://localhost:8080/geoserver/pgweb_12/wms'
                && config.layer === 'pgweb_12:nama_fasilitas') {
                layer.on('add', function () {
                    renderDatabaseFacilityMarkers();
                    databaseFacilityMarkers.addTo(map);
                });
                layer.on('remove', function () {
                    map.removeLayer(databaseFacilityMarkers);
                });
            }
            geoserverLayers.push(item);
            layerControl.addOverlay(layer, escapeLeafletLabel(item.name));
            if (config.visibleByDefault !== false) {
                layer.addTo(map);
            }
            renderGeoServerLayerList();
        }
        // [GEOSERVER] Memuat konfigurasi tersimpan di browser dan menambahkan layer ke peta.
        function loadGeoServerLayers() {
            var stored;
            try {
                stored = localStorage.getItem(geoserverStorageKey);
            } catch (error) {
                setStatus('Pengaturan GeoServer tidak dapat dibaca dari browser: ' + error.message, true);
                return;
            }
            var configs = geoserverDefaultConfigs.slice();
            if (stored) {
                var saved;
                try {
                    saved = JSON.parse(stored);
                } catch (error) {
                    setStatus('Pengaturan GeoServer tersimpan tidak valid dan tidak dapat dibaca.', true);
                    return;
                }
                if (Array.isArray(saved)) {
                    saved.forEach(function (config) {
                        if (isValidGeoServerConfig(config) && !configs.some(function (item) {
                            return item.url === config.url && item.layer === config.layer;
                        })) {
                            configs.push(config);
                        }
                    });
                } else if (saved && saved.version === 1 && Array.isArray(saved.configs)) {
                    saved.configs.forEach(function (config) {
                        if (!isValidGeoServerConfig(config) || !configs.some(function (item) {
                            return item.url === config.url && item.layer === config.layer;
                        })) {
                            configs.push(config);
                        }
                    });
                } else {
                    setStatus('Format pengaturan GeoServer tersimpan tidak valid.', true);
                    return;
                }
            }
            var invalidConfigFound = false;
            configs.forEach(function (config) {
                if (!isValidGeoServerConfig(config)) {
                    invalidConfigFound = true;
                    return;
                }
                try {
                    addGeoServerLayer(config);
                } catch (error) {
                    invalidConfigFound = true;
                }
            });
            if (invalidConfigFound) {
                setStatus('Sebagian pengaturan GeoServer tersimpan tidak valid atau duplikat; periksa daftar layer GeoServer.', true);
            }
            var facilityLayer = geoserverLayers.find(function (item) {
                return item.url === 'http://localhost:8080/geoserver/pgweb_12/wms'
                    && item.layer === 'pgweb_12:nama_fasilitas';
            });
            if (facilityLayer) {
                var facilityConfig = geoserverDefaultConfigs.find(function (config) {
                    return config.url === facilityLayer.url && config.layer === facilityLayer.layer;
                });
                map.fitBounds(facilityConfig.bounds);
            } else if (geoserverLayers.some(function (item) {
                return geoserverDefaultConfigs.some(function (config) {
                    return item.url === config.url && item.layer === config.layer;
                });
            })) {
                map.fitBounds([[-7.625, 109.625], [-7.125, 110.125]]);
            }
            if (!stored || Array.isArray(saved)) {
                persistGeoServerLayers();
            }
        }
        document.getElementById('geoserver-tool').addEventListener('click', function () {
            setGeoServerStatus('', false);
            geoserverModal.showModal();
        });
        document.getElementById('close-geoserver').addEventListener('click', function () {
            geoserverModal.close();
        });
        // [GEOSERVER] Mengambil URL WMS dan nama layer dari formulir, lalu memvalidasi dan menambahkannya.
        geoserverForm.addEventListener('submit', function (event) {
            event.preventDefault();
            var config = {
                url: document.getElementById('geoserver-url').value.trim(),
                layer: document.getElementById('geoserver-layer-name').value.trim(),
                name: document.getElementById('geoserver-display-name').value.trim()
            };
            if (!isValidGeoServerConfig(config)) {
                setGeoServerStatus('Masukkan URL WMS http:// atau https:// yang valid, nama layer, dan nama tampilan.', true);
                return;
            }
            try {
                addGeoServerLayer(config);
                var saved = persistGeoServerLayers();
                setGeoServerStatus(
                    saved
                        ? 'Layer berhasil ditambahkan ke peta dan akan dimuat lagi saat browser ini dibuka.'
                        : 'Layer sudah tampil di peta, tetapi tidak dapat disimpan untuk kunjungan berikutnya.',
                    !saved
                );
                setStatus('Memuat layer GeoServer "' + config.name + '"...', false);
            } catch (error) {
                setGeoServerStatus(error.message, true);
            }
        });
        loadGeoServerLayers();
        renderGeoServerLayerList();
        var activityPanel = document.getElementById('activity-panel');
        var activityStatus = document.getElementById('tracking-status');
        var activityHistory = document.getElementById('activity-history');
        var trackingLayer = L.featureGroup().addTo(map);
        var savedActivityLayer = null;
        var activityRecords = [];
        var trackPoints = [];
        var trackDistanceMeters = 0;
        var trackingState = 'idle';
        var watchId = null;
        var activeElapsedMilliseconds = 0;
        var activeSegmentStartedAt = null;
        var activeActivityType = 'Lari';
        var activeActivityName = '';
        var activityColors = ['#ea580c', '#7c3aed', '#0891b2', '#be123c', '#4d7c0f'];
        function setActivityStatus(message, isError) {
            activityStatus.textContent = message;
            activityStatus.classList.toggle('error-text', !!isError);
        }
        function formatDuration(seconds) {
            var total = Math.max(0, Math.floor(seconds));
            var hours = Math.floor(total / 3600);
            var minutes = Math.floor((total % 3600) / 60);
            var remainder = total % 60;
            return [hours, minutes, remainder].map(function (value) {
                return String(value).padStart(2, '0');
            }).join(':');
        }
        function getActiveElapsedMilliseconds() {
            return activeElapsedMilliseconds + (trackingState === 'recording' && activeSegmentStartedAt !== null
                ? Date.now() - activeSegmentStartedAt
                : 0);
        }
        function getTrackPace() {
            if (trackDistanceMeters < 10) {
                return '—';
            }
            var durationSeconds = getActiveElapsedMilliseconds() / 1000;
            if (activeActivityType === 'Bersepeda') {
                var speedKmh = trackDistanceMeters / durationSeconds * 3.6;
                return Number.isFinite(speedKmh) ? speedKmh.toFixed(1) + ' km/j' : '—';
            }
            var secondsPerKm = durationSeconds / (trackDistanceMeters / 1000);
            if (!Number.isFinite(secondsPerKm)) {
                return '—';
            }
            var minutes = Math.floor(secondsPerKm / 60);
            var seconds = Math.floor(secondsPerKm % 60);
            return minutes + ':' + String(seconds).padStart(2, '0') + ' /km';
        }
        function updateTrackStats() {
            document.getElementById('track-distance').textContent = formatDistance(trackDistanceMeters);
            var elapsedSeconds = getActiveElapsedMilliseconds() / 1000;
            var displaySeconds = trackingState === 'saving' || (trackingState === 'idle' && trackPoints.length >= 2)
                ? Math.ceil(elapsedSeconds)
                : Math.floor(elapsedSeconds);
            document.getElementById('track-duration').textContent = formatDuration(displaySeconds);
            document.getElementById('track-pace-label').textContent = activeActivityType === 'Bersepeda'
                ? 'Kecepatan rata-rata'
                : 'Pace';
            document.getElementById('track-pace').textContent = getTrackPace();
            document.getElementById('track-point-count').textContent = String(trackPoints.length);
        }
        function updateTrackingControls() {
            document.getElementById('start-tracking').hidden = trackingState !== 'idle';
            document.getElementById('pause-tracking').hidden = trackingState !== 'recording';
            document.getElementById('resume-tracking').hidden = trackingState !== 'paused';
            document.getElementById('finish-tracking').hidden = trackingState !== 'recording' && trackingState !== 'paused';
            document.getElementById('discard-tracking').hidden = trackingState !== 'recording' && trackingState !== 'paused';
            document.getElementById('finish-tracking').disabled = trackingState === 'saving';
            document.getElementById('activity-name').disabled = trackingState !== 'idle';
            document.getElementById('activity-type').disabled = trackingState !== 'idle';
        }
        function clearLocationWatch() {
            if (watchId !== null && navigator.geolocation) {
                navigator.geolocation.clearWatch(watchId);
                watchId = null;
            }
        }
        function pauseTrackingForGpsError(message) {
            if (trackingState === 'recording' && activeSegmentStartedAt !== null) {
                activeElapsedMilliseconds += Date.now() - activeSegmentStartedAt;
                activeSegmentStartedAt = null;
            }
            clearLocationWatch();
            trackingState = 'paused';
            updateTrackingControls();
            updateTrackStats();
            setActivityStatus(message, true);
        }
        function handleGpsPosition(position) {
            if (trackingState !== 'recording') {
                return;
            }
            if (position.coords.accuracy > 50) {
                setActivityStatus('Akurasi GPS ' + Math.round(position.coords.accuracy) + ' m; menunggu sinyal yang lebih baik.', false);
                return;
            }
            if (trackPoints.length >= 5000) {
                pauseTrackingForGpsError('Batas 5000 titik GPS tercapai. Selesaikan aktivitas untuk menyimpan rute ini.');
                return;
            }
            var current = L.latLng(position.coords.latitude, position.coords.longitude);
            var elapsedSeconds = Math.max(0, getActiveElapsedMilliseconds() / 1000);
            if (trackPoints.length) {
                var previous = trackPoints[trackPoints.length - 1];
                var previousLocation = L.latLng(previous.lat, previous.lng);
                var segmentDistance = previousLocation.distanceTo(current);
                if (segmentDistance < 2) {
                    updateTrackStats();
                    return;
                }
                trackDistanceMeters += segmentDistance;
            }
            trackPoints.push({lat: current.lat, lng: current.lng, t: elapsedSeconds});
            trackingLayer.clearLayers();
            L.polyline(trackPoints.map(function (point) {
                return [point.lat, point.lng];
            }), {color: '#ea580c', weight: 5, opacity: 0.9}).addTo(trackingLayer);
            if (trackPoints.length === 1) {
                map.setView(current, Math.max(map.getZoom(), 16));
                setActivityStatus('GPS terkunci. Bergerak untuk merekam jalur; aktivitas aktif.', false);
            } else {
                setActivityStatus('Merekam GPS · akurasi ' + Math.round(position.coords.accuracy) + ' m.', false);
            }
            updateTrackStats();
        }
        function startLocationWatch() {
            if (!navigator.geolocation) {
                trackingState = 'idle';
                updateTrackingControls();
                setActivityStatus('Browser ini tidak mendukung GPS/geolocation.', true);
                return;
            }
            activeSegmentStartedAt = Date.now();
            trackingState = 'recording';
            updateTrackingControls();
            setActivityStatus('Meminta akses lokasi. Pastikan izin lokasi perangkat diaktifkan.', false);
            watchId = navigator.geolocation.watchPosition(
                handleGpsPosition,
                function (error) {
                    var message = error.code === error.PERMISSION_DENIED
                        ? 'Izin lokasi ditolak. Izinkan akses lokasi lalu tekan Lanjutkan.'
                        : error.code === error.POSITION_UNAVAILABLE
                            ? 'Lokasi GPS tidak tersedia saat ini. Periksa layanan lokasi perangkat.'
                            : 'GPS tidak memberikan lokasi tepat waktu. Coba lanjutkan lagi.';
                    pauseTrackingForGpsError(message);
                },
                {enableHighAccuracy: true, maximumAge: 0, timeout: 20000}
            );
        }
        function renderActivityHistory() {
            activityHistory.replaceChildren();
            if (!activityRecords.length) {
                var empty = document.createElement('li');
                empty.textContent = 'Belum ada aktivitas tersimpan.';
                activityHistory.appendChild(empty);
                return;
            }
            activityRecords.forEach(function (activity) {
                var row = document.createElement('li');
                var description = document.createElement('div');
                var name = document.createElement('strong');
                name.textContent = activity.name;
                var details = document.createElement('span');
                var date = new Date(String(activity.created_at).replace(' ', 'T'));
                details.textContent = activity.type + ' · ' + formatDistance(activity.distance_meters)
                    + ' · ' + formatDuration(activity.duration_seconds)
                    + ' · ' + (Number.isNaN(date.getTime()) ? activity.created_at : date.toLocaleString());
                var pace = activity.distance_meters >= 10
                    ? activity.duration_seconds / (activity.distance_meters / 1000)
                    : 0;
                if (activity.type === 'Bersepeda' && activity.distance_meters > 0) {
                    details.textContent += ' · ' + (activity.distance_meters / activity.duration_seconds * 3.6).toFixed(1) + ' km/j';
                } else if (pace > 0 && activity.type !== 'Bersepeda') {
                    details.textContent += ' · ' + Math.floor(pace / 60) + ':' + String(Math.floor(pace % 60)).padStart(2, '0') + ' /km';
                }
                var show = document.createElement('button');
                show.type = 'button';
                show.className = 'button secondary';
                show.textContent = 'Tampilkan rute';
                show.addEventListener('click', function () {
                    if (savedActivityLayer) {
                        map.removeLayer(savedActivityLayer);
                    }
                    var color = activityColors[(activity.id - 1) % activityColors.length];
                    savedActivityLayer = L.geoJSON(activity.route, {
                        style: {color: color, weight: 5, opacity: 0.9}
                    }).addTo(map);
                    map.fitBounds(savedActivityLayer.getBounds().pad(0.12));
                });
                description.appendChild(name);
                description.appendChild(details);
                row.appendChild(description);
                row.appendChild(show);
                activityHistory.appendChild(row);
            });
        }
        function loadActivities() {
            fetch('activities.php').then(function (response) {
                return response.json().then(function (payload) {
                    if (!response.ok) {
                        throw new Error(payload.error || 'Riwayat aktivitas tidak dapat dimuat.');
                    }
                    if (!Array.isArray(payload.activities)) {
                        throw new Error('Daftar aktivitas dari server tidak valid.');
                    }
                    activityRecords = payload.activities;
                    renderActivityHistory();
                });
            }).catch(function (error) {
                activityHistory.replaceChildren();
                var failure = document.createElement('li');
                failure.textContent = 'Riwayat aktivitas gagal dimuat: ' + error.message;
                activityHistory.appendChild(failure);
            });
        }
        document.getElementById('activity-type').addEventListener('change', function () {
            activeActivityType = this.value;
            updateTrackStats();
        });
        document.getElementById('start-tracking').addEventListener('click', function () {
            trackPoints = [];
            trackDistanceMeters = 0;
            activeElapsedMilliseconds = 0;
            activeActivityType = document.getElementById('activity-type').value;
            activeActivityName = document.getElementById('activity-name').value.trim();
            trackingLayer.clearLayers();
            setToolMode(null);
            startLocationWatch();
            updateTrackStats();
        });
        document.getElementById('pause-tracking').addEventListener('click', function () {
            if (trackingState !== 'recording') {
                return;
            }
            activeElapsedMilliseconds += Date.now() - activeSegmentStartedAt;
            activeSegmentStartedAt = null;
            clearLocationWatch();
            trackingState = 'paused';
            updateTrackingControls();
            updateTrackStats();
            setActivityStatus('Tracking dijeda. Tekan Lanjutkan untuk merekam lagi.', false);
        });
        document.getElementById('resume-tracking').addEventListener('click', startLocationWatch);
        document.getElementById('discard-tracking').addEventListener('click', function () {
            if (!window.confirm('Buang aktivitas yang sedang direkam? Rute ini tidak akan disimpan.')) {
                return;
            }
            clearLocationWatch();
            trackingState = 'idle';
            trackPoints = [];
            trackDistanceMeters = 0;
            activeElapsedMilliseconds = 0;
            activeSegmentStartedAt = null;
            trackingLayer.clearLayers();
            updateTrackingControls();
            updateTrackStats();
            setActivityStatus('Aktivitas dibuang dan tidak disimpan.', false);
        });
        document.getElementById('finish-tracking').addEventListener('click', async function () {
            if (trackPoints.length < 2) {
                setActivityStatus('Belum cukup titik GPS untuk menyimpan rute. Bergeraklah sampai minimal dua titik terekam.', true);
                return;
            }
            if (trackingState === 'recording' && activeSegmentStartedAt !== null) {
                activeElapsedMilliseconds += Date.now() - activeSegmentStartedAt;
                activeSegmentStartedAt = null;
            }
            clearLocationWatch();
            trackingState = 'saving';
            updateTrackingControls();
            updateTrackStats();
            setActivityStatus('Menghitung statistik dan menyimpan aktivitas ke database...', false);
            try {
                var response = await fetch('activities.php', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: activeActivityName,
                        type: activeActivityType,
                        duration_seconds: Math.max(1, Math.ceil(activeElapsedMilliseconds / 1000)),
                        points: trackPoints
                    })
                });
                var result = await response.json();
                if (!response.ok) {
                    throw new Error(result.error || 'Aktivitas gagal disimpan.');
                }
                trackingState = 'idle';
                updateTrackingControls();
                setActivityStatus(
                    result.message + ' Jarak ' + formatDistance(result.distance_meters)
                    + ' dalam ' + formatDuration(result.duration_seconds) + '.',
                    false
                );
                loadActivities();
            } catch (error) {
                trackingState = 'paused';
                updateTrackingControls();
                setActivityStatus('Penyimpanan gagal: ' + error.message + ' Rute masih tersimpan sementara di halaman; coba Selesai & Simpan lagi.', true);
            }
        });
        setInterval(function () {
            if (trackingState === 'recording') {
                updateTrackStats();
            }
        }, 1000);
        updateTrackingControls();
        updateTrackStats();
        renderActivityHistory();
        loadActivities();
        document.getElementById('tracking-tool').addEventListener('click', function () {
            activityPanel.hidden = false;
            activityPanel.scrollIntoView({behavior: 'smooth', block: 'start'});
            document.getElementById('start-tracking').focus({preventScroll: true});
        });
        function saveDrawings() {
            try {
                localStorage.setItem(storageKey, JSON.stringify(drawnItems.toGeoJSON()));
                setStatus('Objek gambar tersimpan di browser ini. Aktifkan layer GeoServer "Sebaran Fasilitas BGN" untuk melihat titik fasilitas.', false);
            } catch (error) {
                setStatus('Objek berhasil dibuat, tetapi tidak dapat disimpan di browser.', true);
            }
        }
        try {
            var savedFeatures = localStorage.getItem(storageKey);
            if (savedFeatures) {
                var savedGeoJson = JSON.parse(savedFeatures);
                if (savedGeoJson.type === 'FeatureCollection' && Array.isArray(savedGeoJson.features)) {
                    savedGeoJson.features.forEach(function (feature) {
                        L.geoJSON(feature).eachLayer(function (layer) {
                            drawnItems.addLayer(layer);
                        });
                    });
                } else {
                    throw new Error('Format data poligon tidak valid.');
                }
            }
        } catch (error) {
            setStatus('Data poligon tersimpan tidak dapat dibaca. Buat objek baru untuk menyimpannya.', true);
        }

        if (L.Control.Draw) {
            map.addControl(new L.Control.Draw({
                position: 'topleft',
                draw: {
                    polyline: false,
                    polygon: {allowIntersection: false, showArea: true},
                    rectangle: true,
                    circle: false,
                    circlemarker: false,
                    marker: false
                },
                edit: {featureGroup: drawnItems, remove: true}
            }));
            map.on(L.Draw.Event.CREATED, function (event) {
                drawnItems.addLayer(event.layer);
                saveDrawings();
            });
            map.on(L.Draw.Event.EDITED, saveDrawings);
            map.on(L.Draw.Event.DELETED, saveDrawings);
        } else {
            setStatus('Kontrol gambar poligon gagal dimuat. Periksa koneksi internet.', true);
        }

        var toolMode = null;
        var measurePoints = [];
        var measureGroup = L.featureGroup().addTo(map);
        var routeGroup = L.featureGroup().addTo(map);
        var surveyRouteStopsLayer = L.featureGroup().addTo(map);
        var surveyRouteLinesLayer = L.featureGroup().addTo(map);
        var surveyRouteStops = [];
        var surveyRouteOrigin = null;
        var surveyRouteResults = [];
        var surveyOriginMarker = null;
        var surveyVisitMarkers = L.featureGroup().addTo(map);
        var surveyRouteModal = document.getElementById('survey-route-modal');
        var surveyRouteStatus = document.getElementById('survey-route-status');
        var surveyRouteResultsElement = document.getElementById('survey-route-results');
        var surveyRoutePointsElement = document.getElementById('survey-route-points');
        var surveyRouteOriginElement = document.getElementById('survey-route-origin');
        var surveyRoutePickOriginButton = document.getElementById('survey-route-pick-origin');
        var calculateSurveyRoutesButton = document.getElementById('calculate-survey-routes');
        function setToolMode(mode) {
            toolMode = mode;
            document.getElementById('measure-tool').classList.toggle('tool-active', mode === 'measure');
            document.getElementById('route-tool').classList.toggle('tool-active', mode === 'route');
            document.getElementById('survey-route-tool').classList.toggle('tool-active', mode === 'survey-origin');
            document.getElementById('waypoint-tool').classList.toggle('tool-active', mode === 'waypoint');
            map.getContainer().style.cursor = mode ? 'crosshair' : '';
        }
        function formatDistance(meters) {
            return meters >= 1000
                ? (meters / 1000).toFixed(2) + ' km'
                : Math.round(meters) + ' m';
        }
        map.on('click', function (event) {
            if (toolMode === 'survey-origin') {
                surveyRouteOrigin = event.latlng;
                if (surveyOriginMarker) {
                    surveyRouteStopsLayer.removeLayer(surveyOriginMarker);
                }
                surveyOriginMarker = L.marker(event.latlng, {title: 'Titik awal survei'}).bindTooltip('Titik awal');
                surveyOriginMarker.addTo(surveyRouteStopsLayer);
                surveyRouteOriginElement.textContent = 'Titik awal: '
                    + event.latlng.lat.toFixed(6) + ', ' + event.latlng.lng.toFixed(6);
                calculateSurveyRoutesButton.disabled = !surveyRouteStops.length;
                setToolMode(null);
                setStatus('Titik awal dipilih. Buka kembali Rute Survei untuk membandingkan rute.', false);
                if (!surveyRouteModal.open) {
                    surveyRouteModal.showModal();
                }
                return;
            }
            if (toolMode === 'waypoint') {
                pendingWaypointLocation = event.latlng;
                document.getElementById('waypoint-coordinates').textContent = 'Koordinat: '
                    + event.latlng.lat.toFixed(6) + ', ' + event.latlng.lng.toFixed(6);
                document.getElementById('waypoint-name').value = '';
                document.getElementById('waypoint-notes').value = '';
                waypointStatus.textContent = '';
                setToolMode(null);
                waypointModal.showModal();
                document.getElementById('waypoint-name').focus();
                return;
            }
            if (toolMode === 'measure') {
                measurePoints.push(event.latlng);
                L.circleMarker(event.latlng, {
                    radius: 5, color: '#0f766e', fillColor: '#0f766e', fillOpacity: 1
                }).addTo(measureGroup);
                if (measurePoints.length === 2) {
                    var distance = map.distance(measurePoints[0], measurePoints[1]);
                    L.polyline(measurePoints, {color: '#0f766e', weight: 3, dashArray: '7 6'}).addTo(measureGroup);
                    setStatus('Jarak garis lurus: ' + formatDistance(distance) + '. Klik Ukur Jarak untuk mengukur ulang.', false);
                    setToolMode(null);
                } else {
                    setStatus('Pilih titik kedua untuk mengukur jarak.', false);
                }
                return;
            }
            if (toolMode === 'route') {
                if (!measurePoints.length || measurePoints.length >= 2) {
                    measurePoints = [];
                }
                measurePoints.push(event.latlng);
                L.circleMarker(event.latlng, {
                    radius: 7,
                    color: measurePoints.length === 1 ? '#15803d' : '#b91c1c',
                    fillColor: measurePoints.length === 1 ? '#22c55e' : '#ef4444',
                    fillOpacity: 1
                }).addTo(routeGroup);
                if (measurePoints.length === 1) {
                    setStatus('Titik awal dipilih. Klik tujuan untuk menghitung rute berkendara dengan OSRM.', false);
                    return;
                }

                var start = measurePoints[0];
                var destination = measurePoints[1];
                measurePoints = [];
                setToolMode(null);
                setStatus('Mencari rute berkendara terbaik...', false);
                var routeUrl = 'https://router.project-osrm.org/route/v1/driving/'
                    + start.lng + ',' + start.lat + ';' + destination.lng + ',' + destination.lat
                    + '?overview=full&geometries=geojson&steps=false';
                fetch(routeUrl).then(function (response) {
                    if (!response.ok) {
                        throw new Error('Layanan rute tidak merespons (HTTP ' + response.status + ').');
                    }
                    return response.json();
                }).then(function (result) {
                    if (result.code !== 'Ok' || !result.routes || !result.routes.length) {
                        throw new Error('Rute tidak ditemukan. Coba pilih titik lain.');
                    }
                    var route = result.routes[0];
                    L.geoJSON(route.geometry, {
                        style: {color: '#dc2626', weight: 5, opacity: 0.85},
                        attribution: 'Rute &copy; OpenStreetMap contributors via OSRM'
                    }).addTo(routeGroup);
                    map.fitBounds(routeGroup.getBounds().pad(0.12));
                    var durationMinutes = Math.round(route.duration / 60);
                    setStatus(
                        'Rute berkendara: ' + formatDistance(route.distance)
                        + ' · perkiraan ' + durationMinutes + ' menit (OSRM).',
                        false
                    );
                }).catch(function (error) {
                    setStatus('Pencarian rute gagal: ' + error.message, true);
                });
            }
        });

        document.getElementById('measure-tool').addEventListener('click', function () {
            measureGroup.clearLayers();
            measurePoints = [];
            setToolMode(toolMode === 'measure' ? null : 'measure');
            setStatus(toolMode === 'measure'
                ? 'Klik dua titik pada peta untuk mengukur jarak garis lurus.'
                : 'Pengukuran jarak dibatalkan.', false);
        });
        document.getElementById('route-tool').addEventListener('click', function () {
            measurePoints = [];
            routeGroup.clearLayers();
            var startRoute = toolMode !== 'route';
            setToolMode(startRoute ? 'route' : null);
            setStatus(startRoute
                ? 'Pilih titik awal rute dengan klik pada peta. OSRM publik menghitung rute berkendara tanpa data lalu lintas langsung.'
                : 'Pencarian rute dibatalkan.', false);
        });
        function setSurveyRouteStatus(message, isError) {
            surveyRouteStatus.textContent = message;
            surveyRouteStatus.className = 'modal-status' + (isError ? ' error-text' : '');
        }
        function clearSurveyRouteDisplay() {
            surveyRouteLinesLayer.clearLayers();
            surveyVisitMarkers.clearLayers();
            surveyRouteResults = [];
            surveyRouteResultsElement.replaceChildren();
        }
        function surveyStopName(feature, index) {
            var properties = feature.properties || {};
            var candidates = [properties.name, properties.Name, properties.nama,
                properties.title, properties.Title, properties.label];
            for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
                if (candidates[candidateIndex] !== undefined && candidates[candidateIndex] !== null
                    && String(candidates[candidateIndex]).trim() !== '') {
                    return String(candidates[candidateIndex]).trim();
                }
            }
            return 'Titik ' + (index + 1);
        }
        document.getElementById('survey-route-tool').addEventListener('click', function () {
            surveyRouteModal.showModal();
        });
        document.getElementById('close-survey-route').addEventListener('click', function () {
            surveyRouteModal.close();
            if (toolMode === 'survey-origin') {
                setToolMode(null);
            }
        });
        surveyRouteModal.addEventListener('cancel', function () {
            if (toolMode === 'survey-origin') {
                setToolMode(null);
            }
        });
        document.getElementById('survey-route-file').addEventListener('change', async function () {
            var file = this.files && this.files[0];
            if (!file) {
                return;
            }
            surveyRouteStops = [];
            surveyRouteOrigin = null;
            surveyOriginMarker = null;
            surveyRouteStopsLayer.clearLayers();
            clearSurveyRouteDisplay();
            surveyRoutePointsElement.textContent = 'Belum ada file titik yang dipilih.';
            surveyRouteOriginElement.textContent = 'Titik awal belum dipilih.';
            surveyRoutePickOriginButton.disabled = true;
            calculateSurveyRoutesButton.disabled = true;
            if (!/\.(kml|kmz)$/i.test(file.name)) {
                setSurveyRouteStatus('Pilih file dengan ekstensi KML atau KMZ.', true);
                return;
            }
            if (file.size > 10 * 1024 * 1024) {
                setSurveyRouteStatus('Ukuran file maksimal 10 MB.', true);
                this.value = '';
                return;
            }
            setSurveyRouteStatus('Membaca titik survei dari file...', false);
            document.getElementById('survey-route-pick-origin').disabled = true;
            calculateSurveyRoutesButton.disabled = true;
            try {
                var geoJson = await readImportFile(file);
                var points = geoJson.features.filter(function (feature) {
                    if (!feature.geometry || feature.geometry.type !== 'Point'
                        || !Array.isArray(feature.geometry.coordinates)) {
                        return false;
                    }
                    var longitude = Number(feature.geometry.coordinates[0]);
                    var latitude = Number(feature.geometry.coordinates[1]);
                    return Number.isFinite(longitude) && Number.isFinite(latitude)
                        && longitude >= -180 && longitude <= 180
                        && latitude >= -90 && latitude <= 90;
                });
                if (!points.length) {
                    throw new Error('File tidak memiliki geometri titik dengan koordinat yang valid.');
                }
                if (points.length > 50) {
                    throw new Error('Maksimal 50 titik survei per perencanaan rute.');
                }
                surveyRouteStops = points.map(function (feature, index) {
                    return {
                        name: surveyStopName(feature, index),
                        longitude: Number(feature.geometry.coordinates[0]),
                        latitude: Number(feature.geometry.coordinates[1])
                    };
                });
                clearSurveyRouteDisplay();
                surveyRouteStopsLayer.clearLayers();
                surveyOriginMarker = null;
                surveyRouteOrigin = null;
                surveyRouteOriginElement.textContent = 'Titik awal belum dipilih.';
                surveyRouteStops.forEach(function (stop) {
                    var marker = L.circleMarker([stop.latitude, stop.longitude], {
                        radius: 6, color: '#1d4ed8', fillColor: '#60a5fa', fillOpacity: 0.9
                    });
                    var label = document.createElement('span');
                    label.textContent = stop.name;
                    marker.bindTooltip(label);
                    marker.addTo(surveyRouteStopsLayer);
                });
                surveyRoutePointsElement.textContent = points.length + ' titik survei siap diproses.'
                    + (points.length < geoJson.features.length
                        ? ' ' + (geoJson.features.length - points.length) + ' fitur non-titik diabaikan.'
                        : '');
                document.getElementById('survey-route-pick-origin').disabled = false;
                setSurveyRouteStatus('Titik tetap diproses di browser; hanya koordinat rute yang dikirim ke layanan OSRM.', false);
                map.fitBounds(surveyRouteStopsLayer.getBounds().pad(0.12));
            } catch (error) {
                surveyRouteStops = [];
                surveyRoutePointsElement.textContent = 'File belum berhasil dimuat.';
                document.getElementById('survey-route-pick-origin').disabled = true;
                calculateSurveyRoutesButton.disabled = true;
                setSurveyRouteStatus(error.message, true);
            }
        });
        surveyRoutePickOriginButton.addEventListener('click', function () {
            surveyRouteModal.close();
            setToolMode('survey-origin');
            setStatus('Klik peta untuk memilih titik awal survei.', false);
        });
        function buildSurveyStopOrder(strategy, distances, durations) {
            var firstStop = null;
            surveyRouteStops.forEach(function (stop, index) {
                var distance = distances[0][index + 1];
                var duration = durations[0][index + 1];
                if (distance === null || duration === null
                    || !Number.isFinite(distance) || !Number.isFinite(duration)) {
                    return;
                }
                if (firstStop === null
                    || (strategy === 'nearest' && distance < distances[0][firstStop + 1])
                    || (strategy === 'farthest' && distance > distances[0][firstStop + 1])
                    || (distance === distances[0][firstStop + 1]
                        && duration < durations[0][firstStop + 1])) {
                    firstStop = index;
                }
            });
            if (firstStop === null) {
                throw new Error('Tidak ada titik survei yang dapat dijangkau dari titik awal.');
            }
            var order = [firstStop];
            var unvisited = surveyRouteStops.map(function (stop, index) { return index; })
                .filter(function (index) { return index !== firstStop; });
            while (unvisited.length) {
                var bestInsertion = null;
                unvisited.forEach(function (index) {
                    for (var position = 1; position <= order.length; position += 1) {
                        var previous = position === 1 ? firstStop + 1 : order[position - 1] + 1;
                        var next = position < order.length ? order[position] + 1 : null;
                        var fromPreviousDuration = durations[previous][index + 1];
                        var fromPreviousDistance = distances[previous][index + 1];
                        if (fromPreviousDuration === null || fromPreviousDistance === null
                            || !Number.isFinite(fromPreviousDuration) || !Number.isFinite(fromPreviousDistance)) {
                            continue;
                        }
                        var addedDuration = fromPreviousDuration;
                        var addedDistance = fromPreviousDistance;
                        if (next !== null) {
                            var toNextDuration = durations[index + 1][next];
                            var toNextDistance = distances[index + 1][next];
                            var replacedDuration = durations[previous][next];
                            var replacedDistance = distances[previous][next];
                            if (toNextDuration === null || toNextDistance === null
                                || replacedDuration === null || replacedDistance === null
                                || !Number.isFinite(toNextDuration) || !Number.isFinite(toNextDistance)
                                || !Number.isFinite(replacedDuration) || !Number.isFinite(replacedDistance)) {
                                continue;
                            }
                            addedDuration += toNextDuration - replacedDuration;
                            addedDistance += toNextDistance - replacedDistance;
                        }
                        var candidate = {
                            index: index,
                            position: position,
                            duration: addedDuration,
                            distance: addedDistance
                        };
                        if (!bestInsertion || candidate.duration < bestInsertion.duration
                            || (candidate.duration === bestInsertion.duration
                                && candidate.distance < bestInsertion.distance)) {
                            bestInsertion = candidate;
                        }
                    }
                });
                if (!bestInsertion) {
                    throw new Error('Sebagian titik survei tidak terhubung melalui rute kendaraan OSM.');
                }
                order.splice(bestInsertion.position, 0, bestInsertion.index);
                unvisited = unvisited.filter(function (index) { return index !== bestInsertion.index; });
            }

            function routeCost(candidateOrder) {
                var totals = {duration: 0, distance: 0};
                var previous = 0;
                for (var index = 0; index < candidateOrder.length; index += 1) {
                    var current = candidateOrder[index] + 1;
                    var duration = durations[previous][current];
                    var distance = distances[previous][current];
                    if (duration === null || distance === null
                        || !Number.isFinite(duration) || !Number.isFinite(distance)) {
                        return null;
                    }
                    totals.duration += duration;
                    totals.distance += distance;
                    previous = current;
                }
                return totals;
            }
            function isBetterCost(candidate, current) {
                return candidate.duration < current.duration - 0.001
                    || (Math.abs(candidate.duration - current.duration) <= 0.001
                        && candidate.distance < current.distance - 0.001);
            }
            var maximumPasses = order.length;
            for (var pass = 0; pass < maximumPasses; pass += 1) {
                var bestOrder = order;
                var bestCost = routeCost(order);
                for (var start = 1; start < order.length - 1; start += 1) {
                    for (var end = start + 1; end < order.length; end += 1) {
                        var candidateOrder = order.slice();
                        var reversed = candidateOrder.slice(start, end + 1).reverse();
                        candidateOrder.splice.apply(candidateOrder, [start, reversed.length].concat(reversed));
                        var candidateCost = routeCost(candidateOrder);
                        if (candidateCost && isBetterCost(candidateCost, bestCost)) {
                            bestOrder = candidateOrder;
                            bestCost = candidateCost;
                        }
                    }
                }
                for (var from = 1; from < order.length; from += 1) {
                    var relocatedStop = order[from];
                    var shortenedOrder = order.slice();
                    shortenedOrder.splice(from, 1);
                    for (var to = 1; to <= shortenedOrder.length; to += 1) {
                        var relocatedOrder = shortenedOrder.slice();
                        relocatedOrder.splice(to, 0, relocatedStop);
                        var relocatedCost = routeCost(relocatedOrder);
                        if (relocatedCost && isBetterCost(relocatedCost, bestCost)) {
                            bestOrder = relocatedOrder;
                            bestCost = relocatedCost;
                        }
                    }
                }
                if (bestOrder === order) {
                    break;
                }
                order = bestOrder;
            }
            return order;
        }
        async function requestOsrmJson(url, label) {
            var response = await fetch(url);
            if (!response.ok) {
                throw new Error(label + ' gagal (HTTP ' + response.status + ').');
            }
            var result = await response.json();
            if (result.code !== 'Ok') {
                throw new Error(result.message || label + ' tidak menemukan hasil.');
            }
            return result;
        }
        function surveyCoordinates(stops) {
            return [surveyRouteOrigin].concat(stops).map(function (point) {
                return Number(point.lng !== undefined ? point.lng : point.longitude).toFixed(6)
                    + ',' + Number(point.lat !== undefined ? point.lat : point.latitude).toFixed(6);
            }).join(';');
        }
        function formatSurveyDuration(seconds) {
            var totalMinutes = Math.round(seconds / 60);
            var hours = Math.floor(totalMinutes / 60);
            var minutes = totalMinutes % 60;
            return hours ? hours + ' jam ' + minutes + ' menit' : minutes + ' menit';
        }
        function showSurveyRoute(index) {
            var selected = surveyRouteResults[index];
            if (!selected) {
                return;
            }
            surveyRouteLinesLayer.eachLayer(function (layer) {
                var isSelected = layer === selected.layer;
                layer.setStyle({
                    color: isSelected ? '#dc2626' : '#f97316',
                    weight: isSelected ? 6 : 4,
                    opacity: isSelected ? 0.9 : 0.45
                });
            });
            surveyVisitMarkers.clearLayers();
            selected.order.forEach(function (stopIndex, indexInRoute) {
                var stop = surveyRouteStops[stopIndex];
                var marker = L.marker([stop.latitude, stop.longitude], {
                    icon: L.divIcon({
                        className: 'survey-route-number',
                        html: '<span>' + (indexInRoute + 1) + '</span>',
                        iconSize: [26, 26],
                        iconAnchor: [13, 13]
                    })
                });
                var popup = document.createElement('div');
                var heading = document.createElement('strong');
                heading.textContent = (indexInRoute + 1) + '. ' + stop.name;
                popup.appendChild(heading);
                marker.bindPopup(popup).addTo(surveyVisitMarkers);
            });
            var activeButton = surveyRouteResultsElement.querySelector('[data-survey-route="' + index + '"]');
            if (activeButton) {
                activeButton.textContent = 'Rute ditampilkan';
                activeButton.disabled = true;
            }
            surveyRouteResults.forEach(function (result, resultIndex) {
                if (resultIndex !== index) {
                    var button = surveyRouteResultsElement.querySelector('[data-survey-route="' + resultIndex + '"]');
                    if (button) {
                        button.textContent = 'Tampilkan rute ini';
                        button.disabled = false;
                    }
                }
            });
            var bounds = surveyRouteLinesLayer.getBounds();
            if (bounds.isValid()) {
                map.fitBounds(bounds.pad(0.12));
            }
        }
        function renderSurveyRouteResults() {
            surveyRouteResultsElement.replaceChildren();
            surveyRouteResults.forEach(function (result, index) {
                var card = document.createElement('section');
                card.className = 'survey-route-result';
                var heading = document.createElement('h3');
                heading.textContent = result.title;
                var summary = document.createElement('p');
                summary.textContent = formatDistance(result.route.distance) + ' · perkiraan '
                    + formatSurveyDuration(result.route.duration) + ' berkendara';
                var stopList = document.createElement('ol');
                result.order.forEach(function (stopIndex) {
                    var item = document.createElement('li');
                    item.textContent = surveyRouteStops[stopIndex].name;
                    stopList.appendChild(item);
                });
                var button = document.createElement('button');
                button.type = 'button';
                button.className = 'button secondary';
                button.dataset.surveyRoute = String(index);
                button.textContent = 'Tampilkan rute ini';
                button.addEventListener('click', function () { showSurveyRoute(index); });
                card.appendChild(heading);
                card.appendChild(summary);
                card.appendChild(stopList);
                card.appendChild(button);
                surveyRouteResultsElement.appendChild(card);
            });
        }
        document.getElementById('survey-route-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!surveyRouteStops.length || !surveyRouteOrigin) {
                setSurveyRouteStatus('Pilih file KML/KMZ dan titik awal pada peta terlebih dahulu.', true);
                return;
            }
            calculateSurveyRoutesButton.disabled = true;
            clearSurveyRouteDisplay();
            setSurveyRouteStatus('Menghitung jarak dan waktu antartitik melalui OSRM...', false);
            try {
                var matrixCoordinates = surveyCoordinates(surveyRouteStops);
                var matrixUrl = 'https://router.project-osrm.org/table/v1/driving/' + matrixCoordinates
                    + '?annotations=distance,duration';
                var matrix = await requestOsrmJson(matrixUrl, 'Penghitungan jarak/waktu antartitik');
                var matrixSize = surveyRouteStops.length + 1;
                var hasCompleteMatrix = Array.isArray(matrix.distances) && Array.isArray(matrix.durations)
                    && matrix.distances.length === matrixSize && matrix.durations.length === matrixSize
                    && matrix.distances.every(function (row) {
                        return Array.isArray(row) && row.length === matrixSize;
                    })
                    && matrix.durations.every(function (row) {
                        return Array.isArray(row) && row.length === matrixSize;
                    });
                if (!hasCompleteMatrix) {
                    throw new Error('Layanan OSRM mengembalikan matriks jarak/waktu yang tidak lengkap.');
                }
                var nearestOrder = buildSurveyStopOrder('nearest', matrix.distances, matrix.durations);
                var farthestOrder = buildSurveyStopOrder('farthest', matrix.distances, matrix.durations);
                var plans = [{title: 'Terdekat dulu', order: nearestOrder}];
                if (nearestOrder.join(',') === farthestOrder.join(',')) {
                    plans[0].title = 'Terdekat dulu & terjauh dulu (urutan sama)';
                } else {
                    plans.push({title: 'Terjauh dulu', order: farthestOrder});
                }
                setSurveyRouteStatus('Mengambil geometri rute jalan untuk setiap alternatif...', false);
                surveyRouteResults = await Promise.all(plans.map(async function (plan) {
                    var orderedStops = plan.order.map(function (index) { return surveyRouteStops[index]; });
                    var routeUrl = 'https://router.project-osrm.org/route/v1/driving/'
                        + surveyCoordinates(orderedStops)
                        + '?overview=full&geometries=geojson&steps=false';
                    var routeResult = await requestOsrmJson(routeUrl, 'Penghitungan geometri rute');
                    if (!Array.isArray(routeResult.routes) || !routeResult.routes.length
                        || !routeResult.routes[0].geometry) {
                        throw new Error('OSRM tidak mengembalikan geometri rute untuk salah satu alternatif.');
                    }
                    var layer = L.geoJSON(routeResult.routes[0].geometry, {
                        style: {color: '#f97316', weight: 4, opacity: 0.45},
                        attribution: 'Rute &copy; OpenStreetMap contributors via OSRM'
                    }).addTo(surveyRouteLinesLayer);
                    return {
                        title: plan.title,
                        order: plan.order,
                        route: routeResult.routes[0],
                        layer: layer
                    };
                }));
                renderSurveyRouteResults();
                showSurveyRoute(0);
                setSurveyRouteStatus(
                    'Semua titik dimasukkan. Titik pertama dipilih dari jarak jalan terdekat/terjauh; urutan selanjutnya diperbaiki untuk mengurangi total waktu berkendara, dengan jarak sebagai pemecah seri. Ini heuristik, bukan jaminan optimal global; OSRM tidak memuat kondisi akses jalan terkini.',
                    false
                );
            } catch (error) {
                clearSurveyRouteDisplay();
                setSurveyRouteStatus('Perencanaan rute gagal: ' + error.message, true);
            } finally {
                calculateSurveyRoutesButton.disabled = false;
            }
        });
        document.getElementById('waypoint-tool').addEventListener('click', function () {
            var startWaypoint = toolMode !== 'waypoint';
            setToolMode(startWaypoint ? 'waypoint' : null);
            setStatus(startWaypoint
                ? 'Klik lokasi pada peta untuk menambahkan waypoint.'
                : 'Penambahan waypoint dibatalkan.', false);
        });
        document.getElementById('close-waypoint').addEventListener('click', function () {
            waypointModal.close();
            pendingWaypointLocation = null;
        });
        document.getElementById('waypoint-gps').addEventListener('click', function () {
            if (!navigator.geolocation) {
                waypointStatus.textContent = 'Perangkat ini tidak mendukung GPS/geolocation.';
                waypointStatus.className = 'modal-status error-text';
                return;
            }
            var gpsButton = this;
            gpsButton.disabled = true;
            navigator.geolocation.getCurrentPosition(function (position) {
                pendingWaypointLocation = L.latLng(position.coords.latitude, position.coords.longitude);
                document.getElementById('waypoint-coordinates').textContent = 'Koordinat GPS: '
                    + pendingWaypointLocation.lat.toFixed(6) + ', ' + pendingWaypointLocation.lng.toFixed(6)
                    + ' · akurasi ' + Math.round(position.coords.accuracy) + ' m';
                waypointStatus.textContent = '';
                gpsButton.disabled = false;
            }, function (error) {
                waypointStatus.textContent = 'Lokasi GPS gagal: ' + error.message;
                waypointStatus.className = 'modal-status error-text';
                gpsButton.disabled = false;
            }, {enableHighAccuracy: true, timeout: 20000, maximumAge: 0});
        });
        document.getElementById('waypoint-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!pendingWaypointLocation) {
                waypointStatus.textContent = 'Pilih lokasi waypoint pada peta terlebih dahulu.';
                waypointStatus.className = 'modal-status error-text';
                return;
            }
            var saveButton = document.getElementById('save-waypoint');
            saveButton.disabled = true;
            waypointStatus.textContent = 'Menyimpan waypoint...';
            waypointStatus.className = 'modal-status';
            try {
                var response = await fetch('waypoints.php', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: document.getElementById('waypoint-name').value.trim(),
                        notes: document.getElementById('waypoint-notes').value.trim(),
                        latitude: pendingWaypointLocation.lat,
                        longitude: pendingWaypointLocation.lng
                    })
                });
                var payload = await response.json();
                if (!response.ok || !payload.waypoint) {
                    throw new Error(payload.error || 'Waypoint gagal disimpan.');
                }
                waypointRecords.unshift(payload.waypoint);
                renderWaypoints();
                waypointModal.close();
                setStatus(payload.message + ' (' + payload.waypoint.name + ')', false);
                pendingWaypointLocation = null;
            } catch (error) {
                waypointStatus.textContent = error.message;
                waypointStatus.className = 'modal-status error-text';
            } finally {
                saveButton.disabled = false;
            }
        });

        function parseCsv(text) {
            var firstLine = text.split(/\r?\n/, 1)[0] || '';
            var delimiter = ',';
            var delimiterCounts = [',', ';', '\t'].map(function (candidate) {
                return {delimiter: candidate, count: firstLine.split(candidate).length - 1};
            }).sort(function (a, b) { return b.count - a.count; });
            if (delimiterCounts[0].count > 0) {
                delimiter = delimiterCounts[0].delimiter;
            }
            var rows = [];
            var row = [];
            var field = '';
            var quoted = false;
            for (var index = 0; index < text.length; index += 1) {
                var character = text[index];
                if (character === '"') {
                    if (quoted && text[index + 1] === '"') {
                        field += '"';
                        index += 1;
                    } else {
                        quoted = !quoted;
                    }
                } else if (character === delimiter && !quoted) {
                    row.push(field);
                    field = '';
                } else if ((character === '\n' || character === '\r') && !quoted) {
                    if (character === '\r' && text[index + 1] === '\n') {
                        index += 1;
                    }
                    row.push(field);
                    if (row.some(function (value) { return value.trim() !== ''; })) {
                        rows.push(row);
                    }
                    row = [];
                    field = '';
                } else {
                    field += character;
                }
            }
            row.push(field);
            if (row.some(function (value) { return value.trim() !== ''; })) {
                rows.push(row);
            }
            return rows;
        }
        function parseCsvGeoJson(text) {
            var rows = parseCsv(text);
            if (rows.length < 2) {
                throw new Error('CSV harus memiliki baris header dan setidaknya satu baris data.');
            }
            var headers = rows[0].map(function (header) { return header.replace(/^\uFEFF/, '').trim(); });
            var normalizedHeaders = headers.map(function (header) {
                return header.toLowerCase().replace(/[^a-z0-9]/g, '');
            });
            function findColumn(candidates) {
                for (var index = 0; index < candidates.length; index += 1) {
                    var found = normalizedHeaders.indexOf(candidates[index]);
                    if (found !== -1) {
                        return found;
                    }
                }
                return -1;
            }
            var latitudeIndex = findColumn(['latitude', 'lat', 'lintang', 'y']);
            var longitudeIndex = findColumn(['longitude', 'longtitude', 'long', 'lon', 'lng', 'bujur', 'x']);
            if (latitudeIndex === -1 || longitudeIndex === -1) {
                throw new Error('Kolom koordinat tidak ditemukan. Gunakan latitude/longitude, lat/lon, atau x/y.');
            }
            var features = [];
            rows.slice(1).forEach(function (values) {
                var rawLatitude = (values[latitudeIndex] || '').trim();
                var rawLongitude = (values[longitudeIndex] || '').trim();
                if (!rawLatitude || !rawLongitude) {
                    return;
                }
                var latitudeText = rawLatitude.replace(',', '.');
                var longitudeText = rawLongitude.replace(',', '.');
                var latitude = Number(latitudeText);
                var longitude = Number(longitudeText);
                if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
                    || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                    return;
                }
                var properties = {};
                headers.forEach(function (header, columnIndex) {
                    properties[header || ('kolom_' + (columnIndex + 1))] = values[columnIndex] || '';
                });
                features.push({
                    type: 'Feature',
                    properties: properties,
                    geometry: {type: 'Point', coordinates: [longitude, latitude]}
                });
            });
            if (!features.length) {
                throw new Error('Tidak ada baris CSV dengan koordinat latitude/longitude yang valid.');
            }
            return {type: 'FeatureCollection', features: features};
        }
        function parseXmlGeoJson(xmlText, format) {
            if (!window.toGeoJSON) {
                throw new Error('Pustaka konversi KML/GPX gagal dimuat. Periksa koneksi internet.');
            }
            var documentXml = new DOMParser().parseFromString(xmlText, 'application/xml');
            if (documentXml.querySelector('parsererror')) {
                throw new Error('File KML/GPX tidak berisi XML yang valid.');
            }
            var parsed = format === 'gpx'
                ? window.toGeoJSON.gpx(documentXml)
                : window.toGeoJSON.kml(documentXml);
            return normalizeGeoJson(parsed);
        }
        async function readImportFile(file) {
            var extension = file.name.split('.').pop().toLowerCase();
            if (extension === 'csv') {
                return parseCsvGeoJson(await file.text());
            }
            if (extension === 'zip') {
                if (typeof window.shp !== 'function') {
                    throw new Error('Pustaka shapefile gagal dimuat. Periksa koneksi internet.');
                }
                return normalizeGeoJson(await window.shp(await file.arrayBuffer()));
            }
            if (extension === 'kml' || extension === 'gpx') {
                return parseXmlGeoJson(await file.text(), extension);
            }
            if (extension === 'kmz') {
                if (!window.JSZip) {
                    throw new Error('Pustaka KMZ gagal dimuat. Periksa koneksi internet.');
                }
                var archive = await window.JSZip.loadAsync(await file.arrayBuffer());
                var kmlFiles = Object.keys(archive.files).filter(function (name) {
                    return /\.kml$/i.test(name) && !archive.files[name].dir;
                });
                if (!kmlFiles.length) {
                    throw new Error('Arsip KMZ tidak berisi file KML.');
                }
                return parseXmlGeoJson(await archive.files[kmlFiles[0]].async('text'), 'kml');
            }
            if (extension === 'geojson' || extension === 'json') {
                return normalizeGeoJson(JSON.parse(await file.text()));
            }
            throw new Error('Format vektor tidak didukung. Pilih GeoJSON, CSV, ZIP shapefile, KML, KMZ, atau GPX.');
        }
        function parseGeoTiff(file) {
            var parseRaster = window.parseGeoraster || window.GeoRaster;
            if (typeof parseRaster !== 'function' || typeof window.GeoRasterLayer !== 'function') {
                throw new Error('Pustaka GeoTIFF gagal dimuat. Periksa koneksi internet.');
            }
            return parseRaster(file);
        }
        function formatFileSize(size) {
            return size >= 1024 * 1024
                ? (size / (1024 * 1024)).toFixed(1) + ' MB'
                : Math.max(1, Math.round(size / 1024)) + ' KB';
        }
        function renderRasters(rasters) {
            rasterList.replaceChildren();
            if (!rasters.length) {
                var empty = document.createElement('li');
                empty.textContent = 'Belum ada GeoTIFF tersimpan.';
                rasterList.appendChild(empty);
                return;
            }
            rasters.forEach(function (raster) {
                var row = document.createElement('li');
                var details = document.createElement('span');
                details.textContent = raster.name + ' · ' + formatFileSize(raster.file_size);
                var actions = document.createElement('span');
                var display = document.createElement('button');
                display.type = 'button';
                display.className = 'button secondary';
                display.textContent = raster.layer && map.hasLayer(raster.layer) ? 'Sembunyikan' : 'Tampilkan';
                display.addEventListener('click', async function () {
                    display.disabled = true;
                    try {
                        if (!raster.layer) {
                            display.textContent = 'Memuat...';
                            var response = await fetch('rasters.php?action=file&id=' + encodeURIComponent(raster.id));
                            if (!response.ok) {
                                var failure = await response.json();
                                throw new Error(failure.error || 'GeoTIFF tidak dapat dimuat.');
                            }
                            var georaster = await parseGeoTiff(await response.arrayBuffer());
                            raster.layer = new window.GeoRasterLayer({
                                georaster: georaster,
                                opacity: 0.75,
                                resolution: 256
                            });
                            layerControl.addOverlay(raster.layer, escapeHtml(raster.name) + ' (GeoTIFF)');
                        }
                        if (map.hasLayer(raster.layer)) {
                            map.removeLayer(raster.layer);
                        } else {
                            raster.layer.addTo(map);
                            var bounds = raster.layer.getBounds();
                            if (bounds && bounds.isValid()) {
                                map.fitBounds(bounds, {maxZoom: 16});
                            }
                        }
                        display.textContent = map.hasLayer(raster.layer) ? 'Sembunyikan' : 'Tampilkan';
                    } catch (error) {
                        display.textContent = 'Tampilkan';
                        setStatus('GeoTIFF gagal ditampilkan: ' + error.message, true);
                    } finally {
                        display.disabled = false;
                    }
                });
                var remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'button danger';
                remove.textContent = 'Hapus';
                remove.addEventListener('click', async function () {
                    if (!window.confirm('Hapus GeoTIFF "' + raster.name + '" dari penyimpanan?')) {
                        return;
                    }
                    remove.disabled = true;
                    try {
                        var response = await fetch('rasters.php?action=delete', {
                            method: 'POST',
                            headers: {'Content-Type': 'application/json'},
                            body: JSON.stringify({id: raster.id})
                        });
                        var result = await response.json();
                        if (!response.ok) {
                            throw new Error(result.error || 'GeoTIFF gagal dihapus.');
                        }
                        if (raster.layer) {
                            map.removeLayer(raster.layer);
                            layerControl.removeLayer(raster.layer);
                        }
                        loadRasters();
                        setStatus(result.message, false);
                    } catch (error) {
                        remove.disabled = false;
                        setStatus(error.message, true);
                    }
                });
                actions.appendChild(display);
                actions.appendChild(remove);
                row.appendChild(details);
                row.appendChild(actions);
                rasterList.appendChild(row);
            });
        }
        function loadRasters() {
            fetch('rasters.php').then(function (response) {
                return response.json().then(function (payload) {
                    if (!response.ok || !Array.isArray(payload.rasters)) {
                        throw new Error(payload.error || 'Daftar GeoTIFF tidak valid.');
                    }
                    var loadedById = {};
                    rasterLayers.forEach(function (raster) {
                        loadedById[raster.id] = raster;
                    });
                    rasterLayers = payload.rasters.map(function (raster) {
                        if (loadedById[raster.id]) {
                            loadedById[raster.id].file_size = raster.file_size;
                            return loadedById[raster.id];
                        }
                        return raster;
                    });
                    renderRasters(rasterLayers);
                });
            }).catch(function (error) {
                rasterList.replaceChildren();
                var failure = document.createElement('li');
                failure.textContent = 'GeoTIFF gagal dimuat: ' + error.message;
                rasterList.appendChild(failure);
            });
        }
        var importModal = document.getElementById('import-modal');
        var importForm = document.getElementById('import-form');
        var importStatus = document.getElementById('import-status');
        var saveImportButton = document.getElementById('save-import');
        document.getElementById('import-tool').addEventListener('click', function () {
            importModal.showModal();
        });
        document.getElementById('close-import').addEventListener('click', function () {
            importModal.close();
        });
        document.getElementById('layer-file').addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            if (file && !document.getElementById('layer-name').value) {
                document.getElementById('layer-name').value = file.name.replace(/\.[^.]+$/, '');
            }
        });
        importForm.addEventListener('submit', async function (event) {
            event.preventDefault();
            var file = document.getElementById('layer-file').files[0];
            var name = document.getElementById('layer-name').value.trim();
            if (!file || !name) {
                importStatus.textContent = 'Nama layer dan file wajib dipilih.';
                importStatus.className = 'modal-status error-text';
                return;
            }
            var extension = file.name.split('.').pop().toLowerCase();
            var isRaster = extension === 'tif' || extension === 'tiff';
            var sizeLimit = isRaster ? 25 * 1024 * 1024 : 5 * 1024 * 1024;
            if (file.size > sizeLimit) {
                importStatus.textContent = isRaster
                    ? 'Ukuran GeoTIFF maksimal 25 MB.'
                    : 'Ukuran file maksimal 5 MB.';
                importStatus.className = 'modal-status error-text';
                return;
            }
            saveImportButton.disabled = true;
            importStatus.textContent = 'Membaca dan memvalidasi data...';
            importStatus.className = 'modal-status';
            try {
                if (isRaster) {
                    var georaster = await parseGeoTiff(file);
                    var rasterLayer = new window.GeoRasterLayer({
                        georaster: georaster,
                        opacity: 0.75,
                        resolution: 256
                    });
                    var rasterResponse = await fetch(
                        'rasters.php?action=upload&name=' + encodeURIComponent(name)
                        + '&filename=' + encodeURIComponent(file.name),
                        {
                            method: 'POST',
                            headers: {'Content-Type': 'application/octet-stream'},
                            body: file
                        }
                    );
                    var rasterResult = await rasterResponse.json();
                    if (!rasterResponse.ok || !rasterResult.raster) {
                        throw new Error(rasterResult.error || 'GeoTIFF gagal disimpan.');
                    }
                    var rasterInfo = Object.assign(rasterResult.raster, {layer: rasterLayer});
                    rasterLayers.unshift(rasterInfo);
                    layerControl.addOverlay(rasterLayer, escapeHtml(name) + ' (GeoTIFF)');
                    rasterLayer.addTo(map);
                    renderRasters(rasterLayers);
                    var rasterBounds = rasterLayer.getBounds();
                    if (rasterBounds && rasterBounds.isValid()) {
                        map.fitBounds(rasterBounds, {maxZoom: 16});
                    }
                    importStatus.textContent = rasterResult.message;
                    importStatus.className = 'modal-status success-text';
                    document.getElementById('layer-file').value = '';
                    document.getElementById('layer-name').value = '';
                    setStatus('GeoTIFF "' + name + '" berhasil disimpan dan ditampilkan pada peta.', false);
                    return;
                }
                var geojson = await readImportFile(file);
                var encoded = JSON.stringify(geojson);
                if (new Blob([encoded]).size > 5 * 1024 * 1024) {
                    throw new Error('Ukuran GeoJSON hasil konversi melebihi 5 MB.');
                }
                var response = await fetch('layers.php', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({name: name, geojson: geojson})
                });
                var result = await response.json();
                if (!response.ok) {
                    throw new Error(result.error || 'Layer gagal disimpan.');
                }
                addImportedLayer({
                    id: result.id,
                    name: name,
                    geojson: geojson
                });
                importStatus.textContent = result.message + ' (' + geojson.features.length + ' fitur).';
                importStatus.className = 'modal-status success-text';
                document.getElementById('layer-file').value = '';
                document.getElementById('layer-name').value = '';
                setStatus('Layer "' + name + '" berhasil disimpan dan ditampilkan pada peta.', false);
            } catch (error) {
                importStatus.textContent = error.message;
                importStatus.className = 'modal-status error-text';
            } finally {
                saveImportButton.disabled = false;
            }
        });
        loadImportedLayers();
        loadRasters();

        function toggleMapLegend() {
            var legend = document.getElementById('map-legend');
            var isExpanded = legend.hidden;
            legend.hidden = !isExpanded;
            document.getElementById('legend-tool').setAttribute('aria-expanded', String(isExpanded));
            document.getElementById('map-legend-toggle').setAttribute('aria-expanded', String(isExpanded));
        }
        document.getElementById('legend-tool').addEventListener('click', toggleMapLegend);
        var profileModal = document.getElementById('profile-modal');
        document.getElementById('profile-tool').addEventListener('click', function () {
            profileModal.showModal();
        });
        document.getElementById('close-profile').addEventListener('click', function () {
            profileModal.close();
        });

        var navigationMenu = document.getElementById('nav-items');
        navigationMenu.addEventListener('click', function (event) {
            if (event.target.closest('a, button') && navigationMenu.classList.contains('show')) {
                window.bootstrap.Collapse.getOrCreateInstance(navigationMenu).hide();
            }
        });

        if (window.databasePointCount > 0) {
            setStatus(
                window.databasePointCount + ' titik tersedia di database. Aktifkan layer GeoServer "Sebaran Fasilitas BGN" pada kontrol layer untuk menampilkannya.',
                false
            );
        } else if (!window.hasCoordinateColumns) {
            setStatus('Kolom koordinat latitude/longitude belum ditemukan. Tambahkan kedua kolom agar titik tampil.', true);
        } else {
            setStatus('Belum ada titik berkoordinat. Gunakan “Tambah Data” untuk memasukkan data.', false);
        }

    }());
