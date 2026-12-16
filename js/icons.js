// Inline SVG graphics: line icons (24x24 stroke style) and Notemon monsters, plus the picture avatars.
const Icons = (() => {
  const PATHS = {
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    library: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
    grip: '<circle cx="9" cy="6" r="1.4" fill="currentColor"/><circle cx="15" cy="6" r="1.4" fill="currentColor"/><circle cx="9" cy="12" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/><circle cx="9" cy="18" r="1.4" fill="currentColor"/><circle cx="15" cy="18" r="1.4" fill="currentColor"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    binder: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 2v20"/><path d="M3 7h3"/><path d="M3 12h3"/><path d="M3 17h3"/><path d="M12 8h4"/>',
    sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    switch: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    cards: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    notemon: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.33-2-2.34 2L12 19l-2.33 2-2.34-2z"/><path d="M8 5 6.5 2.5M16 5l1.5-2.5"/><circle cx="9.5" cy="11" r="1.1" fill="currentColor"/><circle cx="14.5" cy="11" r="1.1" fill="currentColor"/>',
    swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6"/><path d="m16 16 4 4"/><path d="m19 21 2-2"/><path d="M14.5 6.5 18 3h3v3l-3.5 3.5"/><path d="m5 14 4 4"/><path d="m7 17-3 3"/><path d="m3 19 2 2"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    quiz: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    more: '<circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    install: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M12 6v6"/><path d="m9 9.5 3 3 3-3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    palette: '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    burst: '<path d="M12 2l1.9 5.1L19 4.9l-2.2 4.9L22 12l-5.2 2.2L19 19.1l-5.1-2.2L12 22l-2.2-5.1L4.9 19.1l2.3-4.9L2 12l5.1-2.1L4.9 4.9l5 2.2z"/><circle cx="12" cy="12" r="2.6"/>',
    moon: '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.6 6.6 0 0 0 10.7 10.7z"/>',
    gamepad: '<path d="M6 12h4"/><path d="M8 10v4"/><path d="M15 13h.01"/><path d="M18 11h.01"/><rect width="20" height="12" x="2" y="6" rx="2"/>',
    key: '<path d="m21 2-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    menu: '<path d="M4 12h16"/><path d="M4 6h16"/><path d="M4 18h16"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    award: '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    spore: '<circle cx="12" cy="13" r="4"/><circle cx="5" cy="7" r="1.5"/><circle cx="18.5" cy="6" r="2"/><circle cx="19" cy="17.5" r="1.5"/><circle cx="5.5" cy="18" r="2"/><circle cx="11" cy="3.5" r="1"/>',
    spikes: '<path d="M3 20h18"/><path d="M4 20l2.5-9L9 20"/><path d="M9 20l3-14 3 14"/><path d="M15 20l2.5-9L20 20"/>',
    quake: '<path d="M2 20h20"/><path d="M12 20l-2-4 3-3-2-4 2-5"/><path d="M5 15l-2-2M19 15l2-2M6 10l-2-1M18 10l2-1"/>',
    rewind: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    droplet: '<path d="M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z"/>',
    waves: '<path d="M2 6c2 0 2.5-2 5-2s3 2 5 2 2.5-2 5-2 3 2 5 2"/><path d="M2 12c2 0 2.5-2 5-2s3 2 5 2 2.5-2 5-2 3 2 5 2"/><path d="M2 18c2 0 2.5-2 5-2s3 2 5 2 2.5-2 5-2 3 2 5 2"/>',
    dizzy: '<circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><path d="m8 8 2 2"/><path d="m10 8-2 2"/><path d="m14 8 2 2"/><path d="m16 8-2 2"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 12.5-9.17 4.17a2 2 0 0 1-1.66 0L2 12.5"/><path d="m22 17.5-9.17 4.17a2 2 0 0 1-1.66 0L2 17.5"/>',
    zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    star: '<path d="M11.53 2.3a.53.53 0 0 1 .95 0l2.31 4.68a2.12 2.12 0 0 0 1.6 1.16l5.16.76a.53.53 0 0 1 .3.9l-3.74 3.64a2.12 2.12 0 0 0-.61 1.88l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.12 2.12 0 0 0-1.97 0L6.4 21.01a.53.53 0 0 1-.77-.56l.88-5.14a2.12 2.12 0 0 0-.61-1.88L2.16 9.8a.53.53 0 0 1 .29-.9l5.17-.76a2.12 2.12 0 0 0 1.6-1.16z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    play: '<path d="m6 3 14 9-14 9z" fill="currentColor"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>',
    skipBack: '<path d="m19 20-10-8 10-8z" fill="currentColor"/><path d="M5 19V5"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    lecture: '<path d="M22 10v6"/><path d="m2 10 10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  };
  const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || PATHS.info}</svg>`;

  // ---------- profile pictures ----------
  // Three picture avatars in img/avatars. Older profiles saved {kind: 0-11, color}; kind % 3 maps them onto these.
  const KINDS = [
    { name: 'Quick-thinker', src: 'img/avatars/1.png' },
    { name: 'Studious', src: 'img/avatars/2.png' },
    { name: 'Brainiac', src: 'img/avatars/3.png' },
  ];
  function avatar(a = {}, cls = '') {
    const k = Number.isInteger(a.kind) ? a.kind : 0;
    const kind = KINDS[((k % KINDS.length) + KINDS.length) % KINDS.length];
    return `<img class="avatar ${cls}" src="${kind.src}" alt="" draggable="false">`;
  }

  // ---------- Notemon monsters (10 species; each battle draws 5 of them) ----------
  const MONSTERS = [
    // 0: slime
    `<path d="M32 12c14 0 24 12 24 26 0 10-8 16-24 16S8 48 8 38c0-14 10-26 24-26z" fill="var(--m1)"/><path d="M20 26c4-6 10-8 16-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/><g class="m-eyes"><circle cx="25" cy="36" r="4" fill="#1c1a33"/><circle cx="41" cy="36" r="4" fill="#1c1a33"/><circle cx="26" cy="35" r="1.4" fill="#fff"/><circle cx="42" cy="35" r="1.4" fill="#fff"/></g><path class="m-mouth" d="M27 45c3 3 7 3 10 0" stroke="#1c1a33" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
    // 1: bat-thing
    `<path class="m-wl" d="M6 24c8-2 12 2 14 8-6 0-10 4-12 10-2-6-4-12-2-18z" fill="var(--m2)"/><path class="m-wr" d="M58 24c-8-2-12 2-14 8 6 0 10 4 12 10 2-6 4-12 2-18z" fill="var(--m2)"/><ellipse cx="32" cy="36" rx="16" ry="18" fill="var(--m1)"/><path d="M22 20l-2-10 8 6z" fill="var(--m1)"/><path d="M42 20l2-10-8 6z" fill="var(--m1)"/><g class="m-eyes"><circle cx="26" cy="34" r="3.5" fill="#ffe66d"/><circle cx="38" cy="34" r="3.5" fill="#ffe66d"/><circle cx="26" cy="34" r="1.5" fill="#1c1a33"/><circle cx="38" cy="34" r="1.5" fill="#1c1a33"/></g><path d="M26 44h12" stroke="#1c1a33" stroke-width="2.5" stroke-linecap="round"/><path d="M28 44v3M36 44v3" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`,
    // 2: spiky cyclops
    `<path class="m-spikes" d="M32 6l5 10 11-4-3 11 11 5-10 6 6 10-12-2-3 12-5-10-9 6 2-12-11-3 10-6-5-11 11 3z" fill="var(--m2)"/><circle cx="32" cy="34" r="15" fill="var(--m1)"/><g class="m-eye"><circle cx="32" cy="32" r="8" fill="#fff"/><g class="m-pupil"><circle cx="33" cy="32" r="4" fill="#1c1a33"/><circle cx="35" cy="30" r="1.4" fill="#fff"/></g></g><path d="M26 44c3 2 9 2 12 0" stroke="#1c1a33" stroke-width="2.5" fill="none" stroke-linecap="round"/>`,
    // 3: ghost
    `<path d="M14 58V32a18 18 0 0 1 36 0v26l-6-5-6 5-6-5-6 5-6-5z" fill="var(--m1)"/><path d="M20 30c2-6 6-9 12-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/><g class="m-eyes"><ellipse cx="25" cy="32" rx="3.5" ry="5" fill="#1c1a33"/><ellipse cx="39" cy="32" rx="3.5" ry="5" fill="#1c1a33"/></g><ellipse class="m-mouth" cx="32" cy="44" rx="4" ry="5" fill="#1c1a33"/>`,
    // 4: dragon boss
    `<path class="m-wl" d="M4 30c6-10 14-12 20-10l-6 12z" fill="var(--m2)"/><path class="m-wr" d="M60 30c-6-10-14-12-20-10l6 12z" fill="var(--m2)"/><path d="M14 40c0-14 8-24 18-24s18 10 18 24c0 8-8 14-18 14S14 48 14 40z" fill="var(--m1)"/><path d="M24 16l-2-10 8 7z" fill="var(--m2)"/><path d="M40 16l2-10-8 7z" fill="var(--m2)"/><path d="M32 8l3 8h-6z" fill="var(--m2)"/><path d="M24 30c1-3 3-4 5-2" stroke="#1c1a33" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M40 30c-1-3-3-4-5-2" stroke="#1c1a33" stroke-width="2.5" fill="none" stroke-linecap="round"/><g class="m-eyes"><circle cx="26" cy="35" r="3.5" fill="#ffe66d"/><circle cx="38" cy="35" r="3.5" fill="#ffe66d"/><circle cx="26" cy="35" r="1.6" fill="#1c1a33"/><circle cx="38" cy="35" r="1.6" fill="#1c1a33"/></g><path d="M22 46c6 4 14 4 20 0" stroke="#1c1a33" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M26 46l2 4 2-4M34 46l2 4 2-4" fill="#fff" stroke="#1c1a33" stroke-width="1"/><circle class="m-smoke" cx="21" cy="44" r="2.6" fill="#c9cbd8" opacity="0"/><circle class="m-smoke b" cx="43" cy="44" r="2.6" fill="#c9cbd8" opacity="0"/>`,
    // 5: puffcap (sleepy mushroom)
    `<g class="m-spores"><circle class="m-spore" cx="18" cy="14" r="2" fill="var(--m1)"/><circle class="m-spore b" cx="44" cy="10" r="1.6" fill="var(--m1)"/><circle class="m-spore c" cx="33" cy="6" r="1.4" fill="var(--m1)"/></g><ellipse cx="24.5" cy="58" rx="5.5" ry="3" fill="#e2bf98"/><ellipse cx="39.5" cy="58" rx="5.5" ry="3" fill="#e2bf98"/><path class="m-stem" d="M21 34h22c2 8 3 13 2 17-1 4-6 6.5-13 6.5S20 55 19 51c-1-4 0-9 2-17z" fill="#fde9cf"/><g class="m-eyes"><path d="M23.5 44.5q3 2.6 6 0M34.5 44.5q3 2.6 6 0" stroke="#1c1a33" stroke-width="2.4" fill="none" stroke-linecap="round"/></g><circle cx="23" cy="49" r="2.2" fill="#f9a8d4" opacity=".8"/><circle cx="41" cy="49" r="2.2" fill="#f9a8d4" opacity=".8"/><ellipse class="m-mouth" cx="32" cy="50.5" rx="1.8" ry="1.6" fill="#1c1a33"/><g class="m-cap"><path d="M5 34C5 20 17 9 32 9s27 11 27 25c0 3-3 4.5-6 4.5H11C8 38.5 5 37 5 34z" fill="var(--m1)"/><path d="M12 38.5h40" stroke="var(--m2)" stroke-width="2.2" stroke-linecap="round"/><circle cx="20" cy="22" r="4" fill="#fff" opacity=".92"/><circle cx="37" cy="16" r="3" fill="#fff" opacity=".92"/><circle cx="46" cy="27" r="3.6" fill="#fff" opacity=".92"/><circle cx="29" cy="30" r="2.2" fill="#fff" opacity=".92"/><path d="M14 26c2-6 6-10 11-12" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".45"/></g>`,
    // 6: spiny crab
    `<path class="m-legs" d="M15 46l-7 5M16 50l-6 7M49 46l7 5M48 50l6 7" stroke="var(--m2)" stroke-width="3" stroke-linecap="round"/><path class="m-ridge" d="M13 40l3-8 4 5 3-9 5 7 4-9 4 9 5-7 3 9 4-5 3 8z" fill="var(--m2)"/><ellipse cx="32" cy="43" rx="20" ry="13" fill="var(--m1)"/><path d="M20 38c4-4 10-5 15-4" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".5"/><path d="M26 33v-10M38 33v-10" stroke="var(--m2)" stroke-width="2.6" stroke-linecap="round"/><g class="m-eyes"><circle cx="26" cy="21" r="4.2" fill="#fff"/><circle cx="38" cy="21" r="4.2" fill="#fff"/><circle cx="25.5" cy="21.5" r="2.1" fill="#1c1a33"/><circle cx="37.5" cy="21.5" r="2.1" fill="#1c1a33"/></g><path class="m-mouth" d="M28 47c2.5 2 5.5 2 8 0" stroke="#1c1a33" stroke-width="2.4" fill="none" stroke-linecap="round"/><g class="m-cl"><path d="M14 42c-4-2-7-6-7-11" stroke="var(--m1)" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M8 32C2 31 0 24 3 19c2 3 5 4 8 3-1-4 1-8 5-9 2 7-1 17-8 19z" fill="var(--m1)" stroke="var(--m2)" stroke-width="1.6" stroke-linejoin="round"/></g><g class="m-cr"><path d="M50 42c4-2 7-6 7-11" stroke="var(--m1)" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M56 32c6-1 8-8 5-13-2 3-5 4-8 3 1-4-1-8-5-9-2 7 1 17 8 19z" fill="var(--m1)" stroke="var(--m2)" stroke-width="1.6" stroke-linejoin="round"/></g>`,
    // 7: stone golem
    `<rect x="18.5" y="50" width="10" height="9" rx="2.5" fill="var(--m2)"/><rect x="35.5" y="50" width="10" height="9" rx="2.5" fill="var(--m2)"/><path d="M13 30l7-14h24l7 14-2 22H15z" fill="var(--m1)"/><path d="M19 17c3-4 7-3 9-1 3-3 8-3 11 0 2-1 4-1 5 1l-1 3H20z" fill="#4ade80"/><path d="M22 44l4 3-1 4M45 37l-3 3 1 3M17 34l3 2" stroke="var(--m2)" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/><path d="M20 27.5h24" stroke="var(--m2)" stroke-width="4.5" stroke-linecap="round"/><g class="m-eyes"><rect x="22.5" y="30.5" width="7" height="4" rx="1.4" fill="#fbbf24"/><rect x="34.5" y="30.5" width="7" height="4" rx="1.4" fill="#fbbf24"/></g><path class="m-rune" d="M32 37.5l4.5 5-4.5 5-4.5-5z" fill="none" stroke="#fbbf24" stroke-width="2.2" stroke-linejoin="round"/><g class="m-fl"><rect x="2" y="37" width="14" height="15" rx="4.5" fill="var(--m2)"/><path d="M5 42h8M5 46h8" stroke="var(--m1)" stroke-width="1.4" opacity=".6"/></g><g class="m-fr"><rect x="48" y="37" width="14" height="15" rx="4.5" fill="var(--m2)"/><path d="M51 42h8M51 46h8" stroke="var(--m1)" stroke-width="1.4" opacity=".6"/></g>`,
    // 8: clockwork owl
    `<path class="m-wl" d="M15 33c-6 4-8 13-4 20 4-2 7-8 7-14z" fill="var(--m2)"/><path class="m-wr" d="M49 33c6 4 8 13 4 20-4-2-7-8-7-14z" fill="var(--m2)"/><path d="M18 22l-4-11 10 7zM46 22l4-11-10 7z" fill="var(--m2)"/><ellipse cx="32" cy="38" rx="18" ry="20" fill="var(--m1)"/><ellipse cx="32" cy="46" rx="10.5" ry="10" fill="#fef3c7"/><g class="m-gear"><circle cx="32" cy="47" r="5" fill="none" stroke="var(--m2)" stroke-width="2.6" stroke-dasharray="2.1 1.8"/><circle cx="32" cy="47" r="1.8" fill="var(--m2)"/></g><g class="m-eyes"><circle cx="24.5" cy="31" r="7.2" fill="#fff" stroke="var(--m2)" stroke-width="2.2"/><circle cx="39.5" cy="31" r="7.2" fill="#fff" stroke="var(--m2)" stroke-width="2.2"/><path d="M24.5 25.2v1.3M24.5 35.5v1.3M18.7 31h1.3M29 31h1.3M39.5 25.2v1.3M39.5 35.5v1.3M33.7 31h1.3M44 31h1.3" stroke="var(--m2)" stroke-width="1.2" stroke-linecap="round"/><path class="m-hand" d="M24.5 31v-4.6" stroke="#1c1a33" stroke-width="1.8" stroke-linecap="round"/><path class="m-hand b" d="M39.5 31v-4.6" stroke="#1c1a33" stroke-width="1.8" stroke-linecap="round"/><path class="m-hand s" d="M24.5 31h3" stroke="#1c1a33" stroke-width="2.2" stroke-linecap="round"/><path class="m-hand s b" d="M39.5 31h-3" stroke="#1c1a33" stroke-width="2.2" stroke-linecap="round"/><circle cx="24.5" cy="31" r="1.2" fill="#1c1a33"/><circle cx="39.5" cy="31" r="1.2" fill="#1c1a33"/></g><path d="M29.5 37l2.5 4.5 2.5-4.5z" fill="var(--m2)"/><path d="M26 57.5l-1 3M29 57.5v3.2M35 57.5v3.2M38 57.5l1 3" stroke="var(--m2)" stroke-width="2.2" stroke-linecap="round"/>`,
    // 9: kraken
    `<path class="m-t a" d="M21 43c-6 3-11 9-9 15 1.5 3.5 6 2 5-1.5" stroke="var(--m2)" stroke-width="5" fill="none" stroke-linecap="round"/><path class="m-t d" d="M43 43c6 3 11 9 9 15-1.5 3.5-6 2-5-1.5" stroke="var(--m2)" stroke-width="5" fill="none" stroke-linecap="round"/><path class="m-t b" d="M27.5 45c0 5-1 9-4.5 12.5-2 2-5.5.5-4-2" stroke="var(--m1)" stroke-width="5" fill="none" stroke-linecap="round"/><path class="m-t c" d="M36.5 45c0 5 1 9 4.5 12.5 2 2 5.5.5 4-2" stroke="var(--m1)" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M14 36C14 20 22 8 32 8s18 12 18 28c0 6-8 10-18 10S14 42 14 36z" fill="var(--m1)"/><circle cx="24" cy="17" r="2.4" fill="var(--m2)" opacity=".7"/><circle cx="39" cy="14" r="1.8" fill="var(--m2)" opacity=".7"/><circle cx="42" cy="22" r="2.6" fill="var(--m2)" opacity=".7"/><path d="M20 22c1-5 4-9 8-10" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".5"/><path d="M19.5 26.5l8 3M44.5 26.5l-8 3" stroke="var(--m2)" stroke-width="2.6" stroke-linecap="round"/><g class="m-eyes"><ellipse cx="25" cy="33" rx="4.4" ry="4.8" fill="#fff"/><ellipse cx="39" cy="33" rx="4.4" ry="4.8" fill="#fff"/><circle cx="25.6" cy="34" r="2.4" fill="#1c1a33"/><circle cx="38.4" cy="34" r="2.4" fill="#1c1a33"/></g><path class="m-mouth" d="M28 41.5c2.5 1.6 5.5 1.6 8 0" stroke="#1c1a33" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  ];
  const MONSTER_COLORS = [['#7ee787', '#3fb950'], ['#a78bfa', '#7c3aed'], ['#fb923c', '#ea580c'], ['#93c5fd', '#3b82f6'], ['#f87171', '#b91c1c'],
    ['#f472b6', '#be185d'], ['#2dd4bf', '#0f766e'], ['#a8a29e', '#57534e'], ['#fcd34d', '#b45309'], ['#e879f9', '#a21caf']];
  function monster(i, cls = '') {
    const k = ((i % MONSTERS.length) + MONSTERS.length) % MONSTERS.length;
    const [m1, m2] = MONSTER_COLORS[k];
    return `<svg class="monster ${cls}" viewBox="0 0 64 64" style="--m1:${m1};--m2:${m2}" aria-hidden="true">${MONSTERS[k]}</svg>`;
  }

  return { icon, avatar, monster, KINDS, PATHS };
})();
