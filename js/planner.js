/*
 * Top-floor planner. Units are meters.
 * Local +X is the long side of the house. Local +Z is the short side.
 * Positive rotation turns the long side toward north, off east-west.
 * World +X is east and world +Z is north.
 */
(function (global) {
  "use strict";

  var LAYOUT_NOTE = "Placeholder top-floor layout for HomeView. Range rings are approximate.";
  var ROOM_COLORS = ["#c4a27a", "#7f9eae", "#8faa86", "#b68b7d", "#c2b48a", "#8aa0b4", "#a9899a", "#9aa67a"];

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(n, min, max) {
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function cleanText(value, fallback) {
    var text = String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, 40);
    return text || fallback;
  }

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 8) + Math.floor(Math.random() * 1000).toString(36);
  }

  function rectCorners(width, depth, cx, cz) {
    var hw = width / 2;
    var hd = depth / 2;
    return [
      { x: cx - hw, z: cz - hd },
      { x: cx + hw, z: cz - hd },
      { x: cx + hw, z: cz + hd },
      { x: cx - hw, z: cz + hd }
    ];
  }

  function bbox(corners) {
    var minX = Infinity;
    var maxX = -Infinity;
    var minZ = Infinity;
    var maxZ = -Infinity;
    var i;
    for (i = 0; i < corners.length; i++) {
      minX = Math.min(minX, corners[i].x);
      maxX = Math.max(maxX, corners[i].x);
      minZ = Math.min(minZ, corners[i].z);
      maxZ = Math.max(maxZ, corners[i].z);
    }
    return {
      minX: minX,
      maxX: maxX,
      minZ: minZ,
      maxZ: maxZ,
      width: maxX - minX,
      depth: maxZ - minZ,
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2
    };
  }

  function roomContains(room, x, z) {
    return Math.abs(x - room.x) <= room.w / 2 && Math.abs(z - room.z) <= room.d / 2;
  }

  function roomAt(rooms, x, z) {
    var best = null;
    var bestArea = Infinity;
    var i;
    for (i = 0; i < rooms.length; i++) {
      var room = rooms[i];
      if (roomContains(room, x, z)) {
        var area = room.w * room.d;
        if (area < bestArea) {
          best = room;
          bestArea = area;
        }
      }
    }
    return best;
  }

  function defaultLayout() {
    /*
     * Hub sits toward the +X / -Z corner.
     * Olivia's Room occupies the opposite corner, the one farthest from the hub.
     */
    var width = 20.4;
    var depth = 11.8;
    return {
      version: 1,
      name: "top-floor",
      units: "m",
      about: LAYOUT_NOTE,
      building: {
        mode: "rectangle",
        width: width,
        depth: depth,
        rotationDeg: 20,
        corners: rectCorners(width, depth, 0, 0)
      },
      rooms: [
        { id: "room-olivia", name: "Olivia's Room", x: -7.8, z: 3.9, w: 4.8, d: 4.0, color: "#c4a27a" },
        { id: "room-daphne", name: "Daphne's Room", x: -7.8, z: -0.5, w: 4.8, d: 3.8, color: "#7f9eae" },
        { id: "room-frankies", name: "Frankies Room", x: -2.6, z: 3.9, w: 4.6, d: 4.0, color: "#8faa86" },
        { id: "room-charles", name: "Charles Bedroom", x: -2.6, z: -0.5, w: 4.6, d: 3.8, color: "#b68b7d" }
      ],
      hub: { x: 8.6, z: -4.4 },
      repeater: { x: 1.2, z: 3.2 },
      switches: [
        { id: "light-olivia", label: "Light", x: -6.0, z: 2.3 },
        { id: "light-daphne", label: "Light", x: -6.0, z: 0.6 },
        { id: "light-frankies", label: "Light", x: -1.0, z: 2.4 },
        { id: "light-charles", label: "Light", x: -1.0, z: 0.5 }
      ],
      rangeRadiusM: 12
    };
  }

  function normalize(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { error: "This layout file is not a HomeView plan." };
    }
    var base = defaultLayout();
    var buildingIn = input.building && typeof input.building === "object" ? input.building : {};
    var corners = [];
    var rawCorners = buildingIn.corners;
    if (Array.isArray(rawCorners)) {
      var i;
      for (i = 0; i < rawCorners.length && corners.length < 16; i++) {
        var c = rawCorners[i];
        if (!c || typeof c !== "object") continue;
        var x = num(c.x, NaN);
        var z = num(c.z, NaN);
        if (!isFinite(x) || !isFinite(z)) continue;
        corners.push({ x: clamp(x, -80, 80), z: clamp(z, -80, 80) });
      }
    }
    var width = clamp(num(buildingIn.width, base.building.width), 4, 80);
    var depth = clamp(num(buildingIn.depth, base.building.depth), 3, 80);
    var mode = buildingIn.mode === "polygon" ? "polygon" : "rectangle";
    if (corners.length < 3) {
      corners = rectCorners(width, depth, 0, 0);
      mode = "rectangle";
    }
    var box = bbox(corners);
    if (box.width < 1 || box.depth < 1) {
      return { error: "The building outline is too small to use." };
    }
    if (mode === "rectangle" && (!rawCorners || rawCorners.length < 4)) {
      corners = rectCorners(width, depth, 0, 0);
      box = bbox(corners);
    }

    var roomsIn = Array.isArray(input.rooms) ? input.rooms : [];
    var rooms = [];
    var seenRooms = {};
    for (i = 0; i < roomsIn.length && rooms.length < 40; i++) {
      var src = roomsIn[i];
      if (!src || typeof src !== "object") continue;
      var id = cleanText(src.id, "") || uid("room");
      if (seenRooms[id]) id = uid("room");
      seenRooms[id] = true;
      var rw = clamp(num(src.w, 4), 1.2, 40);
      var rd = clamp(num(src.d, 3), 1.2, 40);
      rooms.push({
        id: id,
        name: cleanText(src.name, "Room"),
        x: clamp(num(src.x, 0), -80, 80),
        z: clamp(num(src.z, 0), -80, 80),
        w: rw,
        d: rd,
        color: /^#[0-9a-fA-F]{6}$/.test(String(src.color || "")) ? String(src.color) : ROOM_COLORS[rooms.length % ROOM_COLORS.length]
      });
    }

    var hubIn = input.hub && typeof input.hub === "object" ? input.hub : {};
    var hub = {
      x: clamp(num(hubIn.x, base.hub.x), -80, 80),
      z: clamp(num(hubIn.z, base.hub.z), -80, 80)
    };

    var repeater = null;
    if (input.repeater && typeof input.repeater === "object") {
      repeater = {
        x: clamp(num(input.repeater.x, 0), -80, 80),
        z: clamp(num(input.repeater.z, 0), -80, 80)
      };
    }

    var switchesIn = Array.isArray(input.switches) ? input.switches : [];
    var switches = [];
    var seenSw = {};
    for (i = 0; i < switchesIn.length && switches.length < 80; i++) {
      var sw = switchesIn[i];
      if (!sw || typeof sw !== "object") continue;
      var sid = cleanText(sw.id, "") || uid("light");
      if (seenSw[sid]) sid = uid("light");
      seenSw[sid] = true;
      switches.push({
        id: sid,
        label: cleanText(sw.label || sw.name, "Light"),
        x: clamp(num(sw.x, 0), -80, 80),
        z: clamp(num(sw.z, 0), -80, 80)
      });
    }

    return {
      layout: {
        version: 1,
        name: "top-floor",
        units: "m",
        about: LAYOUT_NOTE,
        building: {
          mode: mode,
          width: round3(box.width),
          depth: round3(box.depth),
          rotationDeg: clamp(num(buildingIn.rotationDeg, 20), -180, 180),
          corners: corners
        },
        rooms: rooms,
        hub: hub,
        repeater: repeater,
        switches: switches,
        rangeRadiusM: clamp(num(input.rangeRadiusM, 12), 4, 30)
      }
    };
  }

  function copyLayout(layout) {
    return JSON.parse(JSON.stringify(layout));
  }

  function mount(container) {
    if (!global.THREE) return null;
    var THREE = global.THREE;
    var layout = defaultLayout();
    var mode = "look";
    var topDown = false;
    var selection = null;
    var lightPower = {};
    var listeners = { change: [], select: [], camera: [], mode: [], editend: [] };
    var labelCache = {};
    var roomMats = {};
    var switchMeshes = {};
    var pickList = [];
    var rebuildQueued = false;
    var renderQueued = false;
    var savedView = null;
    var pointers = {};
    var gesture = null;
    var pinch = null;
    var suppress = false;
    var animToken = 0;

    var spherical = { radius: 30, phi: 0.68, theta: 0.85 };
    var target = new THREE.Vector3(0, 0.1, 0);

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c0d10);

    var camera = new THREE.PerspectiveCamera(42, 1, 0.15, 400);
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
        failIfMajorPerformanceCaveat: false
      });
    } catch (err) {
      return null;
    }
    if (!renderer.getContext()) return null;
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    if (THREE.SRGBColorSpace && "outputColorSpace" in renderer) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if (THREE.sRGBEncoding && "outputEncoding" in renderer) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.setClearColor(0x0c0d10, 1);
    renderer.domElement.id = "floor-canvas";
    renderer.domElement.setAttribute("aria-label", "Top floor 3D plan");
    renderer.domElement.tabIndex = 0;
    container.appendChild(renderer.domElement);

    var hemi = new THREE.HemisphereLight(0xf4efe4, 0x1a1d22, 0.72);
    scene.add(hemi);
    var key = new THREE.DirectionalLight(0xfff6e8, 1.05);
    key.position.set(12, 22, 8);
    scene.add(key);
    var fill = new THREE.DirectionalLight(0xb7c4d4, 0.38);
    fill.position.set(-14, 10, -8);
    scene.add(fill);

    var ground = new THREE.Mesh(
      new THREE.CircleGeometry(48, 72),
      sharedMat(new THREE.MeshStandardMaterial({ color: 0x121418, roughness: 1, metalness: 0 }))
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.geometry.userData.shared = true;
    scene.add(ground);

    var worldGrid = new THREE.GridHelper(80, 80, 0x3c434c, 0x2a3038);
    worldGrid.position.y = 0;
    if (worldGrid.material) {
      var gridMats = Array.isArray(worldGrid.material) ? worldGrid.material : [worldGrid.material];
      gridMats.forEach(function (mat) {
        mat.transparent = true;
        mat.opacity = 0.55;
      });
    }
    scene.add(worldGrid);

    var building = new THREE.Group();
    scene.add(building);

    var mats = {
      floor: sharedMat(new THREE.MeshStandardMaterial({ color: 0x2a261f, roughness: 0.96, metalness: 0, side: THREE.DoubleSide })),
      wall: sharedMat(new THREE.MeshStandardMaterial({ color: 0x3c362c, roughness: 0.88, metalness: 0.04 })),
      outline: sharedMat(new THREE.LineBasicMaterial({ color: 0xe4c98a })),
      localGrid: sharedMat(new THREE.LineBasicMaterial({ color: 0x5c5346, transparent: true, opacity: 0.55 })),
      hub: sharedMat(new THREE.MeshStandardMaterial({ color: 0xe0b15a, roughness: 0.42, metalness: 0.35, emissive: 0x6a4e16, emissiveIntensity: 0.45 })),
      repeater: sharedMat(new THREE.MeshStandardMaterial({ color: 0x7eb0c4, roughness: 0.4, metalness: 0.25, emissive: 0x1c3c48, emissiveIntensity: 0.4 })),
      handle: sharedMat(new THREE.MeshStandardMaterial({ color: 0xf0d59a, roughness: 0.35, metalness: 0.25, emissive: 0x8a6a2a, emissiveIntensity: 0.55 })),
      pick: sharedMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })),
      ringHub: sharedMat(new THREE.LineDashedMaterial({ color: 0xe0b15a, dashSize: 0.55, gapSize: 0.32, transparent: true, opacity: 0.95, depthTest: false })),
      ringRep: sharedMat(new THREE.LineDashedMaterial({ color: 0x7eb0c4, dashSize: 0.55, gapSize: 0.32, transparent: true, opacity: 0.9, depthTest: false }))
    };

    var geos = {
      pick: sharedGeo(new THREE.SphereGeometry(0.62, 10, 8)),
      handle: sharedGeo(new THREE.SphereGeometry(0.18, 16, 12)),
      hubBase: sharedGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.16, 20)),
      hubMast: sharedGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.5, 10)),
      hubHead: sharedGeo(new THREE.SphereGeometry(0.15, 16, 12)),
      repeater: sharedGeo(new THREE.OctahedronGeometry(0.26, 0)),
      markerPick: sharedGeo(new THREE.SphereGeometry(0.55, 10, 8)),
      switchBody: sharedGeo(new THREE.BoxGeometry(0.32, 0.07, 0.32)),
      switchPick: sharedGeo(new THREE.BoxGeometry(0.7, 0.24, 0.7))
    };

    var floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.04);
    var raycaster = new THREE.Raycaster();

    function sharedMat(mat) {
      mat.userData.shared = true;
      return mat;
    }

    function sharedGeo(geo) {
      geo.userData.shared = true;
      return geo;
    }

    function emit(name, payload) {
      (listeners[name] || []).slice().forEach(function (fn) { fn(payload); });
    }

    function on(name, fn) {
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(fn);
      return function () {
        listeners[name] = listeners[name].filter(function (item) { return item !== fn; });
      };
    }

    function requestRender() {
      if (renderQueued) return;
      renderQueued = true;
      global.requestAnimationFrame(function () {
        renderQueued = false;
        renderer.render(scene, camera);
      });
    }

    function updateCamera() {
      var r = spherical.radius;
      var phi = spherical.phi;
      var theta = spherical.theta;
      camera.position.set(
        target.x + r * Math.sin(phi) * Math.sin(theta),
        target.y + r * Math.cos(phi),
        target.z + r * Math.sin(phi) * Math.cos(theta)
      );
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      requestRender();
      emit("camera", { northDeg: northAngleDeg(), topDown: topDown, radius: spherical.radius, phi: spherical.phi });
    }

    function resize() {
      var w = container.clientWidth;
      var h = container.clientHeight;
      if (w < 2 || h < 2) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    }

    function projectWorld(vec) {
      var p = vec.clone();
      camera.updateMatrixWorld(true);
      p.project(camera);
      var rect = renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + (p.x * 0.5 + 0.5) * rect.width,
        y: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
        behind: p.z > 1
      };
    }

    function worldOfLocal(x, z) {
      building.updateWorldMatrix(true, false);
      var v = new THREE.Vector3(x, 0, z);
      building.localToWorld(v);
      return { x: v.x, y: v.y, z: v.z };
    }

    function projectLocal(x, z) {
      var world = worldOfLocal(x, z);
      return projectWorld(new THREE.Vector3(world.x, 0.2, world.z));
    }

    function northAngleDeg() {
      var origin = projectWorld(new THREE.Vector3(0, 0, 0));
      var north = projectWorld(new THREE.Vector3(0, 0, 8));
      if (!origin || !north || origin.behind || north.behind) return 0;
      var dx = north.x - origin.x;
      var dy = north.y - origin.y;
      return Math.atan2(dx, -dy) * 180 / Math.PI;
    }

    function roundPoint(p) {
      return { x: round3(p.x), z: round3(p.z) };
    }

    function publicLayout() {
      var out = copyLayout(layout);
      var box = bbox(out.building.corners);
      out.building.width = round3(box.width);
      out.building.depth = round3(box.depth);
      out.building.rotationDeg = round3(out.building.rotationDeg);
      out.building.corners = out.building.corners.map(roundPoint);
      out.hub = roundPoint(out.hub);
      out.repeater = out.repeater ? roundPoint(out.repeater) : null;
      out.rangeRadiusM = round3(out.rangeRadiusM);
      out.rooms = out.rooms.map(function (room) {
        return {
          id: room.id,
          name: room.name,
          x: round3(room.x),
          z: round3(room.z),
          w: round3(room.w),
          d: round3(room.d),
          color: room.color
        };
      });
      out.switches = out.switches.map(function (sw) {
        var room = roomAt(out.rooms, sw.x, sw.z);
        return {
          id: sw.id,
          label: sw.label,
          x: round3(sw.x),
          z: round3(sw.z),
          roomId: room ? room.id : null,
          roomName: room ? room.name : "Unassigned"
        };
      });
      out.about = LAYOUT_NOTE;
      out.name = "top-floor";
      out.units = "m";
      out.version = 1;
      return out;
    }

    function emitChange(detail) {
      emit("change", { layout: publicLayout(), detail: detail || {} });
    }

    function emitSelect() {
      emit("select", selection ? { type: selection.type, id: selection.id || null } : { type: null, id: null });
    }

    function requestRebuild() {
      if (rebuildQueued) return;
      rebuildQueued = true;
      global.requestAnimationFrame(function () {
        rebuildQueued = false;
        rebuild();
      });
    }

    function makeLabel(text, opts) {
      opts = opts || {};
      var key = [text, opts.color || "", opts.bg || "", opts.size || 48, opts.height || 0.55].join("|");
      var cached = labelCache[key];
      if (!cached) {
        var lines = String(text).split("\n");
        var fontSize = opts.size || 48;
        var font = "600 " + fontSize + "px Outfit, Avenir Next, Segoe UI, Helvetica, sans-serif";
        var probe = document.createElement("canvas").getContext("2d");
        probe.font = font;
        var maxW = 0;
        var li;
        for (li = 0; li < lines.length; li++) maxW = Math.max(maxW, probe.measureText(lines[li]).width);
        var padX = 26;
        var padY = 16;
        var gap = 8;
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(4, Math.ceil(maxW + padX * 2));
        canvas.height = Math.max(4, Math.ceil(lines.length * fontSize + (lines.length - 1) * gap + padY * 2));
        var ctx = canvas.getContext("2d");
        ctx.font = font;
        ctx.fillStyle = opts.bg || "rgba(12,13,16,0.82)";
        paintRoundRect(ctx, 1, 1, canvas.width - 2, canvas.height - 2, 18);
        ctx.fill();
        ctx.fillStyle = opts.color || "#f6f1e7";
        ctx.textBaseline = "top";
        for (li = 0; li < lines.length; li++) {
          ctx.fillText(lines[li], padX, padY + li * (fontSize + gap));
        }
        var tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        tex.userData.shared = true;
        cached = { tex: tex, w: canvas.width, h: canvas.height };
        labelCache[key] = cached;
      }
      var mat = new THREE.SpriteMaterial({ map: cached.tex, transparent: true, depthTest: false });
      var sprite = new THREE.Sprite(mat);
      var h = opts.height || 0.55;
      sprite.scale.set(h * (cached.w / cached.h), h, 1);
      sprite.renderOrder = 10;
      sprite.userData.label = true;
      return sprite;
    }

    function paintRoundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(x, y, w, h, r);
        return;
      }
      var rr = Math.min(r, w / 2, h / 2);
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function clearGroup(group) {
      var drop = [];
      group.traverse(function (obj) { drop.push(obj); });
      var i;
      for (i = 0; i < drop.length; i++) {
        var obj = drop[i];
        if (obj.geometry && !obj.geometry.userData.shared) obj.geometry.dispose();
        if (obj.material && !obj.material.userData.shared) {
          var list = Array.isArray(obj.material) ? obj.material : [obj.material];
          var j;
          for (j = 0; j < list.length; j++) {
            if (list[j] && !list[j].userData.shared) list[j].dispose();
          }
        }
      }
      group.clear();
    }

    function roomMaterial(room) {
      var mat = roomMats[room.id];
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({ color: room.color, roughness: 0.78, metalness: 0.04 });
        mat.userData.shared = true;
        roomMats[room.id] = mat;
      }
      mat.color.set(room.color);
      return mat;
    }

    function addPick(mesh) {
      pickList.push(mesh);
    }

    function makeRing(radius, material) {
      var segs = 96;
      var pts = [];
      var i;
      for (i = 0; i <= segs; i++) {
        var a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0.55, Math.sin(a) * radius));
      }
      var geo = new THREE.BufferGeometry().setFromPoints(pts);
      var line = new THREE.Line(geo, material);
      line.computeLineDistances();
      line.renderOrder = 4;
      return line;
    }

    function rangeLabel(radius) {
      var shown = Math.round(radius * 10) / 10;
      var text = shown % 1 === 0 ? String(shown) : shown.toFixed(1);
      return "approximate · " + text + " m";
    }

    function applyBuildingTransform() {
      var deg = layout.building.rotationDeg;
      /* three.js +Y rotation swings +X toward -Z. Negating aims +X toward north. */
      building.rotation.y = -THREE.MathUtils.degToRad(deg);
      building.updateMatrixWorld(true);
    }

    function applyGlow() {
      var litRooms = {};
      var i;
      for (i = 0; i < layout.switches.length; i++) {
        var sw = layout.switches[i];
        var power = lightPower[sw.id];
        var room = roomAt(layout.rooms, sw.x, sw.z);
        if (power && power.on && room) litRooms[room.id] = true;
        var mesh = switchMeshes[sw.id];
        if (mesh) {
          var on = !!(power && power.on);
          mesh.material.color.set(on ? 0xf2d48a : 0x8d877c);
          mesh.material.emissive.set(on ? 0xa87820 : 0x000000);
          mesh.material.emissiveIntensity = on ? 0.75 : 0;
        }
      }
      for (i = 0; i < layout.rooms.length; i++) {
        var room = layout.rooms[i];
        var mat = roomMats[room.id];
        if (!mat) continue;
        var selected = selection && selection.type === "room" && selection.id === room.id;
        if (selected) {
          mat.emissive.set(0xe0b15a);
          mat.emissiveIntensity = 0.32;
        } else if (litRooms[room.id]) {
          mat.emissive.set(room.color);
          mat.emissiveIntensity = 0.34;
        } else {
          mat.emissive.set(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
      requestRender();
    }

    function rebuild() {
      clearGroup(building);
      pickList = [];
      switchMeshes = {};
      applyBuildingTransform();

      var corners = layout.building.corners;
      var box = bbox(corners);
      layout.building.width = box.width;
      layout.building.depth = box.depth;

      var shape = new THREE.Shape();
      shape.moveTo(corners[0].x, corners[0].z);
      var i;
      for (i = 1; i < corners.length; i++) shape.lineTo(corners[i].x, corners[i].z);
      shape.closePath();
      var floorGeo = new THREE.ShapeGeometry(shape);
      floorGeo.rotateX(Math.PI / 2);
      floorGeo.translate(0, 0.03, 0);
      var floor = new THREE.Mesh(floorGeo, mats.floor);
      floor.userData.role = "floor";
      building.add(floor);

      if (layout.building.mode === "rectangle") {
        var positions = [];
        var x;
        var z;
        for (x = Math.ceil(box.minX); x < box.maxX - 0.01; x++) {
          positions.push(x, 0.05, box.minZ, x, 0.05, box.maxZ);
        }
        for (z = Math.ceil(box.minZ); z < box.maxZ - 0.01; z++) {
          positions.push(box.minX, 0.05, z, box.maxX, 0.05, z);
        }
        if (positions.length) {
          var gridGeo = new THREE.BufferGeometry();
          gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
          building.add(new THREE.LineSegments(gridGeo, mats.localGrid));
        }
      }

      for (i = 0; i < corners.length; i++) {
        var a = corners[i];
        var b = corners[(i + 1) % corners.length];
        var dx = b.x - a.x;
        var dz = b.z - a.z;
        var len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        var wallGeo = new THREE.BoxGeometry(len + 0.1, 0.22, 0.1);
        var wall = new THREE.Mesh(wallGeo, mats.wall);
        wall.position.set((a.x + b.x) / 2, 0.14, (a.z + b.z) / 2);
        wall.rotation.y = Math.atan2(-dz, dx);
        building.add(wall);
      }

      var outlinePts = corners.map(function (c) { return new THREE.Vector3(c.x, 0.27, c.z); });
      outlinePts.push(outlinePts[0].clone());
      building.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(outlinePts), mats.outline));

      var arrange = mode === "arrange";
      for (i = 0; i < corners.length; i++) {
        var group = new THREE.Group();
        group.position.set(corners[i].x, 0.36, corners[i].z);
        group.visible = arrange;
        var pick = new THREE.Mesh(geos.pick, mats.pick);
        var ball = new THREE.Mesh(geos.handle, mats.handle);
        pick.userData = { role: "corner", index: i, priority: 0 };
        ball.userData = { role: "corner", index: i, priority: 0 };
        group.add(pick);
        group.add(ball);
        building.add(group);
        if (arrange) {
          addPick(pick);
          addPick(ball);
        }
      }

      var open = roomAt(layout.rooms, 6.0, -0.6);
      if (!open && pointInPolygon(6.0, -0.6, corners)) {
        var openLabel = makeLabel("Unassigned", { height: 0.48, color: "#cfc6b6", bg: "rgba(20,18,14,0.55)", size: 40 });
        openLabel.position.set(6.0, 0.7, -0.6);
        building.add(openLabel);
      }

      for (i = 0; i < layout.rooms.length; i++) {
        var room = layout.rooms[i];
        var roomGeo = new THREE.BoxGeometry(room.w, 0.32, room.d);
        var roomMesh = new THREE.Mesh(roomGeo, roomMaterial(room));
        roomMesh.position.set(room.x, 0.2, room.z);
        roomMesh.userData = { role: "room", id: room.id, priority: 3 };
        building.add(roomMesh);
        addPick(roomMesh);

        var selectedRoom = selection && selection.type === "room" && selection.id === room.id;
        if (selectedRoom) {
          var edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(roomGeo),
            new THREE.LineBasicMaterial({ color: 0xf0d59a })
          );
          edges.position.copy(roomMesh.position);
          building.add(edges);
        }

        var label = makeLabel(room.name, { height: 0.52, size: 46 });
        label.position.set(room.x, 1.2, room.z);
        building.add(label);

        if (arrange && selectedRoom) {
          var pts = [
            { x: room.x - room.w / 2, z: room.z - room.d / 2 },
            { x: room.x + room.w / 2, z: room.z - room.d / 2 },
            { x: room.x + room.w / 2, z: room.z + room.d / 2 },
            { x: room.x - room.w / 2, z: room.z + room.d / 2 }
          ];
          var h;
          for (h = 0; h < pts.length; h++) {
            var handleGroup = new THREE.Group();
            handleGroup.position.set(pts[h].x, 0.32, pts[h].z);
            var hp = new THREE.Mesh(geos.pick, mats.pick);
            var hb = new THREE.Mesh(geos.handle, mats.handle);
            hb.scale.setScalar(0.75);
            var data = { role: "resize", id: room.id, index: h, priority: 1 };
            hp.userData = data;
            hb.userData = data;
            handleGroup.add(hp);
            handleGroup.add(hb);
            building.add(handleGroup);
            addPick(hp);
            addPick(hb);
          }
        }
      }

      addMarkerHub();
      if (layout.repeater) addMarkerRepeater();
      for (i = 0; i < layout.switches.length; i++) addMarkerSwitch(layout.switches[i]);
      addRing(layout.hub, mats.ringHub, 0xe0b15a, 0.9);
      if (layout.repeater) addRing(layout.repeater, mats.ringRep, 0x7eb0c4, 2.5);

      var keep = {};
      for (i = 0; i < layout.rooms.length; i++) keep[layout.rooms[i].id] = true;
      Object.keys(roomMats).forEach(function (id) {
        if (!keep[id]) {
          roomMats[id].dispose();
          delete roomMats[id];
        }
      });

      renderer.domElement.style.cursor = mode === "arrange" ? "default" : "grab";
      applyGlow();
    }

    function addRing(at, material, color, angle) {
      var group = new THREE.Group();
      group.position.set(at.x, 0, at.z);
      var radius = layout.rangeRadiusM;
      var bandGeo = new THREE.RingGeometry(Math.max(0.2, radius - 0.1), radius + 0.1, 96);
      bandGeo.rotateX(-Math.PI / 2);
      var band = new THREE.Mesh(bandGeo, new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
        side: THREE.DoubleSide
      }));
      band.position.y = 0.5;
      band.renderOrder = 3;
      group.add(band);
      group.add(makeRing(radius, material));
      var label = makeLabel(rangeLabel(radius), {
        height: 0.5,
        size: 36,
        color: "#f3e7c4",
        bg: "rgba(12,13,16,0.78)"
      });
      label.position.set(Math.cos(angle) * radius * 0.62, 0.9, Math.sin(angle) * radius * 0.62);
      group.add(label);
      building.add(group);
    }

    function addMarkerHub() {
      var group = new THREE.Group();
      group.position.set(layout.hub.x, 0, layout.hub.z);
      var base = new THREE.Mesh(geos.hubBase, mats.hub);
      base.position.y = 0.12;
      var mast = new THREE.Mesh(geos.hubMast, mats.hub);
      mast.position.y = 0.42;
      var head = new THREE.Mesh(geos.hubHead, mats.hub);
      head.position.y = 0.72;
      var pick = new THREE.Mesh(geos.markerPick, mats.pick);
      pick.position.y = 0.4;
      var data = { role: "hub", priority: 2 };
      base.userData = data;
      mast.userData = data;
      head.userData = data;
      pick.userData = data;
      group.add(base, mast, head, pick);
      var label = makeLabel("Ezlo", { height: 0.42, size: 40, color: "#1a1408", bg: "rgba(224,177,90,0.95)" });
      label.position.set(0, 1.15, 0);
      group.add(label);
      building.add(group);
      addPick(base);
      addPick(mast);
      addPick(head);
      addPick(pick);
    }

    function addMarkerRepeater() {
      var group = new THREE.Group();
      group.position.set(layout.repeater.x, 0, layout.repeater.z);
      var body = new THREE.Mesh(geos.repeater, mats.repeater);
      body.position.y = 0.36;
      var pick = new THREE.Mesh(geos.markerPick, mats.pick);
      pick.position.y = 0.36;
      var data = { role: "repeater", priority: 2 };
      body.userData = data;
      pick.userData = data;
      group.add(body, pick);
      var label = makeLabel("Repeater", { height: 0.4, size: 36, color: "#071418", bg: "rgba(126,176,196,0.95)" });
      label.position.set(0, 1.05, 0);
      group.add(label);
      building.add(group);
      addPick(body);
      addPick(pick);
    }

    function addMarkerSwitch(sw) {
      var group = new THREE.Group();
      group.position.set(sw.x, 0, sw.z);
      var mat = new THREE.MeshStandardMaterial({ color: 0x8d877c, roughness: 0.55, metalness: 0.08 });
      var body = new THREE.Mesh(geos.switchBody, mat);
      body.position.y = 0.42;
      var pick = new THREE.Mesh(geos.switchPick, mats.pick);
      pick.position.y = 0.42;
      var data = { role: "switch", id: sw.id, priority: 2 };
      body.userData = data;
      pick.userData = data;
      group.add(body, pick);
      var label = makeLabel(sw.label, { height: 0.3, size: 32, color: "#f6f1e7", bg: "rgba(20,22,26,0.8)" });
      label.position.set(0.45, 0.78, 0.2);
      group.add(label);
      building.add(group);
      addPick(body);
      addPick(pick);
      switchMeshes[sw.id] = body;
    }

    function pointInPolygon(x, z, corners) {
      var inside = false;
      var j = corners.length - 1;
      var i;
      for (i = 0; i < corners.length; i++) {
        var xi = corners[i].x;
        var zi = corners[i].z;
        var xj = corners[j].x;
        var zj = corners[j].z;
        var intersect = ((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi);
        if (intersect) inside = !inside;
        j = i;
      }
      return inside;
    }

    function findRoom(id) {
      var i;
      for (i = 0; i < layout.rooms.length; i++) {
        if (layout.rooms[i].id === id) return layout.rooms[i];
      }
      return null;
    }

    function findSwitch(id) {
      var i;
      for (i = 0; i < layout.switches.length; i++) {
        if (layout.switches[i].id === id) return layout.switches[i];
      }
      return null;
    }

    function groundLocal(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      var ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      var hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(floorPlane, hit)) return null;
      building.updateWorldMatrix(true, false);
      building.worldToLocal(hit);
      return { x: hit.x, z: hit.z };
    }

    function pickAt(clientX, clientY) {
      var rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      var ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      var hits = raycaster.intersectObjects(pickList, false);
      hits.sort(function (a, b) {
        var pa = a.object.userData.priority == null ? 9 : a.object.userData.priority;
        var pb = b.object.userData.priority == null ? 9 : b.object.userData.priority;
        if (pa !== pb) return pa - pb;
        return a.distance - b.distance;
      });
      if (!hits.length) return null;
      return {
        role: hits[0].object.userData.role,
        id: hits[0].object.userData.id || null,
        index: hits[0].object.userData.index
      };
    }

    function select(next) {
      selection = next;
      rebuild();
      emitSelect();
    }

    function applyDrag(local) {
      if (!gesture || !local) return;
      var x = clamp(local.x + gesture.offsetX, -40, 40);
      var z = clamp(local.z + gesture.offsetZ, -40, 40);
      if (gesture.kind === "room") {
        var room = findRoom(gesture.id);
        if (!room) return;
        room.x = x;
        room.z = z;
      } else if (gesture.kind === "switch") {
        var sw = findSwitch(gesture.id);
        if (!sw) return;
        sw.x = x;
        sw.z = z;
      } else if (gesture.kind === "hub") {
        layout.hub.x = x;
        layout.hub.z = z;
      } else if (gesture.kind === "repeater" && layout.repeater) {
        layout.repeater.x = x;
        layout.repeater.z = z;
      } else if (gesture.kind === "corner") {
        dragCorner(x, z);
      } else if (gesture.kind === "resize") {
        dragResize(x, z);
      }
      requestRebuild();
      emitChange({ drag: true });
    }

    function dragCorner(x, z) {
      var corners = layout.building.corners;
      if (layout.building.mode === "polygon") {
        if (!corners[gesture.index]) return;
        corners[gesture.index].x = x;
        corners[gesture.index].z = z;
      } else {
        var w = Math.max(4, Math.abs(x - gesture.fixed.x));
        var d = Math.max(3, Math.abs(z - gesture.fixed.z));
        var nx = gesture.fixed.x + gesture.signX * w;
        var nz = gesture.fixed.z + gesture.signZ * d;
        var minX = Math.min(gesture.fixed.x, nx);
        var maxX = Math.max(gesture.fixed.x, nx);
        var minZ = Math.min(gesture.fixed.z, nz);
        var maxZ = Math.max(gesture.fixed.z, nz);
        layout.building.corners = [
          { x: minX, z: minZ },
          { x: maxX, z: minZ },
          { x: maxX, z: maxZ },
          { x: minX, z: maxZ }
        ];
        layout.building.mode = "rectangle";
      }
      var box = bbox(layout.building.corners);
      layout.building.width = box.width;
      layout.building.depth = box.depth;
    }

    function dragResize(x, z) {
      var room = findRoom(gesture.id);
      if (!room) return;
      var w = Math.max(1.2, Math.abs(x - gesture.fixed.x));
      var d = Math.max(1.2, Math.abs(z - gesture.fixed.z));
      var nx = gesture.fixed.x + gesture.signX * w;
      var nz = gesture.fixed.z + gesture.signZ * d;
      room.w = w;
      room.d = d;
      room.x = (gesture.fixed.x + nx) / 2;
      room.z = (gesture.fixed.z + nz) / 2;
    }

    function beginGesture(e, hit) {
      var local = groundLocal(e.clientX, e.clientY);
      gesture = {
        pointerId: e.pointerId,
        kind: "orbit",
        id: hit ? hit.id : null,
        index: hit ? hit.index : null,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: 0,
        hit: hit,
        offsetX: 0,
        offsetZ: 0,
        theta: spherical.theta,
        phi: spherical.phi
      };
      var draggable = hit && (mode === "arrange") && (hit.role === "room" || hit.role === "switch" || hit.role === "hub" || hit.role === "repeater" || hit.role === "corner" || hit.role === "resize");
      if (draggable && local) {
        gesture.kind = hit.role;
        if (hit.role === "room") {
          var room = findRoom(hit.id);
          gesture.offsetX = room.x - local.x;
          gesture.offsetZ = room.z - local.z;
        } else if (hit.role === "switch") {
          var sw = findSwitch(hit.id);
          gesture.offsetX = sw.x - local.x;
          gesture.offsetZ = sw.z - local.z;
        } else if (hit.role === "hub") {
          gesture.offsetX = layout.hub.x - local.x;
          gesture.offsetZ = layout.hub.z - local.z;
        } else if (hit.role === "repeater" && layout.repeater) {
          gesture.offsetX = layout.repeater.x - local.x;
          gesture.offsetZ = layout.repeater.z - local.z;
        } else if (hit.role === "corner") {
          var corner = layout.building.corners[hit.index];
          gesture.offsetX = corner.x - local.x;
          gesture.offsetZ = corner.z - local.z;
          if (layout.building.mode !== "polygon") {
            var opp = layout.building.corners[(hit.index + 2) % 4];
            gesture.fixed = { x: opp.x, z: opp.z };
            gesture.signX = Math.sign(corner.x - opp.x) || 1;
            gesture.signZ = Math.sign(corner.z - opp.z) || 1;
          }
        } else if (hit.role === "resize") {
          var sized = findRoom(hit.id);
          var halfW = sized.w / 2;
          var halfD = sized.d / 2;
          var pts = [
            { x: sized.x - halfW, z: sized.z - halfD },
            { x: sized.x + halfW, z: sized.z - halfD },
            { x: sized.x + halfW, z: sized.z + halfD },
            { x: sized.x - halfW, z: sized.z + halfD }
          ];
          var moving = pts[hit.index];
          var fixed = pts[(hit.index + 2) % 4];
          gesture.offsetX = moving.x - local.x;
          gesture.offsetZ = moving.z - local.z;
          gesture.fixed = { x: fixed.x, z: fixed.z };
          gesture.signX = Math.sign(moving.x - fixed.x) || 1;
          gesture.signZ = Math.sign(moving.z - fixed.z) || 1;
        }
      }
    }

    function pointerCount() {
      return Object.keys(pointers).length;
    }

    function onPointerDown(e) {
      if (e.pointerType === "mouse" && e.button !== 0) {
        if (e.button === 2) {
          pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
          beginGesture(e, null);
          gesture.kind = "orbit";
          renderer.domElement.setPointerCapture(e.pointerId);
        }
        return;
      }
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (pointerCount() >= 2) {
        gesture = null;
        var ids = Object.keys(pointers);
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        pinch = {
          dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          radius: spherical.radius,
          theta: spherical.theta,
          phi: spherical.phi,
          midX: (a.x + b.x) / 2,
          midY: (a.y + b.y) / 2
        };
        return;
      }
      if (suppress) return;
      beginGesture(e, pickAt(e.clientX, e.clientY));
    }

    function onPointerMove(e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId].x = e.clientX;
      pointers[e.pointerId].y = e.clientY;
      if (pointerCount() >= 2 && pinch) {
        var ids = Object.keys(pointers);
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        var midX = (a.x + b.x) / 2;
        var midY = (a.y + b.y) / 2;
        spherical.radius = clamp(pinch.radius * (pinch.dist / dist), 8, 80);
        spherical.theta = pinch.theta - (midX - pinch.midX) * 0.005;
        if (!topDown) spherical.phi = clamp(pinch.phi - (midY - pinch.midY) * 0.003, 0.12, 1.22);
        updateCamera();
        return;
      }
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      var dx = e.clientX - gesture.startX;
      var dy = e.clientY - gesture.startY;
      gesture.moved = Math.hypot(dx, dy);
      if (gesture.kind === "orbit") {
        if (gesture.moved < 2) return;
        spherical.theta -= (e.clientX - gesture.lastX) * 0.005;
        if (!topDown) spherical.phi = clamp(spherical.phi - (e.clientY - gesture.lastY) * 0.0035, 0.12, 1.22);
        gesture.lastX = e.clientX;
        gesture.lastY = e.clientY;
        renderer.domElement.style.cursor = "grabbing";
        updateCamera();
        return;
      }
      if (gesture.moved < 5) return;
      applyDrag(groundLocal(e.clientX, e.clientY));
    }

    function onPointerUp(e) {
      var tracked = pointers[e.pointerId];
      delete pointers[e.pointerId];
      if (pinch && pointerCount() < 2) {
        pinch = null;
        suppress = true;
        gesture = null;
        return;
      }
      if (suppress && pointerCount() === 0) {
        suppress = false;
        return;
      }
      if (!gesture || gesture.pointerId !== e.pointerId) return;
      var moved = gesture.moved;
      var hit = gesture.hit;
      var kind = gesture.kind;
      var didDrag = kind !== "orbit" && moved >= 5;
      gesture = null;
      renderer.domElement.style.cursor = mode === "arrange" ? "default" : "grab";
      if (didDrag) {
        emit("editend", {});
        emitChange({ drag: false, structural: true });
        return;
      }
      if (moved > 8) return;
      if (!hit) {
        if (selection) select(null);
        return;
      }
      if (hit.role === "room" || hit.role === "switch" || hit.role === "hub" || hit.role === "repeater") {
        select({ type: hit.role, id: hit.id || null });
      }
    }

    function onWheel(e) {
      e.preventDefault();
      var delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 16;
      spherical.radius = clamp(spherical.radius * Math.exp(delta * 0.0011), 8, 80);
      updateCamera();
    }

    function animateSpherical(to, ms) {
      var token = ++animToken;
      var from = { radius: spherical.radius, phi: spherical.phi, theta: spherical.theta };
      var reduce = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce || ms <= 0) {
        spherical.radius = to.radius;
        spherical.phi = to.phi;
        spherical.theta = to.theta;
        updateCamera();
        return;
      }
      var t0 = performance.now();
      function step(now) {
        if (token !== animToken) return;
        var t = Math.min(1, (now - t0) / ms);
        var eased = 1 - Math.pow(1 - t, 3);
        spherical.radius = from.radius + (to.radius - from.radius) * eased;
        spherical.phi = from.phi + (to.phi - from.phi) * eased;
        spherical.theta = from.theta + (to.theta - from.theta) * eased;
        updateCamera();
        if (t < 1) global.requestAnimationFrame(step);
      }
      global.requestAnimationFrame(step);
    }

    function setMode(next) {
      if (next !== "look" && next !== "arrange") return;
      mode = next;
      rebuild();
      emit("mode", { mode: mode });
    }

    function setTopDown(on) {
      var next = !!on;
      if (next === topDown) return;
      topDown = next;
      if (topDown) {
        savedView = { phi: spherical.phi, radius: spherical.radius };
        animateSpherical({ phi: 0.14, radius: Math.max(spherical.radius, 32), theta: spherical.theta }, 280);
      } else if (savedView) {
        animateSpherical({ phi: savedView.phi, radius: savedView.radius, theta: spherical.theta }, 280);
      }
    }

    function setBuilding(partial) {
      partial = partial || {};
      var b = layout.building;
      var box = bbox(b.corners);
      if (partial.mode && partial.mode !== b.mode) {
        b.mode = partial.mode === "polygon" ? "polygon" : "rectangle";
        if (b.mode === "rectangle") {
          b.corners = rectCorners(Math.max(box.width, 4), Math.max(box.depth, 3), box.cx, box.cz);
        }
      }
      if (b.mode === "rectangle" && (partial.width || partial.depth)) {
        var w = clamp(num(partial.width, box.width), 4, 80);
        var d = clamp(num(partial.depth, box.depth), 3, 80);
        b.corners = rectCorners(w, d, box.cx, box.cz);
      }
      if (partial.rotationDeg != null && isFinite(Number(partial.rotationDeg))) {
        b.rotationDeg = clamp(Number(partial.rotationDeg), -180, 180);
      }
      var nextBox = bbox(b.corners);
      b.width = nextBox.width;
      b.depth = nextBox.depth;
      rebuild();
      emitChange({ structural: true });
    }

    function setRange(radius) {
      layout.rangeRadiusM = clamp(num(radius, layout.rangeRadiusM), 4, 30);
      requestRebuild();
      emitChange({ structural: true });
    }

    function addRoom(name) {
      var box = bbox(layout.building.corners);
      var presets = {
        Hallway: { w: 6.2, d: 1.5 },
        Bathroom: { w: 2.6, d: 2.2 },
        "Linen closet": { w: 1.8, d: 1.4 }
      };
      var preset = presets[name] || { w: 3.6, d: 3.0 };
      var n = layout.rooms.length;
      var room = {
        id: uid("room"),
        name: cleanText(name, "Room " + (n + 1)),
        x: clamp(box.cx + 3.2 + (n % 3) * 0.45, box.minX + preset.w / 2, box.maxX - preset.w / 2),
        z: clamp(box.cz - 1.2 + (n % 4) * 0.35, box.minZ + preset.d / 2, box.maxZ - preset.d / 2),
        w: preset.w,
        d: preset.d,
        color: ROOM_COLORS[n % ROOM_COLORS.length]
      };
      layout.rooms.push(room);
      selection = { type: "room", id: room.id };
      rebuild();
      emitChange({ structural: true });
      emitSelect();
      return room.id;
    }

    function renameRoom(id, name) {
      var room = findRoom(id);
      if (!room) return;
      room.name = cleanText(name, room.name);
      requestRebuild();
      emitChange({ structural: true });
    }

    function setRoomSize(id, w, d) {
      var room = findRoom(id);
      if (!room) return;
      if (isFinite(Number(w))) room.w = clamp(Number(w), 1.2, 40);
      if (isFinite(Number(d))) room.d = clamp(Number(d), 1.2, 40);
      rebuild();
      emitChange({ structural: true });
    }

    function deleteRoom(id) {
      layout.rooms = layout.rooms.filter(function (room) { return room.id !== id; });
      if (selection && selection.id === id) selection = null;
      rebuild();
      emitChange({ structural: true });
      emitSelect();
    }

    function addSwitch(roomId) {
      var room = roomId ? findRoom(roomId) : (selection && selection.type === "room" ? findRoom(selection.id) : null);
      var count = 0;
      var i;
      var x = 0;
      var z = 0;
      if (room) {
        for (i = 0; i < layout.switches.length; i++) {
          if (roomContains(room, layout.switches[i].x, layout.switches[i].z)) count++;
        }
        x = room.x + ((count % 3) - 1) * 0.45;
        z = room.z + (Math.floor(count / 3) - 0.2) * 0.45;
      } else {
        x = 0.4;
        z = -2.2 - layout.switches.length * 0.15;
      }
      var sw = {
        id: uid("light"),
        label: count === 0 ? "Main light" : "Light " + (count + 1),
        x: x,
        z: z
      };
      layout.switches.push(sw);
      selection = { type: "switch", id: sw.id };
      rebuild();
      emitChange({ structural: true });
      emitSelect();
      return sw.id;
    }

    function renameSwitch(id, label) {
      var sw = findSwitch(id);
      if (!sw) return;
      sw.label = cleanText(label, sw.label);
      requestRebuild();
      emitChange({ structural: true });
    }

    function deleteSwitch(id) {
      layout.switches = layout.switches.filter(function (sw) { return sw.id !== id; });
      if (selection && selection.id === id) selection = null;
      rebuild();
      emitChange({ structural: true });
      emitSelect();
    }

    function setRepeaterEnabled(on) {
      if (on) {
        if (!layout.repeater) {
          var box = bbox(layout.building.corners);
          layout.repeater = { x: box.cx, z: box.cz };
        }
        selection = { type: "repeater", id: null };
      } else {
        layout.repeater = null;
        if (selection && selection.type === "repeater") selection = null;
      }
      rebuild();
      emitChange({ structural: true });
      emitSelect();
    }

    function setLayout(input, opts) {
      var norm = normalize(input);
      if (norm.error) return norm;
      layout = norm.layout;
      selection = null;
      rebuild();
      var fromLoad = opts && opts.fromLoad;
      emitChange({ fromLoad: !!fromLoad, structural: true });
      emitSelect();
      return { ok: true };
    }

    function setLightPower(lights) {
      lightPower = {};
      var i;
      for (i = 0; i < lights.length; i++) {
        lightPower[lights[i].id] = { on: !!lights[i].on, brightness: lights[i].brightness };
      }
      applyGlow();
    }

    function clearLabelCache() {
      Object.keys(labelCache).forEach(function (key) {
        if (labelCache[key].tex) labelCache[key].tex.dispose();
      });
      labelCache = {};
    }

    function addCorner() {
      var corners = layout.building.corners;
      if (corners.length >= 12) return;
      var best = 0;
      var bestLen = -1;
      var i;
      for (i = 0; i < corners.length; i++) {
        var a = corners[i];
        var b = corners[(i + 1) % corners.length];
        var len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len > bestLen) {
          bestLen = len;
          best = i;
        }
      }
      var start = corners[best];
      var end = corners[(best + 1) % corners.length];
      corners.splice(best + 1, 0, { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 });
      layout.building.mode = "polygon";
      var box = bbox(corners);
      layout.building.width = box.width;
      layout.building.depth = box.depth;
      rebuild();
      emitChange({ structural: true });
    }

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    if (typeof global.ResizeObserver === "function") {
      var observer = new global.ResizeObserver(function () { resize(); });
      observer.observe(container);
    }
    global.addEventListener("resize", resize);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        clearLabelCache();
        rebuild();
      });
    }

    rebuild();
    resize();
    updateCamera();

    return {
      on: on,
      resize: resize,
      getLayout: publicLayout,
      getDefaultLayout: function () { return defaultLayout(); },
      setLayout: setLayout,
      getMode: function () { return mode; },
      setMode: setMode,
      isTopDown: function () { return topDown; },
      setTopDown: setTopDown,
      zoomBy: function (factor) {
        spherical.radius = clamp(spherical.radius * factor, 8, 80);
        updateCamera();
      },
      setBuilding: setBuilding,
      setRange: setRange,
      addRoom: addRoom,
      renameRoom: renameRoom,
      setRoomSize: setRoomSize,
      deleteRoom: deleteRoom,
      addSwitch: addSwitch,
      renameSwitch: renameSwitch,
      deleteSwitch: deleteSwitch,
      setRepeaterEnabled: setRepeaterEnabled,
      addCorner: addCorner,
      setLightPower: setLightPower,
      focusRoom: function (id) {
        if (!findRoom(id)) return;
        selection = { type: "room", id: id };
        rebuild();
        emitSelect();
      },
      clearSelection: function () { select(null); },
      getSelection: function () { return selection ? { type: selection.type, id: selection.id || null } : { type: null, id: null }; },
      projectLocal: projectLocal,
      projectWorld: function (x, z) { return projectWorld(new THREE.Vector3(x, 0, z)); },
      worldOfLocal: worldOfLocal,
      getCameraState: function () {
        return { radius: spherical.radius, phi: spherical.phi, theta: spherical.theta, topDown: topDown };
      },
      northAngleDeg: northAngleDeg
    };
  }

  global.HomePlanner = {
    mount: mount,
    defaultLayout: defaultLayout
  };
})(typeof window !== "undefined" ? window : globalThis);
