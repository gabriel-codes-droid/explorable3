/* ============================================================================
   PHANTOM TRAFFIC JAM

   1. Settings      numbers you can play with
   2. Physics       cars on a loop; no drawing, no HTML
   3. Drawing       road, cars, speed gauge, chart
   4. Scenes        what each stage sets up, and how puzzles are won
   5. Controls      buttons, sliders, clicking on cars
   6. Main loop     physics -> rules -> drawing, every frame

   Units are metres, seconds and metres per second, except in the UI.
   ========================================================================== */


/* 1. SETTINGS ============================================================== */

const ROAD_LENGTH = 440;          // m, once around the loop
const CAR_LENGTH  = 4.5;          // m
const SPEED_LIMIT = 50 / 3.6;     // 50 km/h in m/s
const PARKED_GAP  = 2;            // m left to the car ahead when stopped

const MAX_ACCEL   = 2.5;          // m/s², cars speed up gently...
const MAX_BRAKE   = 8;            // m/s², ...but can brake hard
const SPEED_GAIN  = 2;            // how eagerly drivers chase their ideal speed
const HUMAN_MATCH = 0.6;          // how strongly they match the car ahead
const ROBOT_MATCH = 1.0;

const TAP_SECONDS = 0.5;          // length of one brake tap
const DISTRACTED_EVERY = 12;      // s, average time between a distracted driver's taps

const DT = 1 / 60;                // s, one physics step
const TIME_SCALE = 1.5;           // play slightly faster than real life
const MEMORY_STEPS = 100;         // how far back cars remember (covers 1.2 s)

// The values the sliders change. Every scene starts from these.
const DEFAULTS = {
  count: 20,         // cars
  delay: 800,        // ms, human reaction time
  headway: 1.1,      // s, following distance measured in time
  robots: 0,         // % self-driving
  distracted: 0,     // number of distracted drivers
  pace: 100,         // % of the limit, for the pacemaker car
};


/* 2. PHYSICS =============================================================== */

let params = { ...DEFAULTS };
let cars = [];       // cars[i] follows cars[i + 1]; the last follows cars[0]
let clock = 0;       // simulated seconds

/* The road is a line from 0 to ROAD_LENGTH whose ends are joined.
   wrap() keeps a position on it: 441 becomes 1, and -1 becomes 439. */
function wrap(x) {
  return ((x % ROAD_LENGTH) + ROAD_LENGTH) % ROAD_LENGTH;
}

function carAhead(i) {
  return cars[(i + 1) % cars.length];
}

/* Free road between car i's front bumper and the next car's back bumper. */
function gapAhead(i) {
  return wrap(carAhead(i).x - cars[i].x) - CAR_LENGTH;
}

/* The heart of the model: a bigger gap means you feel safe going faster. */
function idealSpeed(gap, limit) {
  const speed = (gap - PARKED_GAP) / params.headway;
  return Math.max(0, Math.min(limit, speed));
}

/* Space the cars evenly, already moving at the right speed for their gap. */
function buildCars() {
  const spacing = ROAD_LENGTH / params.count;
  const speed = idealSpeed(spacing - CAR_LENGTH, SPEED_LIMIT);
  cars = [];
  for (let i = 0; i < params.count; i++) {
    cars.push({
      x: i * spacing,      // position on the loop
      v: speed,            // speed
      a: 0,                // acceleration
      memory: [],          // recent { gap, closing } views, oldest first
      tapTimer: 0,         // seconds of brake tap left
      glow: 0,             // brake light brightness, 0 to 1 (drawing only)
      isRobot: false,
      isDistracted: false,
      isPacemaker: false,
    });
  }
  assignRoles();
}

/* True for `share` (0 to 1) of all indexes, spread evenly round the loop. */
function isPicked(i, share) {
  return Math.floor((i + 1) * share + 1e-9) > Math.floor(i * share + 1e-9);
}

function assignRoles() {
  cars.forEach((car, i) => {
    car.isRobot = isPicked(i, params.robots / 100);
    car.isDistracted = !car.isRobot && isPicked(i, params.distracted / cars.length);
  });
}

function tapBrakes(car) {
  car.tapTimer = TAP_SECONDS;
}

/* Move the whole road forward by one step of DT seconds. */
function stepPhysics() {
  const gaps = cars.map((car, i) => gapAhead(i));
  const delaySteps = Math.round(params.delay / 1000 / DT);

  // First, every car decides, all looking at the same moment.
  cars.forEach((car, i) => {
    // Remember what the road looks like now.
    car.memory.push({ gap: gaps[i], closing: carAhead(i).v - car.v });
    if (car.memory.length > MEMORY_STEPS) car.memory.shift();

    // Humans act on an OLD memory. This one line creates phantom jams.
    const stepsBack = car.isRobot ? 0 : delaySteps;
    const seen = car.memory[Math.max(0, car.memory.length - 1 - stepsBack)];

    // Chase the ideal speed, and try to match the car ahead.
    const limit = car.isPacemaker ? SPEED_LIMIT * params.pace / 100 : SPEED_LIMIT;
    const match = car.isRobot ? ROBOT_MATCH : HUMAN_MATCH;
    car.a = SPEED_GAIN * (idealSpeed(seen.gap, limit) - car.v) + match * seen.closing;

    // A brake tap overrides everything.
    if (car.isDistracted && Math.random() < DT / DISTRACTED_EVERY) tapBrakes(car);
    if (car.tapTimer > 0) {
      car.tapTimer -= DT;
      car.a = -MAX_BRAKE;
    }
    car.a = Math.max(-MAX_BRAKE, Math.min(MAX_ACCEL, car.a));
  });

  // Then, every car moves.
  cars.forEach((car, i) => {
    car.v = Math.max(0, car.v + car.a * DT);

    // Emergency brake: never go faster than you could stop in the REAL gap.
    // (From v² = 2 × braking × distance.) This keeps the story crash-free.
    const safeSpeed = Math.sqrt(2 * MAX_BRAKE * Math.max(0, gaps[i] - 0.8));
    car.v = Math.min(car.v, safeSpeed);

    car.x = wrap(car.x + car.v * DT);

    // Fade the brake light in and out instead of flicking it.
    const braking = car.a < -1 || car.v < 0.5;
    car.glow += ((braking ? 1 : 0) - car.glow) * 0.12;
  });

  clock += DT;
}

function averageSpeed() {
  return cars.reduce((sum, car) => sum + car.v, 0) / cars.length;
}

function slowestSpeed() {
  return Math.min(...cars.map(car => car.v));
}


/* 3. DRAWING =============================================================== */

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const css = getComputedStyle(document.documentElement);
const token = name => css.getPropertyValue(name).trim();
const COLOR = {
  ink: token('--ink'), inkSoft: token('--ink-soft'), line: token('--line'), card: token('--card'),
  asphalt: token('--asphalt'), edge: token('--road-edge'), lane: token('--lane-mark'),
  go: toRGB(token('--go')), coast: toRGB(token('--coast')), brake: toRGB(token('--brake')),
};

function toRGB(hex) {                       // '#10B981' -> [16, 185, 129]
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
function mix(a, b, t) {                     // blend two colours, t from 0 to 1
  return a.map((value, i) => value + (b[i] - value) * t);
}
function rgba(rgb, alpha = 1) {
  return `rgba(${rgb.map(Math.round).join(',')},${alpha})`;
}

const roadCanvas = $('#road');
const chartCanvas = $('#chart');
const road = roadCanvas.getContext('2d');
const chart = chartCanvas.getContext('2d');

// The road is always drawn on an imaginary 600 × 600 page, then scaled to fit.
const PAGE = 600;
const CENTER = PAGE / 2;
const RADIUS = 232;
const ROAD_WIDTH = 38;

/* Match canvas pixels to screen pixels so lines stay sharp. */
function resizeCanvases() {
  for (const canvas of [roadCanvas, chartCanvas]) {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  }
}

/* Road position (metres) -> angle. 0 is the top, and cars go clockwise. */
function angleOf(x) {
  return (x / ROAD_LENGTH) * Math.PI * 2 - Math.PI / 2;
}
function pointAt(x, radius = RADIUS) {
  const angle = angleOf(x);
  return { x: CENTER + radius * Math.cos(angle), y: CENTER + radius * Math.sin(angle) };
}

/* Amber when slow, emerald at full speed, blended to crimson by the brakes. */
function carColor(car) {
  const base = mix(COLOR.coast, COLOR.go, Math.min(1, car.v / SPEED_LIMIT));
  return mix(base, COLOR.brake, car.glow);
}

/* `early` is the leftover time since the last physics step. Nudging the cars
   forward by it keeps motion smooth on any screen refresh rate. */
function drawRoad(early) {
  const scale = roadCanvas.width / PAGE;
  road.setTransform(scale, 0, 0, scale, 0, 0);
  road.clearRect(0, 0, PAGE, PAGE);

  drawCircle(ROAD_WIDTH + 6, COLOR.edge);
  drawCircle(ROAD_WIDTH, COLOR.asphalt);
  road.setLineDash([10, 14]);
  drawCircle(1.5, COLOR.lane);
  road.setLineDash([]);

  drawGauge();
  cars.forEach(car => drawTrail(car, car.x + car.v * early));
  cars.forEach(car => drawCar(car, car.x + car.v * early));
  drawJamMarker();
}

function drawCircle(width, color) {
  road.beginPath();
  road.arc(CENTER, CENTER, RADIUS, 0, Math.PI * 2);
  road.lineWidth = width;
  road.strokeStyle = color;
  road.stroke();
}

/* A glowing red streak behind each braking car, fading with distance. */
function drawTrail(car, x) {
  if (car.glow < 0.03) return;
  const PIECES = 8;
  const PIECE_LENGTH = 1.4;                 // m
  road.lineWidth = 15;
  for (let i = 0; i < PIECES; i++) {
    const front = x - CAR_LENGTH / 2 - i * PIECE_LENGTH;
    road.beginPath();
    road.arc(CENTER, CENTER, RADIUS, angleOf(front - PIECE_LENGTH), angleOf(front));
    road.strokeStyle = rgba(COLOR.brake, 0.6 * car.glow * (1 - i / PIECES));
    road.stroke();
  }
}

function drawCar(car, x) {
  const { x: px, y: py } = pointAt(x);
  road.save();
  road.translate(px, py);
  road.rotate(angleOf(x) + Math.PI / 2);    // point along the road

  // Body. Drawn a little larger than life so it is easy to click.
  road.fillStyle = rgba(carColor(car));
  road.strokeStyle = car === hoveredCar || car.isPacemaker ? '#fff' : 'rgba(15,23,42,.35)';
  road.lineWidth = car === hoveredCar || car.isPacemaker ? 3 : 1;
  road.beginPath();
  road.roundRect(-11, -7, 22, 14, 4);
  road.stroke();
  road.fill();

  // Windscreen, near the front.
  road.fillStyle = 'rgba(15,23,42,.45)';
  road.fillRect(3, -5, 3.5, 10);

  // Brake lights, at the back.
  if (car.glow > 0.05) {
    road.fillStyle = `rgba(255,225,225,${car.glow})`;
    road.fillRect(-11, -6, 2.5, 3.5);
    road.fillRect(-11, 2.5, 2.5, 3.5);
  }

  // Roof dot: white for robots, dark for distracted drivers.
  if (car.isRobot || car.isDistracted) {
    road.fillStyle = car.isRobot ? '#fff' : COLOR.ink;
    road.beginPath();
    road.arc(-3, 0, 3, 0, Math.PI * 2);
    road.fill();
  }
  road.restore();

  if (car.isPacemaker) drawLabel('YOU', pointAt(x, RADIUS - 38));
}

function drawLabel(text, point) {
  road.font = `700 14px ${token('--sans')}`;
  road.textAlign = 'center';
  road.textBaseline = 'middle';
  road.fillStyle = COLOR.ink;
  road.fillText(text, point.x, point.y);
}

/* A "JAM" label outside the road, at the average position of the slow cars.
   Positions on a loop can't simply be averaged (439 m and 1 m are neighbours),
   so add up arrows pointing at each slow car and see where the total points. */
const jam = { x: 0, y: 0 };
function drawJamMarker() {
  let x = 0, y = 0;
  for (const car of cars) {
    const slowness = Math.max(0, 1 - car.v / (SPEED_LIMIT * 0.4));
    x += slowness * Math.cos(angleOf(car.x));
    y += slowness * Math.sin(angleOf(car.x));
  }
  jam.x += (x - jam.x) * 0.05;              // move gently, don't jump
  jam.y += (y - jam.y) * 0.05;

  const strength = Math.hypot(jam.x, jam.y);
  if (strength < 0.5) return;
  const reach = (RADIUS + 42) / strength;
  road.globalAlpha = Math.min(1, strength - 0.5);
  drawLabel('JAM', { x: CENTER + jam.x * reach, y: CENTER + jam.y * reach });
  road.globalAlpha = 1;
}

/* Speedometer arc in the middle of the ring. */
function drawGauge() {
  const START = Math.PI * 0.75, SWEEP = Math.PI * 1.5, SIZE = 135;
  const share = Math.min(1, averageSpeed() / SPEED_LIMIT);
  road.lineWidth = 10;
  road.lineCap = 'round';
  road.strokeStyle = COLOR.line;
  road.beginPath();
  road.arc(CENTER, CENTER, SIZE, START, START + SWEEP);
  road.stroke();
  road.strokeStyle = COLOR.ink;
  road.beginPath();
  road.arc(CENTER, CENTER, SIZE, START, START + SWEEP * share);
  road.stroke();
  road.lineCap = 'butt';
}

/* --- Chart --- */

const CHART_SECONDS = 60;
const SAMPLE_EVERY = 0.25;                  // s
let samples = [];                           // { t, kmh }
let taps = [];                              // times of the player's brake taps
let chartMouseX = null;

function recordSample() {
  const last = samples[samples.length - 1];
  if (last && clock - last.t < SAMPLE_EVERY) return;
  samples.push({ t: clock, kmh: averageSpeed() * 3.6 });
  samples = samples.filter(sample => sample.t >= clock - CHART_SECONDS);
  taps = taps.filter(t => t >= clock - CHART_SECONDS);
}

function drawChart() {
  const width = chartCanvas.clientWidth, height = chartCanvas.clientHeight;
  const left = 28, right = width - 10, top = 12, bottom = height - 12;
  const toX = t => right - (clock - t) / CHART_SECONDS * (right - left);
  const toY = kmh => bottom - kmh / 50 * (bottom - top);

  chart.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  chart.clearRect(0, 0, width, height);
  chart.font = `12px ${token('--sans')}`;
  chart.textBaseline = 'middle';

  // Grid lines and their numbers
  chart.lineWidth = 1;
  chart.textAlign = 'right';
  for (const kmh of [0, 25, 50]) {
    chart.strokeStyle = COLOR.line;
    chart.beginPath();
    chart.moveTo(left, toY(kmh));
    chart.lineTo(right, toY(kmh));
    chart.stroke();
    chart.fillStyle = COLOR.inkSoft;
    chart.fillText(kmh, left - 8, toY(kmh));
  }

  // Goal line for the robot puzzle
  if (scene.name === 'robots') {
    chart.setLineDash([4, 4]);
    chart.strokeStyle = COLOR.inkSoft;
    chart.beginPath();
    chart.moveTo(left, toY(45));
    chart.lineTo(right, toY(45));
    chart.stroke();
    chart.setLineDash([]);
  }

  // A small red triangle wherever the player tapped the brakes
  chart.fillStyle = rgba(COLOR.brake);
  for (const t of taps) {
    const x = toX(t);
    chart.beginPath();
    chart.moveTo(x, bottom - 8);
    chart.lineTo(x - 5, bottom);
    chart.lineTo(x + 5, bottom);
    chart.fill();
  }

  // The speed line
  if (samples.length === 0) return;
  chart.strokeStyle = COLOR.ink;
  chart.lineWidth = 2;
  chart.lineJoin = 'round';
  chart.beginPath();
  samples.forEach(s => chart.lineTo(toX(s.t), toY(s.kmh)));
  chart.stroke();

  // Mouse over the chart: read off the nearest sample
  if (chartMouseX === null) return;
  const distance = s => Math.abs(toX(s.t) - chartMouseX);
  const nearest = samples.reduce((best, s) => distance(s) < distance(best) ? s : best);
  const x = toX(nearest.t), y = toY(nearest.kmh);
  chart.lineWidth = 1;
  chart.strokeStyle = COLOR.inkSoft;
  chart.beginPath();
  chart.moveTo(x, top);
  chart.lineTo(x, bottom);
  chart.stroke();
  const text = `${Math.round(nearest.kmh)} km/h, ${Math.round(clock - nearest.t)} s ago`;
  const textWidth = chart.measureText(text).width + 12;
  const boxX = x + textWidth + 8 > right ? x - textWidth - 8 : x + 8;
  const boxY = y > height / 2 ? top + 2 : bottom - 24;       // stay clear of the line
  chart.fillStyle = COLOR.card;
  chart.fillRect(boxX, boxY, textWidth, 22);
  chart.strokeRect(boxX, boxY, textWidth, 22);
  chart.fillStyle = COLOR.ink;
  chart.textAlign = 'left';
  chart.fillText(text, boxX + 6, boxY + 11);
}

function drawNumbers() {
  const speed = averageSpeed();
  setText($('#speed'), Math.round(speed * 3.6));
  setText($('#flow'), Math.round(speed * cars.length / ROAD_LENGTH * 60));
}

/* Only touch the page when the text changes, so screen readers stay calm. */
function setText(element, text) {
  if (element.textContent !== String(text)) element.textContent = text;
}


/* 4. SCENES ================================================================ */

/* params      overrides DEFAULTS
   startJammed begin with a jam that is already rolling
   check       runs every step; `scene.held` counts seconds spent at the goal */
const SCENES = [
  { name: 'hook',      stage: 'hook',      params: {}, check: checkHook },
  { name: 'delay',     stage: 'delay',     params: {} },
  { name: 'pacemaker', stage: 'pacemaker', params: { delay: 600 }, startJammed: true, pacemaker: true,
    check: () => checkGoal(slowestSpeed() * 3.6 >= 15, 5,
      'Solved. You gave up your top speed, and nobody has to stop any more.') },
  { name: 'robots',    stage: 'pacemaker', params: {}, startJammed: true,
    check: () => checkGoal(averageSpeed() >= SPEED_LIMIT * 0.9, 8,
      `Solved with ${params.robots}% robots. Restart the road to see if fewer will do.`) },
  { name: 'sandbox',   stage: 'sandbox',   params: {} },
];
let scene = SCENES[0];

function goTo(name) {
  scene = SCENES.find(s => s.name === name);
  params = { ...DEFAULTS, ...scene.params };

  $$('.card').forEach(card => { card.hidden = card.dataset.scene !== name; });
  $$('.stepper button').forEach(b => markCurrent(b, b.dataset.goto === scene.stage));
  $$('.tabs button').forEach(b => markCurrent(b, b.dataset.goto === name));
  $('#back').style.visibility = scene === SCENES[0] ? 'hidden' : 'visible';
  $('#next').style.visibility = scene === SCENES[SCENES.length - 1] ? 'hidden' : 'visible';

  restartRoad();
}

function markCurrent(button, isCurrent) {
  if (isCurrent) button.setAttribute('aria-current', 'step');
  else button.removeAttribute('aria-current');
}

/* Fresh cars, same slider values. */
function restartRoad() {
  buildCars();
  clock = 0;
  samples = [];
  taps = [];
  jam.x = jam.y = 0;
  hoveredCar = null;
  scene.held = 0;
  scene.solved = false;
  scene.tappedCar = null;

  if (scene.startJammed) makeJam();
  cars[0].isPacemaker = Boolean(scene.pacemaker);
  $$('.card .status').forEach(p => { p.textContent = ''; });
  $$('progress').forEach(p => { p.value = 0; });
  syncSliders();
}

/* Tap one car hard, then fast-forward a minute with ordinary drivers. */
function makeJam() {
  const chosen = { ...params };
  params.robots = 0;
  params.pace = 100;
  assignRoles();
  cars[5].tapTimer = 2;
  for (let i = 0; i < 60 / DT; i++) {
    stepPhysics();
    recordSample();
  }
  params = chosen;
  assignRoles();
}

function checkHook() {
  if (scene.solved || !scene.tappedCar) return;
  const status = $('#hook-status');
  const stopped = cars.find(car => car !== scene.tappedCar && car.v < 0.5);
  if (stopped) {
    scene.solved = true;
    setText(status, 'A driver you never touched has come to a full stop. No crash, just your half-second tap. Follow the JAM label: it moves backward while the cars move forward.');
  } else {
    setText(status, 'The tap is being passed back from car to car. Watch it grow.');
  }
}

function checkGoal(isMet, seconds, message) {
  if (scene.solved) return;
  scene.held = isMet ? scene.held + DT : 0;
  const card = $(`.card[data-scene="${scene.name}"]`);
  card.querySelector('progress').value = scene.held / seconds;
  if (scene.held >= seconds) {
    scene.solved = true;
    setText(card.querySelector('.status'), message);
  }
}


/* 5. CONTROLS ============================================================== */

let hoveredCar = null;
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;

// How each slider's value is written next to its label
const FORMAT = {
  count:      value => value,
  delay:      value => `${value} ms`,
  headway:    value => `${value.toFixed(1)} s behind`,
  robots:     value => `${value}%`,
  distracted: value => value,
  pace:       value => `${value / 2} km/h`,     // 100% = 50 km/h
};

function syncSliders() {
  $$('input[data-param]').forEach(input => {
    const name = input.dataset.param;
    input.value = params[name];
    const text = String(FORMAT[name](params[name]));
    setText(input.closest('.slider').querySelector('output'), text);
    input.setAttribute('aria-valuetext', text);
  });
  $('#legend-robot').hidden = params.robots === 0;
  $('#legend-distracted').hidden = params.distracted === 0;
}

$$('input[data-param]').forEach(input => {
  input.addEventListener('input', () => {
    params[input.dataset.param] = Number(input.value);
    if (input.dataset.param === 'count') restartRoad();   // new cars need new spacing
    else assignRoles();
    syncSliders();
  });
});

function playerTap(car) {
  tapBrakes(car);
  taps.push(clock);
  scene.tappedCar = car;
  if (paused) togglePause();
}

$$('[data-action="tap"]').forEach(button => {
  button.addEventListener('click', () => {
    playerTap(cars[Math.floor(Math.random() * cars.length)]);
  });
});

/* The car nearest to the mouse or finger, if it is close enough. */
function carUnder(event) {
  const box = roadCanvas.getBoundingClientRect();
  const mouseX = (event.clientX - box.left) / box.width * PAGE;
  const mouseY = (event.clientY - box.top) / box.height * PAGE;
  let best = null, bestDistance = 28;
  for (const car of cars) {
    const p = pointAt(car.x);
    const distance = Math.hypot(p.x - mouseX, p.y - mouseY);
    if (distance < bestDistance) { best = car; bestDistance = distance; }
  }
  return best;
}

roadCanvas.addEventListener('pointerdown', event => {
  const car = carUnder(event);
  if (car) playerTap(car);
});
roadCanvas.addEventListener('pointermove', event => {
  hoveredCar = event.pointerType === 'mouse' ? carUnder(event) : null;
  roadCanvas.style.cursor = hoveredCar ? 'pointer' : 'default';
});
roadCanvas.addEventListener('pointerleave', () => { hoveredCar = null; });

chartCanvas.addEventListener('pointermove', event => { chartMouseX = event.offsetX; });
chartCanvas.addEventListener('pointerleave', () => { chartMouseX = null; });

function togglePause() {
  paused = !paused;
  setText($('#pause'), paused ? 'Play' : 'Pause');
}
$('#pause').addEventListener('click', togglePause);
$('#reset').addEventListener('click', restartRoad);

$$('[data-goto]').forEach(b => b.addEventListener('click', () => goTo(b.dataset.goto)));
$('#back').addEventListener('click', () => goTo(SCENES[SCENES.indexOf(scene) - 1].name));
$('#next').addEventListener('click', () => goTo(SCENES[SCENES.indexOf(scene) + 1].name));

const resizeWatcher = new ResizeObserver(resizeCanvases);
resizeWatcher.observe(roadCanvas);
resizeWatcher.observe(chartCanvas);


/* 6. MAIN LOOP ============================================================= */

let lastFrame = performance.now();
let unspentTime = 0;

/* Screens refresh at different rates, but physics must always take equal
   steps. So bank the time that passed, and spend it in chunks of DT. */
function frame(now) {
  const elapsed = Math.min(0.1, (now - lastFrame) / 1000);   // ignore long tab-away gaps
  lastFrame = now;

  if (!paused) {
    unspentTime += elapsed * TIME_SCALE;
    while (unspentTime >= DT) {
      stepPhysics();
      recordSample();
      if (scene.check) scene.check();
      unspentTime -= DT;
    }
  }

  drawRoad(unspentTime);
  drawNumbers();
  drawChart();
  requestAnimationFrame(frame);
}

resizeCanvases();
setText($('#pause'), paused ? 'Play' : 'Pause');
goTo('hook');
requestAnimationFrame(frame);
