/*
 * HomeView device adapter.
 *
 * Views talk only to this surface:
 *   snapshot() -> { adapter, lights, climate, security }
 *   subscribe(fn) -> unsubscribe; fn(snapshot, reason)
 *     reason is "inventory" when the device list changes, "state" when a value changes
 *   syncLights([{ id, label, roomId, roomName }])
 *   setLight(id, { on, brightness })
 *   setClimate({ setpointC, mode })
 *
 * This file ships a mock adapter that keeps values in localStorage.
 * A Home Assistant REST/WebSocket adapter can implement the same methods later.
 * That backend is intentionally not included.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "homeview.devices.v1";
  var MODES = { off: true, heat: true, cool: true, auto: true };

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(value, min, max) {
    var n = num(value, min);
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function cleanText(value, fallback) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, 40);
    return text || fallback;
  }

  function modeOf(value) {
    return MODES[value] ? value : "heat";
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function defaultState() {
    return {
      version: 1,
      lights: {},
      memory: {},
      climate: {
        id: "thermostat",
        name: "Thermostat",
        currentTempC: 21,
        setpointC: 20.5,
        mode: "heat",
        humidity: 40
      },
      security: { connected: false }
    };
  }

  function MockHomeAdapter() {
    this.listeners = [];
    this.state = this.read() || defaultState();
  }

  MockHomeAdapter.prototype.read = function () {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      var state = defaultState();
      state.lights = data.lights && typeof data.lights === "object" ? data.lights : {};
      state.memory = data.memory && typeof data.memory === "object" ? data.memory : {};
      if (data.climate && typeof data.climate === "object") {
        state.climate.currentTempC = num(data.climate.currentTempC, 21);
        state.climate.setpointC = Math.round(clamp(data.climate.setpointC, 10, 30) * 2) / 2;
        state.climate.mode = modeOf(data.climate.mode);
        state.climate.humidity = clamp(data.climate.humidity, 0, 100);
      }
      return state;
    } catch (err) {
      return null;
    }
  };

  MockHomeAdapter.prototype.save = function () {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (err) {
      /* Private browsing can refuse storage. The session still runs. */
    }
  };

  MockHomeAdapter.prototype.snapshot = function () {
    var self = this;
    var lights = Object.keys(this.state.lights).map(function (id) {
      return clone(self.state.lights[id]);
    });
    lights.sort(function (a, b) {
      var byRoom = String(a.roomName).localeCompare(String(b.roomName));
      if (byRoom) return byRoom;
      return String(a.name).localeCompare(String(b.name));
    });
    return {
      adapter: "mock",
      lights: lights,
      climate: clone(this.state.climate),
      security: clone(this.state.security)
    };
  };

  MockHomeAdapter.prototype.subscribe = function (fn) {
    this.listeners.push(fn);
    var self = this;
    return function () {
      self.listeners = self.listeners.filter(function (item) { return item !== fn; });
    };
  };

  MockHomeAdapter.prototype.emit = function (reason) {
    this.save();
    var snap = this.snapshot();
    this.listeners.slice().forEach(function (fn) { fn(snap, reason); });
  };

  MockHomeAdapter.prototype.syncLights = function (switches) {
    var next = {};
    var changed = false;
    var prev = this.state.lights;
    var list = switches || [];
    var i;
    for (i = 0; i < list.length; i++) {
      var sw = list[i];
      var id = String(sw.id);
      var old = prev[id] || this.state.memory[id];
      var light = {
        id: id,
        name: cleanText(sw.label, "Light"),
        roomId: sw.roomId || null,
        roomName: sw.roomName || "Unassigned",
        on: old ? !!old.on : false,
        brightness: old ? clamp(Math.round(old.brightness), 0, 100) : 80,
        kind: "light"
      };
      next[id] = light;
      var before = prev[id];
      if (!before || before.name !== light.name || before.roomId !== light.roomId || before.roomName !== light.roomName || before.on !== light.on || before.brightness !== light.brightness) {
        changed = true;
      }
    }
    if (Object.keys(prev).length !== Object.keys(next).length) changed = true;
    this.state.lights = next;
    if (changed) this.emit("inventory");
  };

  MockHomeAdapter.prototype.setLight = function (id, patch) {
    var light = this.state.lights[id];
    if (!light || !patch) return;
    if (typeof patch.brightness === "number" && isFinite(patch.brightness)) {
      light.brightness = clamp(Math.round(patch.brightness), 0, 100);
      light.on = light.brightness > 0;
    }
    if (typeof patch.on === "boolean") {
      light.on = patch.on;
      if (light.on && light.brightness === 0) light.brightness = 80;
    }
    this.state.memory[id] = { on: light.on, brightness: light.brightness };
    this.emit("state");
  };

  MockHomeAdapter.prototype.setClimate = function (patch) {
    if (!patch) return;
    var climate = this.state.climate;
    if (typeof patch.setpointC === "number" && isFinite(patch.setpointC)) {
      climate.setpointC = Math.round(clamp(patch.setpointC, 10, 30) * 2) / 2;
    }
    if (patch.mode) climate.mode = modeOf(patch.mode);
    this.emit("state");
  };

  MockHomeAdapter.prototype.clearSaved = function () {
    this.state = defaultState();
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignore */ }
    this.emit("inventory");
  };

  global.HomeDevices = new MockHomeAdapter();
})(typeof window !== "undefined" ? window : globalThis);
