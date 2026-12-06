import * as T from "three";
export function createField(canvas: HTMLCanvasElement, positions: Float32Array) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  camera.position.z = 200;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(positions, 3));
  const mat = new T.PointsMaterial({ color: 0xbdd0dc, size: 2.6, sizeAttenuation: false });
  const points = new T.Points(geo, mat);
  scene.add(points);
  return {
    draw(w: number, h: number, scale: number, angle: number, tilt: number, px: number, py: number) {
      renderer.setSize(w, h, false);
      camera.left = -w / (2 * scale);
      camera.right = -camera.left;
      camera.top = h / (2 * scale);
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      points.rotation.order = "XYZ";
      points.rotation.set(tilt, 0, angle);
      points.position.set(px / scale, -py / scale, 0);
      renderer.render(scene, camera);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      renderer.dispose();
    },
  };
}
