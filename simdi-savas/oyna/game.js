(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startButton = document.getElementById("startButton");
  const keys = new Set();
  const map = [
    "################",
    "#..............#",
    "#..##.....##...#",
    "#..##.....##...#",
    "#..............#",
    "#....##..##....#",
    "#....##..##....#",
    "#..............#",
    "#..###....###..#",
    "#..............#",
    "#....##..##....#",
    "#....##..##....#",
    "#..............#",
    "#..##.....##...#",
    "#..............#",
    "################"
  ];
  const teamSpawns = {
    blue: [{x:2.5,y:4.5},{x:2.5,y:5.5},{x:2.5,y:11.5},{x:1.5,y:8.5},{x:2.5,y:14.5}],
    red: [{x:13.5,y:4.5},{x:13.5,y:5.5},{x:13.5,y:11.5},{x:14.5,y:8.5},{x:13.5,y:14.5}]
  };
  const state = {
    mode: "menu", actors: [], player: null, blue: 0, red: 0,
    elapsed: 0, lastFrame: 0, lastHud: 0, raf: 0, hitFlash: 0
  };
  const ui = {
    blue: document.getElementById("blueScore"),
    red: document.getElementById("redScore"),
    clock: document.getElementById("clock"),
    health: document.getElementById("health"),
    healthBar: document.getElementById("healthBar"),
    ammo: document.getElementById("ammo"),
    title: document.getElementById("menuTitle"),
    status: document.getElementById("menuStatus"),
    text: document.getElementById("menuText"),
    button: startButton,
    fine: document.getElementById("finePrint"),
    flash: document.getElementById("hitFlash")
  };

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const cellIsWall = (x, y) => {
    const cx = Math.floor(x), cy = Math.floor(y);
    return cy < 0 || cy >= map.length || cx < 0 || cx >= map[0].length || map[cy][cx] === "#";
  };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  function makeActor(team, index, human = false) {
    const spawn = teamSpawns[team][index % teamSpawns[team].length];
    return {
      team, human, name: human ? "SEN" : `${team === "blue" ? "ALFA" : "BRAVO"}-${index + 1}`,
      x: spawn.x, y: spawn.y, angle: team === "blue" ? 0 : Math.PI,
      hp: 100, alive: true, respawn: 0, cooldown: Math.random() * 0.7,
      ammo: 30, reload: 0, kills: 0, deaths: 0
    };
  }

  function startMatch() {
    state.mode = "playing";
    state.blue = 0;
    state.red = 0;
    state.elapsed = 0;
    state.hitFlash = 0;
    state.actors = [];
    state.player = makeActor("blue", 0, true);
    state.actors.push(state.player);
    for (let i = 1; i < 5; i++) state.actors.push(makeActor("blue", i));
    for (let i = 0; i < 5; i++) state.actors.push(makeActor("red", i));
    ui.blue.textContent = "0";
    ui.red.textContent = "0";
    overlay.classList.add("hidden");
    resize();
    if (canvas.requestPointerLock) canvas.requestPointerLock();
    canvas.focus();
    state.lastFrame = performance.now();
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(frame);
  }

  function pauseMatch() {
    if (state.mode !== "playing") return;
    state.mode = "paused";
    ui.status.textContent = "MAÇ DURAKLATILDI";
    ui.title.innerHTML = "NEFES<br><em>AL.</em>";
    ui.text.textContent = "Devam etmek için yeniden katıl. Fare kontrolü tekrar etkinleştirilecek.";
    ui.button.textContent = "MAÇA DÖN →";
    ui.fine.textContent = "ESC tuşu fare kilidini bırakır; maça dönmek için butona bas.";
    overlay.classList.remove("hidden");
  }

  function finishMatch(reason) {
    if (state.mode !== "playing") return;
    state.mode = "ended";
    if (document.pointerLockElement) document.exitPointerLock();
    const result = state.blue === state.red ? "BERABERE" : state.blue > state.red ? "ALFA KAZANDI" : "BRAVO KAZANDI";
    ui.status.textContent = reason || "MAÇ TAMAMLANDI";
    ui.title.innerHTML = `${result.split(" ")[0]}<br><em>${result.split(" ").slice(1).join(" ") || "!"}</em>`;
    ui.text.textContent = `Son skor: Alfa ${state.blue} — ${state.red} Bravo. Bir maç daha oynamak ister misin?`;
    ui.button.textContent = "YENİDEN OYNA →";
    ui.fine.textContent = "Çevrimdışı tarayıcı demosu · 5'e 5 takım savaşı";
    overlay.classList.remove("hidden");
  }

  function canOccupy(actor, x, y) {
    const radius = actor.human ? 0.22 : 0.2;
    return !cellIsWall(x - radius, y - radius) && !cellIsWall(x + radius, y - radius)
      && !cellIsWall(x - radius, y + radius) && !cellIsWall(x + radius, y + radius);
  }

  function canMoveTo(actor, x, y) {
    if (!canOccupy(actor, x, y)) return false;
    return state.actors.every(other => other === actor || !other.alive
      || Math.hypot(other.x - x, other.y - y) > 0.48);
  }

  function moveActor(actor, dx, dy) {
    if (canMoveTo(actor, actor.x + dx, actor.y)) actor.x += dx;
    if (canMoveTo(actor, actor.x, actor.y + dy)) actor.y += dy;
  }

  function castRay(x, y, angle) {
    const rayX = Math.cos(angle), rayY = Math.sin(angle);
    let mapX = Math.floor(x), mapY = Math.floor(y);
    const deltaX = Math.abs(1 / (rayX || 0.00001));
    const deltaY = Math.abs(1 / (rayY || 0.00001));
    const stepX = rayX < 0 ? -1 : 1, stepY = rayY < 0 ? -1 : 1;
    let sideX = (rayX < 0 ? x - mapX : mapX + 1 - x) * deltaX;
    let sideY = (rayY < 0 ? y - mapY : mapY + 1 - y) * deltaY;
    let side = 0, steps = 0;
    while (steps++ < 48) {
      if (sideX < sideY) { sideX += deltaX; mapX += stepX; side = 0; }
      else { sideY += deltaY; mapY += stepY; side = 1; }
      if (mapY < 0 || mapY >= map.length || mapX < 0 || mapX >= map[0].length) return {distance: 0.1, side};
      if (map[mapY][mapX] === "#") {
        const distance = Math.max(0.1, side === 0 ? sideX - deltaX : sideY - deltaY);
        const hit = side === 0 ? y + distance * rayY : x + distance * rayX;
        return {distance, side, texture: hit - Math.floor(hit)};
      }
    }
    return {distance: 20, side: 0, texture: 0};
  }

  function hasLineOfSight(a, b) {
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const wall = castRay(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x)).distance;
    return wall > distance - 0.28;
  }

  function firePlayer() {
    const player = state.player;
    if (!player || !player.alive || player.reload > 0 || player.cooldown > 0) return;
    if (player.ammo <= 0) { reloadPlayer(); return; }
    player.ammo--;
    player.cooldown = 0.19;
    const wallDistance = castRay(player.x, player.y, player.angle).distance;
    let target = null, best = 0.055;
    for (const actor of state.actors) {
      if (actor === player || !actor.alive || actor.team === player.team) continue;
      const distance = Math.hypot(actor.x - player.x, actor.y - player.y);
      if (distance > wallDistance + 0.12) continue;
      const difference = Math.abs(angleDiff(Math.atan2(actor.y - player.y, actor.x - player.x), player.angle));
      const tolerance = Math.atan2(0.22, distance);
      if (difference < Math.max(best, tolerance)) { best = difference; target = actor; }
    }
    if (target) damage(target, 36, player);
  }

  function reloadPlayer() {
    const player = state.player;
    if (!player || player.reload > 0 || player.ammo === 30) return;
    player.reload = 1.15;
  }

  function damage(target, amount, attacker) {
    if (!target.alive) return;
    target.hp -= amount;
    if (target === state.player) {
      state.hitFlash = 0.48;
      ui.flash.style.opacity = "1";
    }
    if (target.hp <= 0) {
      target.alive = false;
      target.deaths++;
      target.respawn = target.human ? 3 : 2 + Math.random();
      attacker.kills++;
      if (attacker.team === "blue") state.blue++;
      else state.red++;
      if (state.blue >= 25 || state.red >= 25) finishMatch("SKOR HEDEFİNE ULAŞILDI");
    }
  }

  function respawn(actor) {
    const spawns = teamSpawns[actor.team];
    const spawn = spawns[Math.floor(Math.random() * spawns.length)];
    actor.x = spawn.x;
    actor.y = spawn.y;
    actor.angle = actor.team === "blue" ? 0 : Math.PI;
    actor.hp = 100;
    actor.alive = true;
    actor.respawn = 0;
    if (actor.human) actor.ammo = 30;
  }

  function moveBot(bot, target, dt) {
    const angle = Math.atan2(target.y - bot.y, target.x - bot.x);
    bot.angle = angle;
    const distance = Math.hypot(target.x - bot.x, target.y - bot.y);
    if (distance < 3.1 && hasLineOfSight(bot, target)) return;
    const speed = 0.92 * dt;
    const dx = Math.cos(angle) * speed, dy = Math.sin(angle) * speed;
    if (canMoveTo(bot, bot.x + dx, bot.y + dy)) {
      bot.x += dx; bot.y += dy; return;
    }
    for (const side of [1, -1]) {
      const steer = angle + side * 0.9;
      const sx = Math.cos(steer) * speed, sy = Math.sin(steer) * speed;
      if (canMoveTo(bot, bot.x + sx, bot.y + sy)) {
        bot.x += sx; bot.y += sy; return;
      }
    }
  }

  function updateBots(dt) {
    for (const bot of state.actors) {
      if (bot.human) continue;
      if (!bot.alive) {
        bot.respawn -= dt;
        if (bot.respawn <= 0) respawn(bot);
        continue;
      }
      bot.cooldown = Math.max(0, bot.cooldown - dt);
      const targets = state.actors.filter(actor => actor.alive && actor.team !== bot.team);
      if (!targets.length) continue;
      targets.sort((a, b) => Math.hypot(a.x - bot.x, a.y - bot.y) - Math.hypot(b.x - bot.x, b.y - bot.y));
      const target = targets[0];
      const distance = Math.hypot(target.x - bot.x, target.y - bot.y);
      bot.angle = Math.atan2(target.y - bot.y, target.x - bot.x);
      const clearShot = distance < 8 && hasLineOfSight(bot, target);
      if (clearShot) {
        if (bot.cooldown <= 0) {
          bot.cooldown = 0.72 + Math.random() * 0.7;
          if (Math.random() < clamp(0.68 - distance * 0.035, 0.32, 0.62)) {
            damage(target, 11 + Math.random() * 7, bot);
          }
        }
      } else {
        moveBot(bot, target, dt);
      }
    }
  }

  function updatePlayer(dt) {
    const player = state.player;
    if (!player.alive) {
      player.respawn -= dt;
      if (player.respawn <= 0) respawn(player);
      return;
    }
    player.cooldown = Math.max(0, player.cooldown - dt);
    if (player.reload > 0) {
      player.reload -= dt;
      if (player.reload <= 0) player.ammo = 30;
    }
    let forward = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    let strafe = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const length = Math.hypot(forward, strafe) || 1;
    forward /= length; strafe /= length;
    const speed = 2.7 * dt;
    const dx = Math.cos(player.angle) * forward * speed - Math.sin(player.angle) * strafe * speed;
    const dy = Math.sin(player.angle) * forward * speed + Math.cos(player.angle) * strafe * speed;
    moveActor(player, dx, dy);
  }

  function drawWorld() {
    const width = canvas.width, height = canvas.height, half = height / 2;
    const sky = ctx.createLinearGradient(0, 0, 0, half);
    sky.addColorStop(0, "#111f2a"); sky.addColorStop(1, "#43515a");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, width, half);
    const floor = ctx.createLinearGradient(0, half, 0, height);
    floor.addColorStop(0, "#333b3d"); floor.addColorStop(1, "#111719");
    ctx.fillStyle = floor; ctx.fillRect(0, half, width, half);
    const fov = Math.PI / 2.8, step = 2, depth = new Float32Array(width);
    for (let x = 0; x < width; x += step) {
      const camera = (2 * x / width - 1) * Math.tan(fov / 2);
      const rayAngle = state.player.angle + Math.atan(camera);
      const hit = castRay(state.player.x, state.player.y, rayAngle);
      const corrected = Math.max(0.12, hit.distance * Math.cos(rayAngle - state.player.angle));
      const wallHeight = Math.min(height * 1.6, height / corrected * 0.72);
      const top = half - wallHeight / 2;
      const brightness = clamp(1 - corrected / 15, 0.23, 0.92) * (hit.side ? 0.72 : 1);
      const stripe = Math.floor(hit.texture * 8) % 2 ? 0.88 : 1;
      const tone = Math.floor(98 * brightness * stripe);
      ctx.fillStyle = `rgb(${tone},${tone + 11},${tone + 15})`;
      ctx.fillRect(x, top, step + 1, wallHeight);
      ctx.fillStyle = `rgba(210,230,238,${0.045 * stripe})`;
      ctx.fillRect(x, top, 1, wallHeight);
      for (let dx = x; dx < Math.min(width, x + step); dx++) depth[dx] = corrected;
    }
    drawActors(depth, fov);
    drawCrosshair(width, height);
    drawMinimap();
  }

  function drawActors(depth, fov) {
    const player = state.player;
    const visible = state.actors.filter(actor => actor !== player && actor.alive)
      .map(actor => {
        const dx = actor.x - player.x, dy = actor.y - player.y;
        const distance = Math.hypot(dx, dy);
        const relative = angleDiff(Math.atan2(dy, dx), player.angle);
        return {actor, distance, relative, corrected: distance * Math.cos(relative)};
      })
        .filter(item => item.corrected > 0.65 && Math.abs(item.relative) < fov * 0.62)
      .sort((a, b) => b.corrected - a.corrected);
    for (const item of visible) {
      const screenX = canvas.width / 2 * (1 + Math.tan(item.relative) / Math.tan(fov / 2));
      const depthAt = depth[Math.floor(clamp(screenX, 0, depth.length - 1))];
      if (depthAt < item.corrected - 0.25) continue;
      const scale = canvas.height / item.corrected;
      const bodyHeight = Math.min(scale * 0.78, canvas.height * 0.36);
      const bodyWidth = bodyHeight * 0.38;
      const bottom = canvas.height / 2 + scale * 0.28;
      const left = screenX - bodyWidth / 2;
      const top = bottom - bodyHeight;
      const color = item.actor.team === "blue" ? "#4aa9ff" : "#ff6864";
      ctx.fillStyle = "rgba(0,0,0,.4)";
      ctx.beginPath(); ctx.ellipse(screenX, bottom + 2, bodyWidth * .6, Math.max(2, scale * .06), 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.fillRect(left + bodyWidth * .18, top + bodyHeight * .3, bodyWidth * .64, bodyHeight * .46);
      ctx.fillStyle = "#18232b"; ctx.fillRect(left + bodyWidth * .11, top + bodyHeight * .7, bodyWidth * .3, bodyHeight * .3);
      ctx.fillRect(left + bodyWidth * .59, top + bodyHeight * .7, bodyWidth * .3, bodyHeight * .3);
      ctx.fillStyle = "#d4c6b0"; ctx.beginPath(); ctx.arc(screenX, top + bodyHeight * .18, bodyWidth * .23, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#202d34"; ctx.fillRect(screenX - bodyWidth * .26, top + bodyHeight * .11, bodyWidth * .52, bodyHeight * .1);
      ctx.fillStyle = "#26343b"; ctx.fillRect(left + bodyWidth * .75, top + bodyHeight * .37, bodyWidth * .4, bodyHeight * .08);
      if (item.corrected < 7) {
        ctx.font = `bold ${Math.max(9, Math.min(13, scale * .07))}px Arial`;
        ctx.textAlign = "center"; ctx.fillStyle = "#f0f5f7";
        ctx.fillText(item.actor.name, screenX, top - 7);
      }
    }
  }

  function drawCrosshair(width, height) {
    const x = width / 2, y = height / 2, gap = 5, size = 8;
    ctx.strokeStyle = "#e9f4f4"; ctx.lineWidth = Math.max(1, width / 1100);
    ctx.shadowColor = "#061018"; ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(x - size, y); ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y); ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size); ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap); ctx.lineTo(x, y + size);
    ctx.stroke(); ctx.shadowBlur = 0;
  }

  function drawMinimap() {
    const tile = Math.max(4, Math.min(7, canvas.width / 150));
    const pad = 12, mapWidth = map[0].length * tile;
    const left = canvas.width - mapWidth - pad, top = pad;
    ctx.fillStyle = "rgba(4,11,17,.66)"; ctx.fillRect(left - 5, top - 5, mapWidth + 10, map.length * tile + 10);
    for (let y = 0; y < map.length; y++) {
      for (let x = 0; x < map[y].length; x++) {
        ctx.fillStyle = map[y][x] === "#" ? "#82909a" : "rgba(190,210,220,.12)";
        ctx.fillRect(left + x * tile, top + y * tile, tile - 1, tile - 1);
      }
    }
    for (const actor of state.actors) {
      if (!actor.alive) continue;
      ctx.fillStyle = actor.team === "blue" ? "#4aa9ff" : "#ff6864";
      ctx.beginPath(); ctx.arc(left + actor.x * tile, top + actor.y * tile, actor.human ? 3 : 2, 0, Math.PI * 2); ctx.fill();
    }
  }

  function updateHud() {
    const player = state.player;
    if (!player) return;
    ui.blue.textContent = state.blue;
    ui.red.textContent = state.red;
    const remaining = Math.max(0, 180 - state.elapsed);
    const minutes = Math.floor(remaining / 60).toString().padStart(2, "0");
    const seconds = Math.floor(remaining % 60).toString().padStart(2, "0");
    ui.clock.textContent = `${minutes}:${seconds}`;
    ui.health.textContent = Math.ceil(Math.max(0, player.hp));
    ui.healthBar.style.width = `${clamp(player.hp, 0, 100)}%`;
    ui.healthBar.style.background = player.hp < 30 ? "#ff6864" : "#66e4f2";
    ui.ammo.innerHTML = player.reload > 0 ? "DOLDURULUYOR" : `${player.ammo} <small>/ ∞</small>`;
    if (state.hitFlash > 0) {
      state.hitFlash -= 0.08;
      if (state.hitFlash <= 0) ui.flash.style.opacity = "0";
    }
  }

  function frame(now) {
    if (state.mode !== "playing") return;
    const dt = Math.min(0.05, Math.max(0, (now - state.lastFrame) / 1000));
    state.lastFrame = now;
    state.elapsed += dt;
    updatePlayer(dt);
    updateBots(dt);
    drawWorld();
    if (now - state.lastHud > 100) { updateHud(); state.lastHud = now; }
    if (state.elapsed >= 180) finishMatch("SÜRE DOLDU");
    else state.raf = requestAnimationFrame(frame);
  }

  startButton.addEventListener("click", () => {
    if (state.mode === "paused") {
      state.mode = "playing";
      overlay.classList.add("hidden");
      if (canvas.requestPointerLock) canvas.requestPointerLock();
      state.lastFrame = performance.now();
      state.raf = requestAnimationFrame(frame);
      return;
    }
    startMatch();
  });
  document.addEventListener("pointerlockchange", () => {
    if (!document.pointerLockElement && state.mode === "playing") pauseMatch();
  });
  document.addEventListener("mousemove", event => {
    if (document.pointerLockElement === canvas && state.mode === "playing" && state.player) {
      state.player.angle += event.movementX * 0.0024;
    }
  });
  document.addEventListener("mousedown", event => {
    if (event.button === 0 && state.mode === "playing" && document.pointerLockElement === canvas) firePlayer();
  });
  document.addEventListener("keydown", event => {
    keys.add(event.code);
    if (["KeyW","KeyA","KeyS","KeyD","Space"].includes(event.code)) event.preventDefault();
    if (event.code === "KeyR" && state.mode === "playing") reloadPlayer();
  });
  document.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());
  window.addEventListener("resize", resize);
  state.player = makeActor("blue", 0, true);
  resize();
  drawWorld();
})();
