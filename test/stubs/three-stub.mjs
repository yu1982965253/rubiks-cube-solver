/**
 * three-stub.mjs — three.js 自动桩（供 jsdom UI 测试使用）
 * 用 Proxy 生成任意可链式调用的假对象，仅对少数方法返回真实值。
 */
function makeEl() {
  const doc = globalThis.document;
  if (doc && typeof doc.createElement === 'function') {
    const el = doc.createElement('canvas');
    return el;
  }
  return {
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }),
    appendChild() {},
    clientWidth: 800,
    clientHeight: 600,
  };
}

function stub() {
  const target = function () {};
  return new Proxy(target, {
    get(t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === 'domElement') return makeEl();
      if (p === 'length') return 0;
      return stub();
    },
    set() { return true; },
    apply() { return stub(); },
    construct() { return stub(); },
  });
}

// 需要返回真实行为的特定方法
const realBehaviors = {
  intersectObjects: () => [],
  updateMatrixWorld() {},
};

export const WebGLRenderer = stub;
export const Scene = stub;
export const PerspectiveCamera = stub;
export const OrbitControls = stub;
export const AmbientLight = stub;
export const DirectionalLight = stub;
export const PlaneGeometry = stub;
export const MeshStandardMaterial = stub;
export const MeshBasicMaterial = stub;
export const Mesh = stub;
export const RoundedBoxGeometry = stub;
export const Raycaster = stub;
export const Vector2 = stub;
export const Vector3 = stub;
export const Quaternion = stub;
export const CatmullRomCurve3 = stub;
export const TubeGeometry = stub;
export const ConeGeometry = stub;
export const Color = stub;
export const Group = stub;
export const SRGBColorSpace = 0;
export const ACESFilmicToneMapping = 0;
