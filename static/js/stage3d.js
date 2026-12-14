/**
 * Copyright (c) 2026 Radiance Lighting System Project
 * Distributed under the terms of the MIT License.
 * Open-standard DMX512 and Art-Net lighting control platform.
 *
 * Enhanced 3D Stage Visualizer — Volumetric Cones & Dual-Axis Kinematics
 */

class Stage3DVisualizer {
    constructor() {
        this.container = null;
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this.initialized = false;
        this.animating = false;

        this.fixtures = []; // Array of 3D fixture object representations
        this.hazeDensity = 0.40;
        this.showGrid = true;
        this.showLabels = true;
        this.workLightsOn = true;  // Default ON so stage is never a pitch-black box
        this.demoBeamsOn = false;  // Test beams demo look
        this.lastDMXBuffer = new Uint8Array(512);

        // Camera Transition State
        this.camTransition = null;

        // Pre-computed color constants
        this.COLOR_WARM_WHITE = new THREE.Color(1.0, 0.72, 0.36); // 2800K Warm Tungsten
        this.COLOR_COOL_WHITE = new THREE.Color(0.85, 0.93, 1.00); // 6500K Crisp Daylight
    }

    init(containerId) {
        this.container = document.getElementById(containerId);
        if (!this.container) {
            console.warn(`[Stage3D] Container #${containerId} not found.`);
            return;
        }

        if (this.initialized) {
            this.onResize();
            return;
        }

        if (typeof THREE === 'undefined') {
            console.error('[Stage3D] Three.js is not loaded.');
            return;
        }

        const width = this.container.clientWidth || 800;
        const height = this.container.clientHeight || 500;

        // 1. Scene
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0e14);
        this.scene.fog = new THREE.FogExp2(0x0a0e14, 0.022);

        // 2. Camera (Perspective) — Centered Audience FOH Perspective
        this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
        this.camera.position.set(0, 2.8, 10.2);

        // 3. Renderer
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;

        this.container.innerHTML = '';
        this.container.appendChild(this.renderer.domElement);

        // 4. OrbitControls
        if (typeof THREE.OrbitControls !== 'undefined') {
            this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
            this.controls.enableDamping = true;
            this.controls.dampingFactor = 0.08;
            this.controls.maxPolarAngle = Math.PI / 2 + 0.05; // Ground limit
            this.controls.minDistance = 2.5;
            this.controls.maxDistance = 28.0;
            this.controls.target.set(0, 1.3, 0); // Focus at center stage actor eye height
        }

        // 5. Build Stage, Trusses, and Atmosphere
        this.buildStageEnvironment();

        // 6. Handle Resizing
        window.addEventListener('resize', () => this.onResize());

        // 7. Start Render Loop
        this.initialized = true;
        this.animating = true;
        this.animate();

        console.log('[Stage3D] Enhanced 3D Stage Visualizer initialized.');
    }

    createStageTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');

        // Dark stage wood plank background
        ctx.fillStyle = '#141922';
        ctx.fillRect(0, 0, 512, 512);

        // Planks with subtle grain lines
        const plankHeight = 32;
        for (let y = 0; y < 512; y += plankHeight) {
            ctx.fillStyle = (Math.floor(y / plankHeight) % 2 === 0) ? '#181f2a' : '#151b24';
            ctx.fillRect(0, y, 512, plankHeight - 2);

            // Plank line seam
            ctx.fillStyle = '#0a0d12';
            ctx.fillRect(0, y + plankHeight - 2, 512, 2);
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(4, 3);
        return texture;
    }

    buildStageEnvironment() {
        // AMBIENT ROOM LIGHT
        this.ambientLight = new THREE.AmbientLight(0x283240, 0.9);
        this.scene.add(this.ambientLight);

        // STAGE WORKLIGHTS (Auditorium House Lights) — Warm overhead flood
        this.workLightsGroup = new THREE.Group();

        const workLight1 = new THREE.DirectionalLight(0xffeedd, 0.9);
        workLight1.position.set(-3.5, 9.0, 4.0);
        workLight1.target.position.set(-1.0, 0.2, 0);

        const workLight2 = new THREE.DirectionalLight(0xffeedd, 0.9);
        workLight2.position.set(3.5, 9.0, 4.0);
        workLight2.target.position.set(1.0, 0.2, 0);

        this.workLightsGroup.add(workLight1);
        this.workLightsGroup.add(workLight1.target);
        this.workLightsGroup.add(workLight2);
        this.workLightsGroup.add(workLight2.target);
        this.scene.add(this.workLightsGroup);

        // STAGE DECK (12.0m wide x 6.4m deep x 0.45m elevated platform)
        const stageTex = this.createStageTexture();
        const stageMat = new THREE.MeshStandardMaterial({
            map: stageTex,
            roughness: 0.45,
            metalness: 0.15
        });
        const stageGeo = new THREE.BoxGeometry(11.8, 0.45, 6.2);
        const stage = new THREE.Mesh(stageGeo, stageMat);
        stage.position.set(0, 0.225, 0);
        stage.receiveShadow = true;
        this.scene.add(stage);

        // Front Edge Aluminum Bullnose Trim
        const trimMat = new THREE.MeshStandardMaterial({ color: 0x8b949e, metalness: 0.85, roughness: 0.2 });
        const trimGeo = new THREE.BoxGeometry(11.84, 0.06, 0.06);
        const trim = new THREE.Mesh(trimGeo, trimMat);
        trim.position.set(0, 0.43, 3.1);
        this.scene.add(trim);

        // Stage Front Cyan LED Glow Strip
        const neonMat = new THREE.MeshBasicMaterial({ color: 0x58a6ff });
        const neonGeo = new THREE.BoxGeometry(11.7, 0.02, 0.02);
        const neon = new THREE.Mesh(neonGeo, neonMat);
        neon.position.set(0, 0.44, 3.12);
        this.scene.add(neon);

        // STAGE FRONT STEPS (Centered downstage stairs)
        const stepMat = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.6 });
        for (let s = 1; s <= 2; s++) {
            const stepGeo = new THREE.BoxGeometry(3.2, 0.15, 0.4);
            const step = new THREE.Mesh(stepGeo, stepMat);
            step.position.set(0, 0.15 * s - 0.075, 3.1 + s * 0.35);
            step.receiveShadow = true;
            this.scene.add(step);
        }

        // BACKDROP CYCLORAMA / ACOUSTIC DRAPES (13.5m wide x 6.4m high)
        const cycMat = new THREE.MeshStandardMaterial({
            color: 0x151b23,
            roughness: 0.85,
            metalness: 0.05
        });
        const cycGeo = new THREE.PlaneGeometry(13.2, 6.4);
        const cyc = new THREE.Mesh(cycGeo, cycMat);
        cyc.position.set(0, 3.4, -3.15);
        cyc.receiveShadow = true;
        this.scene.add(cyc);

        // Subtle Stage Back-Wall Uplighting (Architectural Ambience)
        const wallUplightL = new THREE.PointLight(0x1d3b5e, 1.2, 8.0);
        wallUplightL.position.set(-3.5, 0.6, -3.0);
        this.scene.add(wallUplightL);

        const wallUplightR = new THREE.PointLight(0x1d3b5e, 1.2, 8.0);
        wallUplightR.position.set(3.5, 0.6, -3.0);
        this.scene.add(wallUplightR);

        // FLOOR GRID (Ground reference outside the elevated deck)
        this.gridHelper = new THREE.GridHelper(22, 22, 0x30363d, 0x161b22);
        this.gridHelper.position.y = 0.002;
        this.scene.add(this.gridHelper);

        // OVERHEAD ALUMINUM RIGGING TRUSSES (Polished silver concert box truss)
        this.buildBoxTruss(-2.6, 5.6, 11.6); // Back Truss (Backlight / Moving Heads)
        this.buildBoxTruss(2.4, 5.2, 11.6);  // Front Wash Truss (Dual White COBs)

        // Vertical Support Truss Pillars (Left & Right Wings)
        this.buildVerticalTower(-5.7, -2.6, 5.6);
        this.buildVerticalTower(5.7, -2.6, 5.6);
        this.buildVerticalTower(-5.7, 2.4, 5.2);
        this.buildVerticalTower(5.7, 2.4, 5.2);
    }

    buildBoxTruss(zPos, yPos, length) {
        const trussGroup = new THREE.Group();
        // Bright metallic silver aluminum chords
        const chordMat = new THREE.MeshStandardMaterial({
            color: 0xd8e4f0,
            metalness: 0.92,
            roughness: 0.22
        });

        // 4 Main Chords (Square box truss 0.32m x 0.32m)
        const chordGeo = new THREE.CylinderGeometry(0.024, 0.024, length, 8);
        chordGeo.rotateZ(Math.PI / 2);

        const offsets = [
            [-0.16, -0.16],
            [0.16, -0.16],
            [-0.16, 0.16],
            [0.16, 0.16]
        ];

        offsets.forEach(([dx, dy]) => {
            const chord = new THREE.Mesh(chordGeo, chordMat);
            chord.position.set(0, dy, dx);
            trussGroup.add(chord);
        });

        // Truss Cross Webbing Braces
        const braceMat = new THREE.MeshStandardMaterial({ color: 0x8b9cb0, metalness: 0.8, roughness: 0.3 });
        const step = 0.55;
        for (let x = -length / 2 + 0.3; x < length / 2 - 0.3; x += step) {
            const ringGeo = new THREE.RingGeometry(0.16, 0.19, 4);
            ringGeo.rotateY(Math.PI / 2);
            const ring = new THREE.Mesh(ringGeo, braceMat);
            ring.position.set(x, 0, 0);
            trussGroup.add(ring);
        }

        trussGroup.position.set(0, yPos, zPos);
        this.scene.add(trussGroup);
    }

    buildVerticalTower(x, z, height) {
        const tower = new THREE.Group();
        const chordMat = new THREE.MeshStandardMaterial({ color: 0xb8c6d4, metalness: 0.85, roughness: 0.3 });

        const offsets = [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]];
        offsets.forEach(([dx, dz]) => {
            const legGeo = new THREE.CylinderGeometry(0.022, 0.022, height, 8);
            const leg = new THREE.Mesh(legGeo, chordMat);
            leg.position.set(dx, height / 2, dz);
            tower.add(leg);
        });

        // Base Plate
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x30363d, metalness: 0.5, roughness: 0.5 });
        const baseGeo = new THREE.BoxGeometry(0.5, 0.04, 0.5);
        const basePlate = new THREE.Mesh(baseGeo, baseMat);
        basePlate.position.set(0, 0.02, 0);
        tower.add(basePlate);

        tower.position.set(x, 0, z);
        this.scene.add(tower);
    }

    createLabelSprite(text) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');

        // Dark pill background with blue border
        ctx.fillStyle = 'rgba(13, 17, 23, 0.88)';
        ctx.strokeStyle = '#58a6ff';
        ctx.lineWidth = 3;

        ctx.beginPath();
        ctx.roundRect(8, 8, 240, 48, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f0f6fc';
        ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 128, 32);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(0.9, 0.22, 1.0);
        return sprite;
    }

    /**
     * Synchronize 3D fixtures with the active patch
     */
    syncFixtures(patchData) {
        if (!patchData || !this.scene) return;

        // Clean up previous fixtures
        this.fixtures.forEach(fix => {
            if (fix.rootGroup) this.scene.remove(fix.rootGroup);
            if (fix.spotLight && fix.spotLight.target) this.scene.remove(fix.spotLight.target);
            if (fix.labelSprite) this.scene.remove(fix.labelSprite);
        });
        this.fixtures = [];

        if (patchData.length === 0) return;

        const frontWashFixtures = [];
        const backStageFixtures = [];

        patchData.forEach(fix => {
            const name = (fix.name || '').toLowerCase();
            const prof = (fix.profile_id || '').toUpperCase();
            const startAddr = fix.start_address || 1;
            const channels = fix.channels || fix.profile?.channels || [];
            const hasPanTilt = channels.some(c => ['pan', 'tilt'].includes((c.type || '').toLowerCase())) || prof.includes('MOVING') || prof.includes('BEAM') || prof.includes('GOBO');

            if (name.includes('front') || (!hasPanTilt && startAddr < 80)) {
                frontWashFixtures.push(fix);
            } else {
                backStageFixtures.push(fix);
            }
        });

        // Sort Front Wash fixtures from Stage Right to Stage Left by address
        frontWashFixtures.sort((a, b) => (a.start_address || 0) - (b.start_address || 0));

        // Sort Back Stage fixtures according to physical stage placement:
        // [Back PAR 1, 2] -> [Gobo 1] -> [Back Center 3-4-5] -> [Gobo 2] -> [Back Left 6-7]
        const getBackStageOrderKey = (fix) => {
            const addr = fix.start_address || 1;
            if (addr === 81) return 1;
            if (addr === 85) return 2;
            if (addr === 129) return 3; // Gobo 1 placed after back PARs 1 & 2
            if (addr === 97) return 4;  // Back Center PARs 3, 4, 5
            if (addr === 145) return 5; // Gobo 2 placed between 5 and 7
            if (addr === 113) return 6; // Back Left PARs 6 & 7
            return addr + 1000;
        };
        backStageFixtures.sort((a, b) => getBackStageOrderKey(a) - getBackStageOrderKey(b));

        // 1. Position Front Wash across front truss (Z = +2.4m, Y = 5.0m)
        const frontN = frontWashFixtures.length;
        const frontSpan = 7.8;
        frontWashFixtures.forEach((fixData, idx) => {
            const xPos = frontN === 1 ? 0 : -frontSpan / 2 + (idx / (frontN - 1)) * frontSpan;
            const fixType = (fixData.name || '').toLowerCase().includes('spot') ? 'par_cob' : 'par_cob';
            const fixtureObj = this.create3DFixture(fixData, fixType, xPos, 5.0, 2.4);
            this.fixtures.push(fixtureObj);
        });

        // 2. Position Back Stage fixtures across back truss (Z = -2.6m, Y = 5.4m)
        // Church Stage Setup: PAR 1 (-4.2m) -> PAR 2 (-2.8m) -> Gobo 1 (-1.5m) -> Center PAR 3-4-5 (0.0m) -> Gobo 2 (+1.5m) -> Left PAR 6-7 (+3.4m)
        const churchBackstageX = {
            81: -3.6,
            129: -1.6,
            97: 0.0,
            145: 1.6,
            113: 3.6
        };
        const backN = backStageFixtures.length;
        const backSpan = 8.6;
        backStageFixtures.forEach((fixData, idx) => {
            const addr = fixData.start_address || 1;
            const xPos = churchBackstageX[addr] !== undefined
                ? churchBackstageX[addr]
                : (backN === 1 ? 0 : -backSpan / 2 + (idx / (backN - 1)) * backSpan);
            const channels = fixData.channels || fixData.profile?.channels || [];
            const prof = (fixData.profile_id || '').toUpperCase();
            const isMoving = channels.some(c => ['pan', 'tilt'].includes((c.type || '').toLowerCase())) || prof.includes('MOVING') || prof.includes('GOBO') || prof.includes('BEAM');
            const fixType = isMoving ? 'moving_head' : 'par_rgb';
            const fixtureObj = this.create3DFixture(fixData, fixType, xPos, 5.4, -2.6);
            this.fixtures.push(fixtureObj);
        });

        // Initial DMX update
        this.updateDMX(this.lastDMXBuffer);
    }

    layoutFixtureGroup(list, zPos, yPos, spanWidth, type) {
        const n = list.length;
        if (n === 0) return;

        list.forEach((fixData, idx) => {
            let xPos = 0;
            if (n === 1) {
                xPos = 0;
            } else {
                xPos = -spanWidth / 2 + (idx / (n - 1)) * spanWidth;
            }

            const fixtureObj = this.create3DFixture(fixData, type, xPos, yPos, zPos);
            this.fixtures.push(fixtureObj);
        });
    }

    create3DFixture(fixData, type, x, y, z) {
        const root = new THREE.Group();
        root.position.set(x, y, z);
        if (z < 0) {
            // Backstage truss fixtures face forward towards stage and audience (+Z)
            root.rotation.y = Math.PI;
        }

        const isMovingHead = type === 'moving_head';
        const isCobPar = type === 'par_cob';

        const channels = fixData.channels || fixData.profile?.channels || [];
        const startAddr = fixData.start_address || 1;

        // Channel Index Cache
        const chMap = {};
        channels.forEach((ch, i) => {
            const chType = (ch.type || '').toLowerCase();
            const chName = (ch.name || '').toLowerCase();
            if (chType === 'dimmer' || chName.includes('dimmer')) chMap.dimmer = i;
            else if (chType === 'pan' || chName === 'pan') chMap.pan = i;
            else if (chType === 'tilt' || chName === 'tilt') chMap.tilt = i;
            else if (chType === 'pan_fine') chMap.panFine = i;
            else if (chType === 'tilt_fine') chMap.tiltFine = i;
            else if (chType === 'red') chMap.red = i;
            else if (chType === 'green') chMap.green = i;
            else if (chType === 'blue') chMap.blue = i;
            else if (chType === 'warm_white' || chType === 'ww' || chName.includes('warm')) chMap.warmWhite = i;
            else if (chType === 'strobe' || chName.includes('strobe')) chMap.strobe = i;
            else if (chType === 'shutter' || chName.includes('shutter')) chMap.shutter = i;
            else if (chType === 'zoom' || chName.includes('zoom')) chMap.zoom = i;
            else if (chType === 'white' || chType === 'cool_white' || chType === 'cw' || chName.includes('cool') || chName.includes('white')) chMap.coolWhite = i;
        });

        let yokeGroup = null;
        let headGroup = null;
        let emitterObj = null;

        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1f242d, metalness: 0.6, roughness: 0.4 });
        const silverClampMat = new THREE.MeshStandardMaterial({ color: 0xb0bcc9, metalness: 0.85, roughness: 0.25 });
        const lensStandbyMat = new THREE.MeshBasicMaterial({ color: 0x334455 }); // Subtle standby glow

        // Clamp to truss chord
        const clampGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.06, 12);
        clampGeo.rotateZ(Math.PI / 2);
        const clampMesh = new THREE.Mesh(clampGeo, silverClampMat);
        clampMesh.position.set(0, 0.18, 0);
        root.add(clampMesh);

        if (isMovingHead) {
            // MOVING HEAD FIXTURE
            const baseGeo = new THREE.CylinderGeometry(0.20, 0.22, 0.16, 16);
            const baseMesh = new THREE.Mesh(baseGeo, bodyMat);
            root.add(baseMesh);

            yokeGroup = new THREE.Group();
            yokeGroup.position.y = -0.12;

            const yokeArmL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.12), bodyMat);
            yokeArmL.position.set(-0.17, -0.16, 0);

            const yokeArmR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.12), bodyMat);
            yokeArmR.position.set(0.17, -0.16, 0);

            const yokeCross = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.06, 0.14), bodyMat);
            yokeCross.position.set(0, -0.03, 0);

            yokeGroup.add(yokeArmL);
            yokeGroup.add(yokeArmR);
            yokeGroup.add(yokeCross);
            root.add(yokeGroup);

            headGroup = new THREE.Group();
            headGroup.position.set(0, -0.22, 0);

            const headGeo = new THREE.CylinderGeometry(0.13, 0.16, 0.30, 16);
            headGeo.rotateX(-Math.PI / 2);
            const headMesh = new THREE.Mesh(headGeo, bodyMat);

            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), lensStandbyMat);
            lens.position.set(0, 0, -0.152);
            headMesh.add(lens);

            headGroup.add(headMesh);
            yokeGroup.add(headGroup);
            emitterObj = headGroup;

        } else {
            // PAR / COB CAN FIXTURE with dedicated aimGroup
            const aimGroup = new THREE.Group();

            const parGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.28, 16);
            parGeo.rotateX(-Math.PI / 2);
            const parMesh = new THREE.Mesh(parGeo, bodyMat);
            aimGroup.add(parMesh);

            // Yoke bracket
            const bracket = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.015, 8, 16, Math.PI), silverClampMat);
            bracket.position.set(0, 0.05, 0);
            bracket.rotation.z = Math.PI;
            root.add(bracket);

            // Frosted Glass Lens with Standby Rim
            const lens = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), lensStandbyMat);
            lens.position.set(0, 0, -0.142);
            aimGroup.add(lens);

            // Lens LED Standby Ring
            const ringGeo = new THREE.RingGeometry(0.14, 0.16, 16);
            const ringMat = new THREE.MeshBasicMaterial({ color: isCobPar ? 0x885522 : 0x225588, side: THREE.DoubleSide });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.position.set(0, 0, -0.143);
            aimGroup.add(ring);

            // Accurately aim the fixture onto the stage deck:
            if (isCobPar) {
                // Front wash: aim backwards and down into center stage deck
                aimGroup.rotation.x = -0.60;
                aimGroup.rotation.y = (x / 8.0) * 0.25;
            } else {
                // Backlights: aim FORWARD and down onto center stage deck
                aimGroup.rotation.x = -0.58;
                aimGroup.rotation.y = -(x / 8.0) * 0.25;
            }

            root.add(aimGroup);
            emitterObj = aimGroup;
        }

        // SPOTLIGHT (Stage surface illumination)
        const spotLight = new THREE.SpotLight(0xffffff, 0);
        spotLight.angle = isMovingHead ? Math.PI / 10 : Math.PI / 5.5;
        spotLight.penumbra = 0.55;
        spotLight.decay = 1.4;
        spotLight.distance = 18.0;
        spotLight.castShadow = true;
        spotLight.shadow.mapSize.width = 512;
        spotLight.shadow.mapSize.height = 512;
        spotLight.shadow.bias = -0.001;

        const lightTarget = new THREE.Object3D();
        lightTarget.position.set(0, 0, -8.0); // Points along local -Z
        emitterObj.add(lightTarget);
        spotLight.target = lightTarget;
        emitterObj.add(spotLight);

        // VOLUMETRIC BEAM CONE (Visible light beam in haze)
        const coneHeight = 7.0;
        const coneRadius = isMovingHead ? 0.95 : 2.0;
        const coneGeo = new THREE.CylinderGeometry(0.12, coneRadius, coneHeight, 24, 1, true);
        coneGeo.translate(0, -coneHeight / 2, 0);
        coneGeo.rotateX(Math.PI / 2); // Cone base points along local -Z

        const coneMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.0,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false
        });

        const beamCone = new THREE.Mesh(coneGeo, coneMat);
        beamCone.position.set(0, 0, -0.145);
        emitterObj.add(beamCone);

        // Lens Flare Glow
        const flareGeo = new THREE.CircleGeometry(0.28, 16);
        const flareMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.0,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });
        const lensFlare = new THREE.Mesh(flareGeo, flareMat);
        lensFlare.position.set(0, 0, -0.148);
        emitterObj.add(lensFlare);

        // FLOATING FIXTURE LABEL (e.g. "#1 COB @ 3")
        const labelText = `CH ${startAddr} · ${fixData.name || `Fix ${startAddr}`}`;
        const labelSprite = this.createLabelSprite(labelText);
        labelSprite.position.set(x, y + 0.42, z);
        labelSprite.visible = this.showLabels;
        this.scene.add(labelSprite);

        this.scene.add(root);

        return {
            id: fixData.id,
            name: fixData.name || `Fixture ${startAddr}`,
            startAddr,
            type,
            isMovingHead,
            isCobPar,
            chMap,
            rootGroup: root,
            yokeGroup,
            headGroup,
            spotLight,
            beamCone,
            coneMat,
            lensFlare,
            flareMat,
            lensStandbyMat,
            labelSprite,
            currentPan: 0,
            currentTilt: isMovingHead ? -0.55 : 0,
            targetPan: 0,
            targetTilt: isMovingHead ? -0.55 : 0,
            strobeCounter: 0
        };
    }

    /**
     * Process 512-channel DMX Frame in real-time
     */
    updateDMX(dmxBuffer) {
        if (!this.fixtures.length) return;
        if (dmxBuffer) this.lastDMXBuffer = dmxBuffer;

        const buf = this.lastDMXBuffer;

        this.fixtures.forEach((fix, fixIdx) => {
            const start = fix.startAddr - 1;
            const map = fix.chMap;

            let dimmer = 0;
            let finalColor = new THREE.Color(0, 0, 0);

            if (this.demoBeamsOn) {
                // TEST BEAMS DEMO LOOK
                dimmer = 1.0;
                if (fix.isCobPar) {
                    finalColor.copy(this.COLOR_WARM_WHITE); // Warm White front wash
                } else if (fixIdx % 2 === 0) {
                    finalColor.set(0x00d4ff); // Bright Cyan
                } else {
                    finalColor.set(0xd946ef); // Magenta Pink
                }
            } else {
                // LIVE DMX CONTROL
                // 1. Calculate Dimmer
                if (map.dimmer !== undefined) {
                    dimmer = buf[start + map.dimmer] / 255.0;
                } else {
                    dimmer = 1.0;
                }

                // 2. Calculate Color
                if (fix.isCobPar) {
                    // DUAL WHITE COB (Dimmer / Warm White / Cool White)
                    const ww = map.warmWhite !== undefined ? buf[start + map.warmWhite] / 255.0 : 1.0;
                    const cw = map.coolWhite !== undefined ? buf[start + map.coolWhite] / 255.0 : 1.0;

                    const totalWhite = ww + cw;
                    if (totalWhite > 0.001) {
                        const wwColor = this.COLOR_WARM_WHITE.clone().multiplyScalar(ww);
                        const cwColor = this.COLOR_COOL_WHITE.clone().multiplyScalar(cw);
                        finalColor.add(wwColor).add(cwColor);
                        dimmer *= Math.min(1.0, totalWhite);
                    } else {
                        dimmer = 0;
                    }
                } else if (map.red !== undefined || map.green !== undefined || map.blue !== undefined) {
                    // RGB / RGBW / RGBA
                    const r = (map.red !== undefined ? buf[start + map.red] : 0) / 255.0;
                    const g = (map.green !== undefined ? buf[start + map.green] : 0) / 255.0;
                    const b = (map.blue !== undefined ? buf[start + map.blue] : 0) / 255.0;
                    const w = (map.coolWhite !== undefined ? buf[start + map.coolWhite] : 0) / 255.0;

                    finalColor.setRGB(r, g, b);
                    if (w > 0) finalColor.add(new THREE.Color(w, w, w));

                    if (map.dimmer === undefined) {
                        dimmer = Math.max(r, g, b, w);
                    }
                } else {
                    finalColor.set(0xffffff);
                }

                // 3. Strobe Handling (Only strobe if value is active strobe, not open shutter 224-255)
                if (map.strobe !== undefined) {
                    const strobeVal = buf[start + map.strobe];
                    const isStrobing = fix.isMovingHead
                        ? (strobeVal >= 64 && strobeVal <= 223)
                        : (strobeVal > 8);
                    if (isStrobing) {
                        const norm = Math.max(0, Math.min(1.0, (strobeVal - 8) / 247.0));
                        const freq = 0.5 + norm * 19.5;
                        const period = 60 / freq;
                        fix.strobeCounter = (fix.strobeCounter + 1) % Math.max(2, Math.round(period));
                        if (fix.strobeCounter >= (period / 2)) {
                            dimmer = 0;
                        }
                    }
                }

                // 4. Moving Head Pan/Tilt (Dual-Axis Kinematics: Pan 0-540°, Tilt 0-270°)
                if (fix.isMovingHead) {
                    const panCoarse = map.pan !== undefined ? buf[start + map.pan] : 128;
                    const panFine = map.panFine !== undefined ? buf[start + map.panFine] : 0;
                    const tiltCoarse = map.tilt !== undefined ? buf[start + map.tilt] : 128;
                    const tiltFine = map.tiltFine !== undefined ? buf[start + map.tiltFine] : 0;

                    const panNorm = (panCoarse + panFine / 256.0) / 255.0;
                    const tiltNorm = (tiltCoarse + tiltFine / 256.0) / 255.0;

                    // Base Yoke Group: Y-axis Pan (0–540° total travel, centered at 270°)
                    const panTravelRad = 540.0 * (Math.PI / 180.0);
                    fix.targetPan = (panNorm - 0.5) * panTravelRad;

                    // Head Group: X-axis Tilt (0–270° total travel, downward stage bias)
                    const tiltTravelRad = 270.0 * (Math.PI / 180.0);
                    fix.targetTilt = -0.55 + (tiltNorm - 0.5) * tiltTravelRad;
                }

                // 5. Dynamic Zoom Channel Binding (Scales Inverted-Cone Geometry Width)
                if (map.zoom !== undefined) {
                    const zoomVal = buf[start + map.zoom] / 255.0;
                    const coneSpread = 0.55 + zoomVal * 1.55;
                    fix.beamCone.scale.set(coneSpread, coneSpread, 1.0);
                    const baseAngle = fix.isMovingHead ? Math.PI / 14 : Math.PI / 6.5;
                    fix.spotLight.angle = baseAngle + zoomVal * (Math.PI / 6.0);
                }
            }

            // 6. Apply to Three.js Volumetric Beam Objects
            const effectiveIntensity = dimmer * (fix.isMovingHead ? 5.0 : 3.5);
            fix.spotLight.color.copy(finalColor);
            fix.spotLight.intensity = effectiveIntensity;

            // Volumetric Cone Glow — Vertex / Material Color & Dimmer Opacity
            const beamOpacity = dimmer * this.hazeDensity * (fix.isMovingHead ? 0.55 : 0.35);
            fix.coneMat.color.copy(finalColor);
            fix.coneMat.opacity = beamOpacity;

            // Flare & Lens Disc
            fix.flareMat.color.copy(finalColor);
            fix.flareMat.opacity = Math.min(1.0, dimmer * 0.95);
        });
    }

    animate() {
        if (!this.animating) return;
        requestAnimationFrame(() => this.animate());

        // Camera Transition Interpolation (Smooth Glide)
        if (this.camTransition) {
            const t = this.camTransition;
            t.progress += 0.05;
            const factor = Math.min(1.0, t.progress);
            // Ease-out cubic
            const ease = 1 - Math.pow(1 - factor, 3);

            this.camera.position.lerpVectors(t.startPos, t.endPos, ease);
            if (this.controls) {
                this.controls.target.lerpVectors(t.startTarget, t.endTarget, ease);
            }

            if (factor >= 1.0) {
                this.camTransition = null;
            }
        }

        // Smooth Moving Head Pan/Tilt Kinematic Interpolation
        this.fixtures.forEach(fix => {
            if (fix.isMovingHead && fix.yokeGroup && fix.headGroup) {
                fix.currentPan += (fix.targetPan - fix.currentPan) * 0.12;
                fix.currentTilt += (fix.targetTilt - fix.currentTilt) * 0.12;

                fix.yokeGroup.rotation.y = fix.currentPan;
                fix.headGroup.rotation.x = fix.currentTilt;
            }
        });

        if (this.controls) this.controls.update();
        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    onResize() {
        if (!this.container || !this.renderer || !this.camera) return;
        const width = this.container.clientWidth;
        const height = this.container.clientHeight;
        if (width === 0 || height === 0) return;

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    setCameraPreset(preset) {
        if (!this.camera || !this.controls) return;

        const startPos = this.camera.position.clone();
        const startTarget = this.controls.target.clone();
        const endPos = new THREE.Vector3();
        const endTarget = new THREE.Vector3();

        switch (preset) {
            case 'foh': // Front Audience Perspective (Centered)
                endPos.set(0, 2.8, 10.2);
                endTarget.set(0, 1.3, 0);
                break;
            case 'top': // Overhead Bird's Eye View
                endPos.set(0, 12.0, 0.05);
                endTarget.set(0, 0, 0);
                break;
            case 'left': // Stage Left Wing View
                endPos.set(-9.2, 3.2, 2.2);
                endTarget.set(0, 1.3, 0);
                break;
            case 'right': // Stage Right Wing View
                endPos.set(9.2, 3.2, 2.2);
                endTarget.set(0, 1.3, 0);
                break;
        }

        this.camTransition = {
            startPos,
            endPos,
            startTarget,
            endTarget,
            progress: 0.0
        };
    }

    toggleWorkLights() {
        this.workLightsOn = !this.workLightsOn;
        if (this.workLightsGroup) {
            this.workLightsGroup.visible = this.workLightsOn;
        }
        return this.workLightsOn;
    }

    toggleDemoBeams() {
        this.demoBeamsOn = !this.demoBeamsOn;
        this.updateDMX(this.lastDMXBuffer);
        return this.demoBeamsOn;
    }

    toggleLabels() {
        this.showLabels = !this.showLabels;
        this.fixtures.forEach(fix => {
            if (fix.labelSprite) fix.labelSprite.visible = this.showLabels;
        });
        return this.showLabels;
    }

    setHazeDensity(val) {
        this.hazeDensity = Math.max(0, Math.min(1.0, val));
        this.updateDMX(this.lastDMXBuffer);
    }

    toggleGrid(visible) {
        if (this.gridHelper) {
            this.gridHelper.visible = visible !== undefined ? visible : !this.gridHelper.visible;
        }
    }

    toggleWideView() {
        const root = document.querySelector('.console-root');
        if (!root) return false;
        root.classList.toggle('stage-fullwidth');
        const isWide = root.classList.contains('stage-fullwidth');
        setTimeout(() => this.onResize(), 60);
        return isWide;
    }

    toggleFullscreen() {
        if (!this.container) return;
        const wrapper = this.container.closest('.stage3d-wrapper') || this.container;
        if (!document.fullscreenElement) {
            wrapper.requestFullscreen().catch(err => console.warn(err));
        } else {
            document.exitFullscreen().catch(err => console.warn(err));
        }
        setTimeout(() => this.onResize(), 150);
    }
}

// Global Export
window.Stage3D = new Stage3DVisualizer();
