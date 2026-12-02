/* MoDPA network browser: layout of a network view. No DOM access.

   The layout works on units. A unit is a site, a box with the sites of one protein, or a whole protein
   when proteins are collapsed. With sites grouped by protein, every protein with two or more sites to draw
   gets a box, whatever their number. Units are placed by the fCoSE force layout on a backbone of the
   strongest links, so that weak links do not pull everything into one ball. Units that overlap are then
   moved apart, and the sites of a box are placed inside it, each on the side of its partners. Sites without
   any association in view take no part in the layout: they are counted on a button under the network,
   unless the user asks to draw them. */
(function () {
  "use strict";

  const M = window.MoDPA;
  if (!M || !M.D) return;
  const { N } = M;
  const T0 = Math.floor(M.D.meta.minScore * 100) / 100;

  const SPACING = 46; // distance between neighboring sites of a box, top to bottom
  const WIDE = 1.7; // and sideways, as a multiple: a label with the protein name is much wider than it is tall
  const CIRCLE = 30; // room for the circle of a site, with its border
  const LETTER = 5; // width of one character of a site label
  const TOP_LINKS = 3; // strongest links of each unit that shape the layout
  const CROWD = 0.5; // overlapping pairs per unit above which a layout counts as crowded
  const GROW = 1.03, STEPS = 80; // growth of a crowded layout in one step, and the largest number of steps: tenfold in all
  const ROUNDS = 300; // at most, to move overlapping units apart
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const add = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };

  // Positions of k sites inside a box, relative to its center and from the inside out: a ring for up to
  // six sites and a sunflower spiral for more, both stretched sideways. Neither arrangement shows rows.
  function slots(k) {
    if (k === 1) return [{ x: 0, y: 0 }];
    if (k <= 6) {
      const rho = SPACING / (2 * Math.sin(Math.PI / k));
      return Array.from({ length: k }, (_, j) => {
        const a = -Math.PI / 2 + (2 * Math.PI * j) / k;
        return { x: WIDE * rho * Math.cos(a), y: rho * Math.sin(a) };
      });
    }
    const c = SPACING * 0.6;
    return Array.from({ length: k }, (_, j) => ({ x: WIDE * c * Math.sqrt(j + 0.5) * Math.cos(j * GOLDEN), y: c * Math.sqrt(j + 0.5) * Math.sin(j * GOLDEN) }));
  }
  const extent = (k) => Math.max(...slots(k).map((p) => Math.hypot(p.x, p.y)));
  // Half the width and half the height that the sites of a box span.
  const span = (k) => slots(k).reduce((m, p) => ({ x: Math.max(m.x, Math.abs(p.x)), y: Math.max(m.y, Math.abs(p.y)) }), { x: 0, y: 0 });

  // The units of a view and the links between them. Every unit has room for its labels, whether they are shown
  // or not, so that showing them never puts one unit on top of another.
  // o: { group, collapse, loose (draw unconnected sites) }
  // Returns { collapse, units: [{ id, acc, box, members, w, h }], unitOf: Map site -> unit, links: [{ a, b, n, s, rank, len }],
  //           network: whether the view has any association to draw,
  //           unconnected: sites (or accessions, when collapsed) without any association in view,
  //           rest: those of them that are not drawn, edgesOf: Map site -> edges in view }.
  // Without any association in view there is no network to keep clear, and everything is drawn.
  function plan(view, o) {
    const edgesOf = new Map();
    for (const e of view.edges) { add(edgesOf, e.a, e); add(edgesOf, e.b, e); }
    const sites = [...view.nodes], units = [], unitOf = new Map();
    let rest = [], unconnected = [], network = false;
    const byAcc = (list) => { const m = new Map(); for (const i of list) add(m, N[i].acc, i); return m; };
    if (o.collapse) {
      const linked = new Set();
      for (const e of view.edges) if (!e.intra) { linked.add(N[e.a].acc); linked.add(N[e.b].acc); }
      network = linked.size > 0;
      const bundle = network && !o.loose;
      for (const [acc, members] of byAcc(sites)) {
        if (!linked.has(acc)) unconnected.push(acc);
        if (bundle && !linked.has(acc)) { rest.push(acc); continue; }
        const size = Math.min(56, 22 + 6 * Math.sqrt(members.length - 1));
        for (const i of members) unitOf.set(i, units.length);
        units.push({ id: "P:" + acc, acc, members, size, w: Math.max(size, 54) + 8, h: size + 20 });
      }
    } else {
      network = view.edges.length > 0;
      const bundle = network && !o.loose;
      unconnected = sites.filter((i) => !edgesOf.has(i));
      if (bundle) rest = unconnected;
      // The space a single site takes: its circle at least, and more for its label. In large views it takes less,
      // as no label is readable at the zoom that shows the whole network.
      const foot = Math.max(CIRCLE, Math.min(46, 54 - sites.length / 25));
      for (const [acc, members] of byAcc(bundle ? sites.filter((i) => edgesOf.has(i)) : sites)) {
        if (o.group && members.length >= 2) {
          // The rectangle that the box covers on screen, and a few pixels around it: the sites, the widest label
          // at either side, the padding of the box, and the name of the protein on top.
          const half = span(members.length);
          const label = LETTER * Math.max(...members.map((i) => M.fullLabel(N[i]).length));
          for (const i of members) unitOf.set(i, units.length);
          units.push({ id: "p:" + acc, acc, box: true, members, w: 2 * half.x + label + 40, h: 2 * half.y + 84 });
        } else {
          for (const i of members) {
            unitOf.set(i, units.length);
            units.push({ id: "n" + i, acc, members: [i], w: foot, h: Math.max(0.8 * foot, CIRCLE) });
          }
        }
      }
    }
    // One link per pair of units: the number of associations between them and the best score.
    const pairs = new Map();
    for (const e of view.edges) {
      const a = unitOf.get(e.a), b = unitOf.get(e.b);
      if (a === undefined || b === undefined || a === b) continue;
      const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * units.length + hi, l = pairs.get(key);
      if (l) { l.n++; if (e.s > l.s) l.s = e.s; } else pairs.set(key, { a: lo, b: hi, n: 1, s: e.s });
    }
    const links = [...pairs.values()];
    // A strong link is short. rank orders the links for the backbone.
    for (const l of links) { l.rank = l.s + 1e-4 * Math.min(l.n, 99); l.len = 30 + 50 * (1 - (l.s - T0) / (1 - T0)); }
    return { collapse: !!o.collapse, units, unitOf, links, network, unconnected, rest, edgesOf };
  }

  // The links that shape a layout: a maximum spanning forest, which keeps every connected component in one
  // piece, and the TOP_LINKS strongest links of every unit. All other links are drawn but do not pull.
  function backbone(count, links) {
    const root = Array.from({ length: count }, (_, i) => i), seen = new Array(count).fill(0), keep = [];
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (const l of links.slice().sort((x, y) => y.rank - x.rank)) {
      const ra = find(l.a), rb = find(l.b), top = seen[l.a] < TOP_LINKS || seen[l.b] < TOP_LINKS;
      if (ra !== rb) root[ra] = rb;
      if (ra !== rb || top) keep.push(l);
      seen[l.a]++;
      seen[l.b]++;
    }
    return keep;
  }

  // Layouts start from random positions. A fixed seed gives the same picture for the same view, also to
  // someone who opens a shared link.
  function seeded(seed, run) {
    const random = Math.random;
    let s = seed >>> 0;
    Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    try { return run(); } finally { Math.random = random; }
  }

  // Positions of the units: [{ x, y }], in the order of the units. units: [{ w, h }], links: [{ a, b, rank, len }].
  function force(units, links, seed) {
    if (units.length < 2) return units.map(() => ({ x: 0, y: 0 }));
    const els = units.map((u, k) => ({ data: { id: "u" + k, w: u.w, h: u.h } }))
      .concat(backbone(units.length, links).map((l, k) => ({ data: { id: "l" + k, source: "u" + l.a, target: "u" + l.b, len: l.len } })));
    const g = cytoscape({ headless: true, styleEnabled: true, elements: els,
      style: [{ selector: "node", style: { width: "data(w)", height: "data(h)", shape: "rectangle" } }] });
    const fcose = typeof cytoscapeFcose !== "undefined";
    // "proof" runs the full force layout after the spectral start. The spectral start alone ("draft") strings
    // dense groups along lines, so it is never used.
    const options = fcose
      ? { name: "fcose", quality: units.length > 500 ? "default" : "proof", randomize: true, animate: false, fit: false,
        nodeDimensionsIncludeLabels: false, uniformNodeDimensions: false, packComponents: false, tile: false,
        nodeRepulsion: 9000, idealEdgeLength: (e) => e.data("len"), edgeElasticity: 0.45, gravity: 0.3, gravityRange: 3.8,
        numIter: 2500, nodeSeparation: 80 }
      : { name: "cose", animate: false, fit: false, randomize: true, nodeRepulsion: 9000, idealEdgeLength: (e) => e.data("len") };
    seeded(seed, () => g.layout(options).run());
    const pos = units.map((u, k) => { const p = g.getElementById("u" + k).position(); return { x: p.x, y: p.y }; });
    g.destroy();
    return pos;
  }

  // Moves overlapping units apart: [{ x, y }], in the order of the units. The force layout leaves many units on
  // top of each other in a dense view. A crowded layout first grows as a whole, which keeps its shape. Units
  // that then still overlap move apart along the line between their centers: moving along x or y would line
  // them up in rows and columns. Two units without a box count as ellipses. A box counts as the rectangle that
  // is drawn, so that no site lies inside the box of another protein and no two boxes overlap. Of a box and its
  // neighbor, the one with fewer sites moves most.
  function separate(units, pos) {
    const boxes = [], singles = [];
    units.forEach((u, i) => (u.box ? boxes : singles).push(i));
    const out = pos.map((p) => ({ x: p.x, y: p.y }));
    let steps = 0;
    const grow = () => { steps++; for (const p of out) { p.x *= GROW; p.y *= GROW; } };
    const size = Math.max(1, ...singles.map((i) => Math.max(units[i].w, units[i].h)));
    const at = (x, y) => Math.floor(x / size) * 65536 + Math.floor(y / size);
    // Counts the pairs of units that overlap, and moves each pair apart unless it only counts.
    const sweep = (move) => {
      let hits = 0;
      const grid = new Map();
      for (const i of singles) add(grid, at(out[i].x, out[i].y), i);
      for (const i of singles) {
        const p = out[i];
        for (let gx = -size; gx <= size; gx += size) for (let gy = -size; gy <= size; gy += size) {
          for (const j of grid.get(at(p.x + gx, p.y + gy)) || []) {
            if (j <= i) continue;
            const q = out[j], w = (units[i].w + units[j].w) / 2, h = (units[i].h + units[j].h) / 2;
            let dx = q.x - p.x, dy = q.y - p.y, here = 1;
            if (Math.hypot(dx / w, dy / h) >= 1) continue; // the ellipses do not overlap
            hits++;
            if (!move) continue;
            if (Math.abs(dx) + Math.abs(dy) < 1e-6) { dx = Math.cos(i + j * GOLDEN); dy = Math.sin(i + j * GOLDEN); here = 0; } // same spot: any direction
            const t = (1.02 / Math.hypot(dx / w, dy / h) - here) / 2; // to where the ellipses touch, in steps of (dx, dy): half each
            p.x -= dx * t; p.y -= dy * t;
            q.x += dx * t; q.y += dy * t;
          }
        }
      }
      for (const i of boxes) {
        const p = out[i], u = units[i];
        for (let j = 0; j < units.length; j++) {
          const v = units[j];
          if (j === i || (v.box && j < i)) continue;
          const q = out[j], w = (u.w + v.w) / 2, h = (u.h + v.h) / 2;
          let dx = q.x - p.x, dy = q.y - p.y, here = 1;
          if (Math.abs(dx) >= w || Math.abs(dy) >= h) continue; // the rectangles do not overlap
          hits++;
          if (!move) continue;
          if (Math.abs(dx) + Math.abs(dy) < 1e-6) { dx = Math.cos(i + j * GOLDEN); dy = Math.sin(i + j * GOLDEN); here = 0; }
          // Two boxes move until their rectangles touch. A site moves on to the distance of the corners of the box
          // in its direction: sites that leave a box through the same side would otherwise form a row along it.
          const t = (v.box ? Math.min((w + 1) / Math.abs(dx), (h + 1) / Math.abs(dy)) : 1.01 * Math.SQRT2 / Math.hypot(dx / w, dy / h)) - here;
          const part = u.members.length / (u.members.length + v.members.length); // of the way: for the other unit
          p.x -= dx * t * (1 - part); p.y -= dy * t * (1 - part);
          q.x += dx * t * part; q.y += dy * t * part;
        }
      }
      return hits;
    };
    while (steps < STEPS && sweep(false) > CROWD * units.length) grow();
    for (let round = 0; round < ROUNDS; round++) {
      const hits = sweep(true);
      if (!hits) break;
      // Where moving does not get rid of the overlaps, the layout grows again: the later the round, the sooner.
      if (steps < STEPS && hits * (round + 1) > units.length) grow();
    }
    return out;
  }

  // Moves the connected components next to each other: the largest stays in the middle, and every other one
  // takes the first free place on a sunflower spiral around it. The force layout alone leaves wide gaps between
  // components. Free means free of units and of links, so that a small component never lies across the lines of
  // another. The spiral has no rows or columns, so equal components, such as single sites, never line up.
  const CELL = 20, MARGIN = 8;
  const cell = (x, y) => (Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(y / CELL) + 4096);
  function pack(units, links, pos) {
    const root = units.map((_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (const l of links) root[find(l.a)] = find(l.b);
    const groups = new Map(), linksOf = new Map();
    units.forEach((_, i) => add(groups, find(i), i));
    if (groups.size < 2) return pos;
    for (const l of links) add(linksOf, find(l.a), l);
    const comps = [...groups].map(([r, members]) => {
      const xs = members.map((i) => pos[i].x), ys = members.map((i) => pos[i].y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const reach = Math.max(...members.map((i) => Math.hypot(pos[i].x - cx, pos[i].y - cy) + Math.hypot(units[i].w, units[i].h) / 2));
      return { members, links: linksOf.get(r) || [], cx, cy, reach };
    }).sort((x, y) => y.members.length - x.members.length || y.reach - x.reach || x.members[0] - y.members[0]);
    // Calls visit for every cell under a component whose middle is at (ox, oy), until visit returns false.
    const cover = (c, ox, oy, visit) => {
      for (const i of c.members) {
        const x = pos[i].x - c.cx + ox, y = pos[i].y - c.cy + oy, w = units[i].w / 2 + MARGIN, h = units[i].h / 2 + MARGIN;
        for (let u = x - w; u < x + w + CELL; u += CELL) for (let v = y - h; v < y + h + CELL; v += CELL) {
          if (!visit(cell(Math.min(u, x + w), Math.min(v, y + h)))) return false;
        }
      }
      for (const l of c.links) {
        const x = pos[l.a].x - c.cx + ox, y = pos[l.a].y - c.cy + oy, dx = pos[l.b].x - pos[l.a].x, dy = pos[l.b].y - pos[l.a].y;
        const steps = Math.ceil(Math.hypot(dx, dy) / (CELL / 2));
        for (let t = 1; t < steps; t++) if (!visit(cell(x + (dx * t) / steps, y + (dy * t) / steps))) return false;
      }
      return true;
    };
    const taken = new Set(), out = pos.slice(), resume = new Map();
    for (const c of comps) {
      // Candidate places lie closer together for small components. Equal single units continue where the last one fit.
      const step = Math.max(8, Math.min(40, c.reach / 3));
      const shape = c.members.length === 1 ? `${units[c.members[0]].w}x${units[c.members[0]].h}` : "";
      let k = shape && resume.has(shape) ? resume.get(shape) : 0, x = 0, y = 0;
      for (; ; k++) {
        x = step * Math.sqrt(k) * Math.cos(k * GOLDEN);
        y = step * Math.sqrt(k) * Math.sin(k * GOLDEN);
        if (cover(c, x, y, (key) => !taken.has(key))) break;
      }
      if (shape) resume.set(shape, k + 1);
      cover(c, x, y, (key) => taken.add(key));
      for (const i of c.members) out[i] = { x: pos[i].x - c.cx + x, y: pos[i].y - c.cy + y };
    }
    return out;
  }

  // Positions of the sites: Map site -> { x, y }. A site of a box takes the free slot that lies farthest in
  // the direction of its partners outside the box; a site without such partners takes an inner slot.
  function place(p, pos) {
    const out = new Map();
    p.units.forEach((u, k) => {
      const c = pos[k];
      if (!u.box) { for (const i of u.members) out.set(i, { x: c.x, y: c.y }); return; }
      const free = slots(u.members.length);
      const pulls = u.members.map((i) => {
        let x = 0, y = 0;
        for (const e of p.edgesOf.get(i) || []) {
          const other = p.unitOf.get(e.a === i ? e.b : e.a);
          if (other === k) continue;
          const dx = pos[other].x - c.x, dy = pos[other].y - c.y, d = Math.hypot(dx, dy) || 1;
          x += dx / d;
          y += dy / d;
        }
        return { i, x, y, m: Math.hypot(x, y) };
      }).sort((a, b) => b.m - a.m || N[a.i].pos - N[b.i].pos);
      for (const s of pulls) {
        let best = 0, value = -Infinity;
        free.forEach((f, q) => {
          const v = s.m ? (f.x * s.x + f.y * s.y) / s.m : -Math.hypot(f.x, f.y);
          if (v > value) { value = v; best = q; }
        });
        const f = free.splice(best, 1)[0];
        out.set(s.i, { x: c.x + f.x, y: c.y + f.y });
      }
    });
    return out;
  }

  // Positions of the units of a view or of any other set of units and links: force layout, no overlaps, packed.
  const arrange = (units, links, seed) => pack(units, links, separate(units, force(units, links, seed)));

  M.layout = { SPACING, slots, extent, plan, backbone, seeded, force, separate, pack, arrange, place };
})();
