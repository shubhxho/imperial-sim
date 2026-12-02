import * as THREE from 'three';
import { roads, Pt } from './osm';

const WALKABLE = new Set(['footway', 'pedestrian', 'path', 'steps', 'service', 'living_street', 'residential', 'unclassified', 'cycleway']);

interface Edge { to: string; len: number }

/** Decorative pedestrians doing a random walk along OSM footways/streets. Not real people or real counts. */
export class Students {
  body: THREE.InstancedMesh; head: THREE.InstancedMesh;
  pos = new Map<string, Pt>(); adj = new Map<string, Edge[]>();
  agents: { a: string; b: string; t: number; speed: number; off: number; phase: number }[] = [];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private e = new THREE.Euler();
  count: number;

  constructor(scene: THREE.Scene, count = 220) {
    for (const r of roads) {
      if (!WALKABLE.has(r.tags.highway) || r.tags.access === 'private') continue;
      for (let i = 0; i < r.nodes.length; i++) this.pos.set(r.nodes[i], r.pts[i]);
      for (let i = 0; i < r.nodes.length - 1; i++) {
        const a = r.nodes[i], b = r.nodes[i + 1];
        const len = Math.hypot(r.pts[i].x - r.pts[i + 1].x, r.pts[i].z - r.pts[i + 1].z);
        if (len < 0.1) continue;
        if (!this.adj.has(a)) this.adj.set(a, []);
        if (!this.adj.has(b)) this.adj.set(b, []);
        this.adj.get(a)!.push({ to: b, len }); this.adj.get(b)!.push({ to: a, len });
      }
    }
    const nodes = [...this.adj.keys()];
    this.count = nodes.length ? count : 0;
    const palette = [0x1f3a68, 0x7a1f2b, 0x2a5a3a, 0x444444, 0xc9a227, 0x3b6ea5, 0x6b3f7a, 0xb5503a, 0xeeeeee, 0x111111];
    const skin = [0xf0c8a0, 0xd8a47a, 0xa8714a, 0x7a4a2b, 0x4b2e1c];
    this.body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.2, 1.05, 8).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), this.count);
    this.head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 8, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), this.count);
    const legs = new THREE.Color(0x222831);
    for (let i = 0; i < this.count; i++) {
      const a = nodes[Math.floor(Math.random() * nodes.length)];
      const nb = this.adj.get(a)!; const b = nb[Math.floor(Math.random() * nb.length)].to;
      this.agents.push({ a, b, t: Math.random(), speed: 1.1 + Math.random() * 0.7, off: (Math.random() - 0.5) * 1.6, phase: Math.random() * 6.28 });
      this.body.setColorAt(i, new THREE.Color(palette[i % palette.length]).lerp(legs, Math.random() * 0.2));
      this.head.setColorAt(i, new THREE.Color(skin[Math.floor(Math.random() * skin.length)]));
    }
    this.body.frustumCulled = false; this.head.frustumCulled = false;
    this.body.castShadow = true;
    scene.add(this.body, this.head);
  }

  update(dt: number, time: number) {
    for (let i = 0; i < this.count; i++) {
      const ag = this.agents[i];
      const A = this.pos.get(ag.a)!, B = this.pos.get(ag.b)!;
      const L = Math.hypot(B.x - A.x, B.z - A.z) || 1;
      ag.t += (ag.speed * dt) / L;
      if (ag.t >= 1) {
        const prev = ag.a; ag.a = ag.b; ag.t = 0;
        const nb = this.adj.get(ag.a)!;
        const opts = nb.filter((n) => n.to !== prev);
        ag.b = (opts.length ? opts[Math.floor(Math.random() * opts.length)] : nb[Math.floor(Math.random() * nb.length)]).to;
      }
      const A2 = this.pos.get(ag.a)!, B2 = this.pos.get(ag.b)!;
      const dx = B2.x - A2.x, dz = B2.z - A2.z, l2 = Math.hypot(dx, dz) || 1;
      const x = A2.x + dx * ag.t + (-dz / l2) * ag.off, z = A2.z + dz * ag.t + (dx / l2) * ag.off;
      const bob = Math.abs(Math.sin(time * 7 * ag.speed + ag.phase)) * 0.07;
      this.e.set(Math.sin(time * 7 * ag.speed + ag.phase) * 0.04, Math.atan2(dx, dz), 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(x, bob, z), this.q, this.s);
      this.body.setMatrixAt(i, this.m); this.head.setMatrixAt(i, this.m);
    }
    this.body.instanceMatrix.needsUpdate = true; this.head.instanceMatrix.needsUpdate = true;
  }
}
