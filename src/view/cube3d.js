/**
 * cube3d.js — 基于 Three.js 的魔方 3D 视图
 * 功能：渲染 54 张贴纸 + 27 个块体；贴纸点击涂色（录入）；转动动画（指引）；
 *       方向箭头与高亮提示；错误色块红色脉冲标注。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COLOR_HEX } from '../core/facelets.js';
import { rotationMatrix, applyMatrixToVec, AXIS_SIGN } from '../core/cubeModel.js';

const FACE_NORMALS = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];

function gridToWorld(p) {
  return new THREE.Vector3(p[0] - 1, p[1] - 1, p[2] - 1);
}

export class Cube3D {
  /**
   * @param {HTMLElement} container
   * @param {object} opts { onStickerClick(index), getState() }
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = opts;
    this.animations = [];
    this.badPulse = [];
    this.paintingEnabled = true;

    const w = container.clientWidth || 520;
    const h = container.clientHeight || 520;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
    this.camera.position.set(5.4, 4.3, 6.2);
    this.camera.lookAt(0, 0, 0);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 14;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(6, 10, 8);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-5, 2, -6);
    this.scene.add(fill);

    // 贴纸与块体
    this.stickerMeshes = [];
    const stickerGeo = new THREE.PlaneGeometry(0.8, 0.8);
    for (let i = 0; i < 54; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.02 });
      const mesh = new THREE.Mesh(stickerGeo, mat);
      mesh.userData.faceletIndex = i;
      this.stickerMeshes.push(mesh);
      this.scene.add(mesh);
    }

    this.bodyMeshes = new Map();
    const bodyGeo = new RoundedBoxGeometry(0.92, 0.92, 0.92, 3, 0.07);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.35, metalness: 0.15 });
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) {
      const mesh = new THREE.Mesh(bodyGeo, bodyMat);
      const key = `${x},${y},${z}`;
      mesh.userData.gridKey = key;
      this.bodyMeshes.set(key, mesh);
      this.scene.add(mesh);
    }

    // 箭头与高亮容器
    this.arrowGroup = null;

    // 交互
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._onDown = this._handlePointer.bind(this);
    this.renderer.domElement.addEventListener('pointerdown', this._onDown);

    // 主循环
    this._renderLoop = this._renderLoop.bind(this);
    this._raf = requestAnimationFrame(this._renderLoop);

    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(container);
  }

  _resize() {
    const w = this.container.clientWidth || 520;
    const h = this.container.clientHeight || 520;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _handlePointer(e) {
    if (!this.paintingEnabled) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.stickerMeshes, false);
    if (hits.length > 0) {
      const idx = hits[0].object.userData.faceletIndex;
      if (this.opts.onStickerClick) this.opts.onStickerClick(idx);
    }
  }

  /** 设置单个贴纸的位置/朝向/颜色（facelet 索引） */
  updateSticker(i, pos, normal, color) {
    const mesh = this.stickerMeshes[i];
    const p = gridToWorld(pos);
    mesh.position.copy(p).addScaledVector(
      new THREE.Vector3(normal[0], normal[1], normal[2]), 0.472);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(normal[0], normal[1], normal[2]).normalize());
    mesh.material.color.set(COLOR_HEX[color]);
  }

  /** 从模型同步全部贴纸与块体（无动画） */
  syncFromModel(model) {
    for (let i = 0; i < 54; i++) {
      const fl = model.facelets[i];
      this.updateSticker(i, fl.pos, fl.normal, fl.color);
    }
    for (const [key, mesh] of this.bodyMeshes) {
      const [x, y, z] = key.split(',').map(Number);
      mesh.position.copy(gridToWorld([x, y, z]));
    }
  }

  /** 更新单个块体位置 */
  updateBody(key, pos) {
    const mesh = this.bodyMeshes.get(key);
    if (mesh) mesh.position.copy(gridToWorld(pos));
  }

  /**
   * 带动画地执行一步转动：先把转动应用到 model，再补间受影响贴纸与块体的变换。
   * @returns {Promise<void>}
   */
  animateMove(model, axis, power, { duration = 420, onStart = null } = {}) {
    return new Promise((resolve) => {
      const coordIdx = [1, 0, 2, 1, 0, 2][axis];
      const layer = axis < 3 ? 2 : 0;
      const affected = [];
      for (let i = 0; i < 54; i++) {
        if (model.facelets[i].pos[coordIdx] === layer) affected.push(i);
      }
      // 起始变换
      const starts = affected.map((i) => ({
        i,
        pos: this.stickerMeshes[i].position.clone(),
        quat: this.stickerMeshes[i].quaternion.clone(),
      }));
      const bodyKeys = [];
      const bodyStarts = [];
      for (const [key, mesh] of this.bodyMeshes) {
        const [x, y, z] = key.split(',').map(Number);
        if ([x, y, z][coordIdx] === layer) {
          bodyKeys.push(key);
          bodyStarts.push(mesh.position.clone());
        }
      }
      // 逻辑转动
      model.applyMove(axis, power);
      // 结束变换
      const ends = affected.map((i) => {
        const fl = model.facelets[i];
        const p = gridToWorld(fl.pos).addScaledVector(
          new THREE.Vector3(fl.normal[0], fl.normal[1], fl.normal[2]), 0.472);
        const q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(fl.normal[0], fl.normal[1], fl.normal[2]).normalize());
        return { p, q };
      });
      const bodyEnds = bodyKeys.map((key) => {
        const [x, y, z] = key.split(',').map(Number);
        // 旋转后的位置
        const M = rotationMatrix(axis, AXIS_SIGN[axis] * power * Math.PI / 2);
        const c = applyMatrixToVec(M, [x - 1, y - 1, z - 1]);
        return gridToWorld([Math.round(c[0]) + 1, Math.round(c[1]) + 1, Math.round(c[2]) + 1]);
      });

      if (onStart) onStart();
      this._tween(
        duration,
        (t) => {
          const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
          for (let k = 0; k < affected.length; k++) {
            const mesh = this.stickerMeshes[affected[k]];
            mesh.position.lerpVectors(starts[k].pos, ends[k].p, e);
            mesh.quaternion.slerpQuaternions(starts[k].quat, ends[k].q, e);
          }
          for (let k = 0; k < bodyKeys.length; k++) {
            this.bodyMeshes.get(bodyKeys[k]).position.lerpVectors(bodyStarts[k], bodyEnds[k], e);
          }
        },
        () => {
          // 精确归位
          for (let k = 0; k < affected.length; k++) {
            const fl = model.facelets[affected[k]];
            this.updateSticker(affected[k], fl.pos, fl.normal, fl.color);
          }
          resolve();
        }
      );
    });
  }

  /** 瞬时将贴纸位置归位（撤销演示用） */
  snapFromModel(model) {
    this.syncFromModel(model);
  }

  _tween(duration, step, done) {
    const start = performance.now();
    const anim = {
      update: (now) => {
        const t = Math.min(1, (now - start) / duration);
        step(t);
        if (t >= 1) {
          done();
          return false;
        }
        return true;
      },
    };
    this.animations.push(anim);
  }

  /** 显示该面的转动方向箭头 */
  showArrow(axis, power) {
    this.hideArrow();
    const n = FACE_NORMALS[axis];
    // 面内基向量
    const inPlane = axis === 0 || axis === 3 ? [1, 0, 0]
      : axis === 1 || axis === 4 ? [0, 1, 0]
      : [1, 0, 0];
    const M = rotationMatrix(axis, AXIS_SIGN[axis] * Math.PI / 2);
    const vRaw = applyMatrixToVec(M, inPlane);
    const len = Math.hypot(vRaw[0], vRaw[1], vRaw[2]);
    const v = vRaw.map((x) => x / len);
    const u = inPlane;

    const group = new THREE.Group();
    const planeOffset = 1.74;
    const radius = 1.32;
    let theta0, theta1;
    if (power === 2) { theta0 = -1.0; theta1 = 1.0; }
    else if (power === 1) { theta0 = -1.1; theta1 = 1.1; }
    else { theta0 = 1.1; theta1 = -1.1; }

    const pts = [];
    const SEG = 18;
    for (let s = 0; s <= SEG; s++) {
      const th = theta0 + (theta1 - theta0) * (s / SEG);
      const p = [
        n[0] * planeOffset + radius * (Math.cos(th) * u[0] + Math.sin(th) * v[0]),
        n[1] * planeOffset + radius * (Math.cos(th) * u[1] + Math.sin(th) * v[1]),
        n[2] * planeOffset + radius * (Math.cos(th) * u[2] + Math.sin(th) * v[2]),
      ];
      pts.push(new THREE.Vector3(p[0], p[1], p[2]));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.05, 10, false),
      new THREE.MeshStandardMaterial({
        color: 0xff6d00, emissive: 0xff6d00, emissiveIntensity: 0.55, roughness: 0.35,
      })
    );
    group.add(tube);
    // 箭头头部
    const tangent = new THREE.Vector3().subVectors(pts[SEG], pts[SEG - 1]).normalize();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.34, 16),
      new THREE.MeshStandardMaterial({
        color: 0xff6d00, emissive: 0xff6d00, emissiveIntensity: 0.55, roughness: 0.35,
      })
    );
    cone.position.copy(pts[SEG]).addScaledVector(tangent, 0.16);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    group.add(cone);
    this.scene.add(group);
    this.arrowGroup = group;
  }

  hideArrow() {
    if (this.arrowGroup) {
      this.scene.remove(this.arrowGroup);
      this.arrowGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.arrowGroup = null;
    }
  }

  /** 高亮某个面的 9 张贴纸（演示转动时） */
  highlightFace(face) {
    this.clearHighlight();
    for (let i = face * 9; i < face * 9 + 9; i++) {
      this.stickerMeshes[i].material.emissive.setHex(0x444444);
      this.stickerMeshes[i].material.emissiveIntensity = 0.85;
    }
  }

  clearHighlight() {
    for (let i = 0; i < 54; i++) {
      this.stickerMeshes[i].material.emissive.setHex(0x000000);
      this.stickerMeshes[i].material.emissiveIntensity = 1;
    }
  }

  /** 红色脉冲标注错误贴纸 */
  markBad(faceletIndices) {
    this.clearBad();
    const geo = new THREE.PlaneGeometry(0.86, 0.86);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff2020, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide,
    });
    for (const i of faceletIndices) {
      const mesh = new THREE.Mesh(geo, mat.clone());
      const fl = this._modelFacelet(i);
      if (!fl) continue;
      const p = gridToWorld(fl.pos).addScaledVector(
        new THREE.Vector3(fl.normal[0], fl.normal[1], fl.normal[2]), 0.48);
      mesh.position.copy(p);
      mesh.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(fl.normal[0], fl.normal[1], fl.normal[2]).normalize());
      mesh.userData.baseOpacity = 0.5;
      this.scene.add(mesh);
      this.badPulse.push(mesh);
    }
  }

  setModelForBad(model) {
    this._model = model;
  }

  _modelFacelet(i) {
    return this._model ? this._model.facelets[i] : null;
  }

  clearBad() {
    for (const mesh of this.badPulse) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.badPulse = [];
  }

  _renderLoop(now) {
    // 统一使用 performance.now() 作为动画时钟（与 rAF 时间戳同源但更稳）
    this.animations = this.animations.filter((a) => a.update(performance.now()));
    // 错误标注脉冲
    const t = performance.now() / 600;
    for (const mesh of this.badPulse) {
      mesh.material.opacity = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * Math.PI * 2));
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._raf = requestAnimationFrame(this._renderLoop);
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this._resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this._onDown);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
