/* Let it Snow — first-person 3D shop and slope. */
(function () {
  "use strict";

  function create(canvas) {
    const THREE = window.THREE;
    if (!THREE || !canvas) return null;

    const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ecaf0);
    scene.fog = new THREE.Fog(0xc5e4f6, 22, 78);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 120);
    const clock = { t: 0, name: "" };

    const wood = woodTexture("#c49a6c", "#6a3e24", "#e7c39a");
    const woodDark = woodTexture("#7a4a2c", "#3e2416", "#c48a55");
    const snow = snowTexture();

    function mat(color, extra) {
      const o = extra || {};
      return new THREE.MeshStandardMaterial(Object.assign({
        color: color,
        roughness: 0.78,
        metalness: 0.02,
      }, o));
    }

    const floorMat = mat(0xffffff, { map: wood, roughness: 0.62 });
    const wallMat = mat(0xffffff, { map: woodDark, roughness: 0.7 });
    const counterMat = mat(0xffffff, { map: wood, roughness: 0.5 });
    const snowMat = mat(0xffffff, { map: snow, roughness: 0.92 });
    const pineMat = mat(0x1f4d34, { roughness: 0.9 });
    const rockMat = mat(0xd7e4ee, { roughness: 0.85 });

    const sun = new THREE.DirectionalLight(0xfff6e4, 3.2);
    sun.position.set(-8, 14, -6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 40;
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0xd7eeff, 0xc4a574, 1.15));

    const lampA = new THREE.PointLight(0xffb15a, 46, 9, 2);
    lampA.position.set(-1.4, 2.55, 3.2);
    scene.add(lampA);
    const lampB = new THREE.PointLight(0xffc98a, 36, 8, 2);
    lampB.position.set(1.8, 2.5, 2.2);
    scene.add(lampB);

    addBox(0, -0.05, -18, 80, 0.1, 70, snowMat, false);
    addBox(0, 0.02, 3.1, 7.2, 0.06, 6.2, floorMat, true);

    // Walls with a big front window facing the slope.
    addBox(0, 2.85, 3.1, 7.4, 0.16, 6.4, wallMat, true);
    addBox(-3.55, 1.5, 3.1, 0.18, 3, 6.2, wallMat, true);
    addBox(3.55, 1.5, 3.1, 0.18, 3, 6.2, wallMat, true);
    addBox(0, 1.5, 6.15, 7.2, 3, 0.18, wallMat, true);
    addBox(0, 0.42, 0.05, 7.2, 0.84, 0.16, wallMat, true);
    addBox(0, 2.72, 0.05, 7.2, 0.56, 0.16, wallMat, true);
    addBox(-2.85, 1.65, 0.05, 1.15, 1.7, 0.16, wallMat, true);
    addBox(2.85, 1.65, 0.05, 1.15, 1.7, 0.16, wallMat, true);
    mullion(0, 1.65, 0.08, 0.06, 1.62, 0.08);
    mullion(-1.1, 1.65, 0.08, 0.05, 1.62, 0.08);
    mullion(1.1, 1.65, 0.08, 0.05, 1.62, 0.08);
    mullion(0, 1.65, 0.08, 4.4, 0.06, 0.08);

    for (let i = -3; i <= 3; i++) {
      addBox(i * 1.05, 2.78, 3.1, 0.12, 0.16, 6.2, mat(0x5c3824), false);
    }

    // Counter, close to the camera.
    const counter = addBox(0, 0.92, 4.35, 4.6, 0.1, 0.85, counterMat, true);
    addBox(0, 0.48, 4.55, 4.5, 0.8, 0.12, wallMat, true);
    counter.name = "counter";

    const sign = signMesh("Прокат");
    sign.position.set(0, 1.12, 3.95);
    scene.add(sign);

    bulb(-1.4, 2.45, 3.2);
    bulb(1.8, 2.4, 2.2);

    skiRack(-3.15, 1.15, 2.4);
    helmetShelves(3.2, 2.15);
    benchPerson(-2.15, 2.55);
    rackPerson(-2.55, 1.55);

    const guest = makePerson(0xc4473a, false);
    guest.position.set(0.35, 0, 3.15);
    guest.rotation.y = Math.PI;
    guest.userData.kind = "guest";
    guest.visible = false;
    scene.add(guest);

    // Exterior: mountains, trees, chairlift, shop-facing snow.
    mountain(-10, -42, 16, 9);
    mountain(2, -48, 22, 12);
    mountain(16, -40, 14, 8);
    for (let i = 0; i < 9; i++) pine(-8 + (i % 5) * 3.4, -6 - i * 1.7, 0.7 + (i % 3) * 0.25);

    const lift = new THREE.Group();
    lift.userData.kind = "lift";
    tower(lift, 1.6, -7);
    tower(lift, 1.6, -26);
    const cable = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.04, 20),
      mat(0x2a3138, { metalness: 0.4, roughness: 0.4 })
    );
    cable.position.set(1.6, 3.35, -16);
    lift.add(cable);
    for (let i = 0; i < 6; i++) chair(lift, 1.6, -8 - i * 3.1);
    scene.add(lift);

    const sled = snowmobile();
    sled.position.set(-5.4, 0, -1.1);
    sled.rotation.y = 0.5;
    scene.add(sled);

    const shopHit = addBox(0, 1.6, -0.2, 7.6, 3.2, 0.2, mat(0x6b4032), false);
    shopHit.userData.kind = "shop";
    shopHit.material.transparent = true;
    shopHit.material.opacity = 0;
    shopHit.material.depthWrite = false;

    const injuredRoot = new THREE.Group();
    scene.add(injuredRoot);

    const flakes = snowPoints();
    scene.add(flakes);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const look = new THREE.Vector3();
    const cams = {
      counter: { p: [0.05, 1.58, 5.15], t: [0.05, 1.42, -2] },
      groomer: { p: [-6.3, 1.72, 0.4], t: [0.4, 1.3, -8] },
      lift: { p: [0.2, 1.7, -4.2], t: [1.6, 2.4, -20] },
      driveUp: { p: [-5.15, 1.85, -1.35], t: [1.2, 2.1, -18] },
      driveDown: { p: [-5.15, 1.85, -1.35], t: [0.2, 1.5, 4] },
    };

    function frame(opts) {
      clock.t += 0.016;
      const mode = opts.mode || "counter";
      const key = mode === "drive" ? (opts.driveDir < 0 ? "driveDown" : "driveUp") : mode;
      const cam = cams[key] || cams.counter;
      camera.position.set(cam.p[0], cam.p[1], cam.p[2]);
      look.set(cam.t[0], cam.t[1], cam.t[2]);
      camera.lookAt(look);
      guest.visible = opts.phase === "open" && opts.queue > 0;
      const label = (opts.name || "Прокат").trim() || "Прокат";
      if (label !== clock.name) {
        clock.name = label;
        sign.material.map = textTex(label);
        sign.material.map.colorSpace = THREE.SRGBColorSpace;
        sign.material.needsUpdate = true;
      }
      sled.traverse(function (o) {
        if (o.userData.body) o.material.color.set(opts.machine ? 0xd5e4ef : 0xd4652a);
      });
      syncInjured(opts.injuries || []);
      const pos = flakes.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - 0.02;
        if (y < 0.2) y = 6;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
      renderer.render(scene, camera);
    }

    function pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(scene.children, true);
      for (let i = 0; i < hits.length; i++) {
        let o = hits[i].object;
        while (o) {
          if (o.userData && o.userData.kind) return { kind: o.userData.kind, id: o.userData.id };
          o = o.parent;
        }
      }
      return null;
    }

    function resize(cssW, cssH) {
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(cssW, cssH, false);
      camera.aspect = cssW / Math.max(1, cssH);
      camera.updateProjectionMatrix();
    }

    function addBox(x, y, z, w, h, d, material, shadow) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = !!shadow;
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    }

    function mullion(x, y, z, w, h, d) {
      addBox(x, y, z, w, h, d, mat(0x4a2c1c), false);
    }

    function bulb(x, y, z) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0xffe0a8, emissive: 0xffb15a, emissiveIntensity: 2, roughness: 0.4 })
      );
      mesh.position.set(x, y, z);
      scene.add(mesh);
      addBox(x, y + 0.12, z, 0.02, 0.18, 0.02, mat(0x2a211c), false);
    }

    function skiRack(x, y, z) {
      addBox(x, 0.15, z, 0.5, 0.08, 1.4, mat(0x4a2c1c), true);
      addBox(x, 1.15, z, 0.08, 1.7, 0.08, mat(0x3a241c), true);
      const colors = [0x2f6fad, 0xc4374a, 0xf4f0e6, 0x1f4d6e, 0xe23e57, 0x234e8a];
      for (let i = 0; i < colors.length; i++) {
        const ski = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 1.35, 0.08),
          mat(colors[i], { roughness: 0.35 })
        );
        ski.position.set(x + 0.12, 1.15, z - 0.55 + i * 0.2);
        ski.rotation.z = -0.08;
        ski.castShadow = true;
        scene.add(ski);
      }
    }

    function helmetShelves(x, z) {
      const colors = [0xf7f4ee, 0xc4374a, 0x1d3557, 0xe07a2f, 0x22262c, 0xf2f2f2];
      for (let row = 0; row < 3; row++) {
        addBox(x, 0.85 + row * 0.48, z, 0.42, 0.05, 1.5, mat(0x5c3a2c), true);
        for (let i = 0; i < 2; i++) {
          const helm = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 18, 14),
            mat(colors[row * 2 + i], { roughness: 0.35 })
          );
          helm.scale.y = 0.82;
          helm.position.set(x - 0.02, 1.02 + row * 0.48, z - 0.28 + i * 0.5);
          helm.castShadow = true;
          scene.add(helm);
        }
      }
    }

    function benchPerson(x, z) {
      addBox(x, 0.42, z, 1.1, 0.08, 0.42, mat(0x6b4032), true);
      addBox(x - 0.42, 0.22, z, 0.08, 0.4, 0.36, mat(0x3a241c), false);
      addBox(x + 0.42, 0.22, z, 0.08, 0.4, 0.36, mat(0x3a241c), false);
      const person = makePerson(0x2f5f93, true);
      person.position.set(x, 0, z - 0.02);
      scene.add(person);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), mat(0x2a211c));
      boot.position.set(x + 0.28, 0.08, z + 0.2);
      scene.add(boot);
    }

    function rackPerson(x, z) {
      const person = makePerson(0x3d6b4f, false);
      person.position.set(x, 0, z);
      person.rotation.y = -0.8;
      scene.add(person);
      const held = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.2, 0.08), mat(0x2f6fad, { roughness: 0.35 }));
      held.position.set(x + 0.22, 1.15, z + 0.05);
      held.rotation.z = 0.15;
      scene.add(held);
    }

    function makePerson(color, sitting) {
      const g = new THREE.Group();
      const cloth = mat(color, { roughness: 0.8 });
      const skin = mat(0xf0c2a8, { roughness: 0.55 });
      const pants = mat(0x2c333c, { roughness: 0.85 });
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), skin);
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.2), cloth);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.12, sitting ? 0.28 : 0.72, 0.12), pants);
      const legR = legL.clone();
      if (sitting) {
        head.position.set(0, 1.18, 0);
        torso.position.set(0, 0.86, 0);
        legL.position.set(-0.1, 0.58, 0.16);
        legR.position.set(0.1, 0.58, 0.16);
        legL.rotation.x = 1.2;
        legR.rotation.x = 1.15;
      } else {
        head.position.set(0, 1.62, 0);
        torso.position.set(0, 1.22, 0);
        legL.position.set(-0.1, 0.46, 0);
        legR.position.set(0.1, 0.46, 0);
      }
      g.add(head, torso, legL, legR);
      g.traverse(function (o) { o.castShadow = true; });
      return g;
    }

    function mountain(x, z, r, h) {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), rockMat);
      mesh.position.set(x, h * 0.35, z);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    function pine(x, z, s) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.1 * s, 0.5 * s, 6), mat(0x4a3424));
      trunk.position.set(x, 0.25 * s, z);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 1.6 * s, 7), pineMat);
      top.position.set(x, 1.05 * s, z);
      top.castShadow = true;
      scene.add(trunk, top);
    }

    function tower(group, x, z) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 0.16), mat(0x4d5968, { metalness: 0.35, roughness: 0.45 }));
      pole.position.set(x, 1.8, z);
      pole.userData.kind = "lift";
      group.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.08), mat(0x2a3138, { metalness: 0.4 }));
      arm.position.set(x, 3.45, z);
      group.add(arm);
    }

    function chair(group, x, z) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.28), mat(0xe23e57, { roughness: 0.45 }));
      seat.position.set(x - 0.35, 2.85, z);
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), mat(0x2a3138, { metalness: 0.4 }));
      hanger.position.set(x - 0.15, 3.15, z);
      seat.userData.kind = "lift";
      group.add(seat, hanger);
    }

    function snowmobile() {
      const g = new THREE.Group();
      g.userData.kind = "machine";
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.38, 0.62), mat(0xd4652a, { roughness: 0.45 }));
      body.position.y = 0.48;
      body.userData.body = true;
      body.castShadow = true;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.28, 0.55), mat(0x8a3a16, { roughness: 0.5 }));
      hood.position.set(-0.35, 0.72, 0);
      const skiL = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.1), mat(0x22262c, { metalness: 0.3 }));
      skiL.position.set(-0.1, 0.12, 0.28);
      const skiR = skiL.clone();
      skiR.position.z = -0.28;
      g.add(body, hood, skiL, skiR);
      g.traverse(function (o) {
        if (o.isMesh) o.userData.kind = "machine";
      });
      return g;
    }

    function snowPoints() {
      const n = 280;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        arr[i * 3] = (Math.random() - 0.5) * 16;
        arr[i * 3 + 1] = Math.random() * 6;
        arr[i * 3 + 2] = -Math.random() * 18;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color: 0xffffff, size: 0.045, transparent: true, opacity: 0.85, depthWrite: false })
      );
      return pts;
    }

    function syncInjured(list) {
      while (injuredRoot.children.length) injuredRoot.remove(injuredRoot.children[0]);
      list.forEach(function (inj) {
        const fig = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.35), mat(0xc4374a));
        const x = -2 + (inj.x || 0.5) * 4;
        fig.position.set(x, 0.12, -3.2);
        fig.userData.kind = "injured";
        fig.userData.id = inj.id;
        injuredRoot.add(fig);
      });
    }

    function signMesh(text) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 0.38, 0.05),
        new THREE.MeshStandardMaterial({ map: textTex(text), roughness: 0.55 })
      );
      mesh.material.map.colorSpace = THREE.SRGBColorSpace;
      return mesh;
    }

    function textTex(text) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 160;
      const g = c.getContext("2d");
      g.fillStyle = "#f4e4c8";
      g.fillRect(0, 0, 512, 160);
      g.strokeStyle = "#6b4032";
      g.lineWidth = 14;
      g.strokeRect(10, 10, 492, 140);
      g.fillStyle = "#3a2414";
      g.font = "600 72px Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text.slice(0, 16), 256, 84);
      const t = new THREE.CanvasTexture(c);
      t.anisotropy = 4;
      return t;
    }

    function woodTexture(base, grain, light) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const g = c.getContext("2d");
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 256; i += 8) {
        g.strokeStyle = i % 24 === 0 ? light : grain;
        g.globalAlpha = 0.22;
        g.beginPath();
        g.moveTo(0, i);
        g.bezierCurveTo(70, i + 4, 150, i - 3, 256, i + 2);
        g.stroke();
      }
      g.globalAlpha = 1;
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }

    function snowTexture() {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const g = c.getContext("2d");
      g.fillStyle = "#f4f8fb";
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#d5e4ef";
      for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 3, 2);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(12, 12);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }

    return { frame: frame, pick: pick, resize: resize };
  }

  window.ShopWorld = { create: create };
})();
