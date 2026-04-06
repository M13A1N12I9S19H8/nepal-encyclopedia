// ==========================
// Nepal Encyclopedia Map - Clean JS
// ==========================

document.addEventListener('DOMContentLoaded', function() {

  // Initialize map
  const map = L.map('map').setView([28.3949, 84.1240], 7);

  L.tileLayer(
    'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    { attribution: '&copy; OpenStreetMap & CartoDB' }
  ).addTo(map);

  // Global arrays
  let places = [];
  let markers = [];

  // ==========================
  // Marker Icons
  // ==========================
  function getMarkerIcon(category) {
    let color = 'blue';
    if (category === 'temple') color = 'red';
    if (category === 'river') color = 'cyan';
    if (category === 'road') color = 'black';
    if (category === 'attraction') color = 'orange';
    if (category === 'mountain') color = 'gray';

    return L.icon({
      iconUrl: `https://maps.google.com/mapfiles/ms/icons/${color}-dot.png`,
      iconSize: [30, 40],
      iconAnchor: [15, 40],
      popupAnchor: [0, -35]
    });
  }

  // ==========================
  // Load JSON Data
  // ==========================
  fetch('places.json')
    .then(res => res.json())
    .then(data => {
      places = data.places || data; // handle both structures
      populateDistrictDropdown();
      createMarkers(places);
    })
    .catch(err => console.error('Failed to load JSON:', err));

  // ==========================
  // Populate District Dropdown
  // ==========================
  function populateDistrictDropdown() {
    const districtSet = new Set(places.map(p => p.district));
    const sortedDistricts = Array.from(districtSet).sort();
    const select = document.getElementById('districtFilter');

    // Remove any old options except "all"
    select.querySelectorAll('option:not([value="all"])').forEach(o => o.remove());

    sortedDistricts.forEach(district => {
      const option = document.createElement('option');
      option.value = district;
      option.textContent = district;
      select.appendChild(option);
    });
  }

  // ==========================
  // Filter by District
  // ==========================
  const districtSelect = document.getElementById('districtFilter');
  districtSelect.addEventListener('change', function() {
    const selected = this.value;
    const filtered = selected === 'all' ? places : places.filter(p => p.district === selected);
    createMarkers(filtered);
  });

  // ==========================
  // Search Function
  // ==========================
  const searchInput = document.getElementById('search');
  searchInput.addEventListener('input', function() {
    const query = this.value.toLowerCase();
    const result = places.find(p => p.name.toLowerCase().includes(query));

    if (result) {
      const lat = result.lat || result.coordinates.lat;
      const lng = result.lng || result.coordinates.lng;
      map.setView([lat, lng], 10);
      openCard(result);
    }
  });

  // ==========================
  // Create Markers
  // ==========================
  function createMarkers(filteredPlaces) {
    // Remove existing
    markers.forEach(m => map.removeLayer(m));
    markers = [];

    filteredPlaces.forEach(place => {
      const lat = place.lat || place.coordinates.lat;
      const lng = place.lng || place.coordinates.lng;

      const marker = L.marker([lat, lng], { icon: getMarkerIcon(place.category), title: place.name })
        .addTo(map)
        .on('click', () => openCard(place));

      
      

      markers.push(marker);
    });
  }

  // ==========================
  // Open Card Panel
  // ==========================
  function openCard(place) {
    const card = document.getElementById("card");

    document.getElementById("placeName").innerText = place.name;
    document.getElementById("placeImage").src = place.image;
    document.getElementById("placeDesc").innerText = place.desc || place.description;
    document.getElementById("route").innerText = place.route || '';
    document.getElementById("hospitality").innerText = place.hospitality || '';
    document.getElementById("access").innerText = place.access || '';
    document.getElementById("video").src = place.video || '';

    card.classList.remove("hidden");
    setTimeout(() => card.classList.add("show"), 10);
  }

  // ==========================
  // Close Card Panel
  // ==========================
  document.getElementById("closeBtn").onclick = () => {
    const card = document.getElementById("card");
    card.classList.remove("show");
    setTimeout(() => {
      card.classList.add("hidden");
      document.getElementById("video").src = "";
    }, 300);
  };

  // ==========================
  // Optional: Load Roads & Rivers GeoJSON
  // ==========================
  fetch('roads.geojson')
    .then(res => res.json())
    .then(data => L.geoJSON(data, { style: { color: "black", weight: 3 } }).addTo(map))
    .catch(() => {});

  fetch('rivers.geojson')
    .then(res => res.json())
    .then(data => L.geoJSON(data, { style: { color: "blue", weight: 2 } }).addTo(map))
    .catch(() => {});

});