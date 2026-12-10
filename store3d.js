// 🏪 3D 가게: 가게콕핏1의 3D 매장 모델(models/*.glb)로 작은 가게를 꾸미고, 계산대 위 간판에 이번 달 숫자를 띄운다.
// three.js 는 index.html 의 importmap(unpkg)에서 불러온다. 이 화면을 열 때만 받는다.
export async function open3D(el, info) {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js'); // 모델이 meshopt 로 압축돼 있다
  const w = () => el.clientWidth, h = () => el.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w(), h());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#f4f1ec');
  const camera = new THREE.PerspectiveCamera(50, w() / h(), 0.05, 50); camera.position.set(0, 2.3, 3.8);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, -0.6); controls.enableDamping = true; controls.minDistance = 1.5; controls.maxDistance = 6;
  controls.maxPolarAngle = Math.PI * 0.49; controls.minAzimuthAngle = -1.1; controls.maxAzimuthAngle = 1.1;
  scene.add(new THREE.HemisphereLight('#fffdf9', '#b89a6a', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(2, 4, 3); scene.add(sun);
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 });
  const box = (sx, sy, sz, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(c)); m.position.set(x, y, z); scene.add(m); return m; };
  box(6, 0.02, 6, '#eae6df', 0, -0.01, 0);           // 바닥
  box(6, 3, 0.05, '#fffdf9', 0, 1.5, -2.5);          // 뒷벽
  box(0.05, 3, 6, '#f7e9d2', -3, 1.5, 0);            // 옆벽
  box(2.2, 0.95, 0.6, '#1e1c18', 0, 0.475, -0.6);    // 계산대
  box(2.3, 0.04, 0.7, '#b89a6a', 0, 0.97, -0.6);     // 계산대 상판

  // 간판: 이번 달 숫자
  const cv = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 }), g = cv.getContext('2d');
  g.fillStyle = '#1e1c18'; g.fillRect(0, 0, 1024, 512); g.strokeStyle = '#b89a6a'; g.lineWidth = 16; g.strokeRect(8, 8, 1008, 496);
  g.fillStyle = '#f7e9d2'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.fillText(info.title, 512, 100);
  g.font = '48px sans-serif'; info.lines.forEach((t, i) => g.fillText(t, 512, 190 + i * 80));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map: tex })); sign.position.set(0, 2.05, -2.46); scene.add(sign);

  // 모델: 높이(h)에 맞춰 크기를 맞추고 바닥(y)에 내려놓는다
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const put = (n, { h, x, y = 0, z, ry = 0 }) => loader.loadAsync(`models/${n}.glb`).then(gl => {
    const o = gl.scene, b = new THREE.Box3().setFromObject(o), s = h / Math.max(0.001, b.max.y - b.min.y);
    o.scale.setScalar(s); o.rotation.y = ry;
    const b2 = new THREE.Box3().setFromObject(o), c = b2.getCenter(new THREE.Vector3());
    o.position.set(x - c.x, y - b2.min.y, z - c.z); scene.add(o);
  }).catch(e => console.warn('model', n, e));
  await Promise.all([
    put('owner', { h: 1.6, x: 0.55, z: -1.25, ry: 0 }), put('pos', { h: 0.4, x: -0.4, y: 0.99, z: -0.6, ry: 0 }),
    put('cat', { h: 0.3, x: 0.6, y: 0.99, z: -0.55, ry: -0.6 }), put('shelf', { h: 1.9, x: -1.9, z: -2.1 }),
    put('fridge2', { h: 1.8, x: 2.1, z: -2.0 }), put('table', { h: 0.75, x: -1.2, z: 1.2 }), put('safe', { h: 0.6, x: -0.9, z: -1.3 }),
  ]);
  let on = true;
  const loop = () => { if (!on) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); };
  loop();
  const resize = () => { renderer.setSize(w(), h()); camera.aspect = w() / h(); camera.updateProjectionMatrix(); };
  addEventListener('resize', resize);
  return () => { on = false; removeEventListener('resize', resize); controls.dispose(); renderer.dispose(); el.innerHTML = ''; };
}
