// Playable top-down arena engine. Handles movement, shooting, bots, objectives, effects, drawing, and reports only bounded match statistics to the backend.

// Import modules and project dependencies used by this file.
import { playAbility, playHit, playShoot, playSuper } from './sound.js';

// Keeps a numeric value inside the requested minimum and maximum range.
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Calculates straight-line distance between two arena entities.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Returns a random decimal in a range for spawn positions and small gameplay variation.
const randomBetween = (min, max) => Math.random() * (max - min) + min;
// Returns an inclusive random integer in a range.
const randomInt = (min, max) => Math.floor(randomBetween(min, max + 1));

// Detects collision between a circular Fighter/projectile and a rectangular wall/objective.
const rectCircleHit = (rect, circle) => {
  const x = clamp(circle.x, rect.x, rect.x + rect.w);
  const y = clamp(circle.y, rect.y, rect.y + rect.h);
  return Math.hypot(circle.x - x, circle.y - y) < circle.r;
};

// Checks whether a point is inside a rectangle.
const pointInRect = (point, rect) =>
  point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;

// Builds one of several obstacle layouts from the selected map ID so maps do not all play identically.
const makeWalls = (mapId) => {
  const variant = Number(mapId) % 3;
  if (variant === 0) {
    return [
      { x: 250, y: 115, w: 105, h: 75 },
      { x: 605, y: 370, w: 105, h: 75 },
      { x: 430, y: 235, w: 100, h: 90 },
      { x: 140, y: 390, w: 120, h: 42 },
      { x: 700, y: 125, w: 120, h: 42 },
    ];
  }
  if (variant === 1) {
    return [
      { x: 260, y: 85, w: 70, h: 150 },
      { x: 630, y: 325, w: 70, h: 150 },
      { x: 430, y: 245, w: 100, h: 70 },
      { x: 170, y: 390, w: 120, h: 45 },
      { x: 670, y: 125, w: 120, h: 45 },
    ];
  }
  return [
    { x: 205, y: 155, w: 145, h: 50 },
    { x: 610, y: 355, w: 145, h: 50 },
    { x: 405, y: 90, w: 55, h: 130 },
    { x: 500, y: 340, w: 55, h: 130 },
    { x: 405, y: 280, w: 150, h: 45 },
  ];
};

// Visual-only Fighter colour palette used by the canvas; authoritative Fighter stats come from the backend session.
const fighterPalette = {
  Blaze: { body: '#ff795d', accent: '#ffd05a' },
  Titan: { body: '#65a6ff', accent: '#bcd7ff' },
  Volt: { body: '#c06cff', accent: '#68f6ff' },
  Luna: { body: '#ff7fd4', accent: '#9dffef' },
  Vex: { body: '#64e6a4', accent: '#8bffee' },
  Rook: { body: '#ffcf54', accent: '#fff1a6' },
  Riley: { body: '#46c7d8', accent: '#d5ff86' },
  Nova: { body: '#ff557d', accent: '#7cf3ff' },
  Echo: { body: '#57b8d8', accent: '#b59cff' },
  Flux: { body: '#d7d447', accent: '#ff9d62' },
  Atlas: { body: '#9a5ce0', accent: '#81efff' },
  Nyx: { body: '#78dd50', accent: '#c17aff' },
};

// Role-specific fire delays create different play styles without changing database values.
const roleShootDelay = {
  Tank: 0.52,
  Damage: 0.34,
  Assassin: 0.28,
  Support: 0.4,
  Controller: 0.38,
  Hybrid: 0.32,
};

// Creates one self-contained arena match and returns start/destroy controls to the Battle page.
export const createArenaGame = ({ canvas, config, onHud, onFinish }) => {
  const ctx = canvas.getContext('2d');
  const W = 960;
  const H = 560;
  canvas.width = W;
  canvas.height = H;

  const keys = new Set();
  const pointer = { x: W / 2, y: H / 2, down: false };
  const walls = makeWalls(config.map.id);
  const particles = [];
  const bullets = [];
  const crystals = [];
  let animationId = null;
  let last = performance.now();
  let elapsed = 0;
  let timeLeft = config.durationSeconds;
  let finished = false;
  let screenShake = 0;
  let crystalSpawnTimer = 0;
  let nextEnemyId = 1;

  // Checks the current entity against every arena wall.
  const circleHitsWall = (circle) => walls.some((wall) => rectCircleHit(wall, circle));

  const palette = fighterPalette[config.fighter.name] || { body: '#47e9ff', accent: '#ffffff' };
  const maxHp = config.fighter.gameStats.hp;
  const baseDamage = config.fighter.gameStats.damage;
  const moveSpeed = config.fighter.gameStats.speed;
  const shootDelay = roleShootDelay[config.fighter.role] || 0.36;

// Runtime-only player state for this match. Nothing here directly awards database rewards.
  const player = {
    id: 'player',
    x: 115,
    y: H / 2,
    r: 18,
    hp: maxHp,
    maxHp,
    speed: moveSpeed,
    damage: baseDamage,
    shootTimer: 0,
    invulnerable: 0,
    respawnTimer: 0,
    kills: 0,
    deaths: 0,
    super: 0,
    abilityCooldown: 0,
    abilityActive: 0,
    damageBoost: 1,
    shield: 0,
  };

  // Creates one bot using stats scaled from the selected Fighter and moves it away from wall collisions.
  const enemyTemplate = () => {
    const enemyHp = Math.round(maxHp * randomBetween(0.55, 0.72));
    const enemy = {
      id: `enemy-${nextEnemyId++}`,
      x: randomBetween(600, 850),
      y: randomBetween(80, 480),
      r: 17,
      hp: enemyHp,
      maxHp: enemyHp,
      speed: moveSpeed * randomBetween(0.72, 0.88),
      damage: Math.max(20, Math.round(baseDamage * 0.62)),
      shootTimer: randomBetween(0.2, 0.8),
      dead: false,
      respawnTimer: 0,
        crystals: 0,
    };
    for (let attempts = 0; attempts < 20 && circleHitsWall(enemy); attempts += 1) {
      enemy.x = randomBetween(600, 850);
      enemy.y = randomBetween(80, 480);
    }
    return enemy;
  };

  const enemyCount = config.mode.key === 'SOLO_SURVIVAL' ? 5 : 3;
  const enemies = Array.from({ length: enemyCount }, enemyTemplate);

// Mode objective state tracked only for the current arena session.
  const scores = { player: 0, enemy: 0 };
  const vaults = {
    player: { x: 35, y: 205, w: 55, h: 150, hp: 1000, maxHp: 1000 },
    enemy: { x: W - 90, y: 205, w: 55, h: 150, hp: 1000, maxHp: 1000 },
  };
  // Builds the live HUD text for the selected game mode.
  const objectiveText = () => {
    if (config.mode.key === 'CRYSTAL_RUSH') return `Crystals ${scores.player} - ${scores.enemy} · First to 10`;
    if (config.mode.key === 'SOLO_SURVIVAL') {
      const alive = enemies.filter((enemy) => !enemy.dead).length;
      return `KOs ${player.kills} · Enemies left ${alive}`;
    }
    if (config.mode.key === 'NEON_KNOCKOUT') return `KOs ${scores.player} - ${scores.enemy} · First to 5`;
    const enemyPct = Math.round((1 - vaults.enemy.hp / vaults.enemy.maxHp) * 100);
    const playerPct = Math.round((1 - vaults.player.hp / vaults.player.maxHp) * 100);
    return `Vault damage ${enemyPct}% - ${playerPct}%`;
  };

  // Adds temporary visual particles for hits, eliminations, abilities, and rewards.
  const pushParticle = (x, y, color, count = 8) => {
    for (let i = 0; i < count; i += 1) {
      particles.push({
        x,
        y,
        vx: randomBetween(-120, 120),
        vy: randomBetween(-120, 120),
        life: randomBetween(0.25, 0.65),
        color,
        size: randomBetween(2, 5),
      });
    }
  };

  // Moves one entity while clamping it to the arena and preventing movement through walls.
  const moveEntity = (entity, dx, dy, dt) => {
    const length = Math.hypot(dx, dy) || 1;
    const vx = (dx / length) * entity.speed * dt;
    const vy = (dy / length) * entity.speed * dt;

    const oldX = entity.x;
    entity.x = clamp(entity.x + vx, entity.r + 8, W - entity.r - 8);
    if (circleHitsWall(entity)) entity.x = oldX;

    const oldY = entity.y;
    entity.y = clamp(entity.y + vy, entity.r + 8, H - entity.r - 8);
    if (circleHitsWall(entity)) entity.y = oldY;
  };

  // Creates a projectile using the owner's position, aim direction, damage, and optional special properties.
  const fireBullet = (owner, targetX, targetY, isEnemy = false, extra = {}) => {
    const angle = Math.atan2(targetY - owner.y, targetX - owner.x);
    const speed = extra.speed || (isEnemy ? 370 : 520);
    bullets.push({
      x: owner.x + Math.cos(angle) * (owner.r + 7),
      y: owner.y + Math.sin(angle) * (owner.r + 7),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: extra.radius || (isEnemy ? 4 : 5),
      damage: (extra.damage || owner.damage) * (isEnemy ? 1 : player.damageBoost),
      life: extra.life || 1.35,
      enemy: isEnemy,
      color: extra.color || (isEnemy ? '#ff5d77' : palette.accent),
      pierce: Boolean(extra.pierce),
    });
  };

  // Fires the charged radial Super only when the meter is full and the player is alive.
  const useSuper = () => {
    if (player.super < 100 || player.respawnTimer > 0) return;
    player.super = 0;
    playSuper();
    screenShake = 10;
    for (let i = 0; i < 12; i += 1) {
      const angle = (Math.PI * 2 * i) / 12;
      fireBullet(player, player.x + Math.cos(angle) * 100, player.y + Math.sin(angle) * 100, false, {
        speed: 620,
        radius: 7,
        damage: baseDamage * 1.15,
        color: '#ffffff',
        pierce: true,
      });
    }
    pushParticle(player.x, player.y, '#ffffff', 22);
  };

  // Applies the selected Fighter's Q ability or fallback Neon Dash, then starts its cooldown.
  const useAbility = () => {
    if (player.abilityCooldown > 0 || player.respawnTimer > 0) return;
    player.abilityCooldown = 9;
    playAbility();
    const effectType = config.fighter.ability?.effectType;
    const effectValue = Number(config.fighter.ability?.effectValue || 0);

    if (!effectType) {
      const angle = Math.atan2(pointer.y - player.y, pointer.x - player.x);
      const oldSpeed = player.speed;
      player.speed = oldSpeed * 4;
      moveEntity(player, Math.cos(angle), Math.sin(angle), 0.12);
      player.speed = oldSpeed;
      player.invulnerable = 0.25;
      pushParticle(player.x, player.y, palette.accent, 14);
      return;
    }

    if (effectType === 'SURVIVAL_PERCENT') {
      player.hp = Math.min(player.maxHp, player.hp + player.maxHp * Math.max(0.15, effectValue / 100));
      player.shield = Math.max(player.shield, 0.22);
      player.abilityActive = 4;
      pushParticle(player.x, player.y, '#69f0a8', 18);
      return;
    }

    if (effectType === 'CONTROL_MODE_PERCENT') {
      for (const enemy of enemies) {
        if (!enemy.dead && distance(player, enemy) < 190) {
          enemy.hp -= baseDamage * 0.65;
          const dx = enemy.x - player.x;
          const dy = enemy.y - player.y;
          moveEntity(enemy, dx, dy, 0.18);
        }
      }
      player.abilityActive = 2.5;
      pushParticle(player.x, player.y, '#47e9ff', 24);
      return;
    }

    player.damageBoost = 1 + Math.max(0.12, effectValue / 100);
    player.abilityActive = 5;
    pushParticle(player.x, player.y, '#ffd45d', 18);
  };

  // Applies incoming damage, shield reduction, defeat/respawn handling, and enemy score changes.
  const damagePlayer = (amount) => {
    if (player.invulnerable > 0 || player.respawnTimer > 0) return;
    const reduced = amount * (1 - player.shield);
    player.hp -= reduced;
    player.invulnerable = 0.18;
    screenShake = Math.max(screenShake, 5);
    playHit();
    pushParticle(player.x, player.y, '#ff6f8b', 6);
    if (player.hp <= 0) {
      player.hp = 0;
      player.deaths += 1;
      if (config.mode.key === 'SOLO_SURVIVAL') {
        finish();
      } else {
        if (config.mode.key === 'NEON_KNOCKOUT') {
          scores.enemy += 1;
          if (scores.enemy >= 5) { finish(); return; }
        }
        player.respawnTimer = 2.2;
      }
    }
  };

  // Handles an enemy KO, updates scores/Super charge, and decides whether the bot can respawn.
  const killEnemy = (enemy) => {
    if (enemy.dead) return;
    enemy.dead = true;
    enemy.hp = 0;
    player.kills += 1;
    player.super = Math.min(100, player.super + 28);
    pushParticle(enemy.x, enemy.y, '#ff5d77', 18);
    if (config.mode.key === 'NEON_KNOCKOUT') {
      scores.player += 1;
      if (scores.player >= 5) { finish(); return; }
    }
    if (config.mode.key !== 'SOLO_SURVIVAL') enemy.respawnTimer = 2.4;
  };

  // Adds a collectible crystal in a free area for Crystal Rush.
  const spawnCrystal = () => {
    for (let attempts = 0; attempts < 30; attempts += 1) {
      const crystal = { x: randomBetween(180, W - 180), y: randomBetween(80, H - 80), r: 9 };
      if (!circleHitsWall(crystal)) {
        crystals.push(crystal);
        return;
      }
    }
  };

  // Stops the arena once and sends a bounded match summary to the Battle page.
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(animationId);

    let playerScore = scores.player;
    let opponentScore = scores.enemy;
    if (config.mode.key === 'SOLO_SURVIVAL') {
      playerScore = player.kills;
      opponentScore = enemies.filter((enemy) => !enemy.dead).length;
    }
    if (config.mode.key === 'NEON_KNOCKOUT') {
      ctx.fillStyle = 'rgba(71,233,255,.06)';
      ctx.fillRect(0, 0, W / 2, H);
      ctx.fillStyle = 'rgba(255,93,119,.05)';
      ctx.fillRect(W / 2, 0, W / 2, H);
    }

    if (config.mode.key === 'VAULT_RAID') {
      playerScore = Math.round((1 - vaults.enemy.hp / vaults.enemy.maxHp) * 100);
      opponentScore = Math.round((1 - vaults.player.hp / vaults.player.maxHp) * 100);
    }

    onFinish({
      durationSeconds: Math.max(1, Math.round(elapsed)),
      playerScore,
      opponentScore,
      kills: player.kills,
      deaths: player.deaths,
      playerAlive: player.hp > 0,
      playerHp: Math.max(0, Math.round(player.hp)),
      playerMaxHp: Math.round(player.maxHp),
    });
  };

  // Processes movement, firing, ability timers, Super charge, and respawn state for the player.
  const updatePlayer = (dt) => {
    player.shootTimer = Math.max(0, player.shootTimer - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.abilityCooldown = Math.max(0, player.abilityCooldown - dt);
    player.abilityActive = Math.max(0, player.abilityActive - dt);
    if (player.abilityActive <= 0) {
      player.damageBoost = 1;
      player.shield = 0;
    }

    if (player.respawnTimer > 0) {
      player.respawnTimer -= dt;
      if (player.respawnTimer <= 0) {
        player.x = 115;
        player.y = H / 2;
        player.hp = player.maxHp;
        player.invulnerable = 1;
      }
      return;
    }

    let dx = 0;
    let dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
    if (dx || dy) moveEntity(player, dx, dy, dt);

    if ((pointer.down || keys.has('Space')) && player.shootTimer <= 0) {
      fireBullet(player, pointer.x, pointer.y);
      playShoot();
      player.shootTimer = shootDelay;
    }
  };

  // Runs simple bot AI: movement, target selection, firing, objectives, and respawning.
  const updateEnemies = (dt) => {
    for (const enemy of enemies) {
      if (enemy.dead) {
        if (enemy.respawnTimer > 0) {
          enemy.respawnTimer -= dt;
          if (enemy.respawnTimer <= 0) {
            const fresh = enemyTemplate();
            enemy.x = fresh.x;
            enemy.y = fresh.y;
            enemy.hp = fresh.hp;
            enemy.maxHp = fresh.maxHp;
            enemy.speed = fresh.speed;
            enemy.damage = fresh.damage;
            enemy.shootTimer = randomBetween(0.3, 0.8);
            enemy.dead = false;
          }
        }
        continue;
      }

      enemy.shootTimer -= dt;
      let targetX = player.x;
      let targetY = player.y;

      if (config.mode.key === 'CRYSTAL_RUSH' && crystals.length) {
        const nearest = crystals.reduce((best, crystal) => (distance(enemy, crystal) < distance(enemy, best) ? crystal : best), crystals[0]);
        targetX = nearest.x;
        targetY = nearest.y;
      } else if (config.mode.key === 'VAULT_RAID' && distance(enemy, player) > 260) {
        targetX = vaults.player.x + vaults.player.w / 2;
        targetY = vaults.player.y + vaults.player.h / 2;
      }

      const dx = targetX - enemy.x;
      const dy = targetY - enemy.y;
      const d = Math.hypot(dx, dy);
      if (d > 95) moveEntity(enemy, dx, dy, dt);

      if (enemy.shootTimer <= 0 && d < 360 && player.respawnTimer <= 0) {
        fireBullet(enemy, targetX, targetY, true);
        enemy.shootTimer = randomBetween(0.75, 1.2);
      }
    }
  };

  // Moves projectiles, checks collisions, applies damage, and removes expired bullets.
  const updateBullets = (dt) => {
    for (let i = bullets.length - 1; i >= 0; i -= 1) {
      const bullet = bullets[i];
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;
      bullet.life -= dt;

      const hitsWall = walls.some((wall) => pointInRect(bullet, wall));
      if (bullet.life <= 0 || bullet.x < 0 || bullet.x > W || bullet.y < 0 || bullet.y > H || hitsWall) {
        bullets.splice(i, 1);
        continue;
      }

      if (bullet.enemy) {
        if (config.mode.key === 'VAULT_RAID' && pointInRect(bullet, vaults.player)) {
          vaults.player.hp = Math.max(0, vaults.player.hp - bullet.damage * 0.8);
          bullets.splice(i, 1);
          screenShake = Math.max(screenShake, 4);
          continue;
        }
        if (player.respawnTimer <= 0 && distance(bullet, player) < bullet.r + player.r) {
          damagePlayer(bullet.damage);
          bullets.splice(i, 1);
        }
        continue;
      }

      let removed = false;
      for (const enemy of enemies) {
        if (!enemy.dead && distance(bullet, enemy) < bullet.r + enemy.r) {
          enemy.hp -= bullet.damage;
          playHit();
          player.super = Math.min(100, player.super + 7);
          pushParticle(bullet.x, bullet.y, bullet.color, 4);
          if (enemy.hp <= 0) killEnemy(enemy);
          if (!bullet.pierce) {
            bullets.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;

      if (config.mode.key === 'VAULT_RAID' && pointInRect(bullet, vaults.enemy)) {
        vaults.enemy.hp = Math.max(0, vaults.enemy.hp - bullet.damage);
        player.super = Math.min(100, player.super + 4);
        pushParticle(bullet.x, bullet.y, '#ffd45d', 5);
        bullets.splice(i, 1);
      }
    }
  };

  // Updates mode-specific win conditions such as crystals, KOs, survival, and vault damage.
  const updateObjectives = (dt) => {
    if (config.mode.key === 'CRYSTAL_RUSH') {
      crystalSpawnTimer -= dt;
      if (crystalSpawnTimer <= 0 && crystals.length < 6) {
        spawnCrystal();
        crystalSpawnTimer = 1.7;
      }
      for (let i = crystals.length - 1; i >= 0; i -= 1) {
        const crystal = crystals[i];
        if (player.respawnTimer <= 0 && distance(player, crystal) < player.r + crystal.r) {
          scores.player += 1;
          crystals.splice(i, 1);
          pushParticle(crystal.x, crystal.y, '#c06cff', 10);
          continue;
        }
        const collector = enemies.find((enemy) => !enemy.dead && distance(enemy, crystal) < enemy.r + crystal.r);
        if (collector) {
          scores.enemy += 1;
          crystals.splice(i, 1);
        }
      }
      if (scores.player >= 10 || scores.enemy >= 10) finish();
      return;
    }

    if (config.mode.key === 'SOLO_SURVIVAL') {
      if (enemies.every((enemy) => enemy.dead)) finish();
      return;
    }

    if (config.mode.key === 'NEON_KNOCKOUT') {
      if (scores.player >= 5 || scores.enemy >= 5) finish();
      return;
    }

    if (vaults.player.hp <= 0 || vaults.enemy.hp <= 0) finish();
  };

  // Moves and expires temporary particle effects.
  const updateParticles = (dt) => {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const particle = particles[i];
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.95;
      particle.vy *= 0.95;
      particle.life -= dt;
      if (particle.life <= 0) particles.splice(i, 1);
    }
  };

  // Draws a rounded rectangle used repeatedly by the canvas HUD and arena objects.
  const drawRoundedRect = (x, y, w, h, radius) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
    ctx.stroke();
  };

  // Draws a reusable progress/HP bar.
  const drawBar = (x, y, w, h, ratio, color) => {
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * clamp(ratio, 0, 1), h);
  };

  // Draws one Fighter/bot together with its health bar and label.
  const drawEntity = (entity, color, accent, name) => {
    ctx.save();
    ctx.shadowBlur = 16;
    ctx.shadowColor = color;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, entity.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, entity.r - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#eaf4ff';
    ctx.font = '600 11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(name, entity.x, entity.y - entity.r - 16);
    drawBar(entity.x - 23, entity.y - entity.r - 10, 46, 5, entity.hp / entity.maxHp, color);
    ctx.restore();
  };

  // Renders the full current arena frame to the canvas.
  const draw = () => {
    ctx.save();
    if (screenShake > 0) {
      ctx.translate(randomBetween(-screenShake, screenShake), randomBetween(-screenShake, screenShake));
      screenShake *= 0.82;
      if (screenShake < 0.4) screenShake = 0;
    }

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#071226');
    bg.addColorStop(0.5, '#101b38');
    bg.addColorStop(1, '#081125');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(71,233,255,.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }


    for (const wall of walls) {
      ctx.fillStyle = '#173c39';
      ctx.strokeStyle = '#42d9a1';
      ctx.lineWidth = 2;
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#42d9a1';
      drawRoundedRect(wall.x, wall.y, wall.w, wall.h, 12);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(91, 220, 153, .18)';
      ctx.fillRect(wall.x + 8, wall.y + 8, wall.w - 16, 5);
    }

    if (config.mode.key === 'CRYSTAL_RUSH') {
      for (const crystal of crystals) {
        ctx.save();
        ctx.translate(crystal.x, crystal.y);
        ctx.rotate(Math.PI / 4);
        ctx.shadowBlur = 18;
        ctx.shadowColor = '#c06cff';
        ctx.fillStyle = '#d991ff';
        ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      }
    }


    if (config.mode.key === 'VAULT_RAID') {
      for (const [side, vault] of Object.entries(vaults)) {
        const color = side === 'player' ? '#47e9ff' : '#ff5d77';
        ctx.fillStyle = side === 'player' ? '#163a4b' : '#4a1d31';
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        drawRoundedRect(vault.x, vault.y, vault.w, vault.h, 8);
        drawBar(vault.x, vault.y - 14, vault.w, 7, vault.hp / vault.maxHp, color);
      }
    }

    for (const bullet of bullets) {
      ctx.save();
      ctx.shadowBlur = 14;
      ctx.shadowColor = bullet.color;
      ctx.fillStyle = bullet.color;
      ctx.beginPath(); ctx.arc(bullet.x, bullet.y, bullet.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    for (const enemy of enemies) {
      if (!enemy.dead) drawEntity(enemy, '#ff5d77', '#ffb2bf', 'BOT');
    }

    if (player.respawnTimer <= 0) {
      drawEntity(player, palette.body, palette.accent, config.fighter.name);
      const angle = Math.atan2(pointer.y - player.y, pointer.x - player.x);
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(player.x + Math.cos(angle) * 8, player.y + Math.sin(angle) * 8);
      ctx.lineTo(player.x + Math.cos(angle) * 29, player.y + Math.sin(angle) * 29);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`Respawning ${player.respawnTimer.toFixed(1)}s`, W / 2, H / 2);
    }

    for (const particle of particles) {
      ctx.globalAlpha = clamp(particle.life * 2, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = 'rgba(4, 9, 21, .78)';
    ctx.fillRect(W / 2 - 190, 12, 380, 54);
    ctx.strokeStyle = 'rgba(71,233,255,.28)';
    ctx.strokeRect(W / 2 - 190, 12, 380, 54);
    ctx.fillStyle = '#eef5ff';
    ctx.font = '700 20px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.ceil(timeLeft)}s`, W / 2, 35);
    ctx.font = '600 14px system-ui';
    ctx.fillStyle = '#9ddff5';
    ctx.fillText(objectiveText(), W / 2, 56);

    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pointer.x - 15, pointer.y); ctx.lineTo(pointer.x + 15, pointer.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pointer.x, pointer.y - 15); ctx.lineTo(pointer.x, pointer.y + 15); ctx.stroke();

    ctx.restore();
  };

  // Sends only the current HUD values to the surrounding Battle page.
  const reportHud = () => {
    onHud({
      hp: Math.max(0, Math.round(player.hp)),
      maxHp: Math.round(player.maxHp),
      super: Math.round(player.super),
      abilityCooldown: player.abilityCooldown,
      abilityName: config.fighter.ability?.name || 'Neon Dash',
      objective: objectiveText(),
      timeLeft: Math.ceil(timeLeft),
    });
  };

  // Main animation loop: updates game state using delta time, draws a frame, and schedules the next frame.
  const tick = (now) => {
    if (finished) return;
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.033));
    last = now;
    elapsed += dt;
    timeLeft = Math.max(0, config.durationSeconds - elapsed);

    updatePlayer(dt);
    updateEnemies(dt);
    updateBullets(dt);
    updateObjectives(dt);
    updateParticles(dt);
    reportHud();
    draw();

    if (!finished && timeLeft <= 0) finish();
    if (!finished) animationId = requestAnimationFrame(tick);
  };

  // Records pressed movement/action keys and triggers one-time keyboard actions.
  const keyDown = (event) => {
    keys.add(event.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    if (event.code === 'KeyQ') useAbility();
    if (event.code === 'KeyE') useSuper();
  };
  // Removes released keys from the active-key set.
  const keyUp = (event) => keys.delete(event.code);
  // Converts mouse coordinates from CSS pixels into canvas coordinates for aiming.
  const pointerMove = (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * W;
    pointer.y = ((event.clientY - rect.top) / rect.height) * H;
  };
  // Starts mouse firing and updates aim position.
  const pointerDown = (event) => {
    if (event.button === 0) pointer.down = true;
  };
  // Stops continuous mouse firing.
  const pointerUp = () => { pointer.down = false; };
  // Prevents the browser context menu from interrupting right-click/arena interactions.
  const contextMenu = (event) => event.preventDefault();

  // Attaches input listeners and starts the animation loop for this match.
  const start = () => {
    window.addEventListener('keydown', keyDown, { passive: false });
    window.addEventListener('keyup', keyUp);
    canvas.addEventListener('mousemove', pointerMove);
    canvas.addEventListener('mousedown', pointerDown);
    window.addEventListener('mouseup', pointerUp);
    canvas.addEventListener('contextmenu', contextMenu);
    if (config.mode.key === 'CRYSTAL_RUSH') {
      for (let i = 0; i < 4; i += 1) spawnCrystal();
    }
    reportHud();
    animationId = requestAnimationFrame(tick);
  };

  // Stops animation and removes every listener created by this match so repeated battles do not duplicate handlers.
  const destroy = () => {
    finished = true;
    cancelAnimationFrame(animationId);
    window.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
    canvas.removeEventListener('mousemove', pointerMove);
    canvas.removeEventListener('mousedown', pointerDown);
    window.removeEventListener('mouseup', pointerUp);
    canvas.removeEventListener('contextmenu', contextMenu);
  };

  return { start, destroy, input(code, down) { if(down) keyDown({code,preventDefault(){}}); else keyUp({code}); }, aim(x,y,down) { pointer.x=x*W;pointer.y=y*H;pointer.down=down; } };
};
