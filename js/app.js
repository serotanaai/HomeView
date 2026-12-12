(function (global) {
  "use strict";

  var LAYOUT_KEY = "homeview.layout.v1";
  var planner = null;
  var userEdited = false;
  var saveTimer = 0;
  var pendingLayout = null;
  var lastSig = "";
  var toastTimer = 0;

  var LOOK_HINT = "Drag to orbit. Pinch to zoom. Tap a room for its lights.";
  var ARRANGE_HINT = "Drag rooms, switches, the hub, the repeater, and the corners.";

  function $(id) { return document.getElementById(id); }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function formatM(n) {
    var r = Math.round(Number(n) * 100) / 100;
    if (!isFinite(r)) return "";
    return String(r);
  }

  function aboutFeet(width, depth) {
    var fw = Math.round(width * 3.2808399);
    var fd = Math.round(depth * 3.2808399);
    return "about " + fw + " × " + fd + " ft";
  }

  function toast(message, kind) {
    var el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.dataset.kind = kind || "ok";
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  function readLayout() {
    try {
      var raw = localStorage.getItem(LAYOUT_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      return data;
    } catch (err) {
      return null;
    }
  }

  function flushSave() {
    if (!pendingLayout) return;
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(pendingLayout));
    } catch (err) { /* storage may be unavailable */ }
  }

  function saveSoon(layout) {
    pendingLayout = layout;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 180);
  }

  function typingName() {
    var el = document.activeElement;
    if (!el || !el.dataset) return false;
    return el.dataset.field === "room-name" || el.dataset.field === "switch-label";
  }

  function signature(layout) {
    var switches = layout.switches.map(function (sw) {
      return [sw.id, sw.label, sw.roomId || "", sw.roomName || ""].join("~");
    }).join("|");
    var rooms = layout.rooms.map(function (room) {
      return room.id + ":" + room.name;
    }).join("|");
    return switches + "#" + rooms;
  }

  function lightsFor(roomId, snap) {
    return snap.lights.filter(function (light) {
      if (roomId) return light.roomId === roomId;
      return !light.roomId;
    });
  }

  function showView(name) {
    var views = document.querySelectorAll(".view");
    var buttons = document.querySelectorAll(".nav-btn");
    Array.prototype.forEach.call(views, function (view) {
      view.classList.toggle("active", view.id === "view-" + name);
    });
    Array.prototype.forEach.call(buttons, function (button) {
      var on = button.dataset.view === name;
      button.classList.toggle("is-active", on);
      if (on) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (name === "home" && planner) planner.resize();
  }

  function setIfIdle(el, value) {
    if (!el || document.activeElement === el) return;
    var next = String(value);
    if (el.value !== next) el.value = next;
  }

  function refreshChrome(layout) {
    setIfIdle($("build-width"), formatM(layout.building.width));
    setIfIdle($("build-depth"), formatM(layout.building.depth));
    setIfIdle($("build-rotation"), formatM(layout.building.rotationDeg));
    var rangeText = formatM(layout.rangeRadiusM) + " m";
    var readout = $("range-readout");
    var settingsReadout = $("settings-range-readout");
    if (readout) readout.textContent = rangeText;
    if (settingsReadout) settingsReadout.textContent = rangeText;
    Array.prototype.forEach.call(document.querySelectorAll('[data-field="range"]'), function (el) {
      setIfIdle(el, layout.rangeRadiusM);
    });
    var hint = $("size-hint");
    if (hint) {
      hint.textContent = formatM(layout.building.width) + " × " + formatM(layout.building.depth) + " m · " + aboutFeet(layout.building.width, layout.building.depth);
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-outline]"), function (button) {
      var on = button.dataset.outline === layout.building.mode;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var repeaterBtn = $("repeater-toggle");
    if (repeaterBtn && repeaterBtn.dataset.armed !== "1") {
      repeaterBtn.textContent = layout.repeater ? "Remove repeater" : "Place repeater";
    }
    var summary = $("floor-summary");
    if (summary) summary.textContent = summaryText(layout);
  }

  function summaryText(layout) {
    var names = layout.rooms.map(function (room) { return room.name; }).join(", ");
    return "Top floor placeholder. " + formatM(layout.building.width) + " by " + formatM(layout.building.depth) +
      " meters, " + formatM(layout.building.rotationDeg) + " degrees off east-west. Rooms: " +
      (names || "none") + ". Ezlo hub. " + (layout.repeater ? "Repeater placed. " : "No repeater. ") +
      layout.switches.length + " light switches. Approximate range " + formatM(layout.rangeRadiusM) + " meters.";
  }

  function syncFromLayout(layout) {
    var sig = signature(layout);
    if (sig === lastSig) {
      planner.setLightPower(global.HomeDevices.snapshot().lights);
      return;
    }
    lastSig = sig;
    global.HomeDevices.syncLights(layout.switches);
    renderRooms(global.HomeDevices.snapshot());
    if (!typingName()) renderInspector();
  }

  function onLayout(event) {
    var detail = event.detail || {};
    var layout = event.layout;
    if (!detail.fromLoad) {
      userEdited = true;
      saveSoon(layout);
      var saved = $("saved-line");
      if (saved) saved.textContent = "Saved on this iPad";
    }
    refreshChrome(layout);
    syncFromLayout(layout);
    if (detail.structural && !detail.drag && !typingName()) renderInspector();
  }

  function renderRooms(snap) {
    var mount = $("rooms-mount");
    if (!mount || !planner) return;
    var layout = planner.getLayout();
    var html = layout.rooms.map(function (room) {
      var lights = lightsFor(room.id, snap);
      return '<article class="room-tile" style="--room:' + escapeHtml(room.color) + '" data-room-card="' + escapeHtml(room.id) + '">' +
        '<h2 data-room-title="' + escapeHtml(room.id) + '">' + escapeHtml(room.name) + "</h2>" +
        '<p class="room-kicker">' + lights.length + (lights.length === 1 ? " light" : " lights") + "</p>" +
        lightListHtml(lights, "No light switches in this room yet.") +
        '<div class="btn-row"><button type="button" class="text-btn" data-action="add-switch" data-room="' + escapeHtml(room.id) + '">Add switch</button>' +
        '<button type="button" class="linkish" data-action="show-room" data-room="' + escapeHtml(room.id) + '">Show on plan</button></div></article>';
    }).join("");
    var loose = lightsFor(null, snap);
    if (loose.length) {
      html += '<article class="room-tile" style="--room:#8d877c"><h2>Unassigned</h2><p class="room-kicker">Switches outside every room</p>' +
        lightListHtml(loose, "") + "</article>";
    }
    if (!layout.rooms.length && !loose.length) {
      html = '<article class="room-tile"><h2>No rooms yet</h2><p class="empty-note">Add rooms from Arrange on the home plan.</p></article>';
    }
    mount.innerHTML = html;
    patchLights(snap);
  }

  function lightListHtml(lights, empty) {
    if (!lights.length) return '<p class="empty-note">' + escapeHtml(empty) + "</p>";
    return lights.map(lightRowHtml).join("");
  }

  function lightRowHtml(light) {
    var on = !!light.on;
    return '<div class="light-row' + (on ? " is-on" : "") + '" data-light="' + escapeHtml(light.id) + '">' +
      '<div class="light-top"><span class="light-name">' + escapeHtml(light.name) + "</span>" +
      '<button type="button" class="power' + (on ? " is-on" : "") + '" data-action="toggle-light" data-id="' + escapeHtml(light.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
      "<i></i><span class=\"sr-only\">" + (on ? "On" : "Off") + "</span></button></div>" +
      '<label class="dimmer-label"><span>Dimmer</span><span class="brightness" data-brightness-label>' + Math.round(light.brightness) + "%</span>" +
      '<input type="range" min="0" max="100" step="1" value="' + Math.round(light.brightness) + '" data-light-range="' + escapeHtml(light.id) + '" aria-label="Dimmer for ' + escapeHtml(light.name) + '"></label></div>';
  }

  function patchLights(snap) {
    var byId = {};
    snap.lights.forEach(function (light) { byId[light.id] = light; });
    Array.prototype.forEach.call(document.querySelectorAll("[data-light]"), function (row) {
      var light = byId[row.dataset.light];
      if (!light) return;
      row.classList.toggle("is-on", !!light.on);
      var button = row.querySelector(".power");
      if (button) {
        button.classList.toggle("is-on", !!light.on);
        button.setAttribute("aria-pressed", light.on ? "true" : "false");
        var label = button.querySelector(".sr-only");
        if (label) label.textContent = light.on ? "On" : "Off";
      }
      var slider = row.querySelector("input[type=range]");
      if (slider && document.activeElement !== slider) slider.value = String(Math.round(light.brightness));
      var bright = row.querySelector("[data-brightness-label]");
      if (bright) bright.textContent = Math.round(light.brightness) + "%";
    });
  }

  function climateStatus(climate) {
    if (climate.mode === "off") return "Off · mock";
    if (climate.mode === "auto") return "Auto · mock";
    if (climate.mode === "cool") {
      return climate.setpointC < climate.currentTempC - 0.15 ? "Cool on · mock" : "Cool idle · mock";
    }
    return climate.setpointC > climate.currentTempC + 0.15 ? "Heat on · mock" : "Heat idle · mock";
  }

  function renderClimate(snap) {
    var mount = $("climate-mount");
    if (!mount) return;
    var climate = snap.climate;
    var modes = ["off", "heat", "cool", "auto"];
    mount.innerHTML = '<article class="climate-card">' +
      "<h2>Thermostat</h2>" +
      '<p class="temp-value" data-current-temp>' + climate.currentTempC.toFixed(1) + '<span class="temp-unit">°</span></p>' +
      '<p class="temp-caption">Current · mock · humidity ' + Math.round(climate.humidity) + "%</p>" +
      '<div class="setpoint"><button type="button" class="step-btn" data-action="setpoint-down" aria-label="Lower setpoint">−</button>' +
      "<div><strong data-setpoint>" + climate.setpointC.toFixed(1) + "°</strong><span>Setpoint</span></div>" +
      '<button type="button" class="step-btn" data-action="setpoint-up" aria-label="Raise setpoint">+</button></div>' +
      '<div class="climate-modes">' + modes.map(function (mode) {
        var on = climate.mode === mode;
        var label = mode.charAt(0).toUpperCase() + mode.slice(1);
        return '<button type="button" class="text-btn' + (on ? " is-active" : "") + '" data-climate-mode="' + mode + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>";
      }).join("") + "</div>" +
      '<div class="status-pill" data-climate-status>' + escapeHtml(climateStatus(climate)) + "</div></article>";
  }

  function patchClimate(snap) {
    var mount = $("climate-mount");
    if (!mount || !mount.querySelector("[data-setpoint]")) {
      renderClimate(snap);
      return;
    }
    var climate = snap.climate;
    var current = mount.querySelector("[data-current-temp]");
    if (current) current.innerHTML = climate.currentTempC.toFixed(1) + '<span class="temp-unit">°</span>';
    var set = mount.querySelector("[data-setpoint]");
    if (set) set.textContent = climate.setpointC.toFixed(1) + "°";
    var status = mount.querySelector("[data-climate-status]");
    if (status) status.textContent = climateStatus(climate);
    Array.prototype.forEach.call(mount.querySelectorAll("[data-climate-mode]"), function (button) {
      var on = button.dataset.climateMode === climate.mode;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderInspector() {
    var panel = $("inspector");
    if (!panel || !planner) return;
    var selection = planner.getSelection();
    if (!selection || !selection.type) {
      panel.hidden = true;
      panel.innerHTML = "";
      return;
    }
    var layout = planner.getLayout();
    var snap = global.HomeDevices.snapshot();
    var mode = planner.getMode();
    var body = "";
    if (selection.type === "room") {
      var room = null;
      layout.rooms.forEach(function (item) { if (item.id === selection.id) room = item; });
      if (!room) {
        panel.hidden = true;
        return;
      }
      var lights = lightsFor(room.id, snap);
      body = '<div class="sheet-head"><h2>Room</h2><button type="button" class="close-x" data-action="close-inspector" aria-label="Close">×</button></div>' +
        '<label class="field">Name<input data-field="room-name" data-id="' + escapeHtml(room.id) + '" type="text" maxlength="40" autocomplete="off" autocapitalize="words" value="' + escapeHtml(room.name) + '"></label>';
      if (mode === "arrange") {
        body += '<div class="field-row"><label class="field">Width m<input data-field="room-w" data-id="' + escapeHtml(room.id) + '" type="number" min="1.2" max="40" step="0.1" value="' + formatM(room.w) + '" autocomplete="off"></label>' +
          '<label class="field">Depth m<input data-field="room-d" data-id="' + escapeHtml(room.id) + '" type="number" min="1.2" max="40" step="0.1" value="' + formatM(room.d) + '" autocomplete="off"></label></div>';
      }
      body += lightListHtml(lights, "No light switches in this room yet.");
      body += '<div class="btn-row" style="margin-top:10px"><button type="button" class="text-btn" data-action="add-switch" data-room="' + escapeHtml(room.id) + '">Add switch</button>';
      if (mode === "look") {
        body += '<button type="button" class="text-btn" data-action="use-arrange">Arrange</button>';
      } else {
        body += '<button type="button" class="danger-btn" data-action="delete-room" data-id="' + escapeHtml(room.id) + '">Remove room</button>';
      }
      body += "</div>";
    } else if (selection.type === "switch") {
      var sw = null;
      layout.switches.forEach(function (item) { if (item.id === selection.id) sw = item; });
      if (!sw) {
        panel.hidden = true;
        return;
      }
      var light = null;
      snap.lights.forEach(function (item) { if (item.id === sw.id) light = item; });
      body = '<div class="sheet-head"><h2>Light switch</h2><button type="button" class="close-x" data-action="close-inspector" aria-label="Close">×</button></div>' +
        '<label class="field">Label<input data-field="switch-label" data-id="' + escapeHtml(sw.id) + '" type="text" maxlength="40" autocomplete="off" value="' + escapeHtml(sw.label) + '"></label>' +
        '<p class="hint">' + escapeHtml(sw.roomName || "Unassigned") + "</p>" +
        (light ? lightRowHtml(light) : "") +
        '<div class="btn-row" style="margin-top:10px"><button type="button" class="danger-btn" data-action="delete-switch" data-id="' + escapeHtml(sw.id) + '">Remove switch</button></div>';
    } else if (selection.type === "hub") {
      body = '<div class="sheet-head"><h2>Ezlo hub</h2><button type="button" class="close-x" data-action="close-inspector" aria-label="Close">×</button></div>' +
        "<p>One hub marks the Z-Wave center of the plan. Drag it in Arrange. The gold ring is its approximate range.</p>";
    } else if (selection.type === "repeater") {
      body = '<div class="sheet-head"><h2>Repeater</h2><button type="button" class="close-x" data-action="close-inspector" aria-label="Close">×</button></div>' +
        "<p>A single repeater spot. The blue ring is its approximate range.</p>" +
        '<div class="btn-row"><button type="button" class="danger-btn" data-action="toggle-repeater">Remove repeater</button></div>';
    }
    panel.innerHTML = body;
    panel.hidden = false;
    patchLights(snap);
  }

  function onDevices(snap, reason) {
    if (planner) planner.setLightPower(snap.lights);
    if (reason === "inventory") {
      renderRooms(snap);
      renderClimate(snap);
      if (!typingName()) renderInspector();
      return;
    }
    patchLights(snap);
    patchClimate(snap);
  }

  function armed(button, label) {
    if (button.dataset.armed === "1") {
      button.dataset.armed = "";
      return true;
    }
    button.dataset.armed = "1";
    button.dataset.prevLabel = button.textContent;
    button.textContent = label;
    setTimeout(function () {
      if (button.dataset.armed === "1") {
        button.dataset.armed = "";
        button.textContent = button.dataset.prevLabel || button.textContent;
      }
    }, 2400);
    return false;
  }

  function exportLayout() {
    if (!planner) return;
    flushSave();
    var layout = planner.getLayout();
    var blob = new Blob([JSON.stringify(layout, null, 2) + "\n"], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "top-floor.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast("Exported top-floor.json");
  }

  function importFile(file) {
    if (!file || !planner) return;
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try {
        data = JSON.parse(String(reader.result));
      } catch (err) {
        toast("That file is not valid JSON", "err");
        return;
      }
      var result = planner.setLayout(data);
      if (!result || !result.ok) {
        toast((result && result.error) || "Could not use that layout", "err");
        return;
      }
      userEdited = true;
      pendingLayout = planner.getLayout();
      flushSave();
      toast("Layout imported");
    };
    reader.readAsText(file);
  }

  function resetLayout() {
    if (!planner) return;
    try { localStorage.removeItem(LAYOUT_KEY); } catch (err) { /* ignore */ }
    pendingLayout = null;
    userEdited = false;
    lastSig = "";
    planner.setLayout(planner.getDefaultLayout(), { fromLoad: true });
    var saved = $("saved-line");
    if (saved) saved.textContent = "Plan reset on this iPad";
    toast("Plan reset");
  }

  function clearData() {
    try { localStorage.removeItem(LAYOUT_KEY); } catch (err) { /* ignore */ }
    pendingLayout = null;
    userEdited = false;
    lastSig = "";
    if (global.HomeDevices && global.HomeDevices.clearSaved) global.HomeDevices.clearSaved();
    if (planner) planner.setLayout(planner.getDefaultLayout(), { fromLoad: true });
    toast("Cleared saved data on this iPad");
  }

  function setMode(next) {
    if (!planner) return;
    planner.setMode(next);
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (button) {
      var on = button.dataset.mode === next;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var tools = $("tools");
    if (tools) tools.hidden = next !== "arrange";
    var hint = $("gesture-hint");
    if (hint) hint.textContent = next === "arrange" ? ARRANGE_HINT : LOOK_HINT;
    renderInspector();
  }

  function onClick(event) {
    var button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.view) {
      showView(button.dataset.view);
      return;
    }
    if (button.dataset.mode === "look" || button.dataset.mode === "arrange") {
      setMode(button.dataset.mode);
      return;
    }
    if (button.dataset.outline && planner) {
      planner.setBuilding({ mode: button.dataset.outline });
      return;
    }
    if (button.dataset.addRoom != null && planner) {
      var name = button.dataset.addRoom === "Room" ? "" : button.dataset.addRoom;
      planner.addRoom(name);
      return;
    }
    if (button.dataset.climateMode) {
      global.HomeDevices.setClimate({ mode: button.dataset.climateMode });
      return;
    }
    var action = button.dataset.action;
    if (!action) return;
    if (action === "zoom-in" && planner) planner.zoomBy(0.86);
    else if (action === "zoom-out" && planner) planner.zoomBy(1.16);
    else if (action === "top-down" && planner) {
      var next = !planner.isTopDown();
      planner.setTopDown(next);
      button.classList.toggle("is-active", next);
      button.setAttribute("aria-pressed", next ? "true" : "false");
    } else if (action === "add-switch" && planner) {
      planner.addSwitch(button.dataset.room || null);
      if (button.dataset.room) showView("home");
    } else if (action === "show-room" && planner) {
      showView("home");
      planner.focusRoom(button.dataset.room);
    } else if (action === "toggle-repeater" && planner) {
      var layout = planner.getLayout();
      if (layout.repeater) {
        if (!armed(button, "Remove repeater?")) return;
        planner.setRepeaterEnabled(false);
      } else {
        planner.setRepeaterEnabled(true);
      }
    } else if (action === "add-corner" && planner) planner.addCorner();
    else if (action === "export-layout") exportLayout();
    else if (action === "import-layout") $("import-file").click();
    else if (action === "reset-layout") {
      if (armed(button, "Reset the plan?")) resetLayout();
    } else if (action === "clear-data") {
      if (armed(button, "Clear saved data?")) clearData();
    } else if (action === "close-inspector" && planner) planner.clearSelection();
    else if (action === "use-arrange") setMode("arrange");
    else if (action === "delete-room" && planner) {
      if (armed(button, "Remove room?")) planner.deleteRoom(button.dataset.id);
    } else if (action === "delete-switch" && planner) {
      if (armed(button, "Remove switch?")) planner.deleteSwitch(button.dataset.id);
    } else if (action === "toggle-light") {
      var snap = global.HomeDevices.snapshot();
      var light = null;
      snap.lights.forEach(function (item) { if (item.id === button.dataset.id) light = item; });
      if (light) global.HomeDevices.setLight(light.id, { on: !light.on });
    } else if (action === "setpoint-down" || action === "setpoint-up") {
      var climate = global.HomeDevices.snapshot().climate;
      var delta = action === "setpoint-up" ? 0.5 : -0.5;
      global.HomeDevices.setClimate({ setpointC: climate.setpointC + delta });
    }
      }

  function onInput(event) {
    var el = event.target;
    if (!el.dataset) return;
    if (el.dataset.field === "range" && planner) {
      planner.setRange(Number(el.value));
      return;
    }
    if (el.dataset.field === "room-name" && planner) {
      planner.renameRoom(el.dataset.id, el.value);
      return;
    }
    if (el.dataset.field === "switch-label" && planner) {
      planner.renameSwitch(el.dataset.id, el.value);
      return;
    }
    if (el.dataset.lightRange) {
      global.HomeDevices.setLight(el.dataset.lightRange, { brightness: Number(el.value) });
    }
  }

  function onCommit(event) {
    var el = event.target;
    if (!el.dataset || !planner) return;
    var value = Number(el.value);
    if (el.dataset.field === "width" && isFinite(value)) planner.setBuilding({ width: value });
    else if (el.dataset.field === "depth" && isFinite(value)) planner.setBuilding({ depth: value });
    else if (el.dataset.field === "rotation" && isFinite(value)) planner.setBuilding({ rotationDeg: value });
    else if ((el.dataset.field === "room-w" || el.dataset.field === "room-d") && isFinite(value)) {
      var w = el.dataset.field === "room-w" ? value : undefined;
      var d = el.dataset.field === "room-d" ? value : undefined;
      planner.setRoomSize(el.dataset.id, w, d);
    } else if (el.dataset.field === "room-name" && !String(el.value).trim()) {
      renderInspector();
    }
  }

  function maybeLoadCommitted(layoutDirty) {
    if (readLayout() || layoutDirty()) return;
    fetch("layouts/top-floor.json", { cache: "no-store" }).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (!data || userEdited || readLayout()) return;
      var result = planner.setLayout(data, { fromLoad: true });
      if (!result || !result.ok) return;
      refreshChrome(planner.getLayout());
      syncFromLayout(planner.getLayout());
    }).catch(function () { /* file:// and a missing file both land here */ });
  }

  function start() {
    var host = $("planner-host");
    if (!global.THREE || !global.HomePlanner) {
      $("boot-error").hidden = false;
    } else {
      planner = global.HomePlanner.mount(host);
      if (!planner) $("boot-error").hidden = false;
    }

    document.body.addEventListener("click", onClick);
    document.body.addEventListener("input", onInput);
    document.body.addEventListener("change", onCommit);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && planner) planner.clearSelection();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flushSave();
    });
    $("import-file").addEventListener("change", function () {
      var file = this.files && this.files[0];
      importFile(file);
      this.value = "";
    });

    global.HomeDevices.subscribe(onDevices);

    if (!planner) {
      renderClimate(global.HomeDevices.snapshot());
      return;
    }

    planner.on("change", onLayout);
    planner.on("select", function () { renderInspector(); });
    planner.on("editend", function () { flushSave(); });
    planner.on("camera", function (info) {
      var rose = $("compass-rose");
      if (rose) rose.style.transform = "rotate(" + info.northDeg + "deg)";
      var top = $("top-down");
      if (top && document.activeElement !== top) {
        top.classList.toggle("is-active", !!info.topDown);
        top.setAttribute("aria-pressed", info.topDown ? "true" : "false");
      }
    });

    var saved = readLayout();
    if (saved) {
      var loaded = planner.setLayout(saved, { fromLoad: true });
      if (!loaded || !loaded.ok) planner.setLayout(planner.getDefaultLayout(), { fromLoad: true });
    }
    refreshChrome(planner.getLayout());
    syncFromLayout(planner.getLayout());
    renderClimate(global.HomeDevices.snapshot());
    planner.setLightPower(global.HomeDevices.snapshot().lights);
    var rose = $("compass-rose");
    if (rose) rose.style.transform = "rotate(" + planner.northAngleDeg() + "deg)";
    maybeLoadCommitted(function () { return userEdited; });

    global.HomeViewApp = {
      getLayout: function () { return planner.getLayout(); },
      getDevices: function () { return global.HomeDevices.snapshot(); },
      projectLocal: function (x, z) { return planner.projectLocal(x, z); },
      projectWorld: function (x, z) { return planner.projectWorld(x, z); },
      worldOfLocal: function (x, z) { return planner.worldOfLocal(x, z); },
      getCameraState: function () { return planner.getCameraState(); },
      northAngleDeg: function () { return planner.northAngleDeg(); }
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : globalThis);
