'use strict';

const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_TTL = 30 * 60 * 1000;
const UNIT_KEY = 'my-weather:unit';
const HISTORY_KEY = 'my-weather:history';
const numberFormat = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });

const ui = {
  form: document.getElementById('search-form'),
  input: document.getElementById('city-input'),
  searchButton: document.getElementById('search-button'),
  unitButton: document.getElementById('unit-button'),
  message: document.getElementById('message'),
  resultsPanel: document.getElementById('results-panel'),
  resultsList: document.getElementById('results-list'),
  historyPanel: document.getElementById('history-panel'),
  historyList: document.getElementById('history-list'),
  weatherPanel: document.getElementById('weather-panel'),
  currentCard: document.getElementById('current-card'),
  locationName: document.getElementById('location-name'),
  sourceLabel: document.getElementById('source-label'),
  icon: document.getElementById('current-icon'),
  temperature: document.getElementById('current-temp'),
  description: document.getElementById('current-description'),
  feelsLike: document.getElementById('feels-like'),
  humidity: document.getElementById('humidity'),
  wind: document.getElementById('wind-speed'),
  forecastList: document.getElementById('forecast-list')
};

// map codes to weather , emoji copied from telegram
const weatherGroups = [
  { codes: [0], text: 'صاف', icon: '☀️', nightIcon: '🌙' },
  { codes: [1, 2], text: 'کمی ابری', icon: '⛅', nightIcon: '☁️' },
  { codes: [3], text: 'ابری', icon: '☁️' },
  { codes: [45, 48], text: 'مه', icon: '🌫️' },
  { codes: [51, 53, 55, 56, 57], text: 'نم‌نم باران', icon: '🌦️' },
  { codes: [61, 63, 65, 66, 67], text: 'باران', icon: '🌧️' },
  { codes: [71, 73, 75, 77], text: 'برف', icon: '🌨️' },
  { codes: [80, 81, 82], text: 'رگبار باران', icon: '🌧️' },
  { codes: [85, 86], text: 'رگبار برف', icon: '❄️' },
  { codes: [95, 96, 99], text: 'رعد و برق', icon: '⛈️' }
];

let busy = false;
let activeWeather = null;
let unit = readStorage(UNIT_KEY) === 'F' ? 'F' : 'C';
const savedHistory = readStorage(HISTORY_KEY);
let history = Array.isArray(savedHistory) ? savedHistory.slice(0, 5) : [];

//reading from cache storage
function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (error) {
    return null;
  }
}

// write new data to the cache
function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn('ذخیره‌سازی محلی در دسترس نیست.', error);
  }
}

// find and map codes to discripton and icon of the weather
function getWeatherInfo(code, isDay = true) {
  const group = weatherGroups.find(item => item.codes.includes(code));
  if (!group) return { text: 'نامشخص', icon: '❔' };
  return { text: group.text, icon: !isDay && group.nightIcon ? group.nightIcon : group.icon };
}

// cahce based on latitude and longitude of the city 
function cacheKey(city) {
  return `my-weather:forecast:${city.latitude},${city.longitude}`;
}
// sent http get request
async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}


//build and send search city request
async function searchCities(name) {
  const params = new URLSearchParams({ name, count: '5', language: 'fa' });
  const data = await fetchJSON(`${SEARCH_URL}?${params}`);
  return Array.isArray(data.results) ? data.results : [];
}
//request for today weather and 7 coming days
async function fetchForecast(city) {
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '7'
  });
  const data = await fetchJSON(`${FORECAST_URL}?${params}`);
  return data;
}
// show a massage , can be warning or error or etc ..
function showMessage(text = '', type = 'info') {
  ui.message.textContent = text;
  ui.message.className = `message ${type}`;
  ui.message.hidden = !text;
}
// avoid to use the app while another request is getting fetch
function setBusy(value) {
  busy = value;
  ui.searchButton.disabled = value;
  ui.searchButton.textContent = value ? 'در حال دریافت…' : 'جستجو';
  ui.input.disabled = value;
  ui.form.setAttribute('aria-busy', String(value));
// disable buttons
  for (const button of document.querySelectorAll('.result-button, .history-button')) {
    button.disabled = value;
  }
}
// create dynamic html element 
function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}
// seperate citys based on provinenc and country to avoid mistake beacouse of same name
function cityLabel(city) {
  return [city.name, city.admin1 || 'استان نامشخص', city.country || 'کشور نامشخص'].join('، ');
}

// clear previos search result
function clearResults() {
  ui.resultsList.replaceChildren();
  ui.resultsPanel.hidden = true;
}
// show possible option and wait for user choise
function renderResults(cities) {
  ui.resultsList.replaceChildren();
  for (const city of cities) {
    const item = element('li');
    const button = element('button', 'result-button', cityLabel(city));
    button.type = 'button';
    button.disabled = busy;
    button.addEventListener('click', () => selectCity(city));
    item.append(button);
    ui.resultsList.append(item);
  }
  ui.resultsPanel.hidden = false;
}
// show and keep last five city searched
function renderHistory() {
  ui.historyList.replaceChildren();
  for (const city of history) {
    const button = element('button', 'history-button', `${city.name}، ${city.country || 'کشور نامشخص'}`);
    button.type = 'button';
    button.title = cityLabel(city);
    button.disabled = busy;
    button.addEventListener('click', () => selectCity(city));
    ui.historyList.append(button);
  }
  ui.historyPanel.hidden = history.length === 0;
}
// saving previos items
// duplicate search goes first in the list based on city position not name
function rememberCity(city) {
  history = [city, ...history.filter(item => cacheKey(item) !== cacheKey(city))].slice(0, 5);
  writeStorage(HISTORY_KEY, history);
  renderHistory();
}
// show farenhite or cellisous 
function formatTemperature(value) {
  if (!Number.isFinite(value)) return 'نامشخص';
  const converted = unit === 'F' ? value * 9 / 5 + 32 : value;
  return `${numberFormat.format(converted)}\u00a0°${unit}`;
}
// show a value attach to it's metric
function formatMeasurement(value, suffix) {
  return `${numberFormat.format(value)}${suffix}`;
}

// make weekday persian
function weekday(date) {
  return new Date(date).toLocaleDateString('fa-IR', {
    weekday: 'long'
  });
}
// create seven card for seven days
function renderDaily(daily) {
  ui.forecastList.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const info = getWeatherInfo(daily.weather_code[i]);
    const card = element('article', 'day-card');
    const heading = element('h3', '', i === 0 ? 'امروز' : weekday(daily.time[i]));
    const icon = element('span', 'day-icon', info.icon);
    icon.setAttribute('aria-hidden', 'true');
    const description = element('p', 'day-description', info.text);
    const temps = element('div', 'day-temps');
    const high = element('div', '', 'بیشینه: ');
    high.append(element('strong', '', formatTemperature(daily.temperature_2m_max[i])));
    const low = element('div', '', 'کمینه: ');
    low.append(element('strong', 'low', formatTemperature(daily.temperature_2m_min[i])));
    temps.append(high, low);
    const rain = element('p', 'rain', `احتمال بارش: ${formatMeasurement(daily.precipitation_probability_max[i], '٪')}`);
    card.append(heading, icon, description, temps, rain);
    ui.forecastList.append(card);
  }
}
// data age to minute
function ageMinutes(timestamp) {
  return Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
}
// show card and it's status 
function renderWeather() {
  if (!activeWeather) return;
  const { city, data, timestamp, source } = activeWeather;
  const current = data.current;
  const info = getWeatherInfo(current.weather_code, current.is_day === 1);
  ui.locationName.textContent = `${city.name}، ${city.country || 'کشور نامشخص'}`;
  ui.currentCard.classList.toggle('night', current.is_day === 0);
  ui.icon.textContent = info.icon;
  ui.description.textContent = info.text;
  ui.temperature.textContent = formatTemperature(current.temperature_2m);
  ui.feelsLike.textContent = formatTemperature(current.apparent_temperature);
  ui.humidity.textContent = formatMeasurement(current.relative_humidity_2m, '٪');
  ui.wind.textContent = formatMeasurement(current.wind_speed_10m, ' کیلومتر بر ساعت');
  const age = numberFormat.format(ageMinutes(timestamp));
  if (source === 'stale') {
    ui.sourceLabel.textContent = `داده‌ی قدیمی • دریافت‌شده ${age} دقیقه پیش (حافظه موقت) • آغاز پیش‌بینی: ${new Date(`${data.daily.time[0]}T00:00:00Z`).toLocaleDateString('fa-IR', { timeZone: 'UTC' })}`;
  } else if (source === 'cache') {
    ui.sourceLabel.textContent = `حافظه موقت • دریافت‌شده ${age} دقیقه پیش`;
  } else {
    ui.sourceLabel.textContent = 'داده دریافت‌شده از سرویس هواشناسی';
  }
  renderDaily(data.daily);
  ui.weatherPanel.hidden = false;
}
// keep prev search
function displayWeather(city, entry, source) {
  activeWeather = { city, data: entry.data, timestamp: entry.timestamp, source };
  renderWeather();
  rememberCity(city);
}
// get weather if not cached
async function loadWeather(city) {
  showMessage('در حال دریافت وضعیت هوا…');
  ui.weatherPanel.hidden = true;
  activeWeather = null;

  const key = cacheKey(city);
  const cached = readStorage(key);
  const age = cached ? Date.now() - cached.timestamp : Infinity;
  if (cached && age >= 0 && age < CACHE_TTL) {
    displayWeather(city, cached, 'cache');
    showMessage();
    return;
  }

  let data;

  try {
    data = await fetchForecast(city);
  } catch (error) {

    if (cached){
      displayWeather(city , cached , 'stale')
      showMessage('اتصال ناموفق اما داده قدیمی موجود است' , 'warning')
    }
    showMessage('دریافت وضعیت هوا ناموفق بود. اتصال اینترنت را بررسی کنید.', 'error');
    return;
  }

  // write data to the cache
  const entry = { timestamp: Date.now(), data };
  writeStorage(key, entry);
  displayWeather(city, entry, 'live');
  showMessage();
}

//select city from fetch result or history 
async function selectCity(city) {
  if (busy) return;
  clearResults();
  ui.input.value = city.name;
  setBusy(true);
  try {
    await loadWeather(city);
  } finally {
    setBusy(false);
  }
}
// handle search function
async function handleSearch(event) {
  event.preventDefault();
  if (busy) return;
  const name = ui.input.value.trim();
  clearResults();
  if (!name) {
    showMessage('لطفاً نام شهر را وارد کنید.', 'error');
    ui.input.focus();
    return;
  }

  ui.weatherPanel.hidden = true;
  activeWeather = null;
  setBusy(true);
  showMessage('در حال جستجوی شهر…');
  try {
    const cities = await searchCities(name);
    if (cities.length === 0) {
      showMessage('شهری با این نام پیدا نشد', 'error');
    } else if (cities.length === 1) {
      await loadWeather(cities[0]);
    } else {
      renderResults(cities);
      showMessage();
    }
  } catch (error) {
    showMessage('جستجوی شهر ناموفق بود. اتصال اینترنت را بررسی کرده و دوباره تلاش کنید.', 'error');
    
  } finally {
    setBusy(false);
  }
}
// Update the temperature unit button
function updateUnitButton() {
  ui.unitButton.textContent = unit === 'C' ? '°C' : '°F';
}
// toggle tempeture unit
function toggleUnit() {
  unit = unit === 'C' ? 'F' : 'C';
  writeStorage(UNIT_KEY, unit);
  updateUnitButton();
  renderWeather();
}

ui.form.addEventListener('submit', handleSearch);
ui.unitButton.addEventListener('click', toggleUnit);
updateUnitButton();
renderHistory();
