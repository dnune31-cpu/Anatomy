import * as THREE from 'three';
import { CONFIG } from '../config.ts';
import { clamp, damp, lerp, saturate, wrapAngle } from '../core/math.ts';
import type { Car, CarPose } from '../physics/car.ts';
import type { CarModel } from './carModel.ts';
import { DETAIL_LAYER } from './mirrors.ts';

export type CameraMode = 'helmet' | 'cockpit' | 'nose' | 'chase' | 'free';
export const CAMERA_ORDER: CameraMode[] = ['helmet', 'cockpit', 'nose', 'chase'];

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'helmet';
  private yaw = 0;
  private look = 0;
  private gx = 0;
  private gy = 0;
  private time = 0;
  private started = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(66, aspect, 0.06, 6000);
    this.camera.rotation.order = 'YXZ';
    this.camera.layers.enable(DETAIL_LAYER);
  }

  next(): CameraMode {
    this.mode = CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length];
    return this.mode;
  }

  snap(): void {
    this.started = false;
  }

  update(p: CarPose, car: Car, model: CarModel, dt: number): void {
    if (this.mode === 'free') return;
    const c = CONFIG.camera;
    const set = c[this.mode];
    const cam = this.camera;
    this.time += dt;
    if (!this.started) {
      this.yaw = p.heading;
      this.look = this.gx = this.gy = 0;
      this.started = true;
    }
    const speed = saturate(car.kmh / 330);
    const fov = set.fov + c.speedFov * speed * speed;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    model.helmet.visible = this.mode === 'nose' || this.mode === 'chase';

    // Head movement under load, and vibration.
    this.gx = lerp(this.gx, clamp(car.gLat, -5, 5), damp(dt, 0.09));
    this.gy = lerp(this.gy, clamp(car.gLong, -5, 3), damp(dt, 0.09));
    let sx = 0;
    let sy = 0;
    if (c.shake) {
      const kerb = car.wheels.filter((w) => w.surface !== 'asphalt' && w.surface !== 'runoff').length / 4;
      const t = this.time;
      const amount = (kerb * c.shakeKerb * 0.012 + speed ** 3 * c.shakeSpeed * 0.0028) * saturate(car.speed / 12);
      sx = amount * (Math.sin(t * 91) * 0.6 + Math.sin(t * 57 + 1) * 0.4);
      sy = amount * (Math.sin(t * 113 + 2) * 0.6 + Math.sin(t * 71) * 0.4);
    }

    if (this.mode === 'chase') {
      this.yaw += wrapAngle(p.heading - this.yaw) * damp(dt, 0.11);
      const back = set.back + this.gy * -0.12;
      const y = p.y - CONFIG.chassis.cgHeight;
      const track = car.track;
      const cx = p.x - Math.sin(this.yaw) * back;
      const cz = p.z - Math.cos(this.yaw) * back;
      const at = track.locate(cx, cz, car.pose.index);
      const ground = track.ground(at.s, at.d).y;
      cam.position.set(cx + sx, Math.max(y + set.up, ground + 0.9) + sy, cz);
      cam.rotation.set(set.pitch, this.yaw + Math.PI, 0);
      return;
    }

    this.look = lerp(this.look, clamp(car.yawRate * c.lookIntoCorner, -0.2, 0.2), damp(dt, 0.12));
    const head = this.mode === 'nose' ? 0.25 : 1;
    const local = new THREE.Vector3(
      -this.gx * 0.004 * head + sx,
      set.up + sy,
      -set.back + this.gy * 0.0045 * head,
    );
    // Ride with the chassis, but let the head absorb half of the pitch.
    const cg = CONFIG.chassis.cgHeight;
    local.y -= cg;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.pitch, p.heading, p.roll, 'YXZ'));
    cam.position.copy(local.applyQuaternion(q)).add(new THREE.Vector3(p.x, p.y, p.z));
    cam.rotation.set(set.pitch + p.pitch * 0.75, p.heading + Math.PI + this.look, -p.roll * 0.8 + this.gx * 0.0016 * head);
  }
}
