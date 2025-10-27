/* main.js
   Soporta:
   - Menú inicial (1 o 2 jugadores)
   - Configuración de controles por jugador (teclado o gamepad)
   - Soporte Gamepad API (ej. Xbox Series) y controles que emulen teclado (ESP32)
   - Congelado total en Game Over: se cancela requestAnimationFrame y se pausa la animación CSS del fondo
*/

/* CONSTANTES */
const GAME_WIDTH = 800;
const GAME_HEIGHT = 600;

/* Estado global y defaults */
const STATE = {
  running: false,
  players: [],            // array de jugadores
  enemies: [],
  lasers: [],             // lasers de todos jugadores (guardamos owner en cada laser)
  enemyLasers: [],
  number_of_enemies: 16,
  gameOver: false,
  win: false,
  animationId: null
};

/* Controles por jugador con configuración remapeable
   Cada playerConfig contiene:
   - inputType: "keyboard"|"gamepad"
   - keyboard: { left: keyCode, right: keyCode, shoot: keyCode }
   - gamepad: { index: gamepadIndex, axis: axisIndex (for horizontal), button: buttonIndex (shoot) }
*/
const defaultControls = [
  {
    inputType: "keyboard",
    keyboard: { left: 37, right: 39, shoot: 32 }, // flechas + espacio
    gamepad: { index: null, axis: 0, button: 0 } // default axis 0 (left stick horizontal), button 0 (A)
  },
  {
    inputType: "keyboard",
    keyboard: { left: 65, right: 68, shoot: 70 }, // A, D, F
    gamepad: { index: null, axis: 0, button: 0 }
  }
];

let controlsConfig = JSON.parse(JSON.stringify(defaultControls));

/* DOM referencias */
const $menu = document.getElementById('menu');
const $start = document.getElementById('start-game');
const $configure = document.getElementById('configure-controls');
const $controlsModal = document.getElementById('controls-config');
const $playersConfig = document.getElementById('players-config');
const $closeConfig = document.getElementById('close-config');
const $saveConfig = document.getElementById('save-config');
const $playerCountSelect = document.getElementById('player-count');
const $gameArea = document.getElementById('game-area');
const $lose = document.getElementById('lose');
const $win = document.getElementById('win');
const $restart = document.getElementById('restart');
const $restartWin = document.getElementById('restart-win');

/* Game container global (requerido por varias funciones) */
const $container = $gameArea;

/* Utilidades DOM */
function setPosition($el, x, y) {
  $el.style.transform = `translate(${x}px, ${y}px)`;
}
function setSize($el, width) {
  $el.style.width = `${width}px`;
  $el.style.height = 'auto';
}
function boundX(x, width) {
  if (x >= GAME_WIDTH - width) return GAME_WIDTH - width;
  if (x <= 0) return 0;
  return x;
}
function collideRect(rect1, rect2) {
  return !(rect2.left > rect1.right ||
           rect2.right < rect1.left ||
           rect2.top > rect1.bottom ||
           rect2.bottom < rect1.top);
}

/* --- CREACIÓN DE ENEMIGOS --- */
function createEnemy(x, y) {
  const $enemy = document.createElement('img');
  $enemy.src = 'img/ufo.png';
  $enemy.className = 'enemy';
  $container.appendChild($enemy);
  setSize($enemy, 50);
  setPosition($enemy, x, y);
  const enemy = { x, y, $enemy, enemy_cooldown: Math.floor(Math.random()*200) };
  STATE.enemies.push(enemy);
}

/* --- CREACIÓN DE JUGADORES --- */
function createPlayers(numPlayers) {
  STATE.players = [];
  // borrar cualquier elemento player existente
  const oldPlayers = $container.querySelectorAll('.player');
  oldPlayers.forEach(el => el.remove());

  for (let p = 0; p < numPlayers; p++) {
    const pl = {
      id: p,
      width: 50,
      x: (GAME_WIDTH / (numPlayers+1)) * (p+1) - 25,
      y: GAME_HEIGHT - 70,
      $el: null,
      cooldown: 0,
      alive: true
    };
    const $player = document.createElement('img');
    $player.src = 'img/spaceship.png';
    $player.className = 'player player-' + p;
    $container.appendChild($player);
    setSize($player, pl.width);
    setPosition($player, pl.x, pl.y);
    pl.$el = $player;
    STATE.players.push(pl);
  }
}

/* --- LÁSERES (jugadores) --- */
function createLaser(ownerId, x, y) {
  const $laser = document.createElement('img');
  $laser.src = 'img/laser.png';
  $laser.className = 'laser';
  $container.appendChild($laser);
  const laser = { ownerId, x, y, $laser };
  STATE.lasers.push(laser);
  setPosition($laser, x, y);
}

/* --- LÁSERES ENEMIGOS --- */
function createEnemyLaser(x, y) {
  const $enemyLaser = document.createElement('img');
  $enemyLaser.src = 'img/enemyLaser.png';
  $enemyLaser.className = 'enemyLaser';
  $container.appendChild($enemyLaser);
  const enemyLaser = { x, y, $enemyLaser };
  STATE.enemyLasers.push(enemyLaser);
  setPosition($enemyLaser, x, y);
}

/* --- BORRAR LÁSER --- */
function deleteLaser(array, item) {
  const idx = array.indexOf(item);
  if (idx >= 0) array.splice(idx, 1);
  if (item.$laser) item.$laser.remove();
  else if (item.$enemyLaser) item.$enemyLaser.remove();
  else if (item.$laser) item.$laser.remove();
}

/* --- ACTUALIZACIONES --- */
function updateEnemies() {
  // movimientos sencillos tipo "wobble"
  const dx = Math.sin(Date.now()/800)*30;
  const dy = Math.cos(Date.now()/1200)*15;
  for (let i = STATE.enemies.length-1; i >= 0; i--) {
    const enemy = STATE.enemies[i];
    const a = enemy.x + dx;
    const b = enemy.y + dy;
    setPosition(enemy.$enemy, a, b);
    // disparos aleatorios
    if (enemy.enemy_cooldown <= 0) {
      createEnemyLaser(a + 25, b + 40);
      enemy.enemy_cooldown = Math.floor(Math.random()*150) + 80;
    }
    enemy.enemy_cooldown -= 1;
  }
}

function updatePlayers() {
  // leer gamepads aquí para inputs basados en gamepad
  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];

  STATE.players.forEach((pl) => {
    if(!pl.alive) return;
    const cfg = controlsConfig[pl.id];
    // defaults
    let moveLeft = false, moveRight = false, shoot = false;

    if (cfg.inputType === 'keyboard') {
      // usamos las teclas que tenemos grabadas en STATE.keyboardPressed
      const kb = cfg.keyboard;
      moveLeft = !!STATE.keyboardPressed[kb.left];
      moveRight = !!STATE.keyboardPressed[kb.right];
      shoot = !!STATE.keyboardPressed[kb.shoot];
    } else if (cfg.inputType === 'gamepad') {
      const gpIndex = cfg.gamepad.index;
      if (gpIndex !== null && gamepads[gpIndex]) {
        const gp = gamepads[gpIndex];
        // eje horizontal
        const axisIndex = cfg.gamepad.axis ?? 0;
        const axisVal = gp.axes[axisIndex] || 0;
        if (axisVal < -0.3) moveLeft = true;
        if (axisVal > 0.3) moveRight = true;
        // botón de disparo
        const btnIndex = cfg.gamepad.button ?? 0;
        if (gp.buttons[btnIndex] && gp.buttons[btnIndex].pressed) shoot = true;
      }
    }

    // movimiento
    if (moveLeft) pl.x -= 3;
    if (moveRight) pl.x += 3;
    pl.x = boundX(pl.x, pl.width);

    // disparo con cooldown
    if (shoot && pl.cooldown <= 0) {
      createLaser(pl.id, pl.x + pl.width/2 - 5, pl.y);
      pl.cooldown = 30;
    }
    if (pl.cooldown > 0) pl.cooldown -= 0.7;

    // actualizar DOM
    setPosition(pl.$el, pl.x, pl.y);
  });
}

function updateLasers() {
  // disparos de jugadores
  for (let i = STATE.lasers.length-1; i >= 0; i--) {
    const laser = STATE.lasers[i];
    laser.y -= 6;
    if (laser.y < -20) {
      if (laser.$laser) laser.$laser.remove();
      STATE.lasers.splice(i,1);
      continue;
    }
    setPosition(laser.$laser, laser.x, laser.y);

    // colisiones con enemigos
    const laserRect = laser.$laser.getBoundingClientRect();
    for (let j = STATE.enemies.length-1; j >=0; j--) {
      const enemy = STATE.enemies[j];
      const enemyRect = enemy.$enemy.getBoundingClientRect();
      if (collideRect(laserRect, enemyRect)) {
        // eliminar enemigo y láser
        if (laser.$laser) laser.$laser.remove();
        STATE.lasers.splice(i,1);
        enemy.$enemy.remove();
        STATE.enemies.splice(j,1);
        break;
      }
    }
  }

  // disparos enemigos
  for (let i = STATE.enemyLasers.length-1; i >= 0; i--) {
    const el = STATE.enemyLasers[i];
    el.y += 4;
    if (el.y > GAME_HEIGHT + 50) {
      if (el.$enemyLaser) el.$enemyLaser.remove();
      STATE.enemyLasers.splice(i,1);
      continue;
    }
    setPosition(el.$enemyLaser, el.x, el.y);

    // colisión con jugadores
    const rectE = el.$enemyLaser.getBoundingClientRect();
    for (let p = 0; p < STATE.players.length; p++) {
      const pl = STATE.players[p];
      if (!pl.alive) continue;
      const rectP = pl.$el.getBoundingClientRect();
      if (collideRect(rectE, rectP)) {
        // jugador impactado
        pl.alive = false;
        pl.$el.classList.add('dead');
        // podemos quitar el elemento o dejarlo. Aquí lo dejamos visible.
        // marcamos Game Over si todos los jugadores muertos
        el.$enemyLaser.remove();
        STATE.enemyLasers.splice(i,1);
        break;
      }
    }
  }
}

/* --- LÓGICA GAMEOVER / WIN --- */
function checkEndConditions() {
  // si todos jugadores muertos -> game over
  const anyPlayerAlive = STATE.players.some(p => p.alive);
  if (!anyPlayerAlive) {
    triggerGameOver();
  }

  // win si no hay enemigos
  if (STATE.enemies.length === 0) {
    triggerWin();
  }
}

/* Congelar todo: cancelamos requestAnimationFrame y pausamos animación de fondo */
function triggerGameOver() {
  if (STATE.gameOver) return;
  STATE.gameOver = true;
  STATE.running = false;
  if (STATE.animationId) cancelAnimationFrame(STATE.animationId);
  // pausar animación fondo
  $container.classList.add('paused');
  // mostrar pantalla de pérdida
  $lose.classList.remove('hidden');
  $lose.style.display = 'block';
}

/* Congelar al ganar */
function triggerWin() {
  if (STATE.win) return;
  STATE.win = true;
  STATE.running = false;
  if (STATE.animationId) cancelAnimationFrame(STATE.animationId);
  $container.classList.add('paused');
  $win.classList.remove('hidden');
  $win.style.display = 'block';
}

/* --- BUCLE PRINCIPAL --- */
function update() {
  if (!STATE.running) return; // no continuar si no está corriendo
  updateEnemies();
  updatePlayers();
  updateLasers();
  checkEndConditions();
  STATE.animationId = window.requestAnimationFrame(update);
}

/* --- CREAR ENEMIGOS (posiciones iniciales) --- */
function createEnemies() {
  // eliminar anteriores
  STATE.enemies.forEach(e => e.$enemy.remove());
  STATE.enemies = [];
  const cols = Math.floor(STATE.number_of_enemies / 2) + 1;
  for (let i = 0; i < cols; i++) {
    createEnemy(i * 80, 100);
  }
  for (let i = 0; i < cols; i++) {
    createEnemy(i * 80, 180);
  }
}

/* --- INPUT: teclado (global) --- */
STATE.keyboardPressed = {};
window.addEventListener('keydown', (e) => {
  STATE.keyboardPressed[e.keyCode] = true;
});
window.addEventListener('keyup', (e) => {
  STATE.keyboardPressed[e.keyCode] = false;
});

/* --- MENÚ & CONFIGURACIÓN --- */
function openConfigModal(numPlayers) {
  $playersConfig.innerHTML = '';
  for (let p = 0; p < numPlayers; p++) {
    const cfg = controlsConfig[p];
    const div = document.createElement('div');
    div.className = 'mapping';
    div.innerHTML = `
      <h3>Jugador ${p+1}</h3>
      <div>Input: 
        <select id="input-type-${p}">
          <option value="keyboard">Teclado</option>
          <option value="gamepad">Gamepad</option>
        </select>
      </div>
      <div style="margin-top:8px;">
        <strong>Teclado:</strong>
        <div>Izquierda: <span id="kb-left-${p}">${keyName(cfg.keyboard.left)}</span>
          <button data-action="kb-left" data-player="${p}" class="btn small">Asignar teclado</button></div>
        <div>Derecha: <span id="kb-right-${p}">${keyName(cfg.keyboard.right)}</span>
          <button data-action="kb-right" data-player="${p}" class="btn small">Asignar teclado</button></div>
        <div>Disparar: <span id="kb-shoot-${p}">${keyName(cfg.keyboard.shoot)}</span>
          <button data-action="kb-shoot" data-player="${p}" class="btn small">Asignar teclado</button></div>
      </div>
      <div style="margin-top:8px;">
        <strong>Gamepad:</strong>
        <div>Asignar gamepad: <span id="gp-index-${p}">${cfg.gamepad.index === null ? 'ninguno' : cfg.gamepad.index}</span>
          <button data-action="assign-gamepad" data-player="${p}" class="btn small">Asignar gamepad (pulsa botón)</button></div>
        <div>Eje horizontal: <span id="gp-axis-${p}">${cfg.gamepad.axis}</span> Botón disparo: <span id="gp-button-${p}">${cfg.gamepad.button}</span></div>
      </div>
    `;
    $playersConfig.appendChild(div);
    // set inputType select
    const select = div.querySelector(`#input-type-${p}`);
    select.value = cfg.inputType;
    select.addEventListener('change', (ev) => {
      controlsConfig[p].inputType = ev.target.value;
    });

    // attach listeners for assign keyboard buttons
    const assignButtons = div.querySelectorAll('button[data-action]');
    assignButtons.forEach(btn => {
      const action = btn.getAttribute('data-action');
      const player = parseInt(btn.getAttribute('data-player'));
      btn.addEventListener('click', () => {
        if (action.startsWith('kb-')) {
          listenForKeyboardAssign(action.replace('kb-',''), player);
        } else if (action === 'assign-gamepad') {
          listenForGamepadAssign(player);
        }
      });
    });
  }
}

/* Helper to pretty print keyCode */
function keyName(code) {
  if (!code && code !== 0) return 'ninguno';
  // map common codes for readability
  const map = {
    32: 'Space', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
    65: 'A', 68: 'D', 70: 'F', 83: 'S', 87: 'W'
  };
  return map[code] || ('KeyCode ' + code);
}

/* Escucha la siguiente tecla para asignar */
function listenForKeyboardAssign(which, player) {
  const infoSpan = document.getElementById(`kb-${which}-${player}`);
  infoSpan.textContent = 'Pulsar tecla...';
  function handler(e) {
    controlsConfig[player].keyboard[which] = e.keyCode;
    infoSpan.textContent = keyName(e.keyCode);
    window.removeEventListener('keydown', handlerAssign);
  }
  // wrapper to prevent conflict with game keydown
  function handlerAssign(e) {
    e.preventDefault();
    controlsConfig[player].keyboard[which] = e.keyCode;
    infoSpan.textContent = keyName(e.keyCode);
    window.removeEventListener('keydown', handlerAssign);
  }
  window.addEventListener('keydown', handlerAssign);
}

/* Escucha para asignar gamepad: detecta el primer gamepad con botón pulsado */
function listenForGamepadAssign(player) {
  const info = document.getElementById(`gp-index-${player}`);
  info.textContent = 'Esperando botón...';
  let listening = true;
  const poll = setInterval(() => {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < gps.length; i++) {
      const gp = gps[i];
      if (!gp) continue;
      for (let b = 0; b < gp.buttons.length; b++) {
        if (gp.buttons[b].pressed) {
          // asignar este gamepad index y botón
          controlsConfig[player].gamepad.index = i;
          controlsConfig[player].gamepad.button = b;
          controlsConfig[player].gamepad.axis = 0; // por defecto
          info.textContent = `${i}`;
          document.getElementById(`gp-button-${player}`).textContent = `${b}`;
          document.getElementById(`gp-axis-${player}`).textContent = `${0}`;
          listening = false;
          clearInterval(poll);
          return;
        }
      }
    }
  }, 150);

  // timeout por seguridad
  setTimeout(() => {
    if (listening) {
      clearInterval(poll);
      info.textContent = 'tiempo agotado';
    }
  }, 10000);
}

/* --- INICIAR / REINICIAR JUEGO --- */
function startGame() {
  // limpiar area
  STATE.enemies.forEach(e => e.$enemy && e.$enemy.remove());
  STATE.enemies = [];
  STATE.lasers.forEach(l => l.$laser && l.$laser.remove());
  STATE.enemyLasers.forEach(l => l.$enemyLaser && l.$enemyLaser.remove());
  STATE.lasers = [];
  STATE.enemyLasers = [];
  STATE.gameOver = false;
  STATE.win = false;
  $lose.classList.add('hidden'); $lose.style.display = 'none';
  $win.classList.add('hidden'); $win.style.display = 'none';
  $container.classList.remove('paused');

  const numPlayers = parseInt($playerCountSelect.value);
  createPlayers(numPlayers);
  createEnemies();

  // resetea estado de vida de players
  STATE.players.forEach((p, i) => p.alive = true);

  STATE.running = true;
  // asegurar que no haya rAF previo
  if (STATE.animationId) cancelAnimationFrame(STATE.animationId);
  STATE.animationId = requestAnimationFrame(update);

  // esconder menu
  $menu.classList.add('hidden');
}

/* --- EVENTOS UI --- */
$configure.addEventListener('click', () => {
  const numPlayers = parseInt($playerCountSelect.value);
  openConfigModal(numPlayers);
  $controlsModal.classList.remove('hidden');
});

$closeConfig.addEventListener('click', () => {
  $controlsModal.classList.add('hidden');
});

$saveConfig.addEventListener('click', () => {
  // ocultar y mantener configuración en controlsConfig
  $controlsModal.classList.add('hidden');
  alert('Controles guardados');
});

$start.addEventListener('click', () => {
  startGame();
});

$restart.addEventListener('click', () => {
  location.reload();
});
$restartWin.addEventListener('click', () => {
  location.reload();
});

/* al cargar la página mostramos menú */
window.addEventListener('load', () => {
  $menu.classList.remove('hidden');
});

/* --- soporte extra: detectar gamepads conectados y avisar por consola --- */
window.addEventListener("gamepadconnected", (e) => {
  console.log("Gamepad connected:", e.gamepad);
});
window.addEventListener("gamepaddisconnected", (e) => {
  console.log("Gamepad disconnected:", e.gamepad);
});

/* --- Nota: si tu ESP32 emula teclado funcionará con la opción Teclado.
   Si tu ESP32 emula gamepad (HID/Bluetooth), aparecerá en navigator.getGamepads().
   En Configuración > Asignar gamepad puedes pulsar un botón del ESP32 para asignarlo. */

/* --- Inicialización: crear elementos básicos (sin empezar el juego) --- */
(function init() {
  // coloca el tamaño del contenedor
  $container.style.width = GAME_WIDTH + 'px';
  $container.style.height = GAME_HEIGHT + 'px';
  // copia defaults en controlsConfig (hecho arriba)

  // llenar UI inicial (players-config por defecto 1)
  openConfigModal(parseInt($playerCountSelect.value));
  // escucha cambio en selector de players para actualizar modal si está abierto
  $playerCountSelect.addEventListener('change', () => {
    if (!$controlsModal.classList.contains('hidden')) {
      openConfigModal(parseInt($playerCountSelect.value));
    }
  });
})();
