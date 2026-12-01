(function () {
    'use strict';

    var mapElement = document.getElementById('coordinate-map');
    var status = document.getElementById('coordinate-picker-status');
    if (!mapElement || !status) {
        return;
    }
    if (!window.L) {
        status.textContent = 'Peta pemilih koordinat gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.';
        return;
    }

    var form = mapElement.closest('form');
    var latitudeInput = form.elements.namedItem(mapElement.dataset.latitudeField);
    var longitudeInput = form.elements.namedItem(mapElement.dataset.longitudeField);
    if (!latitudeInput || !longitudeInput) {
        status.textContent = 'Kolom koordinat tidak dapat ditemukan pada formulir.';
        return;
    }

    var map = L.map(mapElement).setView([-7.677567, 110.406899], 12);
    var baseLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);
    var marker = null;

    function getCoordinatesFromInputs() {
        var latitudeText = latitudeInput.value.trim();
        var longitudeText = longitudeInput.value.trim();
        if (latitudeText === '' || longitudeText === '') {
            return null;
        }

        var latitude = Number(latitudeText);
        var longitude = Number(longitudeText);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
            || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            return null;
        }
        return {latitude: latitude, longitude: longitude};
    }

    function updateMarkerFromInputs() {
        var coordinates = getCoordinatesFromInputs();
        if (!coordinates) {
            if (marker) {
                map.removeLayer(marker);
                marker = null;
            }
            return;
        }

        var location = [coordinates.latitude, coordinates.longitude];
        if (marker) {
            marker.setLatLng(location);
        } else {
            marker = L.marker(location).addTo(map);
        }
    }

    latitudeInput.addEventListener('input', updateMarkerFromInputs);
    longitudeInput.addEventListener('input', updateMarkerFromInputs);
    map.on('click', function (event) {
        latitudeInput.value = event.latlng.lat.toFixed(7);
        longitudeInput.value = event.latlng.lng.toFixed(7);
        updateMarkerFromInputs();
        status.textContent = 'Koordinat dipilih: longitude ' + longitudeInput.value
            + ', latitude ' + latitudeInput.value + '.';
    });
    baseLayer.on('tileerror', function () {
        status.textContent = 'Peta dasar gagal dimuat. Periksa koneksi internet; pemilihan koordinat masih bisa dicoba.';
    });

    var initialCoordinates = getCoordinatesFromInputs();
    if (initialCoordinates) {
        map.setView([initialCoordinates.latitude, initialCoordinates.longitude], 15);
        updateMarkerFromInputs();
        status.textContent = 'Lokasi dari kolom koordinat saat ini ditandai pada peta.';
    }
}());
