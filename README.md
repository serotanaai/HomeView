# HomeView

HomeView is the first piece of Dad's Christmas 2026 smart home controller.

The controller is a Home Assistant setup with a custom web app on an iPad, an Ezlo Plus Z-Wave hub for the Leviton light switches, a Honeywell RedLINK thermostat, and Ring motion sensors. HomeView is that iPad app. This version is a top-floor planner and a dark, touch-first dashboard. It is a static site: open it locally, or host it on GitHub Pages. There is no server in this version.

The 3D plan is the home screen. Rooms, climate, security, and settings sit beside it, the way a Savant-style controller keeps the house one tap away. Everything on screen is driven by a mock device adapter so a Home Assistant backend can replace it later.

## What you can do

The Home tab is a 3D model of the top floor.

- The building starts as a placeholder rectangle, **20.4 m × 11.8 m** (about 67 × 39 ft), rotated **about 20°** off east–west. Change the width, depth, and rotation, or drag the corners. Switch the outline to freeform and add corners when a rectangle is the wrong shape.
- Drag, resize, and rename rooms. Add a hallway, bathroom, linen closet, or any other room.
- Place one Ezlo hub, as many labeled light switches as you need, and one repeater. Each switch becomes a light you can turn on and dim from the room sheet or the Rooms tab.
- Dashed rings show an **approximate** Z-Wave range around the hub and the repeater. The default radius is 12 m, and the slider changes it. The rings are a planning guide.
- Drag to orbit, pinch or use the buttons to zoom, and tap Top for a top-down view. The compass keeps north readable while you orbit.
- The layout is saved in this browser. Export or import a JSON file. When a layout is worth keeping in the repo, commit it as `layouts/top-floor.json`. If that file is present and this browser has no saved layout yet, HomeView loads it.

Aerial photos of the house show the roof, so the outline and the rooms are placeholders until someone arranges them on the plan. The banner on the home screen says so.

The other tabs:

- **Rooms** — one tile per room, with on/off and a dimmer for each light placed there.
- **Climate** — a thermostat card on mock readings.
- **Security** — placeholder cards for cameras and motion sensors.
- **Settings** — range, layout file, and the device backend.

The shell is meant for a landscape iPad: large targets, touch drag, and a dark layout. Look mode orbits the model and opens a room when you tap it. Arrange mode moves rooms, corners, and markers.

## Run it

The 3D library loads from a CDN, so the browser needs a network connection.

- **From the repo:** open `index.html` in a current browser.
- **GitHub Pages:** in the repo settings, set Pages to deploy from the `main` branch, `/` (root). The site URL is the HomeView app.

Landscape leaves room for the plan and the side panels.

## Architecture

```
iPad browser
  HomeView (these static files)
    Home, Rooms, Climate, Security, Settings
    device adapter
      mock adapter          this version, js/devices.js
      Home Assistant        later, same methods
Home Assistant (planned)
  Ezlo Plus hub
    Z-Wave: Leviton switches, repeater
  Honeywell RedLINK thermostat
  Ring motion sensors
```

`js/devices.js` is the only device layer. Views call `snapshot`, `subscribe`, `syncLights`, `setLight`, and `setClimate`. The mock keeps light levels and thermostat settings in `localStorage`. A later Home Assistant adapter can implement those same methods with the REST and WebSocket APIs. This version ships the mock adapter only.

Lights on the Rooms tab, and in a room's sheet, are the switch markers from the floor plan. Move a switch into a room and it shows up there.

An exported layout looks like this. `building.corners` is the outline. `width` and `depth` are its bounding size in meters. `rotationDeg` is how far the long side sits off east–west.

```json
{
  "version": 1,
  "name": "top-floor",
  "units": "m",
  "building": {
    "mode": "rectangle",
    "width": 20.4,
    "depth": 11.8,
    "rotationDeg": 20,
    "corners": []
  },
  "rooms": [],
  "hub": { "x": 0, "z": 0 },
  "repeater": null,
  "switches": [],
  "rangeRadiusM": 12
}
```

## Roadmap

1. **Now.** Top-floor planner, dashboard shell, mock lights and thermostat, approximate Z-Wave rings, layout saved in the browser and as JSON.
2. **Measured plan.** Arrange the real rooms and commit `layouts/top-floor.json`.
3. **Home Assistant adapter.** Swap the mock adapter for a REST and WebSocket backend, leaving the views in place.
4. **Z-Wave.** Bring the Leviton switches in through the Ezlo Plus hub, and check repeater placement against this plan.
5. **Climate.** Replace the mock thermostat with the Honeywell RedLINK integration.
6. **Security.** Replace the placeholder cards with Ring motion and cameras.
7. **Daily driver.** Scenes and a kiosk layout so the iPad can stay on as the home screen.

## Keep private details out

This repository is public. Keep out a street address, map coordinates, Wi-Fi details, IP addresses, device serial numbers, tokens, and passwords. Room labels on the plan are fine. Keep exported layouts free of those private details too.
