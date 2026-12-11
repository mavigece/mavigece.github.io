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
    elapsed: 0, lastFrame: 0, lastHud: 0, raf: 0, hitFlash: 0,
    muzzleFlash: 0, weaponKick: 0, hitMarker: 0, hitMarkerKill: false,
    mouseFiring: false, network: null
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
    flash: document.getElementById("hitFlash"),
    onlineOverlay: document.getElementById("onlineOverlay"),
    openOnline: document.getElementById("openOnlineButton"),
    host: document.getElementById("hostButton"),
    join: document.getElementById("joinButton"),
    signalText: document.getElementById("signalText"),
    signalLabel: document.getElementById("signalLabel"),
    onlineStatus: document.getElementById("onlineStatus"),
    copySignal: document.getElementById("copySignalButton"),
    sendSignal: document.getElementById("sendSignalButton"),
    closeOnline: document.getElementById("closeOnlineButton")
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

  function makeActor(team, index, human = false, network = false) {
    const spawn = teamSpawns[team][index % teamSpawns[team].length];
    return {
      team, human, name: human ? "SEN" : `${team === "blue" ? "ALFA" : "BRAVO"}-${index + 1}`,
      network,
      x: spawn.x, y: spawn.y, angle: team === "blue" ? 0 : Math.PI,
      hp: 100, alive: true, respawn: 0, cooldown: Math.random() * 0.7,
      ammo: 30, reload: 0, kills: 0, deaths: 0, muzzleFlash: 0,
      damageFlash: 0, animationTime: Math.random() * 6
    };
  }

  function startMatch() {
    state.mode = "playing";
    state.mouseFiring = false;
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

  function startNetworkMatch(role) {
    state.mode = "playing";
    state.mouseFiring = false;
    state.blue = 0;
    state.red = 0;
    state.elapsed = 0;
    state.hitFlash = 0;
    state.actors = [];
    const localTeam = role === "host" ? "blue" : "red";
    const remoteTeam = role === "host" ? "red" : "blue";
    state.player = makeActor(localTeam, 0, true);
    const remote = makeActor(remoteTeam, 0, false, true);
    remote.name = "UZAK OYUNCU";
    state.actors.push(state.player, remote);
    ui.blue.textContent = "0";
    ui.red.textContent = "0";
    overlay.classList.add("hidden");
    ui.onlineOverlay.classList.add("hidden");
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
    state.mouseFiring = false;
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
    state.mouseFiring = false;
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
    state.muzzleFlash = 0.085;
    state.weaponKick = 1;
    if (state.network?.role === "join") state.network.pendingShot = {x:player.x, y:player.y, angle:player.angle};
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
    if (target) {
      const wasAlive = target.alive;
      damage(target, 36, player);
      state.hitMarker = 0.22;
      state.hitMarkerKill = wasAlive && !target.alive;
    }
  }

  function reloadPlayer() {
    const player = state.player;
    if (!player || player.reload > 0 || player.ammo === 30) return;
    player.reload = 1.15;
  }

  function damage(target, amount, attacker) {
    if (!target.alive) return;
    target.hp -= amount;
    target.damageFlash = 0.16;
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
      if (bot.network) continue;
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
          bot.muzzleFlash = 0.11;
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
    player.cooldown = Math.max(0, player.cooldown - dt);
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
    drawWeapon(width, height);
    drawCrosshair(width, height);
    drawHitMarker(width, height);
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
      const darkColor = item.actor.team === "blue" ? "#15558b" : "#8b3038";
      const glowColor = item.actor.team === "blue" ? "#91d7ff" : "#ffb0a7";
      const bob = Math.sin(item.actor.animationTime) * Math.min(2, scale * 0.012);
      const torsoTop = top + bodyHeight * 0.3 + bob;
      const torsoHeight = bodyHeight * 0.43;
      ctx.fillStyle = "rgba(0,0,0,.4)";
      ctx.beginPath(); ctx.ellipse(screenX, bottom + 2, bodyWidth * .6, Math.max(2, scale * .06), 0, 0, Math.PI * 2); ctx.fill();
      const legGradient = ctx.createLinearGradient(left, top + bodyHeight * .65, left + bodyWidth, bottom);
      legGradient.addColorStop(0, "#35434c"); legGradient.addColorStop(1, "#111b23");
      ctx.fillStyle = legGradient;
      ctx.fillRect(left + bodyWidth * .2, top + bodyHeight * .68 + bob, bodyWidth * .24, bodyHeight * .29);
      ctx.fillRect(left + bodyWidth * .56, top + bodyHeight * .68 - bob, bodyWidth * .24, bodyHeight * .29);
      ctx.fillStyle = "#0b1117";
      ctx.fillRect(left + bodyWidth * .15, bottom - bodyHeight * .035 + bob, bodyWidth * .34, bodyHeight * .055);
      ctx.fillRect(left + bodyWidth * .51, bottom - bodyHeight * .035 - bob, bodyWidth * .34, bodyHeight * .055);
      ctx.fillStyle = darkColor;
      ctx.fillRect(left + bodyWidth * .07, torsoTop + torsoHeight * .04, bodyWidth * .25, torsoHeight * .65);
      ctx.fillRect(left + bodyWidth * .68, torsoTop + torsoHeight * .04, bodyWidth * .25, torsoHeight * .65);
      const armor = ctx.createLinearGradient(left, torsoTop, left + bodyWidth, torsoTop + torsoHeight);
      armor.addColorStop(0, glowColor); armor.addColorStop(.24, color); armor.addColorStop(1, darkColor);
      ctx.fillStyle = armor;
      ctx.beginPath();
      ctx.moveTo(left + bodyWidth * .27, torsoTop);
      ctx.lineTo(left + bodyWidth * .73, torsoTop);
      ctx.lineTo(left + bodyWidth * .84, torsoTop + torsoHeight * .88);
      ctx.lineTo(screenX, torsoTop + torsoHeight);
      ctx.lineTo(left + bodyWidth * .16, torsoTop + torsoHeight * .88);
      ctx.closePath(); ctx.fill();
      if (item.actor.damageFlash > 0) {
        ctx.fillStyle = `rgba(255,235,220,${clamp(item.actor.damageFlash / .16, 0, 1) * .52})`;
        ctx.fill();
      }
      ctx.fillStyle = "rgba(7,18,26,.7)";
      ctx.fillRect(screenX - bodyWidth * .15, torsoTop + torsoHeight * .2, bodyWidth * .3, torsoHeight * .52);
      ctx.fillStyle = glowColor;
      ctx.fillRect(screenX - bodyWidth * .045, torsoTop + torsoHeight * .28, bodyWidth * .09, torsoHeight * .12);
      ctx.strokeStyle = "rgba(235,247,255,.55)";
      ctx.lineWidth = Math.max(1, bodyWidth * .025);
      ctx.beginPath();
      ctx.moveTo(left + bodyWidth * .27, torsoTop + torsoHeight * .08);
      ctx.lineTo(screenX, torsoTop + torsoHeight * .27);
      ctx.lineTo(left + bodyWidth * .73, torsoTop + torsoHeight * .08);
      ctx.stroke();
      const headY = top + bodyHeight * .18 + bob;
      ctx.fillStyle = "#b18d72";
      ctx.beginPath(); ctx.arc(screenX, headY, bodyWidth * .2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = darkColor;
      ctx.beginPath();
      ctx.ellipse(screenX, headY - bodyWidth * .035, bodyWidth * .25, bodyWidth * .2, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(screenX + bodyWidth * .25, headY + bodyWidth * .04);
      ctx.lineTo(screenX - bodyWidth * .25, headY + bodyWidth * .04);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = glowColor;
      ctx.fillRect(screenX - bodyWidth * .17, headY - bodyWidth * .005, bodyWidth * .34, Math.max(2, bodyWidth * .07));
      ctx.fillStyle = "#111920";
      ctx.fillRect(left + bodyWidth * .75, torsoTop + torsoHeight * .35, bodyWidth * .39, Math.max(2, bodyHeight * .055));
      ctx.fillRect(left + bodyWidth * 1.03, torsoTop + torsoHeight * .37, bodyWidth * .22, Math.max(2, bodyHeight * .025));
      if (item.actor.muzzleFlash > 0) {
        ctx.globalAlpha = clamp(item.actor.muzzleFlash / .11, 0, 1);
        ctx.fillStyle = "#fff3a1";
        ctx.shadowColor = color; ctx.shadowBlur = bodyWidth * .7;
        ctx.beginPath();
        ctx.moveTo(left + bodyWidth * 1.23, torsoTop + torsoHeight * .34);
        ctx.lineTo(left + bodyWidth * 1.43, torsoTop + torsoHeight * .28);
        ctx.lineTo(left + bodyWidth * 1.32, torsoTop + torsoHeight * .39);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      }
      if (item.corrected < 7) {
        ctx.font = `bold ${Math.max(9, Math.min(13, scale * .07))}px Arial`;
        ctx.textAlign = "center"; ctx.fillStyle = "#f0f5f7";
        ctx.fillText(item.actor.name, screenX, top - 7);
        const barWidth = Math.min(48, bodyWidth * 1.25);
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.fillRect(screenX - barWidth / 2, top - 3, barWidth, 2);
        ctx.fillStyle = color;
        ctx.fillRect(screenX - barWidth / 2, top - 3, barWidth * clamp(item.actor.hp / 100, 0, 1), 2);
      }
    }
  }

  function drawWeapon(width, height) {
    const kick = state.weaponKick;
    const sway = Math.sin(state.elapsed * 7) * (keys.size ? 3 : 1);
    const x = width * .67 + sway;
    const y = height - height * .035 * kick;
    const scale = clamp(width / 1000, .7, 1.35);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";
    const glove = ctx.createLinearGradient(-100, -90, 5, 15);
    glove.addColorStop(0, "#dfb18a"); glove.addColorStop(1, "#725344");
    ctx.fillStyle = glove;
    ctx.beginPath();
    ctx.moveTo(-145, 12); ctx.lineTo(-128, -84); ctx.lineTo(-78, -128);
    ctx.lineTo(-24, -98); ctx.lineTo(-49, -32); ctx.lineTo(-69, 15);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#263740";
    ctx.beginPath();
    ctx.moveTo(-152, 15); ctx.lineTo(-132, -76); ctx.lineTo(-94, -111);
    ctx.lineTo(-66, -91); ctx.lineTo(-88, -45); ctx.lineTo(-85, 15);
    ctx.closePath(); ctx.fill();
    const receiver = ctx.createLinearGradient(-85, -90, 75, 0);
    receiver.addColorStop(0, "#52616a"); receiver.addColorStop(.35, "#202b32"); receiver.addColorStop(1, "#080d12");
    ctx.fillStyle = receiver;
    ctx.beginPath();
    ctx.moveTo(-92, -74); ctx.lineTo(12, -80); ctx.lineTo(69, -61);
    ctx.lineTo(72, -28); ctx.lineTo(6, -20); ctx.lineTo(-12, 14);
    ctx.lineTo(-53, 12); ctx.lineTo(-43, -30); ctx.lineTo(-92, -32);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#10171d";
    ctx.fillRect(22, -72, 143, 15);
    ctx.fillStyle = "#727f85";
    ctx.fillRect(26, -68, 139, 4);
    ctx.fillStyle = "#171f24";
    ctx.fillRect(155, -74, 28, 19);
    ctx.fillStyle = "#0b1116";
    ctx.fillRect(-68, -96, 65, 16);
    ctx.fillStyle = "#93a4ab";
    for (let notch = 0; notch < 5; notch++) ctx.fillRect(-60 + notch * 11, -93, 5, 10);
    ctx.fillStyle = "#19242a";
    ctx.beginPath(); ctx.moveTo(-28, -24); ctx.lineTo(1, -22); ctx.lineTo(-9, 23); ctx.lineTo(-42, 18); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#53616a";
    for (let groove = 0; groove < 4; groove++) ctx.fillRect(-47 + groove * 8, -15, 3, 21);
    ctx.fillStyle = "#0a1014";
    ctx.fillRect(-86, -26, 22, 14);
    ctx.fillStyle = "#d0a07d";
    ctx.beginPath(); ctx.ellipse(-48, -39, 23, 12, -.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#bd8b69";
    ctx.beginPath(); ctx.ellipse(-19, -40, 16, 10, -.1, 0, Math.PI * 2); ctx.fill();
    if (state.muzzleFlash > 0) {
      const alpha = clamp(state.muzzleFlash / .085, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.shadowColor = "#ffae42"; ctx.shadowBlur = 34;
      const flash = ctx.createRadialGradient(183, -64, 2, 183, -64, 37);
      flash.addColorStop(0, "#fffde0"); flash.addColorStop(.22, "#ffe26b"); flash.addColorStop(1, "rgba(255,111,26,0)");
      ctx.fillStyle = flash;
      ctx.beginPath(); ctx.arc(183, -64, 37, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff8bf";
      ctx.beginPath();
      ctx.moveTo(176, -64); ctx.lineTo(218, -78); ctx.lineTo(198, -64);
      ctx.lineTo(219, -50); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  function drawHitMarker(width, height) {
    if (state.hitMarker <= 0) return;
    const alpha = clamp(state.hitMarker / .22, 0, 1);
    const size = state.hitMarkerKill ? 12 : 9;
    const gap = 4;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = state.hitMarkerKill ? "#ffd46a" : "#f4fbff";
    ctx.lineWidth = state.hitMarkerKill ? 2.5 : 2;
    ctx.beginPath();
    ctx.moveTo(width / 2 - size, height / 2 - size); ctx.lineTo(width / 2 - gap, height / 2 - gap);
    ctx.moveTo(width / 2 + size, height / 2 - size); ctx.lineTo(width / 2 + gap, height / 2 - gap);
    ctx.moveTo(width / 2 - size, height / 2 + size); ctx.lineTo(width / 2 - gap, height / 2 + gap);
    ctx.moveTo(width / 2 + size, height / 2 + size); ctx.lineTo(width / 2 + gap, height / 2 + gap);
    ctx.stroke();
    ctx.restore();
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

  function sendNetworkState() {
    if (!state.network?.channel || state.network.channel.readyState !== "open") return;
    const player = state.player;
    if (!player) return;
    const packet = {type:"state", x:player.x, y:player.y, angle:player.angle, hp:player.hp,
      ammo:player.ammo, alive:player.alive, reload:player.reload, shot:state.network.pendingShot || null};
    state.network.pendingShot = null;
    state.network.channel.send(JSON.stringify(packet));
  }

  function sendNetworkSnapshot() {
    if (!state.network?.channel || state.network.channel.readyState !== "open") return;
    const packet = {type:"snapshot", blue:state.blue, red:state.red, elapsed:state.elapsed,
      actors:state.actors.map(actor => ({team:actor.team, x:actor.x, y:actor.y, angle:actor.angle,
        hp:actor.hp, alive:actor.alive}))};
    state.network.channel.send(JSON.stringify(packet));
  }

  function receiveNetworkMessage(event) {
    let packet;
    try { packet = JSON.parse(event.data); } catch (_) { return; }
    if (packet.type === "state" && state.network?.role === "host") {
      const remote = state.actors.find(actor => actor.network);
      if (!remote) return;
      remote.x = packet.x; remote.y = packet.y; remote.angle = packet.angle;
      remote.hp = packet.hp; remote.ammo = packet.ammo; remote.alive = packet.alive;
      remote.reload = packet.reload;
      if (packet.shot) {
        const wallDistance = castRay(packet.shot.x, packet.shot.y, packet.shot.angle).distance;
        const hostPlayer = state.player;
        const distance = Math.hypot(hostPlayer.x - packet.shot.x, hostPlayer.y - packet.shot.y);
        if (distance <= wallDistance + 0.12) {
          const difference = Math.abs(angleDiff(Math.atan2(hostPlayer.y - packet.shot.y, hostPlayer.x - packet.shot.x), packet.shot.angle));
          if (difference < Math.max(0.055, Math.atan2(0.22, distance))) damage(hostPlayer, 36, remote);
        }
      }
    }
    if (packet.type === "snapshot" && state.network?.role === "join") {
      state.blue = packet.blue; state.red = packet.red;
      state.elapsed = packet.elapsed;
      for (const update of packet.actors) {
        const actor = state.actors.find(candidate => candidate.team === update.team);
        if (!actor) continue;
        actor.x = update.x; actor.y = update.y; actor.angle = update.angle;
        actor.hp = update.hp; actor.alive = update.alive;
      }
      if (packet.elapsed >= 180) finishMatch("SÜRE DOLDU");
    }
  }

  function frame(now) {
    if (state.mode !== "playing") return;
    const dt = Math.min(0.05, Math.max(0, (now - state.lastFrame) / 1000));
    state.lastFrame = now;
    if (!state.network || state.network.role === "host") state.elapsed += dt;
    state.muzzleFlash = Math.max(0, state.muzzleFlash - dt);
    state.weaponKick = Math.max(0, state.weaponKick - dt * 7);
    state.hitMarker = Math.max(0, state.hitMarker - dt);
    for (const actor of state.actors) {
      actor.animationTime += dt * (actor.alive ? 5 : 0);
      actor.muzzleFlash = Math.max(0, actor.muzzleFlash - dt);
      actor.damageFlash = Math.max(0, actor.damageFlash - dt);
    }
    updatePlayer(dt);
    updateBots(dt);
    if (state.mouseFiring) firePlayer();
    drawWorld();
    if (now - state.lastHud > 100) { updateHud(); state.lastHud = now; }
    if (state.network?.role === "host") sendNetworkSnapshot();
    if (state.network?.role === "join") sendNetworkState();
    if (state.elapsed >= 180) finishMatch("SÜRE DOLDU");
    else state.raf = requestAnimationFrame(frame);
  }

  let onlineMode = "host";
  let peerConnection = null;
  let dataChannel = null;

  function setOnlineStatus(text) {
    ui.onlineStatus.textContent = text;
  }

  function createPeerConnection() {
    const pc = new RTCPeerConnection({
      iceServers: [{urls:"stun:stun.l.google.com:19302"}]
    });
    pc.onconnectionstatechange = () => setOnlineStatus(`Bağlantı: ${pc.connectionState}`);
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") setOnlineStatus("Bağlantı başarısız. STUN erişimini veya ağ ayarlarını kontrol et.");
    };
    return pc;
  }

  function bindDataChannel(channel) {
    dataChannel = channel;
    channel.onopen = () => {
      setOnlineStatus("Bağlantı kuruldu. Maç başlıyor...");
      startNetworkMatch(state.network.role);
    };
    channel.onmessage = receiveNetworkMessage;
  }

  async function waitForIce(pc) {
    if (pc.iceGatheringState === "complete") return;
    await new Promise(resolve => {
      const check = () => {
        if (pc.iceGatheringState === "complete") {
          pc.removeEventListener("icegatheringstatechange", check);
          resolve();
        }
      };
      pc.addEventListener("icegatheringstatechange", check);
    });
  }

  async function createOfferOrAnswer() {
    if (!peerConnection) peerConnection = createPeerConnection();
    if (onlineMode === "host") {
      dataChannel = peerConnection.createDataChannel("simdi-savas");
      state.network = {role:"host", channel:dataChannel};
      bindDataChannel(dataChannel);
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);
      await waitForIce(peerConnection);
      ui.signalText.value = JSON.stringify(peerConnection.localDescription);
      ui.signalLabel.textContent = "Bu kodu karşı oyuncuya gönder";
      ui.sendSignal.textContent = "YANITI AL";
      setOnlineStatus("Teklif hazır. Karşı oyuncu bu kodu kullanıp yanıt oluştursun.");
    } else {
      let offer;
      try { offer = JSON.parse(ui.signalText.value.trim()); }
      catch (_) { setOnlineStatus("Geçerli bir oda teklifi yapıştır."); return; }
      peerConnection.ondatachannel = event => {
        state.network = {role:"join", channel:event.channel};
        bindDataChannel(event.channel);
      };
      await peerConnection.setRemoteDescription(offer);
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      await waitForIce(peerConnection);
      ui.signalText.value = JSON.stringify(peerConnection.localDescription);
      ui.signalLabel.textContent = "Bu yanıt kodunu oda sahibine gönder";
      ui.sendSignal.textContent = "BAĞLANTI HAZIR";
      setOnlineStatus("Yanıt hazır. Kodu oda sahibine gönder.");
    }
  }

  async function applySignalAnswer() {
    if (onlineMode !== "host" || !peerConnection) return;
    try {
      await peerConnection.setRemoteDescription(JSON.parse(ui.signalText.value.trim()));
      setOnlineStatus("Yanıt alındı. Bağlantı bekleniyor...");
    } catch (_) {
      setOnlineStatus("Geçerli bir yanıt kodu yapıştır.");
    }
  }

  ui.openOnline.addEventListener("click", () => {
    overlay.classList.add("hidden");
    ui.onlineOverlay.classList.remove("hidden");
  });
  ui.closeOnline.addEventListener("click", () => {
    ui.onlineOverlay.classList.add("hidden");
    overlay.classList.remove("hidden");
  });
  ui.host.addEventListener("click", () => {
    onlineMode = "host";
    ui.host.classList.add("active"); ui.join.classList.remove("active");
    ui.signalLabel.textContent = "Bağlantı teklifi";
    ui.sendSignal.textContent = "TEKLİFİ OLUŞTUR";
    ui.signalText.value = "";
  });
  ui.join.addEventListener("click", () => {
    onlineMode = "join";
    ui.join.classList.add("active"); ui.host.classList.remove("active");
    ui.signalLabel.textContent = "Oda sahibinden gelen teklifi yapıştır";
    ui.sendSignal.textContent = "YANITI OLUŞTUR";
    ui.signalText.value = "";
  });
  ui.sendSignal.addEventListener("click", async () => {
    if (onlineMode === "host" && peerConnection?.localDescription) applySignalAnswer();
    else createOfferOrAnswer();
  });
  ui.copySignal.addEventListener("click", async () => {
    if (!ui.signalText.value) { setOnlineStatus("Önce bağlantı kodu oluştur."); return; }
    await navigator.clipboard?.writeText(ui.signalText.value);
    setOnlineStatus("Kod panoya kopyalandı.");
  });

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
    if (event.button === 0 && state.mode === "playing" && document.pointerLockElement === canvas) {
      state.mouseFiring = true;
      firePlayer();
    }
  });
  document.addEventListener("mouseup", event => {
    if (event.button === 0) state.mouseFiring = false;
  });
  document.addEventListener("keydown", event => {
    keys.add(event.code);
    if (["KeyW","KeyA","KeyS","KeyD","Space"].includes(event.code)) event.preventDefault();
    if (event.code === "KeyR" && state.mode === "playing") reloadPlayer();
  });
  document.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => { keys.clear(); state.mouseFiring = false; });
  window.addEventListener("resize", resize);
  state.player = makeActor("blue", 0, true);
  resize();
  drawWorld();
})();
