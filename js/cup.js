// A paper cup with a liquid surface that rises as it fills, a colour mixed from what went in,
// floating ice, and a foam top with latte art. The cup wall is opaque, so only the liquid's top
// disc needs drawing: it is placed at the fill height and sized to the cup's inner radius there.

import * as THREE from 'three';

export const CUP_H = 0.115, CUP_R0 = 0.028, CUP_R1 = 0.043, CUP_ML = 360;
const innerR = (h) => CUP_R0 + (CUP_R1 - CUP_R0) * (h / CUP_H) - 0.0025;

let shared = null;
function sharedAssets() {
  if (shared) return shared;
  const pts = [];
  pts.push(new THREE.Vector2(0, 0.002));
  pts.push(new THREE.Vector2(CUP_R0, 0.002));
  pts.push(new THREE.Vector2(CUP_R0 + 0.0005, 0));
  for (let i = 0; i <= 8; i++) { const h = (i / 8) * CUP_H; pts.push(new THREE.Vector2(CUP_R0 + (CUP_R1 - CUP_R0) * (h / CUP_H), h)); }
  const body = new THREE.LatheGeometry(pts, 40);
  const sleevePts = [];
  for (let i = 0; i <= 4; i++) { const h = 0.035 + (i / 4) * 0.045; sleevePts.push(new THREE.Vector2(CUP_R0 + (CUP_R1 - CUP_R0) * (h / CUP_H) + 0.0012, h)); }
  const sleeve = new THREE.LatheGeometry(sleevePts, 40);
  const rim = new THREE.TorusGeometry(CUP_R1, 0.0018, 6, 40).rotateX(Math.PI / 2).translate(0, CUP_H, 0);
  // latte art: a rosetta drawn once
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a5530'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#f4e9da';
  g.beginPath(); g.ellipse(128, 70, 34, 26, 0, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 6; i++) {
    const y = 100 + i * 20, w = 70 - i * 9;
    g.beginPath(); g.ellipse(128, y, w, 11, 0, Math.PI, Math.PI * 2); g.lineWidth = 9; g.strokeStyle = '#f4e9da'; g.stroke();
  }
  g.fillRect(125, 60, 6, 150);
  const art = new THREE.CanvasTexture(c);
  art.colorSpace = THREE.SRGBColorSpace;
  shared = {
    body, sleeve, rim, art,
    paper: new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 0.55, side: THREE.DoubleSide }),
    kraft: new THREE.MeshStandardMaterial({ color: 0xa8794a, roughness: 0.85 }),
    disc: new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
    ice: new THREE.BoxGeometry(0.018, 0.016, 0.018),
    iceMat: new THREE.MeshStandardMaterial({ color: 0xe8f6ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.8 }),
  };
  return shared;
}

let nextId = 1;

export class Cup {
  constructor(scene) {
    const A = sharedAssets();
    this.id = nextId++;
    this.group = new THREE.Group();
    const body = new THREE.Mesh(A.body, A.paper); body.castShadow = body.receiveShadow = true;
    const sleeve = new THREE.Mesh(A.sleeve, A.kraft); sleeve.castShadow = true;
    const rim = new THREE.Mesh(A.rim, A.paper);
    this.liquidMat = new THREE.MeshStandardMaterial({ color: 0x3b1d0e, roughness: 0.25, metalness: 0, alphaMap: null });
    this.liquid = new THREE.Mesh(A.disc, this.liquidMat);
    this.liquid.visible = false;
    this.group.add(body, sleeve, rim, this.liquid);
    this.ice = [];
    this.ml = 0;
    this.rgb = [0, 0, 0];
    this.weight = 0;
    this.foam = 0;
    this.art = false;
    this.temp = 20;
    this.drink = null;
    this.label = 'cup';
    scene.add(this.group);
  }

  /** Pour `ml` of an ingredient ({ mix: [r,g,b], weight, temp }) into the cup. */
  pour(ing, ml) {
    if (ml <= 0) return;
    const w = ml * (ing.strength || 1);
    for (let i = 0; i < 3; i++) this.rgb[i] = (this.rgb[i] * this.weight + ing.mix[i] * w) / (this.weight + w);
    this.temp = (this.temp * this.ml + (ing.temp ?? 20) * ml) / (this.ml + ml || 1);
    this.weight += w;
    this.ml += ml;
    this.refresh();
  }

  addIce(n = 1) {
    const A = sharedAssets();
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(A.ice, A.iceMat);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const a = Math.random() * Math.PI * 2, rr = Math.random() * 0.018;
      m.userData.xz = [Math.cos(a) * rr, Math.sin(a) * rr];
      this.group.add(m);
      this.ice.push(m);
    }
    this.temp = Math.min(this.temp, 2);
    this.refresh();
  }

  get fillH() { return 0.006 + Math.min(1, this.ml / CUP_ML) * (CUP_H - 0.016); }
  get fillPct() { return Math.round((this.ml / (CUP_ML * 0.92)) * 100); }

  refresh() {
    const h = this.fillH;
    this.liquid.visible = this.ml > 0.5;
    this.liquid.position.y = h;
    const r = innerR(h);
    this.liquid.scale.set(r, 1, r);
    const f = this.foam;
    const c = this.liquidMat.color;
    if (this.art) c.setRGB(1, 1, 1);
    else c.setRGB(this.rgb[0] + (0.93 - this.rgb[0]) * f * 0.85, this.rgb[1] + (0.88 - this.rgb[1]) * f * 0.85, this.rgb[2] + (0.8 - this.rgb[2]) * f * 0.85, THREE.SRGBColorSpace);
    this.liquidMat.roughness = 0.2 + f * 0.6;
    if (this.art && !this.liquidMat.map) {
      // crema with a milk-foam rosetta, drawn in final colours
      this.liquidMat.map = sharedAssets().art;
      this.liquidMat.color.setRGB(1, 1, 1);
      this.liquidMat.needsUpdate = true;
      this.artTone = true;
    }
    // ice cubes bob at the surface, stacked under it when the cup is nearly empty
    this.ice.forEach((m, i) => {
      const [x, z] = m.userData.xz;
      m.position.set(x, Math.max(0.012 + (i % 3) * 0.012, h - 0.004 - (i % 2) * 0.006), z);
    });
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.liquidMat.dispose();
  }
}
