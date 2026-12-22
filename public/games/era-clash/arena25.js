/* Era Clash arena: a painted world you can walk the camera around.
 *
 * The fighters stay what they are, hand-painted 2D cards. The arena around them becomes a place: the stage painting is wrapped round a
 * bowl behind the fight, the ground is lifted out of the same painting and laid flat, and rails, torches, trees and the crowd stand in
 * real depth between the two. One shader casts a ray per pixel, so any angle is true: the side-on duel, over the thrower's shoulder,
 * the reverse, low under a launch.
 *
 * A director moves the camera. It only watches the fight (it never touches it), so it costs online play nothing and both players may
 * run different camera settings. While players are in control it stays under 62 degrees off the side view, so left is always left.
 *
 * Display only. Loaded last. No WebGL, or the campaign: the original renderer draws instead.
 */
(function(){
  "use strict";
  var TAU = Math.PI * 2, CX = VIEW_W / 2, CY = VIEW_H / 2, D0 = 1100, RAD = 2200, CEN = 750;
  function lerp(a, b, u){ return a + (b - a) * u; }
  function ss(a, b, x){ var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function hash(n){ var s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); }

  /* ---------------------------------------------------------------- where the ground is in each painting
     q: the floor's corners (near left, near right, far right, far left), b: the row the scenery stands on. 480 x 320 units. */
  var MAP = {
    japan:     { q: [[107,250],[180,282],[322,252],[225,226]], b: .655 },
    araucania: { q: [[150,262],[340,262],[310,232],[180,232]], b: .62 },
    ayutthaya: { q: [[130,268],[345,268],[315,230],[160,230]], b: .60 },
    aztec:     { q: [[110,284],[380,284],[330,248],[150,248]], b: .70 },
    china:     { q: [[70,281],[385,283],[330,265],[150,263]], b: .735 },
    italy:     { q: [[40,312],[440,312],[360,262],[120,262]], b: .735 },
    kush:      { q: [[140,260],[330,260],[305,228],[165,228]], b: .52 },
    mactan:    { q: [[90,222],[185,258],[318,222],[215,199]], b: .545 },
    melaka:    { q: [[88,236],[185,268],[330,232],[215,213]], b: .60 },
    ndongo:    { q: [[140,278],[340,278],[310,246],[180,246]], b: .59 },
    norse:     { q: [[130,308],[350,308],[305,274],[175,274]], b: .70 },
    ohio:      { q: [[110,280],[370,280],[330,242],[160,242]], b: .69 },
    palmares:  { q: [[120,280],[320,280],[295,250],[150,250]], b: .60 },
    rome:      { q: [[70,308],[410,308],[350,245],[120,245]], b: .665 },
    zulu:      { q: [[130,258],[350,258],[322,230],[160,230]], b: .50 }
  };
  var FLOOR = { japan: 1, mactan: 1, melaka: 1, italy: 2, china: 2, aztec: 2, ayutthaya: 2, norse: 2 };      /* the rest: beaten earth */
  /* three areas an arena: a different stretch of the painting, another hour, other things standing around.
     a: turn along the panorama · W: how large the scenery stands · tint/add: the light · props: what lines it */
  var AREA = [
    { a: 0,    W: 2900, lift: 0,    tint: [1, 1, 1],          add: [0, 0, 0],          props: "home" },
    { a: .80, W: 4500, lift: .015, tint: [.70, .76, 1.06],   add: [.012, .012, .045], props: "torch" },
    { a: 2.20, W: 4200, lift: .03,  tint: [1.14, .98, .80],   add: [.035, .014, 0],    props: "banner" }
  ];
  function area(){ return AREA[(game.zone || 0) % 3]; }

  /* ---------------------------------------------------------------- the shader */
  var VS = "attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}";
  var FS_FLOOR = "precision highp float;varying vec2 v;uniform sampler2D bg;uniform mat3 H;void main(){vec3 q=H*vec3(v*.5+.5,1.);vec2 u=q.xy/q.z;gl_FragColor=texture2D(bg,vec2(u.x,u.y));}";
  var FS = [
    "precision highp float;varying vec2 v;uniform sampler2D bg,fl;uniform vec3 P,R,U,N,tint,addc,fcol;uniform vec4 S,A,W,X;uniform vec2 F;uniform float K,Q;",
    /* S: roll cos, sin, shake x, y · A: pano turn, pano width, base row, lens · W: wet, wind, time, rain · X: blur, flash, sat, storm · F: focus x, z */
    "float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",
    "float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}",
    "vec3 pano(vec3 o,vec3 d,float blur,float live){",
    " vec2 p=o.xz-vec2(" + CEN + ".,0.);float a=dot(d.xz,d.xz),b=dot(p,d.xz),c=dot(p,p)-" + (RAD * RAD) + ".;float t=(-b+sqrt(max(0.,b*b-a*c)))/max(a,1e-5);",
    " vec2 e=p+d.xz*t;float y=o.y+d.y*t,ph=atan(e.x,-e.y);float u=A.x+.5+ph*" + RAD + "./A.y,w=A.z-y/(A.y*.6667);",
    " float T=W.z;",
    /* leaves and grass lean with the wind, clouds creep, water shivers: read off the painting's own colours */
    " if(live>.5){vec4 k=texture2D(bg,vec2(1.-abs(mod(u,2.)-1.),max(.004,abs(w))),2.);float lum=dot(k.rgb,vec3(.33));",
    "  float leaf=smoothstep(.0,.10,max(k.g-k.b,(k.r-k.g)*.55+(k.r-k.b)*.25)-.02)*smoothstep(.12,.45,w)*(1.-smoothstep(.62,.9,lum));",
    "  float sea=smoothstep(.01,.12,k.b-k.r)*smoothstep(A.z-.26,A.z-.12,w);float sky=1.-smoothstep(.16,.46,w);",
    "  float gust=.35+abs(W.y)*1.6;",
    "  u+=leaf*(n(vec2(u*26.+T*(.9+gust),w*18.))-.5)*.0052*gust+leaf*W.y*.0018*sin(T*2.3+u*31.);",
    "  w+=leaf*(n(vec2(u*22.,w*20.+T*1.3))-.5)*.0026*gust;",
    "  w+=sea*sin(w*620.-T*2.6+n(vec2(u*40.,T*.6))*5.)*.0016;u+=sea*(n(vec2(w*150.,T*1.1+u*8.))-.5)*.004;",
    "  u+=sky*(n(vec2(u*3.5-T*.021,w*7.))-.5)*.017;",
    /* a held drawing never sits quite still: eight fresh tracings a second */
    "  float fr=floor(T*8.);u+=(n(vec2(u*70.+fr*7.3,w*70.))-.5)*.0009;w+=(n(vec2(u*70.,w*70.+fr*5.1))-.5)*.0009;}",
    " u=1.-abs(mod(u,2.)-1.);w=min(abs(w),A.z);return texture2D(bg,vec2(u,w),blur).rgb;}",
    /* the ground's drawing: inked planks, flagstones or beaten earth, over the colours of the painting's own floor. fw: world units a pixel */
    "float ln(float x,float w,float fw){float d=abs(fract(x+.5)-.5);return 1.-smoothstep(w,w+max(fw,.0001)*1.4,d);}",
    "vec3 ground(vec2 g,vec3 c,vec2 fw){float ink=0.,sh=1.;",
    " if(K<.5){vec2 q=g/26.;vec2 i=floor(q);float r1=h(i),r2=h(i+7.);vec2 f=fract(q)-.5-vec2(r1-.5,r2-.5)*.6;float a=r2*3.1;f=vec2(f.x*cos(a)-f.y*sin(a),f.x*sin(a)+f.y*cos(a));",
    "  float k=1.-smoothstep(.02,.09,fw.y/26.);ink=step(.80,r1)*(1.-smoothstep(.03,.03+fw.x/13.+.02,abs(f.y)))*(1.-smoothstep(.16,.3,abs(f.x)))*k*.55;",
    "  sh=.86+.26*n(g*vec2(.012,.02))+.12*(n(g*vec2(.09,.16))-.5)*k;ink+=smoothstep(.61,.66,n(g*vec2(.018,.034)+4.))*(1.-smoothstep(.66,.71,n(g*vec2(.018,.034)+4.)))*.32;}",
    " else if(K<1.5){float x=g.x/72.+(n(vec2(g.y*.012,floor(g.x/72.)))-.5)*.05;float id=floor(x);float z=g.y/430.+h(vec2(id,3.));",
    "  sh=.80+.30*h(vec2(id,floor(z)));float gr=n(vec2(g.x*.42+id*9.,g.y*.011));sh*=.90+.2*gr;ink=max(ln(x-.5+.5,.022,fw.x/72.),ln(z,.006,fw.y/430.)*.9);",
    "  ink=max(ink,smoothstep(.70,.76,n(vec2(g.x*.30+id*5.,g.y*.009+id)))*.42*(1.-smoothstep(.6,2.4,fw.x)));}",
    " else{vec2 q=vec2(g.x/168.,g.y/132.);q+=(vec2(n(g*.013),n(g*.013+9.))-.5)*.10;float row=floor(q.y);q.x+=h(vec2(row,1.))*.9;vec2 id=vec2(floor(q.x),row);",
    "  sh=.82+.30*h(id);sh*=.92+.16*n(g*.05);ink=max(ln(q.x,.013,fw.x/168.),ln(q.y,.015,fw.y/132.));",
    "  float cr=n(g*.021+id*3.);ink=max(ink,step(.62,h(id+5.))*(1.-smoothstep(.006,.006+fw.x*.02+.012,abs(cr-.5)))*.6);}",
    " c*=sh;return mix(c,c*vec3(.20,.16,.17),clamp(ink,0.,1.)*.86);}",
    "void main(){vec2 s=(v*vec2(480.,270.))-S.zw;s=vec2(s.x*S.x-s.y*S.y,s.x*S.y+s.y*S.x);",
    " vec3 d=R*s.x+U*s.y-N*A.w;vec3 col;float t=d.y<0.?-P.y/d.y:1e9;vec2 g=P.xz+d.xz*min(t,1e5);float r=length(g-vec2(" + CEN + ".,0.));",
    " if(t<1e8&&r<" + RAD + ".){",
    "  vec2 q=g/760.;vec3 c1=texture2D(fl,q,2.6).rgb,c2=texture2D(fl,mat2(.62,.785,-.785,.62)*q*.37+.21,3.4).rgb;",
    "  float pat=n(g*.004+3.);col=mix(c1,c2,.25+.4*pat);col*=.9+.24*n(g*.0022);float fw=length(P-vec3(g.x,0.,g.y))/A.w;float gz=max(.05,-d.y/length(d));col=ground(g,col*1.12,vec2(mix(fw,fw/gz,abs(R.z)),mix(fw/gz,fw,abs(R.z))));",
    "  float far=smoothstep(.34,.98,r/" + RAD + ".);vec3 bd=vec3(g.x-" + CEN + ".,0.,g.y);",
    "  vec3 seam=pano(vec3(" + CEN + ".,2.,0.),vec3(bd.x,.012*r,bd.z),3.6,0.);col=mix(col,seam,far);",
    /* light pools where the fight is */
    "  float pool=1.-smoothstep(120.,980.,length((g-F)*vec2(1.,1.35)));col*=mix(.80,1.13,pool);",
    "  if(W.x>.03){float rp=(n(g*.05+W.z*1.7)+n(g*.021-W.z*.9)-1.);vec3 rd=vec3(d.x+rp*60.,abs(d.y)+rp*26.,d.z);vec3 rf=pano(vec3(g.x,1.,g.y),rd,2.2,0.);",
    "   float fres=pow(clamp(1.-abs(d.y)/length(d),0.,1.),3.);float pud=smoothstep(.32,.66,n(g*.0061+9.)+W.x*.34);col=mix(col*(1.-.34*W.x),rf*.92,W.x*pud*(.24+.6*fres));}",
    " }else col=pano(P,d,X.x,Q);",
    " col=col*tint+addc;float L=dot(col,vec3(.3,.59,.11));col=mix(vec3(L),col,X.z);col=mix(col,vec3(L*.72,L*.78,L*.9),X.w);col+=vec3(.55,.6,.75)*X.y;",
    " gl_FragColor=vec4(col,1.);}"
  ].join("\n");

  var glc = null, gl = null, prog = null, fprog = null, loc = {}, tex = {}, dead = false;
  function sh(type, src){ var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  function link(fs){ var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }
  function initGL(){
    if (gl || dead) return !!gl;
    try {
      glc = document.createElement("canvas"); glc.width = VIEW_W; glc.height = VIEW_H;
      gl = glc.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
      if (!gl) throw new Error("no WebGL");
      prog = link(FS); fprog = link(FS_FLOOR);
      ["bg","fl","P","R","U","N","S","A","W","X","F","K","Q","tint","addc"].forEach(function(k){ loc[k] = gl.getUniformLocation(prog, k); });
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      glc.addEventListener("webglcontextlost", function(e){ e.preventDefault(); gl = null; tex = {}; });
      glc.addEventListener("webglcontextrestored", function(){ dead = false; });
    } catch(e){ console.warn("[arena]", e); gl = null; dead = true; }
    return !!gl;
  }
  /* square (0..1) to the floor's four corners in the painting */
  function homography(q){
    var x = q.map(function(p){ return p[0] / 480; }), y = q.map(function(p){ return p[1] / 320; });
    var dx1 = x[1] - x[2], dx2 = x[3] - x[2], dx3 = x[0] - x[1] + x[2] - x[3], dy1 = y[1] - y[2], dy2 = y[3] - y[2], dy3 = y[0] - y[1] + y[2] - y[3];
    var det = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    return new Float32Array([x[1] - x[0] + g * x[1], y[1] - y[0] + g * y[1], g, x[3] - x[0] + h * x[3], y[3] - y[0] + h * y[3], h, x[0], y[0], 1]);
  }
  function texFor(id){
    var T = tex[id]; if (T) return T;
    var img = stageImgs[id]; if (!img || !img.complete || !img.naturalWidth) return null;
    for (var k in tex){ gl.deleteTexture(tex[k].bg); gl.deleteTexture(tex[k].fl); } tex = {};
    var max = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE)), an = gl.getExtension("EXT_texture_filter_anisotropic");
    var c = document.createElement("canvas"); c.width = max; c.height = max / 2;
    var x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
    T = { bg: gl.createTexture(), fl: gl.createTexture() };
    gl.bindTexture(gl.TEXTURE_2D, T.bg); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    /* flatten the painted floor once, into its own tile */
    var fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, T.fl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.fl, 0);
    gl.viewport(0, 0, 1024, 1024); gl.useProgram(fprog); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.bg);
    gl.uniform1i(gl.getUniformLocation(fprog, "bg"), 0); gl.uniformMatrix3fv(gl.getUniformLocation(fprog, "H"), false, homography((MAP[id] || MAP.italy).q));
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
    gl.bindTexture(gl.TEXTURE_2D, T.fl); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return (tex[id] = T);
  }

  /* ---------------------------------------------------------------- the camera
     yaw 0 is the side view; + swings the camera to the right end of the lane. zoom: pixels per unit at the focus. lens < 1 is a wider lens. */
  var C = { yaw: 0, pitch: .07, zoom: 1, x: CEN, y: 199, roll: 0, lens: 1, blur: .5 };
  var V = { yaw: 0, pitch: 0, zoom: 0, x: 0, y: 0, roll: 0, lens: 0, blur: 0 };
  var B = null;                                               /* this frame's basis */
  function basis(){
    var cy = Math.cos(C.yaw), sy = Math.sin(C.yaw), ct = Math.cos(C.pitch), st = Math.sin(C.pitch), dist = D0 * C.lens / C.zoom;
    var N = [sy * ct, st, cy * ct], R = [cy, 0, -sy], U = [-sy * st, ct, -cy * st];
    var P = [C.x + N[0] * dist, C.y + N[1] * dist, N[2] * dist];
    if (P[1] < 14){ P[1] = 14; }
    B = { N: N, R: R, U: U, P: P, foc: D0 * C.lens, cy: cy, mir: cy < 0 ? -1 : 1, sq: .76 + .24 * Math.abs(cy) };
  }
  function project(x, y, z){
    var a = x - B.P[0], b = y - B.P[1], c = z - B.P[2], d = -(a * B.N[0] + b * B.N[1] + c * B.N[2]);
    if (d < 60) return null;
    var s = B.foc / d;
    return { x: CX + (a * B.R[0] + c * B.R[2]) * s, y: CY - (a * B.U[0] + b * B.U[1] + c * B.U[2]) * s, s: s, d: d };
  }
  /* run one of the game's own drawing functions as a card standing at (x, z): inside, the old screen coordinates still work */
  function at(x, z, fn, o){
    var p = project(x + (o && o.dx || 0), 0, z); if (!p) return;
    var s = o && o.s ? clamp(p.s, o.s[0], o.s[1]) : p.s, m = o && o.text ? 1 : B.mir, sq = o && o.flat ? 1 : B.sq;
    if (p.x < -420 * s || p.x > VIEW_W + 420 * s) return;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(s * m * sq, s * (o && o.up ? o.up : 1)); ctx.translate(-(x - game.camX), -GROUND); fn(p); ctx.restore();
  }

  /* ---------------------------------------------------------------- the director */
  var MODE = { dynamic: 1, calm: .34, side: 0 };
  function mode(){ return navOpts.camera || (navOpts.camera = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? "calm" : "dynamic"); }
  var DIR = { t: 0, last: 0, beat: null, beatT: 0, side: 1, cineKey: "", seen: {} };
  function spring(k, target, w, dt){ /* critically damped */
    var x = C[k] - target, a = V[k] + w * x, e = Math.exp(-w * dt);
    C[k] = target + (x + a * dt) * e; V[k] = (V[k] - w * a * dt) * e;
  }
  function cut(o){ for (var k in o){ C[k] = o[k]; V[k] = 0; } }
  function beat(name, side){ DIR.beat = name; DIR.beatT = 0; if (side) DIR.side = side; }

  function cineShot(c, amt){
    var a = c.att, d = c.def, f = a.facing, u = c.u, s = Math.max(0, c.shot), L = cineCam(), k = amt > .5 ? 1 : amt > 0 ? .45 : 0, side = game.crashSide || 1;
    var o = { zoom: L.z, x: L.fx + game.camX, y: GROUND - L.fy, roll: L.tilt, lens: 1, pitch: .05, blur: 2.2, yaw: 0 };
    if (c.kind === "crash"){
      if (s === 0){ o.yaw = -side * lerp(.55, 1.02, u) * k; o.zoom = lerp(1.35, 1.7, u); o.lens = .6; o.x = d.x - side * 40; o.y = 120; o.pitch = .1; }
      else if (s === 1){ o.yaw = side * lerp(.9, .3, u) * k; o.zoom = 1.25; o.lens = .7; o.x = d.x; o.y = Math.max(110, GROUND - d.y + 60); o.pitch = lerp(-.16, .04, u); o.blur = .8; }
      else { o.yaw = side * lerp(.3, 0, u) * k; o.zoom = lerp(1.3, .8, u); o.x = d.x - side * 130 * u; o.y = 160; o.pitch = lerp(.04, .12, u); o.blur = .3; }
      return o;
    }
    if (c.kind === "brutal"){
      o.yaw = [-.62 * f, Math.PI + .5 * f, .55 * f, lerp(.55, 0, u) * f][s] * k; o.lens = [.75, .7, .62, .85][s]; o.pitch = [.02, -.03, -.02, .06][s];
      if (s === 1 && !k) o.yaw = 0;
      return o;
    }
    /* super: over the shoulder, side impact, the true reverse, low under the second blow, and out */
    o.yaw = [lerp(-1.12, -.92, u) * f, .3 * f, Math.PI - lerp(.5, .2, u) * f, lerp(.75, .5, u) * f, lerp(.6, 0, u) * f][s] * k;
    o.lens = [.62, .9, .75, .6, .8][s]; o.pitch = [.05, .02, .06, -.03, .06][s]; o.zoom = L.z * [.86, .92, .95, .84, 1][s];
    if (s === 0) o.x = a.x + f * 34;
    return o;
  }

  function direct(dt){
    var a = game.p1, b = game.p2, amt = MODE[mode()], T = DIR.t += dt;
    if (!(game.screen === "fight" || game.screen === "result") || !a || !b){           /* menus: a slow walk round the arena */
      var q = T * .1; spring("yaw", Math.sin(q) * .75 * Math.max(amt, .3), 1.2, dt); spring("pitch", .085 + .03 * Math.sin(q * 1.7), 1.2, dt); spring("zoom", .92 + .1 * Math.sin(q * 1.3), 1.2, dt);
      spring("x", 755, 2, dt); spring("y", 215, 2, dt); spring("roll", 0, 3, dt); spring("lens", .85, 2, dt); spring("blur", .3, 2, dt); return;
    }
    if (game.cine){
      var sh = cineShot(game.cine, amt), key = game.cine.kind + game.cine.shot;
      cut(sh); DIR.cineKey = key; return;
    }
    if (DIR.cineKey){ DIR.cineKey = ""; V.yaw = 0; C.yaw = Math.atan2(Math.sin(C.yaw), Math.cos(C.yaw)); if (Math.abs(C.yaw) > 1.4) C.yaw = .5 * (C.yaw > 0 ? 1 : -1); }
    var dist = Math.abs(a.x - b.x), mid = (a.x + b.x) / 2, air = Math.max(GROUND - a.y, GROUND - b.y, 0), g = game.cam || { kick: 0, tilt: 0 };
    var close = clamp(1 - (dist - 260) / 640, 0, 1);
    var yaw = Math.sin(T * .19) * .13 + clamp((mid - CEN) / 750, -1, 1) * -.16, pitch = .07 + .012 * Math.sin(T * .31), lens = 1, w = 3.2, roll = Math.sin(T * .37) * .0035, blur = .45;
    var zoom = clamp(VIEW_W * .9 / (dist + 330), .56, 1.24), lookX = mid + clamp((a.vx + b.vx) * .05, -50, 50), up = 0;

    /* what the fight is doing decides the shot; each beat holds a moment so the camera never twitches */
    var gr = a.state === "grapple" ? a : b.state === "grapple" ? b : null;
    if (gr && gr.gr){
      if (DIR.beat !== "throw") beat("throw", gr.facing);
      DIR.thr = gr.gr.k === "b" ? -1 : 1;
    } else {
      [a, b].forEach(function(f){
        var o = f === a ? b : a, st = DIR.seen[f.slot || (f === a ? 1 : 2)] || (DIR.seen[f.slot || (f === a ? 1 : 2)] = {}), M = f.state === "attack" && MOVES[f.move];
        if (M && M._sig && st.mv !== f.move && f.stateT < .12){ if (M._sig.isEx) beat("ex", f.facing); else if (M._sig.knockdown && DIR.beat !== "ex") beat("art", f.facing); }
        st.mv = f.state === "attack" ? f.move : null;
        var juggled = o.state === "hit" && !o.onGround && (o.comboN || 0) >= 1 && o.knock;
        if (juggled && !st.jug && DIR.beat !== "throw") beat("launch", f.facing);
        st.jug = juggled;
      });
    }
    DIR.beatT += dt;
    var bt = DIR.beatT, sd = DIR.side;
    if (DIR.beat === "throw"){
      if (bt < .42 || gr){ yaw = -sd * 1.03 * ss(0, .16, bt); lens = .62; zoom = Math.max(zoom, 1.16); pitch = .10; w = 9; blur = 1.4; }      /* in behind the thrower */
      else if (bt < 1.0){ yaw = sd * DIR.thr * .5; lens = .8; pitch = .035; w = 6; blur = .8; }                                              /* and round with the flight */
      else DIR.beat = null;
    } else if (DIR.beat === "ex"){
      if (bt < .5){ yaw = -sd * .85; lens = .66; zoom = Math.max(zoom, 1.14); w = 8; blur = 1.4; } else if (bt < .85){ yaw = sd * .28; w = 6; } else DIR.beat = null;
    } else if (DIR.beat === "art"){
      if (bt < .46){ yaw = -sd * .46; lens = .82; zoom *= 1.05; w = 6; } else DIR.beat = null;
    } else if (DIR.beat === "launch"){
      if (bt < .75){ yaw = sd * .44; pitch = -.012; lens = .78; up = 24; w = 5.5; blur = .8; } else DIR.beat = null;
    }
    if (a.state === "dash" || b.state === "dash") roll += (a.state === "dash" ? a.dashDir : b.dashDir) * .012;

    var ph = game.phase, pt = game.phaseT || 0;
    if (ph === "intro"){                       /* in from behind Player 1, round to the side */
      var iu = ss(0, .95, pt); yaw = lerp(-1.25, 0, iu); zoom = lerp(1.45, zoom, iu); lookX = lerp(a.x + 60, mid, iu); lens = lerp(.6, 1, iu); pitch = lerp(.03, .07, iu); w = pt < .06 ? 60 : 12; close = 1; DIR.beat = null;
    } else if (ph === "koWait"){ var wn = a.dead ? b : a; yaw = -wn.facing * .95; lens = .68; pitch = .02; zoom = Math.max(zoom, 1); w = 3.4; blur = 1; close = 1; }
    else if (ph === "roundEnd" || ph === "done"){
      var win = a.state === "win" ? a : b.state === "win" ? b : null;
      if (win){ yaw = win.facing * (.62 - .12 * pt); lookX = win.x; zoom = 1.42; lens = .8; pitch = .015; w = 2.6; blur = 2; close = 1; }
    }
    if (canvas.clientWidth < 620) zoom *= 1.14;               /* a phone in the hand: stand closer */
    yaw *= amt * lerp(.3, 1, close); lens = lerp(1, lens, Math.max(amt, .2)); if (amt < .5 && ph === "fight") pitch = .07;
    yaw = clamp(yaw, -1.3, 1.3);
    spring("yaw", yaw, w, dt); spring("pitch", pitch, w, dt); spring("lens", lens, w, dt); spring("blur", blur, 5, dt);
    spring("zoom", zoom * (1 + (g.kick || 0) * .8), g.kick > .02 ? 14 : zoom < C.zoom ? 7 : 3.4, dt);
    spring("x", lookX, 7, dt); spring("y", 199 / Math.max(.6, C.zoom) + Math.min(170, air * .5) + up, 6, dt);
    spring("roll", roll + (g.tilt || 0) * 1.2, 9, dt);
    if (ph === "fight"){
      if (Math.abs(C.yaw) > 1.06) C.yaw += (1.06 * Math.sign(C.yaw) - C.yaw) * Math.min(1, dt * 14);
      keepBoth(a, b);
    }
  }
  /* whatever the shot wants, both fighters stay on screen: pull back first, then slide */
  function keepBoth(a, b){
    for (var i = 0; i < 5; i++){
      basis(); var p = project(a.x, 80, a.gz || 0), q = project(b.x, 80, b.gz || 0), M = 78;
      if (!p || !q){ C.zoom *= .8; continue; }
      var lo = Math.min(p.x, q.x), hi = Math.max(p.x, q.x), over = (hi - lo) / (VIEW_W - 2 * M);
      if (over > 1){ C.zoom = Math.max(.42, C.zoom / Math.min(1.25, over)); V.zoom = Math.min(0, V.zoom); C.x += ((a.x + b.x) / 2 - C.x) * .5; continue; }
      var sh = lo < M ? lo - M : hi > VIEW_W - M ? hi - (VIEW_W - M) : 0; if (!sh) return;
      C.x += sh / (C.zoom * Math.max(.45, Math.abs(Math.cos(C.yaw))));
    }
  }

  /* ---------------------------------------------------------------- things that stand in the arena */
  function ink(st, k){ var h = parseInt(st.fg.slice(1), 16), f = k == null ? .55 : k; return "rgb(" + [(h >> 16) & 255, (h >> 8) & 255, h & 255].map(function(c){ return Math.round(c * f); }).join(",") + ")"; }
  var RIMC = "255,200,140";
  var PROP = {
    lantern: function(x, y, s, st, p, T, wind){
      ctx.fillStyle = ink(st, .5); ctx.fillRect(x - 4 * s, y - 210 * s, 8 * s, 210 * s); ctx.fillRect(x - 4 * s, y - 206 * s, 46 * s, 6 * s);
      ctx.fillStyle = "rgba(" + RIMC + ",.45)"; ctx.fillRect(x + 2 * s, y - 206 * s, 1.6 * s, 200 * s);
      var a = Math.sin(T * 1.6 + p.k) * .1 + wind * .4, ex = x + 38 * s + Math.sin(a) * 30 * s, ey = y - 200 * s + Math.cos(a) * 30 * s, fl = .8 + .2 * Math.sin(T * 7 + p.k * 5) * Math.sin(T * 3.1);
      glow(ex, ey + 10 * s, 70 * s, "255,190,110", .5 * fl); ctx.fillStyle = "#ffb964"; ctx.beginPath(); ctx.ellipse(ex, ey + 12 * s, 12 * s, 17 * s, a, 0, TAU); ctx.fill();
      ctx.fillStyle = "#2a1a10"; ctx.fillRect(ex - 7 * s, ey - 7 * s, 14 * s, 4 * s); ctx.fillRect(ex - 7 * s, ey + 27 * s, 14 * s, 4 * s);
    },
    torch: function(x, y, s, st, p, T, wind){
      ctx.fillStyle = ink(st, .5); ctx.beginPath(); ctx.moveTo(x - 5 * s, y); ctx.lineTo(x - 3 * s, y - 130 * s); ctx.lineTo(x + 3 * s, y - 130 * s); ctx.lineTo(x + 5 * s, y); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 17 * s, y - 146 * s); ctx.lineTo(x + 17 * s, y - 146 * s); ctx.lineTo(x + 8 * s, y - 124 * s); ctx.lineTo(x - 8 * s, y - 124 * s); ctx.fill();
      glow(x, y - 162 * s, 120 * s, "255,150,60", .42 + .08 * Math.sin(T * 9 + p.k)); glow(x, y, 90 * s, "255,150,60", .14, .3);
      for (var k = 0; k < 3; k++){ var fh = (48 - k * 13 + 8 * Math.sin(T * 12 + k * 2 + p.k)) * s, fw = (13 - k * 3.5) * s, ln = (wind * 26 + Math.sin(T * 8 + k + p.k) * 5) * s;
        ctx.fillStyle = ["#f0501e", "#ff9a3c", "#ffe9a0"][k]; ctx.beginPath(); ctx.moveTo(x - fw, y - 144 * s); ctx.quadraticCurveTo(x - fw * 1.1 + ln * .3, y - 144 * s - fh * .5, x + ln, y - 144 * s - fh); ctx.quadraticCurveTo(x + fw * 1.2 + ln * .3, y - 144 * s - fh * .4, x + fw, y - 144 * s); ctx.fill(); }
    },
    banner: function(x, y, s, st, p, T, wind){
      ctx.fillStyle = ink(st, .5); ctx.fillRect(x - 4 * s, y - 300 * s, 8 * s, 300 * s); ctx.fillStyle = "rgba(" + RIMC + ",.4)"; ctx.fillRect(x + 2 * s, y - 296 * s, 1.6 * s, 290 * s);
      var col = ambStyle().banners || ["#7a2a1c", "#8a5a1c", "#2c4a5a"][p.k % 3 | 0], n = 9;
      ctx.fillStyle = col; ctx.beginPath();
      for (var side = 0; side < 2; side++) for (var i = 0; i <= n; i++){ var j = side ? n - i : i, u = j / n, wv = Math.sin(T * (3 + Math.abs(wind) * 3) - u * 5 + p.k) * 13 * u * (1 + Math.abs(wind)); var px = x + 5 * s + u * 92 * s, py = y - (side ? 160 - 26 * Math.sin(u * 3.1) : 292) * s + (wv + 10 * u * u) * s; if (!side && !i) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = "rgba(20,10,4,.75)"; ctx.lineWidth = 2 * s; ctx.stroke();
      ctx.fillStyle = "rgba(240,196,106,.8)"; var wm = Math.sin(T * (3 + Math.abs(wind) * 3) - 2.4 + p.k) * 6.5 * s; ctx.beginPath(); ctx.arc(x + 50 * s, y - 226 * s + wm, 17 * s, 0, TAU); ctx.fill(); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + 50 * s, y - 226 * s + wm, 10 * s, 0, TAU); ctx.fill();
    },
    rock: function(x, y, s, st, p){
      ctx.fillStyle = ink(st, .75); ctx.beginPath(); ctx.moveTo(x - 62 * s, y + 4); ctx.lineTo(x - 46 * s, y - 40 * s); ctx.lineTo(x - 8 * s, y - (58 + 20 * hash(p.k)) * s); ctx.lineTo(x + 34 * s, y - 36 * s); ctx.lineTo(x + 60 * s, y + 4); ctx.fill();
      ctx.fillStyle = "rgba(" + RIMC + ",.2)"; ctx.beginPath(); ctx.moveTo(x - 46 * s, y - 40 * s); ctx.lineTo(x - 8 * s, y - (58 + 20 * hash(p.k)) * s); ctx.lineTo(x + 34 * s, y - 36 * s); ctx.lineTo(x - 4 * s, y - 42 * s); ctx.fill();
    },
    tuft: function(x, y, s, st, p, T, wind){
      var hy = game.hype || 0;
      for (var b = 0; b < 15; b++){ var r = hash(p.k * 9 + b), h = (22 + 40 * r) * s, bx = x + (b - 7) * 4.4 * s, bd = (wind * 26 + Math.sin(T * 2.1 + b * .5 + p.k) * (3 + Math.abs(wind) * 8) + hy * 5 * Math.sin(T * 8 + b)) * s * (h / (40 * s)) + (b - 7) * 3.4 * s;
        ctx.fillStyle = b % 3 ? p.c2 : p.c1; blade(bx, y + 4, h, 3.4 * s, bd); }
    },
    person: function(x, y, s, st, p, T){
      var hy = game.hype || 0, c = card(p.k, st), j = Math.abs(Math.sin(T * (4 + hash(p.k) * 3) + p.k)) * (1 + hy * 24) * s, h = 158 * s, sw = Math.sin(T * (1.4 + hash(p.k)) + p.k) * .02 + Math.sin(T * 8 + p.k) * .06 * hy;
      if (!c) return; ctx.translate(x, y + 3); ctx.fillStyle = "rgba(12,7,3,.35)"; ctx.beginPath(); ctx.ellipse(0, 0, 30 * s, 6 * s, 0, 0, TAU); ctx.fill();
      ctx.translate(0, -j); ctx.rotate(sw); ctx.scale(hash(p.k * 5) > .5 ? -1 : 1, 1); ctx.drawImage(c, -h * c.width / c.height / 2, -h, h * c.width / c.height, h);
    }
  };
  /* the people round the ring: the game's own painted warriors, in shadow, with the evening on their shoulders */
  var cards = { key: "", list: [] };
  function card(k){
    var A = area(), key = game.stageId + (game.zone || 0);
    if (cards.key !== key){ cards.key = key; cards.list = []; }
    var ids = Object.keys(spriteImgs), n = Math.floor(hash(k * 3.7) * ids.length), c = cards.list[n]; if (c) return c;
    var im = spriteImgs[ids[n]]; if (!im || !im.complete || !im.naturalWidth) return null;
    c = document.createElement("canvas"); c.height = 200; c.width = Math.ceil(200 * im.naturalWidth / im.naturalHeight) + 6; var x = c.getContext("2d");
    x.drawImage(im, 3, 0, c.width - 6, 200); x.globalCompositeOperation = "source-atop"; x.fillStyle = "rgba(" + [34 * A.tint[0], 22 * A.tint[1], 18 * A.tint[2]].map(Math.round) + ",.80)"; x.fillRect(0, 0, c.width, 200);
    var e = document.createElement("canvas"); e.width = c.width; e.height = 200; var y = e.getContext("2d"); y.drawImage(im, 3, 0, c.width - 6, 200); y.globalCompositeOperation = "destination-out"; y.drawImage(im, 0, 2, c.width - 6, 200); y.globalCompositeOperation = "source-in"; y.fillStyle = "rgba(" + RIMC + ",.75)"; y.fillRect(0, 0, c.width, 200);
    x.globalCompositeOperation = "source-over"; x.drawImage(e, 0, 0); return (cards.list[n] = c);
  }
  function blade(x, y, h, w, bend){ ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * .4 + bend * .2, y - h * .6, x + bend, y - h); ctx.quadraticCurveTo(x + w * .8 + bend * .3, y - h * .5, x + w, y); ctx.fill(); }
  /* out-of-focus growth right in front of the lens, kept to the edges of the frame so it never covers the fight */
  function foreground(pan, T, wind){
    var id = game.stageId; if (!GROW[id]) return; var W = VIEW_W + 420, hy = game.hype || 0;
    for (var i = 0; i < 11; i++){
      var x = ((i * 139 + (i % 3) * 41 - pan * 1.5) % W + W) % W - 210, e = ss(.27, .5, Math.abs(x / VIEW_W - .5)); if (e < .03) continue;
      ctx.globalAlpha = .93 * e;
      for (var b = 0; b < 17; b++){ var r = hash(i * 31 + b), h = (40 + 74 * r) * (.75 + .45 * e), bd = wind * 46 + Math.sin(T * 1.9 + b * .4 + i) * (6 + Math.abs(wind) * 12) + hy * Math.sin(T * 8 + b) * 4 + (b - 8) * 5;
        ctx.fillStyle = b % 4 ? "#0c0a07" : "#1b1a10"; blade(x + (b - 8) * 8, VIEW_H + 8, h, 5, bd); }
    }
    ctx.globalAlpha = 1;
  }
  function glow(x, y, r, rgb, a, flat){
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.translate(x, y); if (flat) ctx.scale(1, flat);
    var g = ctx.createRadialGradient(0, 0, 1, 0, 0, r); g.addColorStop(0, "rgba(" + rgb + "," + a + ")"); g.addColorStop(1, "rgba(" + rgb + ",0)"); ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
  }
  /* what grows or stands at each arena, laid out once per area */
  var GROW = { japan: ["#4a5a34", "#2a3320"], norse: ["#5a6a4a", "#26332c"], china: ["#5e6f58", "#33443c"], aztec: ["#4a5a24", "#222c14"], zulu: ["#8a7236", "#4a3c1c"], ndongo: ["#8a6a30", "#4a2e18"], kush: ["#a88a4c", "#5a4424"],
    mactan: null, melaka: null, italy: null, rome: null, ayutthaya: ["#5a6a30", "#2c361c"], ohio: ["#a85a28", "#4a2c18"], araucania: ["#6a5a9a", "#2c3424"], palmares: ["#5a7030", "#26341a"] };
  var set = { key: "" };
  function layout(){
    var id = game.stageId, z = (game.zone || 0) % 3, key = id + z; if (set.key === key) return set.items;
    var st = ambStyle(), items = [], i, a, seed = id.length * 7 + id.charCodeAt(0) + z * 31, main = area().props;
    var kinds = main === "home" ? (st.lanterns ? ["lantern"] : st.fire ? ["torch"] : st.banners ? ["banner"] : ["rock"]) : main === "torch" ? ["torch", st.lanterns ? "lantern" : "torch"] : ["banner", "rock"];
    for (i = 0; i < 12; i++){ a = (i + .5 + (hash(seed + i) - .5) * .5) / 12 * TAU; items.push({ kind: kinds[i % kinds.length], x: CEN + Math.sin(a) * 1080, z: -Math.cos(a) * 600, s: .95 + hash(seed + i * 3) * .3, k: i + seed }); }
    if (GROW[id]) for (i = 0; i < 46; i++){ a = hash(seed + i * 5) * TAU; var r = (FLOOR[id] ? 1.55 : 1) + hash(seed + i * 7) * .75; items.push({ kind: hash(seed + i) > .9 ? "rock" : "tuft", x: CEN + Math.sin(a) * 900 * r, z: -Math.cos(a) * 330 * r, s: .7 + hash(i) * .7, k: i, c1: GROW[id][0], c2: GROW[id][1] }); }
    if (st.crowd) for (i = 0; i < 72; i++){ a = i / 72 * TAU; var row = i % 2; items.push({ kind: "person", x: CEN + Math.sin(a) * (1010 + row * 60), z: -Math.cos(a) * (560 + row * 70), s: .92 + hash(i + seed) * .22, k: i + seed, c1: ["#1c1410", "#2a1c14", "#38241a", "#241820"][(hash(i * 3 + seed) * 4) | 0] }); }
    set.key = key; return (set.items = items);
  }

  /* the rail at each end of the lane: posts and beams in true perspective, cracked by the first body, gone after the second */
  function fence(side, st, out){
    var x = side ? WORLD_W - 26 : 26, hurt = (game.brk || [0, 0])[side], n = 7, cr = game.cine && game.cine.kind === "crash" && (game.crashSide > 0) === !!side && (game.cine.shot > 0 || game.cine.hits[0]);
    var col = ink(st, 1.25), dark = ink(st, .6), i;
    function quad(x0, y0, z0, x1, y1, z1, w, c){ var a = project(x0, y0, z0), b = project(x1, y1, z1); if (!a || !b) return; ctx.strokeStyle = dark; ctx.lineCap = "butt"; ctx.lineWidth = w * (a.s + b.s) / 2 + 3; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.strokeStyle = c || col; ctx.lineWidth = w * (a.s + b.s) / 2; ctx.stroke(); }
    for (i = 0; i < n; i++) (function(i){
      var z = -270 + i * 90, mid = Math.abs(z) < 100, broken = cr && mid, lean = hurt && mid ? (side ? 1 : -1) * (9 + 8 * hash(i)) : 0;
      out.push({ x: x, z: z, f: function(){
        if (i < n - 1){ var z1 = z + 90; for (var k = 0; k < 2; k++){ var yy = 52 + k * 44; if (broken || (cr && Math.abs(z1) < 100)){ quad(x, yy, z, x + (side ? 1 : -1) * 20, yy - 20, z + 26, 7); continue; }
          if (hurt && mid && Math.abs(z1) < 100){ var sagv = (side ? 1 : -1) * 16; quad(x + lean, yy, z, x + sagv, yy - 16 - 8 * k, z + 45, 7); quad(x + sagv, yy - 13 - 8 * k, z + 45, x + lean, yy, z1, 7); } else quad(x, yy, z, x, yy, z1, 7); } }
        quad(x, 0, z, x + lean, broken ? 38 : 118, z, 13);
        if (!broken){ var tp = project(x + lean, 121, z); if (tp){ ctx.fillStyle = dark; ctx.fillRect(tp.x - 9 * tp.s, tp.y - 2 * tp.s, 18 * tp.s, 6 * tp.s); } }
      } });
    })(i);
  }

  /* ---------------------------------------------------------------- one frame */
  /* Quality: [canvas sharpness, backdrop sharpness, living backdrop]. If frames run long the painting behind the fight gives way first,
     the fighters last. It only ever steps down, so it cannot flicker between two looks. */
  var TIER = [[2, 1.3, 1], [1.5, 1, 1], [1.25, .8, 1], [1, .6, 0]], tier = (window.matchMedia && matchMedia("(pointer: coarse)").matches) ? 1 : 0;
  var S = 1, frameMs = 16, lastTs = 0, slow = 0;
  function fitCanvas(dtMs){
    if (dtMs > 0 && dtMs < 120){ frameMs += (dtMs - frameMs) * .05; slow = frameMs > 20.5 ? slow + 1 : Math.max(0, slow - 2); }
    if (slow > 80 && tier < 3){ tier++; slow = 0; frameMs = 16; }
    var t = TIER[tier], css = canvas.clientWidth || VIEW_W, dpr = window.devicePixelRatio || 1, want = Math.round(clamp(css * dpr / VIEW_W, 1, t[0]) * 8) / 8;
    if (want !== S || canvas.width !== Math.round(VIEW_W * want)){ S = want; canvas.width = Math.round(VIEW_W * S); canvas.height = Math.round(VIEW_H * S); }
    ctx.setTransform(S, 0, 0, S, 0, 0);
    var k = Math.min(S, t[1]), gw = Math.round(VIEW_W * k), gh = Math.round(VIEW_H * k); if (glc.width !== gw){ glc.width = gw; glc.height = gh; }
  }
  function drawWorld(T, shx, shy){
    var A = area(), m = MAP[game.stageId] || MAP.italy, wx = game.wx || { wet: 0, wind: 0, rain: 0, flash: 0 }, dark = game.cine && game.cine.kind !== "crash" && game.cine.kind !== "boss" ? .5 : 1;
    gl.viewport(0, 0, glc.width, glc.height); gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.bg); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.fl);
    gl.uniform1i(loc.bg, 0); gl.uniform1i(loc.fl, 1);
    gl.uniform3fv(loc.P, B.P); gl.uniform3fv(loc.R, B.R); gl.uniform3fv(loc.U, B.U); gl.uniform3fv(loc.N, B.N);
    gl.uniform4f(loc.S, Math.cos(C.roll), Math.sin(C.roll), shx, -shy); gl.uniform4f(loc.A, A.a, A.W, m.b + A.lift, B.foc);
    gl.uniform4f(loc.W, wx.kind === "dust" || wx.kind === "smoke" ? 0 : wx.wet, wx.wind, game.time % 1000, wx.rain); gl.uniform4f(loc.X, C.blur, wx.flash ? wx.flash * wx.flash * .4 : 0, 1.04, .32 * wx.rain);
    gl.uniform2f(loc.F, C.x, 0); gl.uniform1f(loc.Q, TIER[tier][2]); gl.uniform1f(loc.K, FLOOR[game.stageId] || 0); gl.uniform3f(loc.tint, A.tint[0] * dark, A.tint[1] * dark, A.tint[2] * dark); gl.uniform3fv(loc.addc, A.add);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(glc, 0, 0, canvas.width, canvas.height); ctx.restore();
  }
  function relight(){
    var st = ambStyle(), c = (st.rays || "255,200,140").split(",").map(Number), A = area(), e = EraRig.env, wx = game.wx || { wind: 0, rain: 0, flash: 0 };
    RIMC = st.rays || RIMC; e.rim = [c[0] / 255 * A.tint[0], c[1] / 255 * A.tint[1], c[2] / 255 * A.tint[2]]; e.rimK = .5 * (1 - .4 * wx.rain) + (wx.flash || 0) * .8;
    e.dir = [clamp(.35 * Math.cos(C.yaw) - Math.sin(C.yaw), -1, 1), -.75]; e.amb = [.55 + .45 * A.tint[0], .55 + .45 * A.tint[1], .55 + .45 * A.tint[2]]; e.ambK = .22 + (A.props === "torch" ? .22 : 0); e.wind = wx.wind;
  }
  function one(name, arr, fn, xz, o){ /* draw a list's members each at their own place */
    var L = game[name]; if (!L || !L.length) return;
    for (var i = 0; i < L.length; i++) (function(it){ game[name] = [it]; at(it.x, it.z || 0, fn, o); })(L[i]);
    game[name] = L;
  }
  function particles(){
    var L = game.particles;
    for (var i = 0; i < L.length; i++){
      var p = L[i]; if (p.dz == null) p.dz = (Math.random() - .5) * 80;
      var q = project(p.x, GROUND - p.y, p.dz); if (!q) continue;
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      if (p.streak){ var e = project(p.x - p.vx * .035, GROUND - p.y + p.vy * .035, p.dz); if (!e) continue; ctx.strokeStyle = p.color; ctx.lineWidth = p.size * q.s; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(e.x, e.y); ctx.stroke(); continue; }
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(.3, p.size * q.s * (1 - p.t / p.life * .5)), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function cineGlow(){
    var c = game.cine, a = c.att, d = c.def; if (c.kind === "crash"){ drawCineBackdrop(); return; }
    var foc = c.kind === "brutal" ? d : c.shot === 0 ? a : d, p = project(foc.x, GROUND - foc.y + 100, 0); if (!p) return;
    glow(p.x, p.y, 330, c.kind === "brutal" ? "220,40,26" : "255,226,170", c.kind === "brutal" ? .5 : .3);
    ctx.save(); ctx.strokeStyle = c.kind === "brutal" ? "rgba(255,120,90,.4)" : "rgba(255,243,214,.42)";
    for (var i = 0; i < 40; i++){ var an = i * .2417 * TAU + Math.floor(c.t * 14) * .7, r0 = 210 + (i * 53) % 90, r1 = r0 + 260 + (i * 31) % 220; ctx.lineWidth = 1 + (i % 3); ctx.beginPath(); ctx.moveTo(p.x + Math.cos(an) * r0, p.y + Math.sin(an) * r0 * .8); ctx.lineTo(p.x + Math.cos(an) * r1, p.y + Math.sin(an) * r1 * .8); ctx.stroke(); }
    ctx.restore();
  }
  function frame(T){
    var now = performance.now(), dtMs = now - lastTs; lastTs = now; var dt = ARENA.dt || clamp(dtMs / 1000, 0, .05);
    if (game.paused) dt = 0;
    fitCanvas(dtMs); direct(dt); basis(); relight();
    var fight = game.screen === "fight" || game.screen === "result", a = fight ? game.p1 : game.attractP1, b = fight ? game.p2 : game.attractP2, st = stageById(game.stageId), time = game.time, wind = game.wx ? game.wx.wind : 0;
    var shake = game.shake > .2 ? game.shake : 0, shx = (Math.random() - .5) * shake, shy = (Math.random() - .5) * shake * .6;
    drawWorld(T, shx, shy);
    ctx.save(); ctx.translate(CX + shx, CY + shy); ctx.rotate(C.roll); ctx.translate(-CX, -CY);
    var pan = C.x - CX + C.yaw * 1250;
    AMB.d3 = true; try { drawAmbientBack(pan); } finally { AMB.d3 = false; }
    var dc = AMB.decals; dc.forEach(function(d){ AMB.decals = [d]; at(d.x, 0, function(){ drawGroundDecals(game.camX); }, { flat: 1 }); }); AMB.decals = dc;

    var items = layout().map(function(p){ return { x: p.x, z: p.z, p: p }; });
    if (fight){ fence(0, st, items); fence(1, st, items); }
    var camD = D0 * C.lens / C.zoom;
    if (game.cine) cineGlow();
    items.forEach(function(it){ var q = project(it.x, 0, it.z); it.d = q ? q.d : -1; it.q = q; });
    items.sort(function(m, n){ return n.d - m.d; });
    function drawItem(it){
      var q = it.q; if (!q || q.x < -260 * q.s || q.x > VIEW_W + 260 * q.s) return;
      var near = camD - it.d, al = 1 - ss(150, 330, near); if (al <= .02) return;        /* anything between the lens and the fight steps aside */
      ctx.save(); ctx.globalAlpha = al * (game.cine ? .55 : 1);
      if (it.f) it.f(); else PROP[it.p.kind](q.x, q.y, it.p.s * q.s, st, it.p, time, wind);
      ctx.restore();
    }
    var fd = a && project(a.x, 0, 0), front = [], cutD = fd ? Math.min(fd.d, b ? (project(b.x, 0, 0) || fd).d : fd.d) - 30 : 0;
    items.forEach(function(it){ if (it.d > 0 && it.d < cutD) front.push(it); else drawItem(it); });

    if (a && b){
      var pair = [a, b].map(function(f){ var z = f.gz || 0, q = project(f.x, 0, z); var v = window.RB && RB.on ? RB.vis[f === a ? 0 : 1] : null; return { f: f, z: z, d: q ? q.d : 0, dx: v ? v.x : 0, dy: v ? v.y : 0 }; });
      pair.forEach(function(e){ at(e.f.x, e.z, function(){ drawShadow(e.f); }, { dx: e.dx, up: .55 + 2.2 * Math.max(0, C.pitch), flat: 1 }); });
      var top = function(e){ var f = e.f; return f.state === "attack" || f.state === "grapple" ? 1 : 0; };
      pair.sort(function(m, n){ return Math.abs(n.d - m.d) > 34 ? n.d - m.d : top(m) - top(n); });
      if (fight && game.wx && game.wx.wet > .2 && game.wx.kind !== "dust") pair.forEach(function(e){ at(e.f.x, e.z, function(){ ctx.translate(0, GROUND * 2); ctx.scale(1, -1); ctx.globalAlpha = .2 * game.wx.wet; FX.quiet = true; drawFighter(e.f); FX.quiet = false; }, {}); });
      if (fight) one("relics", null, drawRelics, null, { flat: 1 });
      pair.forEach(function(e){
        FX.under(e.f, e.z);
        var jolt = game.hitstop > 0 && e.f.state === "hit" ? (Math.floor(now / 28) % 2 ? 4 : -4) : 0;          /* the struck body shudders while time holds */
        at(e.f.x, e.z, function(){ ctx.translate(jolt, e.dy); if (fight){ drawPowerAura(e.f); drawHasteGhosts(e.f); } drawFighter(e.f); }, { dx: e.dx });
        FX.over(e.f, e.z);
      });
      if (fight){ (game.projectiles || []).forEach(function(p){ at(p.x, 0, function(){ drawProjectile(p); }); }); one("sigProjectiles", null, drawSigProjectiles); }
    }
    front.forEach(drawItem);
    particles(); FX.draw(dt);
    if (FX.flashes) FX.flashes(); else one("hitFlashes", null, drawHitFlashes, null, {});
    one("bolts", null, drawBolts, null, { flat: 1 }); one("pops", null, drawPops, null, { s: [.85, 1.2], text: 1, flat: 1 });
    drawAmbientFront();
    if (fight){ weatherVisuals(); if (!game.cine && !ambStyle().crowd) foreground(pan, time, wind); drawWeather(); }
    if (game.cine && game.cine.kind !== "crash" && game.cine.kind !== "boss") at(game.cine.def.x, 0, drawCineOverlayWorld);
    ctx.restore();
    if (fight){
      if (!game.cine && ambStyle().crowd) drawCrowd(pan * .8);
      if (game.cine) drawCineOverlayScreen();
      drawComboCounter(); drawPowerHud(); FX.screen();
      if (game.impactFlash > 0){ ctx.globalAlpha = clamp(game.impactFlash / .07, 0, 1) * .26; ctx.fillStyle = "#fff6e0"; ctx.fillRect(0, 0, VIEW_W, VIEW_H); ctx.globalAlpha = 1; }
    }
    if (!vig || vig.c !== ctx){ vig = ctx.createRadialGradient(CX, CY, VIEW_H * .42, CX, CY, VIEW_H * .85); vig.addColorStop(0, "rgba(0,0,0,0)"); vig.addColorStop(1, "rgba(10,5,0,.34)"); }
    ctx.fillStyle = vig; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  var vig = null;
  /* the painted effects live in fx2d.js; without it these do nothing */
  var FX = window.EraFX || { under: function(){}, over: function(){}, draw: function(){}, screen: function(){}, quiet: false };

  var _render = render;
  render = function(){
    var T = null, on = game.mode !== "campaign" || game.attract || !(game.screen === "fight" || game.screen === "result");
    if (on && navOpts.camera !== "classic" && initGL()) T = texFor(game.stageId);
    if (game.attract && !game.attractP1){ _render(); return; }
    if (!T || (game.screen === "fight" && game.mode === "campaign")){
      if (canvas.width !== VIEW_W){ canvas.width = VIEW_W; canvas.height = VIEW_H; S = 1; } ctx.setTransform(1, 0, 0, 1, 0, 0);
      ARENA.live = false; _render(); return;
    }
    ARENA.live = true; frame(T);
  };

  /* ---------------------------------------------------------------- Options: Camera */
  var NAMES = { dynamic: "Dynamic", calm: "Calm", side: "Side-on" }, ORDER = ["dynamic", "calm", "side"];
  var rum = document.getElementById("optRumble");
  if (rum){
    var row = document.createElement("button"); row.className = "opt-row"; row.id = "optCamera"; row.setAttribute("data-adjust", "1");
    row.innerHTML = '<span>Fight Camera</span><b id="optCameraVal"></b>'; rum.parentNode.insertBefore(row, rum);
    var _adj = navAdjust, _sync = navSyncOpts;
    navSyncOpts = function(){ _sync(); document.getElementById("optCameraVal").textContent = NAMES[mode()]; };
    navAdjust = function(el, dir){ if (el.id === "optCamera"){ navOpts.camera = ORDER[(ORDER.indexOf(mode()) + (dir || 1) + 3) % 3]; navSaveOpts(); sfx("click"); navSyncOpts(); return; } _adj(el, dir); };
    row.addEventListener("click", function(){ navAdjust(row, 1); }); navSyncOpts();
  }

  var ARENA = window.ARENA = { C: C, V: V, DIR: DIR, project: project, at: at, cut: cut, live: false, dt: 0, area: area, get basis(){ return B; }, get scale(){ return S; }, get ms(){ return frameMs; }, get tier(){ return tier; }, set tier(v){ tier = v; } };
})();
