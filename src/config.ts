/**
 * Every tuning value in the game lives here. The debug panel (backquote key) edits
 * this object live, using the ranges in TUNING_RANGES at the bottom of the file.
 *
 * Units are SI unless the name says otherwise: metres, kilograms, newtons, radians, seconds.
 */
export const CONFIG = {
  sim: {
    /** Fixed physics rate. */
    hz: 120,
    /** Chassis and tyre integration sub-steps inside each fixed step. */
    subSteps: 4,
    /** Longest frame the loop will try to catch up on. */
    maxFrameTime: 0.1,
    gravity: 9.81,
  },

  chassis: {
    mass: 800,
    /** Centre of gravity to front and rear axle. */
    cgToFront: 1.93,
    cgToRear: 1.67,
    trackFront: 1.62,
    trackRear: 1.56,
    cgHeight: 0.29,
    yawInertia: 1050,
    pitchInertia: 900,
    rollInertia: 260,
    wheelRadius: 0.36,
    /** Body extents used for wall contact. */
    halfWidth: 0.98,
    noseLength: 3.05,
    tailLength: 2.35,
  },

  suspension: {
    springFront: 190_000,
    springRear: 175_000,
    damperFront: 7_500,
    damperRear: 7_500,
    /** Anti-roll stiffness. More at the front moves the balance towards understeer. */
    antiRollFront: 110_000,
    antiRollRear: 80_000,
    /** Tyre carcass smoothing of sharp ground steps. */
    groundFilterTime: 0.012,
  },

  tire: {
    /** Peak friction coefficient at the reference load, per axle. */
    muFront: 1.87,
    muRear: 1.82,
    /** Longitudinal grip relative to lateral. */
    longitudinalFactor: 1.08,
    referenceLoad: 2_000,
    /** Fraction of grip lost each time the load doubles. */
    loadSensitivity: 0.13,
    minMuFactor: 0.62,
    /** Slip angle (rad) and slip ratio where grip peaks. */
    peakSlipAngleFront: 0.105,
    peakSlipAngleRear: 0.1,
    peakSlipRatio: 0.095,
    /** Shape of the curve after the peak. 1 = no drop-off, 2 = grip vanishes. */
    shape: 1.36,
    /** Speed floor (m/s) in slip calculations. Keeps low-speed behaviour calm. */
    slipSpeedFloor: 3.2,
    rollingResistance: 0.013,
    wheelInertiaFront: 1.1,
    wheelInertiaRear: 1.6,
  },

  aero: {
    airDensity: 1.225,
    /** Downforce and drag area, ClA and CdA in m^2. Force grows with speed squared. */
    downforceArea: 3.75,
    dragArea: 1.26,
    /** Share of downforce carried by the front axle. */
    frontBalance: 0.442,
    drsDragFactor: 0.82,
    drsRearDownforceFactor: 0.8,
    /** A destroyed front wing keeps this share of front downforce. */
    brokenWingFrontFactor: 0.45,
    brokenWingDragFactor: 1.06,
    /** Drag saved right behind another car, and how far back the tow reaches, metres. */
    slipstream: 0.24,
    slipstreamReach: 75,
    /** Front downforce lost close behind another car. */
    dirtyAir: 0.09,
  },

  engine: {
    /** Peak power at the wheels from the combustion engine, watts. */
    power: 632_000,
    idleRpm: 4_000,
    launchRpm: 9_200,
    maxRpm: 12_800,
    /** Normalised power curve: [rpm, share of peak power]. */
    powerCurve: [
      [4_000, 0.3],
      [6_000, 0.5],
      [8_000, 0.72],
      [9_500, 0.88],
      [10_800, 0.98],
      [11_600, 1.0],
      [12_400, 0.985],
      [12_800, 0.95],
    ] as [number, number][],
    /** Share of torque allowed in each gear. Keeps wheelspin catchable without traction control. */
    gearTorque: [0.42, 0.55, 0.72, 0.9, 1, 1, 1, 1],
    /** Off-throttle drag torque at the crank at max rpm, N m. */
    engineBraking: 62,
    /** Coupling between the rear wheels, N m per rad/s. */
    diffLock: 70,
  },

  gearbox: {
    /** Road speed (km/h) each gear reaches at max rpm. */
    topSpeeds: [104, 143, 180, 216, 250, 284, 318, 354],
    reverseTopSpeed: 45,
    upshiftTime: 0.045,
    downshiftTime: 0.075,
    autoUpshiftRpm: 12_350,
    /** Automatic box drops a gear when the lower gear would land below this rpm. */
    autoDownshiftRpm: 11_300,
    /** Same threshold while accelerating, lower to avoid hunting. */
    autoKickdownRpm: 9_600,
    minShiftInterval: 0.11,
  },

  brakes: {
    /** Total brake torque with the pedal flat, N m. */
    maxTorque: 17_500,
    frontBias: 0.575,
  },

  ers: {
    capacity: 4_000_000,
    startCharge: 0.75,
    deployPower: 120_000,
    /** Battery recovery limit while braking. */
    harvestPower: 260_000,
    /** Recovery while coasting. */
    coastHarvestPower: 45_000,
    minDeploySpeed: 14,
  },

  drs: {
    /** Gap to the car ahead at the detection point that arms the wing, seconds. */
    detectionGap: 1.0,
    /** Brake pedal travel that closes the wing. */
    closeBrake: 0.05,
    openTime: 0.18,
    /** A press this long before the wing is allowed still opens it, seconds. */
    pressBuffer: 0.35,
  },

  assists: {
    tractionControl: true,
    abs: true,
    steering: true,
    racingLine: true,
    automaticGears: true,
    /** Slip targets as a share of the peak. Combined with lateral slip. */
    tcSlipTarget: 0.86,
    tcMinSlip: 0.16,
    absSlipTarget: 0.94,
    absMinSlip: 0.34,
    /** 0 = raw rack, 1 = the front wheels follow the direction of travel. */
    steeringStrength: 0.55,
    /** Resistance to a building slide while the steering assist is on, N m per rad/s. */
    yawDamping: 9_000,
  },

  steering: {
    /** Mechanical limit of the front wheels, radians. */
    maxAngle: 0.38,
    /** How far beyond the grip-limited angle full lock reaches, as a share of peak slip. */
    slipMargin: 0.5,
    /** Seconds from centre to full lock on a keyboard, at rest and at 300 km/h. */
    keyRiseSlow: 0.11,
    keyRiseFast: 0.28,
    /** Seconds from full lock back to centre. */
    keyReturnSlow: 0.09,
    keyReturnFast: 0.15,
    /** How much faster the wheel unwinds when the opposite key is pressed. */
    keyReverse: 2,
    /** All the times above stretch by this with the steering assist off, when nothing catches a slide. */
    keyUnassisted: 1.5,
    /** 0 = linear, 1 = cubic. Makes short taps finer. */
    keyExpo: 0.45,
    padExpo: 0.45,
    padDeadzone: 0.08,
    padResponse: 0.045,
    /** Rack speed limit for every driver, rad/s at the wheels. */
    rackRate: 3.2,
    /** Steering wheel rotation per radian of road wheel. */
    wheelRatio: 7.5,
  },

  pedals: {
    throttleRise: 0.16,
    throttleFall: 0.07,
    brakeRise: 0.1,
    brakeFall: 0.06,
  },

  surface: {
    asphalt: { grip: 1.0, drag: 0.0, rough: 0.0 },
    kerb: { grip: 0.94, drag: 0.004, rough: 0.011 },
    runoff: { grip: 0.93, drag: 0.01, rough: 0.002 },
    grass: { grip: 0.48, drag: 0.075, rough: 0.02 },
    gravel: { grip: 0.52, drag: 0.34, rough: 0.028 },
  },

  walls: {
    restitution: 0.18,
    friction: 0.34,
    /** Impact speed into the wall that starts to damage the front wing, m/s. */
    wingDamageSpeed: 4.5,
    /** Impact speed that removes it completely. */
    wingBreakSpeed: 14,
  },

  contact: {
    /** Body box used between cars. */
    halfLength: 2.62,
    halfWidth: 0.96,
    /** Middle of the box ahead of the centre of gravity. */
    centre: 0.33,
    restitution: 0.12,
    friction: 0.22,
    /** Share of the real spin a knock gives. Below 1 keeps light touches survivable. */
    spin: 0.35,
    /** Closing speed that starts to damage the front wing, and that removes it, m/s. */
    wingDamageSpeed: 5,
    wingBreakSpeed: 18,
  },

  race: {
    laps: 5,
    cars: 10,
    /** Lap from which DRS may be used. */
    drsFromLap: 2,
    jumpPenalty: 5,
    /** Movement before the lights go out that counts as a jump start, metres. */
    jumpDistance: 0.25,
    lightInterval: 1,
    /** Random hold with all five lights on, seconds. */
    holdMin: 0.7,
    holdMax: 2.6,
  },

  ai: {
    /** Share of the ideal line's grip each level uses for cornering, braking and traction. */
    easy: { lateral: 0.8, braking: 0.72, traction: 0.8, reaction: 0.42, defend: 0.35, mistakes: 1 },
    medium: { lateral: 0.9, braking: 0.85, traction: 0.92, reaction: 0.3, defend: 0.7, mistakes: 0.6 },
    hard: { lateral: 0.985, braking: 0.965, traction: 1, reaction: 0.22, defend: 1, mistakes: 0.25 },
    /** Side-to-side spacing kept from a car alongside, centre to centre. */
    sideGap: 2.45,
    /** Bumper gap kept when following, metres plus seconds of speed. */
    followBase: 1.6,
    followTime: 0.09,
    /** Closing time that makes a driver think about passing, seconds. */
    passWindow: 2.4,
    /** Fastest sideways move across the road, m/s. */
    laneRate: 5.5,
  },

  audio: {
    /** Mix levels, 0 to 1 and a bit. */
    engine: 0.62,
    rivals: 0.85,
    tyres: 0.4,
    wind: 0.42,
    kerb: 0.55,
    impacts: 0.9,
    crowd: 0.5,
    /** Distance at which another engine is down to half its level, metres. */
    rivalRange: 9,
  },

  camera: {
    helmet: { up: 1.2, back: 0.5, pitch: -0.12, fov: 64 },
    cockpit: { up: 0.79, back: 0.06, pitch: -0.045, fov: 70 },
    nose: { up: 0.62, back: -2.1, pitch: -0.04, fov: 74 },
    chase: { up: 1.75, back: 6.1, pitch: -0.09, fov: 60 },
    /** Degrees added at 330 km/h. */
    speedFov: 9,
    /** Look into the corner, radians per rad/s of yaw rate. */
    lookIntoCorner: 0.13,
    shake: true,
    shakeKerb: 0.6,
    shakeSpeed: 0.35,
  },

  racingLine: {
    /** Clearance kept between the line and the edge of the road. */
    margin: 1.25,
    /** Grip share the planned speed uses. */
    lateralUse: 0.93,
    brakingUse: 0.86,
    tractionUse: 0.9,
    /** Marker spacing and how far ahead they are drawn. */
    markerSpacing: 7,
    markerDistance: 260,
    /** Braking needed to reach a marker at its planned speed, as a share of the maximum. */
    yellowAt: 0.22,
    redAt: 0.68,
  },

  driver: {
    /** How hard to rejoin the racing line from the side. 1 aims at the full cornering grip. */
    mergeGrip: 1.2,
    /** Autopilot look-ahead: base distance plus seconds of travel. */
    lookBase: 5.5,
    lookTime: 0.2,
    yawDamping: 0.045,
    speedGain: 0.32,
    brakeGain: 0.3,
    pace: 1.0,
  },

  graphics: {
    preset: 'high' as 'low' | 'medium' | 'high',
  },
};

export type Config = typeof CONFIG;

/** Sliders for the debug panel: path -> [min, max, step]. */
export const TUNING_RANGES: Record<string, [number, number, number]> = {
  'chassis.mass': [650, 1000, 5],
  'chassis.cgHeight': [0.15, 0.5, 0.01],
  'chassis.yawInertia': [500, 2000, 10],

  'suspension.springFront': [80_000, 400_000, 5_000],
  'suspension.springRear': [80_000, 400_000, 5_000],
  'suspension.damperFront': [2_000, 20_000, 250],
  'suspension.damperRear': [2_000, 20_000, 250],
  'suspension.antiRollFront': [0, 400_000, 5_000],
  'suspension.antiRollRear': [0, 400_000, 5_000],

  'tire.muFront': [1, 2.6, 0.01],
  'tire.muRear': [1, 2.6, 0.01],
  'tire.longitudinalFactor': [0.7, 1.3, 0.01],
  'tire.loadSensitivity': [0, 0.35, 0.005],
  'tire.peakSlipAngleFront': [0.04, 0.2, 0.002],
  'tire.peakSlipAngleRear': [0.04, 0.2, 0.002],
  'tire.peakSlipRatio': [0.04, 0.2, 0.002],
  'tire.shape': [1.05, 1.9, 0.01],

  'aero.downforceArea': [0, 7, 0.05],
  'aero.dragArea': [0.4, 2.2, 0.01],
  'aero.frontBalance': [0.3, 0.6, 0.005],
  'aero.drsDragFactor': [0.6, 1, 0.01],
  'aero.drsRearDownforceFactor': [0.5, 1, 0.01],
  'driver.mergeGrip': [0.3, 3, 0.05],
  'drs.openTime': [0.05, 0.6, 0.01],
  'drs.pressBuffer': [0, 1, 0.05],
  'aero.slipstream': [0, 0.6, 0.01],
  'aero.slipstreamReach': [20, 150, 5],
  'aero.dirtyAir': [0, 0.4, 0.01],
  'aero.brokenWingFrontFactor': [0, 1, 0.01],

  'engine.power': [300_000, 900_000, 5_000],
  'engine.engineBraking': [0, 200, 1],
  'engine.diffLock': [0, 300, 5],

  'gearbox.autoUpshiftRpm': [9_000, 12_800, 50],
  'gearbox.autoDownshiftRpm': [7_000, 12_500, 50],
  'gearbox.autoKickdownRpm': [6_000, 12_000, 50],
  'gearbox.upshiftTime': [0, 0.3, 0.005],
  'gearbox.downshiftTime': [0, 0.3, 0.005],

  'brakes.maxTorque': [6_000, 30_000, 250],
  'brakes.frontBias': [0.4, 0.75, 0.005],

  'ers.deployPower': [0, 300_000, 5_000],
  'ers.harvestPower': [0, 500_000, 5_000],

  'assists.tcSlipTarget': [0.3, 1.5, 0.01],
  'assists.tcMinSlip': [0, 1, 0.01],
  'assists.absSlipTarget': [0.3, 1.5, 0.01],
  'assists.absMinSlip': [0, 1, 0.01],
  'assists.steeringStrength': [0, 1, 0.01],
  'assists.yawDamping': [0, 25_000, 250],

  'steering.maxAngle': [0.15, 0.6, 0.005],
  'steering.slipMargin': [0, 1.5, 0.01],
  'steering.keyRiseSlow': [0.03, 1, 0.01],
  'steering.keyRiseFast': [0.03, 1.2, 0.01],
  'steering.keyReturnSlow': [0.03, 1, 0.01],
  'steering.keyReturnFast': [0.03, 1, 0.01],
  'steering.keyReverse': [1, 4, 0.1],
  'steering.keyUnassisted': [0.5, 3, 0.05],
  'steering.keyExpo': [0, 1, 0.01],
  'steering.padExpo': [0, 1, 0.01],
  'steering.padResponse': [0, 0.3, 0.005],
  'steering.rackRate': [0.5, 10, 0.1],

  'pedals.throttleRise': [0.01, 0.6, 0.01],
  'pedals.throttleFall': [0.01, 0.6, 0.01],
  'pedals.brakeRise': [0.01, 0.6, 0.01],
  'pedals.brakeFall': [0.01, 0.6, 0.01],

  'surface.kerb.grip': [0.3, 1.1, 0.01],
  'surface.kerb.rough': [0, 0.05, 0.001],
  'surface.grass.grip': [0.1, 1, 0.01],
  'surface.grass.drag': [0, 0.6, 0.005],
  'surface.gravel.grip': [0.1, 1, 0.01],
  'surface.gravel.drag': [0, 0.8, 0.01],
  'surface.runoff.grip': [0.3, 1, 0.01],

  'walls.restitution': [0, 0.8, 0.01],
  'walls.friction': [0, 1, 0.01],
  'walls.wingDamageSpeed': [0, 20, 0.5],

  'contact.restitution': [0, 0.8, 0.01],
  'contact.spin': [0, 1, 0.05],
  'contact.wingDamageSpeed': [0, 20, 0.5],

  'ai.easy.lateral': [0.5, 1, 0.005],
  'ai.easy.braking': [0.5, 1, 0.005],
  'ai.medium.lateral': [0.5, 1, 0.005],
  'ai.medium.braking': [0.5, 1, 0.005],
  'ai.hard.lateral': [0.5, 1.05, 0.005],
  'ai.hard.braking': [0.5, 1.05, 0.005],
  'ai.sideGap': [2, 4, 0.05],
  'ai.followBase': [0, 6, 0.1],
  'ai.followTime': [0, 0.5, 0.01],
  'ai.passWindow': [0.5, 6, 0.1],

  'audio.engine': [0, 1.5, 0.01],
  'audio.rivals': [0, 1.5, 0.01],
  'audio.tyres': [0, 1.5, 0.01],
  'audio.wind': [0, 1.5, 0.01],
  'audio.kerb': [0, 1.5, 0.01],
  'audio.impacts': [0, 1.5, 0.01],
  'audio.crowd': [0, 1.5, 0.01],

  'camera.helmet.up': [0.7, 1.8, 0.01],
  'camera.helmet.back': [-0.5, 1.5, 0.01],
  'camera.helmet.pitch': [-0.4, 0.1, 0.005],
  'camera.helmet.fov': [45, 100, 1],
  'camera.speedFov': [0, 25, 0.5],
  'camera.lookIntoCorner': [0, 0.4, 0.005],
  'camera.shakeKerb': [0, 2, 0.05],
  'camera.shakeSpeed': [0, 2, 0.05],

  'racingLine.lateralUse': [0.6, 1.1, 0.01],
  'racingLine.brakingUse': [0.5, 1.1, 0.01],
  'racingLine.markerDistance': [80, 500, 10],
  'racingLine.yellowAt': [0, 1, 0.01],
  'racingLine.redAt': [0.05, 1.5, 0.01],
};
