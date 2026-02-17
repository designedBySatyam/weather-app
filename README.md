# NIMBUS Weather App

NIMBUS is a responsive weather dashboard built with plain HTML, CSS, and JavaScript.
It provides live weather conditions, hourly and daily forecasts, air quality insights, and saved locations.

## Features

- City search with autocomplete suggestions
- Current weather with:
  - temperature and condition icon
  - feels-like context
  - humidity, dew point, precipitation, and wind details
- Wind compass and 24-hour temperature trend chart
- Next 5 hours forecast cards
- 7-day forecast with high/low range bars
- Air Quality (US AQI) with pollutant breakdown (PM2.5, PM10, O3, NO2, CO)
- Sunrise, sunset, UV index, and visibility
- Geolocation support (`Use My Location`)
- Favorites sidebar with local persistence
- Light/dark theme toggle
- Animated atmospheric background and weather particles
- Client-side weather response caching (session-based)

## Tech Stack

- HTML5
- CSS3
- Vanilla JavaScript (no framework)
- Open-Meteo APIs
- BigDataCloud reverse geocoding API

## APIs Used

- Geocoding: `https://geocoding-api.open-meteo.com/v1/search`
- Weather forecast: `https://api.open-meteo.com/v1/forecast`
- Air quality: `https://air-quality-api.open-meteo.com/v1/air-quality`
- Reverse geocoding: `https://api.bigdatacloud.net/data/reverse-geocode-client`

No API key is required for the current setup.

## Project Structure

```text
weather-app/
  index.html
  style.css
  app.js
```

## Run Locally

1. Open a terminal in the project folder.
2. Start a local static server.

```bash
python -m http.server 5500
```

3. Open:

`http://localhost:5500`

## Why a Local Server?

Some browser features (especially geolocation) are restricted on `file://` pages.
Running on `http://localhost` avoids those issues.

## Configuration Notes

In `app.js`, you can adjust:

- `state.active.cityName` for default city
- `CACHE_TTL` for weather cache duration
- unit defaults (`state.unit`)

Local/session storage keys used:

- `nimbusLight`
- `nimbusVisited`
- `nimbusFavs`
- `nimbus_wx_<lat>_<lon>_<unit>`

## Troubleshooting

- If location fails, allow browser location permission and retry.
- If data is unavailable, check internet/API availability.
- If symbols look garbled, ensure files are saved as UTF-8 encoding.
