(()=>{var se=16,le=8;var He=new Float32Array([.04,.04,.05,.06,.07,.08,.1,.12,.14,.16,.18,.22,.3,.05,.25,.1,-.08,-.08,-.07,-.06,-.05,-.04,.02,.05,.12,.18,.24,.3,.55,0,.2,.05,0,0,0,0,.02,.02,.04,.04,.06,.08,.1,.12,.15,.4,.95,.2,-.05,-.05,-.06,-.06,-.07,-.08,-.09,-.1,-.11,-.12,-.13,-.14,-.2,-.25,-.85,-.35,0,0,0,0,0,0,0,0,.02,.02,.04,.04,.05,.2,.3,.95,.08,.08,.08,.08,.08,.08,.08,.08,.08,.08,.08,.08,.1,.1,.15,.05,-.05,-.05,-.04,-.04,-.03,-.02,0,.02,.04,.1,.25,.45,.4,0,.1,0,-.04,-.04,-.04,-.04,-.06,-.06,-.08,-.08,-.1,-.1,-.12,-.12,-.15,-.45,-.6,-.2]),et=new Float32Array([-.04,-.08,-.38,.28,-.42,-.05,-.15,.18]),tt=(()=>{let e=new Float32Array(se*le);for(let t=0;t<le;t++)for(let n=0;n<se;n++)e[n*le+t]=He[t*se+n];return e})(),at=new Float32Array([.65,-.1,.75,.45,-.08,.8,.3,-.11,.7,-.25,.08,-.55,.15,-.06,.45,.35,-.05,.4,.25,-.04,.6,-.15,.06,-.35]),nt=new Float32Array([0,0,-.25]);var rt=new Float32Array([0,.12,0,-.55,-.04,.08,0,-.06,.22,-.18,-.14,.68,.42,-.22,.55,-.58,.05,-.12,.58,.05,-.12,0,.1,-.18]),it=new Float32Array([0,.02,-.22]);function De(e,t){let n=null;try{let m=t!=null?t:typeof location!="undefined"?location.search:"";n=new URLSearchParams(m).get("xbox")}catch{}if(n==="0")return null;if(n==="series-x"||n==="series-s"||n==="one"||n==="unknown")return n;if(n==="1")return"unknown";let l=e!=null?e:typeof navigator!="undefined"&&navigator.userAgent||"";return/Xbox Series S/i.test(l)?"series-s":/Xbox Series X/i.test(l)?"series-x":/Xbox One/i.test(l)?"one":/\bXbox\b/i.test(l)?"unknown":null}function Oe(e=De()){if(!e||typeof document=="undefined")return e;document.documentElement.classList.add("tv","xbox",`xbox-${e}`);try{navigator.gamepadInputEmulation="gamepad"}catch{}return e}function ue(){if(typeof navigator=="undefined")return{isMobile:!1,isTv:!1,isAndroidApp:!1,xbox:null};let e=navigator.userAgent||"",t=typeof window!="undefined"?window:{},n=!!t.Capacitor||!!t.__plajahAndroidHardware||/Plajah\/[\d.]+\s+Android|;\s*wv\)/i.test(e),l=De(e),m=!!l||/PlajahTV|Android TV|AFTM|AFTB|AFTS|AFTT|BRAVIA|SmartTV|Smart-TV|Tizen|CrKey|GoogleTV|HbbTV/i.test(e),x=null;try{if(typeof location!="undefined"){let c=new URLSearchParams(location.search).get("phone");c==="1"?x=!0:c==="0"&&(x=!1)}}catch{}let p=typeof matchMedia=="function"&&matchMedia("(pointer: coarse)").matches&&!matchMedia("(any-pointer: fine)").matches,h=/Android|iPhone|iPad|iPod|Mobile|Silk/i.test(e)||/Macintosh/.test(e)&&(navigator.maxTouchPoints||0)>1;return{isMobile:x!==null?x:!m&&(n||h||p),isTv:m,isAndroidApp:n,xbox:l}}function Ie(){if(typeof window=="undefined")return null;for(let e of[window,window.parent,window.top])try{let t=e==null?void 0:e.__plajahAndroidHardware;if(t&&typeof t=="object")return t}catch{}return null}function P(e){var t;if(typeof window=="undefined")return null;for(let n of[window,window.parent,window.top])try{let l=n==null?void 0:n.Capacitor;if((t=l==null?void 0:l.Plugins)!=null&&t[e])return l.Plugins[e]}catch{}return null}var W={async getHardwareProfile(){let e=P("PlajahGameRuntime");if(!(e!=null&&e.getHardwareProfile))return Ie();try{return await e.getHardwareProfile()}catch{return Ie()}},async enterGameSession(e){var n,l,m;let t=P("PlajahGameRuntime");if(t!=null&&t.enterGameSession)try{await t.enterGameSession({gameId:e.gameId,targetFps:(n=e.targetFps)!=null?n:60,lockLandscape:(l=e.lockLandscape)!=null?l:!1,immersive:(m=e.immersive)!=null?m:!0})}catch{}},async setLoadingState(e,t=!1){let n=P("PlajahGameRuntime");if(n!=null&&n.setLoadingState)try{await n.setLoadingState({loading:e,gameplayActive:t})}catch{}},reportFrameDurationNs(e){let t=P("PlajahGameRuntime");if(t!=null&&t.reportFrameDuration)try{t.reportFrameDuration({durationNs:Math.max(1e5,Math.round(e))})}catch{}},async leaveGameSession(){let e=P("PlajahGameRuntime");if(e!=null&&e.leaveGameSession)try{await e.leaveGameSession()}catch{}},async setImmersive(e,t){let n=P("PlajahGameRuntime");if(!(n!=null&&n.setImmersive))return!1;try{let l={immersive:e};return typeof t=="boolean"&&(l.lockLandscape=t),await n.setImmersive(l),!0}catch{return!1}},hapticPulse(e="light"){let t=P("PlajahGameRuntime");if(t!=null&&t.hapticPulse)try{t.hapticPulse({kind:e});return}catch{}if(typeof navigator!="undefined"&&typeof navigator.vibrate=="function"){let n=e==="impact"?28:e==="heavy"?18:e==="medium"?10:6;try{navigator.vibrate(n)}catch{}}},async getInstalledBundle(e){let t=P("PlajahGamePackages");if(!(t!=null&&t.getInstalledBundle))return null;try{return await t.getInstalledBundle({gameId:e})}catch{return null}},async checkForUpdate(e,t){let n=P("PlajahGamePackages");if(!(n!=null&&n.checkForUpdate))return null;try{return await n.checkForUpdate({gameId:e,manifestUrl:t})}catch{return null}},async installUpdate(e){let t=P("PlajahGamePackages");if(!(t!=null&&t.installUpdate))return{ok:!1,error:"Android package manager unavailable"};try{return await t.installUpdate(e)}catch(n){return{ok:!1,error:n instanceof Error?n.message:String(n)}}}};var Fe=!1,ce=null,Re=!1,Ue=new Set;function We(){var t,n;if(typeof document=="undefined")return null;let e=document;return(n=(t=e.fullscreenElement)!=null?t:e.webkitFullscreenElement)!=null?n:null}function U(){let e=Ye();typeof document!="undefined"&&(document.documentElement.classList.toggle("plajah-fullscreen",e),document.documentElement.dataset.plajahFullscreen=e?"1":"0");for(let t of Ue)try{t(e)}catch{}}function qe(){Re||typeof window=="undefined"||typeof document=="undefined"||(Re=!0,document.addEventListener("fullscreenchange",U),document.addEventListener("webkitfullscreenchange",U),window.addEventListener("message",e=>{let t=e.data;(t==null?void 0:t.type)==="plajah.fullscreen.state"&&typeof t.active=="boolean"&&(ce=t.active,U())}))}function Ye(){return We()?!0:ce!==null?ce:Fe}var $e=new Set(["","Unidentified","AudioVolumeUp","AudioVolumeDown","AudioVolumeMute","BrightnessUp","BrightnessDown","BrowserBack","GoBack","MediaPlayPause","MediaTrackNext","MediaTrackPrevious"]),L="kbm",G=null,O=new Set;function N(){return L}function _e(e,t,n=78){if(!Number.isFinite(t)||t>=1)return e;let l=Math.max(.42,t),m=e*Math.PI/360,x=2*Math.atan(Math.tan(m)/l)*180/Math.PI,p=e+(x-e)*.65;return Math.min(n,Math.max(e,p))}function Ke(){if(typeof window=="undefined"||typeof navigator=="undefined")return"kbm";let e=ue();if(e.isTv)return"gamepad";try{let l=typeof navigator.getGamepads=="function"?navigator.getGamepads():[];for(let m of l)if(m&&m.connected)return"gamepad"}catch{}let t=typeof matchMedia=="function"&&matchMedia("(pointer: coarse)").matches,n=typeof matchMedia=="function"&&matchMedia("(any-pointer: fine)").matches;return e.isMobile||t&&!n?"touch":"kbm"}function Ze(e){if(!e||typeof HTMLElement=="undefined"||!(e instanceof HTMLElement))return!1;let t=e.tagName;return t==="INPUT"||t==="TEXTAREA"||t==="SELECT"||e.isContentEditable}function de(e){if(typeof document=="undefined")return;let t=document.documentElement;t.dataset.plajahInputMode=e,t.classList.toggle("plajah-input-touch",e==="touch"),t.classList.toggle("plajah-input-kbm",e==="kbm"),t.classList.toggle("plajah-input-pad",e==="gamepad"),t.classList.toggle("plajah-touch",e==="touch"),t.classList.toggle("touch",e==="touch"),t.classList.toggle("pad",e==="gamepad")}function z(e){var g;if(G)return e!=null&&e.initialMode&&G.setMode(e.initialMode),G;if(L=(g=e==null?void 0:e.initialMode)!=null?g:Ke(),typeof document!="undefined"&&!document.getElementById("plajah-input-mode-css")){let r=document.createElement("style");r.id="plajah-input-mode-css",r.textContent=`
      html.plajah-input-touch .plajah-kbm-only,
      html.plajah-input-touch .keyonly,
      html.plajah-input-touch .ma-hint-desktop {
        display: none !important;
      }
      html.plajah-input-pad .plajah-kbm-only,
      html.plajah-input-pad .keyonly {
        display: none !important;
      }
      html.plajah-input-kbm .plajah-touch-only,
      html.plajah-input-pad .plajah-touch-only {
        display: none !important;
      }
      html.plajah-input-kbm .plajah-pad-only,
      html.plajah-input-touch .plajah-pad-only {
        display: none !important;
      }
    `,document.head.appendChild(r)}de(L);let t=r=>{if(r===L){de(r);return}L=r,de(r);for(let u of O)try{u(r)}catch{}},n=-1,l=-1,m=0,x=r=>{r.isTrusted&&(r.pointerType==="touch"?t("touch"):r.pointerType==="mouse"&&t("kbm"))},p=r=>{if(!r.isTrusted||r.pointerType!=="mouse")return;if(n<0){n=r.clientX,l=r.clientY;return}Math.hypot(r.clientX-n,r.clientY-l)>=4&&(n=r.clientX,l=r.clientY,t("kbm"))},h=r=>{r.isTrusted&&(Ze(r.target)||!r.code||$e.has(r.code)||r.key==="Unidentified"||t("kbm"))},S=()=>{t("gamepad")},c=()=>{try{let u=typeof navigator.getGamepads=="function"?navigator.getGamepads():[];for(let b of u)if(b&&b.connected)return}catch{}let r=ue();t(r.isMobile?"touch":"kbm")};typeof window!="undefined"&&(window.addEventListener("pointerdown",x,{passive:!0,capture:!0}),window.addEventListener("pointermove",p,{passive:!0}),window.addEventListener("keydown",h,{passive:!0,capture:!0}),window.addEventListener("gamepadconnected",S),window.addEventListener("gamepaddisconnected",c),m=window.setInterval(()=>{if(L!=="gamepad")try{let r=typeof navigator.getGamepads=="function"?navigator.getGamepads():[];for(let u of r){if(!u||!u.connected)continue;if(u.buttons.some(v=>v.pressed||v.value>.45)||u.axes.some(v=>Math.abs(v)>.45)){t("gamepad");return}}}catch{}},250));let d={get mode(){return L},setMode:t,onChange(r){return O.add(r),()=>{O.delete(r)}},dispose(){typeof window!="undefined"&&(window.removeEventListener("pointerdown",x,!0),window.removeEventListener("pointermove",p),window.removeEventListener("keydown",h,!0),window.removeEventListener("gamepadconnected",S),window.removeEventListener("gamepaddisconnected",c),m&&window.clearInterval(m)),O.clear(),G=null}};return G=d,d}function Ge(e){if(typeof document=="undefined"||typeof window=="undefined")return()=>{};qe();let t=document.querySelector('meta[name="viewport"]');if(t||(t=document.createElement("meta"),t.name="viewport",document.head.appendChild(t)),t.content.includes("viewport-fit=cover")||(t.content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"),!document.getElementById("plajah-mobile-standard-css")){let c=document.createElement("style");c.id="plajah-mobile-standard-css",c.textContent=`
      :root {
        --pj-safe-top: env(safe-area-inset-top, 0px);
        --pj-safe-right: env(safe-area-inset-right, 0px);
        --pj-safe-bottom: env(safe-area-inset-bottom, 0px);
        --pj-safe-left: env(safe-area-inset-left, 0px);
      }
      html, body {
        overscroll-behavior: none;
        -webkit-tap-highlight-color: transparent;
        height: 100%;
      }
      canvas {
        touch-action: none;
        -webkit-user-select: none;
        user-select: none;
      }
      button, a, select, input, summary, [role="button"] {
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
      }
      html.plajah-touch button,
      html.plajah-touch select,
      html.plajah-touch [role="button"] {
        min-height: 40px;
      }
      html.plajah-touch input[type="range"] {
        min-height: 36px;
        touch-action: pan-x;
      }
      html.plajah-touch input[type="checkbox"] {
        min-width: 22px;
        min-height: 22px;
      }
    `,document.head.appendChild(c)}let n=ue(),l=document.documentElement;l.dataset.plajahMobile=n.isMobile?"1":"0",l.dataset.plajahAndroidApp=n.isAndroidApp?"1":"0",l.classList.toggle("plajah-mobile",n.isMobile),l.classList.toggle("plajah-android-app",n.isAndroidApp),z();let m=()=>{let c=window.innerHeight>window.innerWidth,d=!c&&window.innerHeight<=520;l.classList.toggle("plajah-portrait",c),l.classList.toggle("plajah-landscape",!c),l.classList.toggle("plajah-landscape-phone",d)};m(),window.addEventListener("resize",m,{passive:!0}),window.addEventListener("orientationchange",m,{passive:!0}),n.xbox&&(Oe(n.xbox),l.dataset.plajahXbox=n.xbox);let x=c=>{var g,r;let d=c.detail;d!=null&&d.status&&((r=e==null?void 0:e.governor)==null||r.updateThermal(d.status,(g=d.headroom)!=null?g:-1))},p=c=>{var g;let d=c.detail;(g=e==null?void 0:e.governor)==null||g.notifyMemoryPressure((d==null?void 0:d.severity)==="critical"?"critical":"moderate")},h=()=>{var c;document.visibilityState==="hidden"&&n.isMobile&&((c=e==null?void 0:e.governor)==null||c.notifyMemoryPressure("moderate"))},S=c=>{var g,r,u,b,v;if(c.origin!==window.location.origin)return;let d=c.data;if(!((d==null?void 0:d.type)!=="plajah.runtime.event"||!d.eventName)){if(d.eventName==="plajah:thermal-change"){let j=(g=d.detail)==null?void 0:g.status,R=typeof((r=d.detail)==null?void 0:r.headroom)=="number"?d.detail.headroom:-1;j&&((u=e==null?void 0:e.governor)==null||u.updateThermal(j,R))}else if(d.eventName==="plajah:memory-pressure"){let j=((b=d.detail)==null?void 0:b.severity)==="critical"?"critical":"moderate";(v=e==null?void 0:e.governor)==null||v.notifyMemoryPressure(j)}}};return window.addEventListener("plajah:thermal-change",x),window.addEventListener("plajah:memory-pressure",p),window.addEventListener("message",S),document.addEventListener("visibilitychange",h),n.isAndroidApp&&(e!=null&&e.gameId)&&(Fe=!0,U(),W.enterGameSession({gameId:e.gameId,targetFps:60,lockLandscape:!!e.lockLandscapeInApp,immersive:!0})),()=>{window.removeEventListener("resize",m),window.removeEventListener("orientationchange",m),window.removeEventListener("plajah:thermal-change",x),window.removeEventListener("plajah:memory-pressure",p),window.removeEventListener("message",S),document.removeEventListener("visibilitychange",h),n.isAndroidApp&&(e!=null&&e.gameId)&&W.leaveGameSession()}}function pe(e){return e==="pro"}function me(e="standard",t){let n=pe(e);return t&&n?{effectiveTier:"pro",customAllowed:!0,appliedSchemeId:t.id||"pro-custom"}:{effectiveTier:e==="pro"?"pro":"standard",customAllowed:n,appliedSchemeId:"plajah-xbox-standard",rejectedCustomSchemeId:t&&!n?t.id:void 0}}var Ne=["A","B","X","Y","LB","LT","RB","RT","VIEW","MENU","DPAD_UP","DPAD_DOWN","DPAD_LEFT","DPAD_RIGHT"],q={A:"A",B:"B",X:"X",Y:"Y",LB:"LB",LT:"LT",RB:"RB",RT:"RT",VIEW:"\u29C9",MENU:"\u2261",DPAD_UP:"\u25B2",DPAD_DOWN:"\u25BC",DPAD_LEFT:"\u25C0",DPAD_RIGHT:"\u25B6"};function Je(){if(typeof document=="undefined"||document.getElementById("plajah-xbox-touch-css"))return;let e=document.createElement("style");e.id="plajah-xbox-touch-css",e.textContent=`
    .pjx-root {
      --pjx-btn: clamp(46px, 12.2vw, 58px);
      --pjx-stick: clamp(104px, 27vw, 128px);
      --pjx-nub: clamp(42px, 11vw, 52px);
      --pjx-bg: rgba(14, 16, 28, 0.56);
      --pjx-border: rgba(255, 255, 255, 0.24);
      --pjx-accent: #00daf3;
      --pjx-text: #f4f7ff;
      --pjx-sub: rgba(232, 240, 255, 0.84);
      --pjx-pad-x: max(12px, var(--pj-safe-left, env(safe-area-inset-left, 0px)));
      --pjx-pad-r: max(12px, var(--pj-safe-right, env(safe-area-inset-right, 0px)));
      --pjx-pad-b: max(12px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      position: fixed;
      inset: 0;
      z-index: 24;
      pointer-events: none;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      color: var(--pjx-text);
      opacity: 1;
      transition: opacity 0.18s ease;
    }
    .pjx-root.pjx-hidden {
      display: none !important;
    }
    .pjx-root[data-theme="eraclash"] {
      --pjx-bg: rgba(18, 12, 7, 0.62);
      --pjx-border: rgba(212, 166, 94, 0.42);
      --pjx-accent: #f0c46a;
      --pjx-text: #f7ebd2;
      --pjx-sub: rgba(244, 224, 184, 0.88);
    }
    .pjx-root[data-theme="apex"] {
      --pjx-bg: rgba(14, 8, 28, 0.58);
      --pjx-border: rgba(0, 218, 243, 0.34);
      --pjx-accent: #ff8c00;
      --pjx-text: #f5f7ff;
      --pjx-sub: rgba(216, 232, 255, 0.86);
    }

    /* Fullscreen look drag layer behind button clusters */
    .pjx-look {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: auto;
      touch-action: none;
    }

    /* Main left & right ergonomic thumb clusters */
    .pjx-zone {
      position: absolute;
      z-index: 3;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pjx-left {
      left: var(--pjx-pad-x);
      bottom: var(--pjx-pad-b);
      align-items: flex-start;
    }
    .pjx-right {
      right: var(--pjx-pad-r);
      bottom: var(--pjx-pad-b);
      align-items: flex-end;
    }

    /* Shoulders (LT/LB and RB/RT) cleanly arched above Stick and ABXY */
    .pjx-shoulders {
      display: flex;
      align-items: center;
      gap: 7px;
      pointer-events: none;
    }
    .pjx-sh {
      pointer-events: auto;
      touch-action: none;
      min-width: clamp(54px, 14.5vw, 72px);
      height: clamp(34px, 8.6vw, 42px);
      padding: 0 10px;
      border-radius: 13px 13px 10px 10px;
      border: 1.5px solid var(--pjx-border);
      background: var(--pjx-bg);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1.05;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      transition: transform 0.06s ease, background 0.08s ease, border-color 0.08s ease;
    }
    .pjx-sh.pjx-trig {
      border-radius: 16px 16px 10px 10px;
      border-color: color-mix(in srgb, var(--pjx-accent) 55%, rgba(255, 255, 255, 0.25));
      min-width: clamp(60px, 16vw, 80px);
    }
    .pjx-sh .pjx-g {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      opacity: 0.92;
    }
    .pjx-sh .pjx-l {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--pjx-sub);
      margin-top: 1px;
      max-width: 72px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Left Thumbstick + optional D-Pad row */
    .pjx-left-deck {
      display: flex;
      align-items: flex-end;
      gap: 10px;
      pointer-events: none;
    }
    .pjx-stick-zone {
      position: relative;
      width: calc(var(--pjx-stick) + 18px);
      height: calc(var(--pjx-stick) + 18px);
      display: grid;
      place-items: center;
      pointer-events: auto;
      touch-action: none;
    }
    .pjx-stick-base {
      position: relative;
      width: var(--pjx-stick);
      height: var(--pjx-stick);
      border-radius: 50%;
      background: radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.07), var(--pjx-bg) 68%, rgba(0, 0, 0, 0.45));
      border: 2px solid var(--pjx-border);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 0 18px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      display: grid;
      place-items: center;
      transition: border-color 0.12s ease, box-shadow 0.12s ease;
    }
    .pjx-stick-base::before {
      content: '';
      position: absolute;
      inset: 14%;
      border-radius: 50%;
      border: 1px dashed rgba(255, 255, 255, 0.16);
      pointer-events: none;
    }
    .pjx-stick-zone.pjx-sprint .pjx-stick-base {
      border-color: var(--pjx-accent);
      box-shadow: 0 0 20px color-mix(in srgb, var(--pjx-accent) 45%, transparent), inset 0 0 14px color-mix(in srgb, var(--pjx-accent) 25%, transparent);
    }
    .pjx-stick-arrows {
      position: absolute;
      inset: 5px;
      pointer-events: none;
      opacity: 0.44;
      font-size: 9px;
      font-weight: 700;
    }
    .pjx-stick-arrows span {
      position: absolute;
      line-height: 1;
    }
    .pjx-stick-arrows .a-u { top: 2px; left: 50%; transform: translateX(-50%); }
    .pjx-stick-arrows .a-d { bottom: 2px; left: 50%; transform: translateX(-50%); }
    .pjx-stick-arrows .a-l { left: 4px; top: 50%; transform: translateY(-50%); }
    .pjx-stick-arrows .a-r { right: 4px; top: 50%; transform: translateY(-50%); }
    .pjx-stick-nub {
      width: var(--pjx-nub);
      height: var(--pjx-nub);
      border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, rgba(255, 255, 255, 0.42), rgba(145, 165, 200, 0.22) 55%, rgba(18, 22, 34, 0.85));
      border: 2px solid rgba(255, 255, 255, 0.65);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.52), inset 0 1px 4px rgba(255, 255, 255, 0.35);
      display: grid;
      place-items: center;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: rgba(255, 255, 255, 0.82);
      will-change: transform;
      pointer-events: none;
    }
    .pjx-stick-zone.pjx-active .pjx-stick-nub {
      border-color: var(--pjx-accent);
      box-shadow: 0 0 16px color-mix(in srgb, var(--pjx-accent) 60%, transparent), inset 0 1px 4px rgba(255, 255, 255, 0.5);
    }

    /* Optional compact Xbox D-pad beside LS */
    .pjx-dpad {
      position: relative;
      width: 78px;
      height: 78px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(3, 1fr);
      gap: 2px;
      pointer-events: none;
      margin-bottom: 6px;
    }
    .pjx-dp {
      pointer-events: auto;
      touch-action: none;
      border-radius: 6px;
      border: 1px solid var(--pjx-border);
      background: var(--pjx-bg);
      color: var(--pjx-text);
      font-size: 10px;
      font-weight: 800;
      display: grid;
      place-items: center;
      padding: 0;
      min-height: 0 !important;
    }
    .pjx-dp[data-id="DPAD_UP"] { grid-column: 2; grid-row: 1; }
    .pjx-dp[data-id="DPAD_LEFT"] { grid-column: 1; grid-row: 2; }
    .pjx-dp[data-id="DPAD_RIGHT"] { grid-column: 3; grid-row: 2; }
    .pjx-dp[data-id="DPAD_DOWN"] { grid-column: 2; grid-row: 3; }

    /* Authentic Xbox ABXY Diamond */
    .pjx-abxy {
      position: relative;
      width: calc(var(--pjx-btn) * 2.58);
      height: calc(var(--pjx-btn) * 2.52);
      pointer-events: none;
    }
    .pjx-face {
      position: absolute;
      width: var(--pjx-btn);
      height: var(--pjx-btn);
      border-radius: 50%;
      pointer-events: auto;
      touch-action: none;
      background: var(--pjx-bg);
      border: 2px solid var(--pjx-border);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1px;
      padding: 0;
      min-height: 0 !important;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      transition: transform 0.06s ease, box-shadow 0.08s ease, background 0.08s ease;
    }
    /* Ergonomic Xbox diamond positions (slightly tilted to match natural right-thumb arc) */
    .pjx-face[data-id="Y"] { left: 50%; top: 0; transform: translateX(-50%); border-color: rgba(242, 201, 76, 0.78); }
    .pjx-face[data-id="X"] { left: 0; top: 50%; transform: translateY(-50%); border-color: rgba(59, 130, 246, 0.82); }
    .pjx-face[data-id="B"] { right: 0; top: 50%; transform: translateY(-50%); border-color: rgba(239, 68, 68, 0.82); }
    .pjx-face[data-id="A"] { left: 50%; bottom: 0; transform: translateX(-50%); border-color: rgba(34, 197, 94, 0.85); }

    .pjx-face .pjx-g {
      width: 21px;
      height: 21px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      font-weight: 900;
      line-height: 1;
      color: #fff;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
    }
    .pjx-face[data-id="A"] .pjx-g { background: #1e9e49; }
    .pjx-face[data-id="B"] .pjx-g { background: #cf342e; }
    .pjx-face[data-id="X"] .pjx-g { background: #2667d4; }
    .pjx-face[data-id="Y"] .pjx-g { background: #d4a017; color: #1a1204; text-shadow: none; }
    .pjx-face .pjx-l {
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--pjx-sub);
      line-height: 1;
      max-width: calc(var(--pjx-btn) - 6px);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Active / Ready / Locked / Accent feedback */
    .pjx-btn.pjx-held,
    .pjx-btn.pjx-active {
      background: color-mix(in srgb, var(--pjx-accent) 44%, rgba(16, 18, 30, 0.78)) !important;
      border-color: #fff !important;
      box-shadow: 0 0 18px color-mix(in srgb, var(--pjx-accent) 68%, transparent);
    }
    .pjx-face[data-id="Y"].pjx-held { transform: translateX(-50%) scale(0.92); }
    .pjx-face[data-id="A"].pjx-held { transform: translateX(-50%) scale(0.92); }
    .pjx-face[data-id="X"].pjx-held { transform: translateY(-50%) scale(0.92); }
    .pjx-face[data-id="B"].pjx-held { transform: translateY(-50%) scale(0.92); }
    .pjx-sh.pjx-held, .pjx-dp.pjx-held, .pjx-util-btn.pjx-held { transform: scale(0.93); }

    .pjx-btn.pjx-ready {
      border-color: #ffe078 !important;
      box-shadow: 0 0 18px rgba(255, 212, 82, 0.72), inset 0 0 10px rgba(255, 212, 82, 0.35);
      animation: pjxPulse 1s ease-in-out infinite alternate;
    }
    @keyframes pjxPulse {
      from { box-shadow: 0 0 8px rgba(255, 212, 82, 0.45); }
      to { box-shadow: 0 0 22px rgba(255, 212, 82, 0.92); }
    }
    .pjx-btn.pjx-locked {
      opacity: 0.38;
      filter: grayscale(0.5);
    }
    .pjx-btn.pjx-btn-hidden {
      display: none !important;
    }
    .pjx-btn[data-accent="primary"] {
      border-color: rgba(34, 197, 94, 0.75);
      background: rgba(16, 48, 28, 0.64);
    }
    .pjx-btn[data-accent="danger"] {
      border-color: rgba(239, 68, 68, 0.75);
      background: rgba(54, 16, 18, 0.62);
    }
    .pjx-btn[data-accent="gold"] {
      border-color: rgba(242, 201, 76, 0.78);
      background: rgba(54, 38, 12, 0.62);
    }
    .pjx-btn[data-accent="cyan"] {
      border-color: rgba(0, 218, 243, 0.72);
      background: rgba(10, 38, 52, 0.62);
    }

    /* Utility center pills (VIEW / MENU) */
    .pjx-util {
      position: absolute;
      left: 50%;
      bottom: max(12px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      transform: translateX(-50%);
      z-index: 4;
      display: flex;
      align-items: center;
      gap: 8px;
      pointer-events: none;
    }
    .pjx-util-btn {
      pointer-events: auto;
      touch-action: none;
      height: 32px;
      min-height: 32px !important;
      padding: 0 11px;
      border-radius: 999px;
      border: 1.5px solid var(--pjx-border);
      background: var(--pjx-bg);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    }

    /* Compact portrait sizing so LS + ABXY never overlap even on 360px wide phones */
    @media (max-width: 480px) and (orientation: portrait) {
      .pjx-root {
        --pjx-btn: clamp(42px, 11.4vw, 50px);
        --pjx-stick: clamp(96px, 26vw, 112px);
        --pjx-nub: clamp(38px, 10.5vw, 46px);
        --pjx-pad-x: max(8px, var(--pj-safe-left, env(safe-area-inset-left, 0px)));
        --pjx-pad-r: max(8px, var(--pj-safe-right, env(safe-area-inset-right, 0px)));
        --pjx-pad-b: max(14px, calc(var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)) + 8px));
      }
      .pjx-util {
        bottom: calc(var(--pjx-pad-b) + var(--pjx-btn) * 2.52 + 48px);
      }
      .pjx-dpad {
        display: none !important;
      }
    }

    /* Landscape phone sizing: keep vertical profile sleek so the 3D horizon stays wide open */
    @media (max-height: 500px) and (orientation: landscape) {
      .pjx-root {
        --pjx-btn: clamp(44px, 12vh, 54px);
        --pjx-stick: clamp(92px, 27vh, 114px);
        --pjx-nub: clamp(36px, 11vh, 46px);
        --pjx-pad-b: max(8px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      }
      .pjx-sh {
        height: 32px;
        min-width: 54px;
      }
    }

    /* Handheld Bottom Dock mode (used in Era Clash 2D portrait: game sits in upper 16:9 frame, Xbox pad docks below) */
    .pjx-root.pjx-handheld-dock {
      position: relative;
      inset: auto;
      width: 100%;
      height: 100%;
      min-height: 220px;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 10px var(--pjx-pad-r) max(14px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px))) var(--pjx-pad-x);
      box-sizing: border-box;
      background: linear-gradient(180deg, rgba(20, 14, 9, 0.96), rgba(9, 6, 4, 0.99));
      border-top: 1.5px solid rgba(201, 151, 63, 0.32);
    }
    .pjx-root.pjx-handheld-dock .pjx-look {
      display: none;
    }
    .pjx-root.pjx-handheld-dock .pjx-util {
      position: relative;
      left: auto;
      bottom: auto;
      transform: none;
      justify-content: center;
      margin-bottom: 6px;
    }
    .pjx-root.pjx-handheld-dock .pjx-dock-row {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      width: 100%;
      flex: 1 1 auto;
    }
    .pjx-root.pjx-handheld-dock .pjx-zone {
      position: relative;
      left: auto;
      right: auto;
      bottom: auto;
    }
  `,document.head.appendChild(e)}function ze(e){var Me,Se,je,Pe,ke,Ce,Te,Be,Le;Je();let t=me((Me=e.tier)!=null?Me:"standard",e.customScheme);t.rejectedCustomSchemeId&&console.info(`[plajah-touch] Custom controller scheme "${t.rejectedCustomSchemeId}" requires the Pro Developer tier; enforcing Plajah Standard Virtual Xbox Controller.`);let n=null;t.customAllowed&&((Se=e.customScheme)!=null&&Se.cssOverrides)&&typeof document!="undefined"&&(n=document.createElement("style"),n.dataset.plajahCustomScheme=t.appliedSchemeId,n.textContent=e.customScheme.cssOverrides,document.head.appendChild(n));let l=z(),m=(je=e.sprintThreshold)!=null?je:.88,x=(Pe=e.stickDeadzone)!=null?Pe:.08,p={...e.buttons},h={};for(let a of Ne)h[a]=!1;let S=new Map,c=new Map,d=(ke=e.initialVisible)!=null?ke:!0,g=(Ce=e.layout)!=null?Ce:"overlay",r={x:0,y:0,mag:0,sprint:!1,active:!1},u=document.createElement("div");u.className="pjx-root",u.dataset.gameId=e.gameId,u.dataset.tier=t.effectiveTier,u.dataset.scheme=t.appliedSchemeId,u.dataset.theme=(Te=e.theme)!=null?Te:"plajah",u.setAttribute("aria-label","Plajah Virtual Xbox Controller"),typeof e.zIndex=="number"&&(u.style.zIndex=String(e.zIndex));let b=document.createElement("div");b.className="pjx-look",e.enableLookPad||(b.style.display="none"),u.appendChild(b);let v=document.createElement("div");v.className="pjx-util";let j=document.createElement("div");j.className="pjx-dock-row",j.style.display="contents";let R=document.createElement("div");R.className="pjx-zone pjx-left";let Y=document.createElement("div");Y.className="pjx-zone pjx-right";let $=document.createElement("div");$.className="pjx-shoulders";let K=document.createElement("div");K.className="pjx-shoulders";let Q=document.createElement("div");Q.className="pjx-left-deck";let w=document.createElement("div");w.className="pjx-stick-zone";let A=document.createElement("div");A.className="pjx-stick-base";let Z=document.createElement("div");Z.className="pjx-stick-arrows",Z.innerHTML='<span class="a-u">\u25B2</span><span class="a-d">\u25BC</span><span class="a-l">\u25C0</span><span class="a-r">\u25B6</span>';let D=document.createElement("div");D.className="pjx-stick-nub",D.textContent=(Be=e.stickLabel)!=null?Be:"LS",A.append(Z,D),w.appendChild(A),Q.appendChild(w);let Qe=!!(p.DPAD_UP||p.DPAD_DOWN||p.DPAD_LEFT||p.DPAD_RIGHT),J=document.createElement("div");J.className="pjx-dpad",Qe&&Q.appendChild(J),R.append($,Q);let ee=document.createElement("div");ee.className="pjx-abxy",Y.append(K,ee),j.append(R,Y),u.append(v,j);let Xe=(a="light")=>{if(a!=="none"){W.hapticPulse(a);try{typeof navigator!="undefined"&&typeof navigator.vibrate=="function"&&navigator.vibrate(a==="impact"?18:a==="medium"?12:7)}catch{}}},F=(a,i)=>{var T;let s=p[a];if(!s)return null;let o=document.createElement("button");o.type="button",o.dataset.id=a,s.accent&&s.accent!=="default"&&(o.dataset.accent=s.accent),o.setAttribute("aria-label",(T=s.ariaLabel)!=null?T:`${a} ${s.label}`),i==="face"?(o.className="pjx-btn pjx-face",o.innerHTML=`<span class="pjx-g">${q[a]}</span><span class="pjx-l">${s.label}</span>`):i==="shoulder"||i==="trigger"?(o.className=`pjx-btn pjx-sh${i==="trigger"?" pjx-trig":""}`,o.innerHTML=`<span class="pjx-g">${q[a]}</span><span class="pjx-l">${s.label}</span>`):i==="dpad"?(o.className="pjx-btn pjx-dp",o.textContent=q[a],o.title=s.label):(o.className="pjx-btn pjx-util-btn",o.innerHTML=`<span class="pjx-g">${q[a]}</span><span class="pjx-l">${s.label}</span>`),s.hidden&&o.classList.add("pjx-btn-hidden");let y=()=>{var f,B;h[a]&&(h[a]=!1,c.delete(a),o.classList.remove("pjx-held"),(B=(f=p[a])==null?void 0:f.onUp)==null||B.call(f))};o.addEventListener("pointerdown",f=>{var B,I,k,Ae,H,Ee;if(f.preventDefault(),f.stopPropagation(),!o.classList.contains("pjx-locked")){c.set(a,f.pointerId);try{o.setPointerCapture(f.pointerId)}catch{}h[a]||(h[a]=!0,o.classList.add("pjx-held"),Xe((I=(B=p[a])==null?void 0:B.haptic)!=null?I:"light"),(Ae=(k=p[a])==null?void 0:k.onDown)==null||Ae.call(k),(Ee=(H=p[a])==null?void 0:H.onTap)==null||Ee.call(H))}});let M=f=>{c.get(a)===f.pointerId&&(f.preventDefault(),y())};return o.addEventListener("pointerup",M),o.addEventListener("pointercancel",M),o.addEventListener("lostpointercapture",y),o.addEventListener("contextmenu",f=>f.preventDefault()),S.set(a,o),o};for(let a of["LT","LB"]){let i=F(a,a==="LT"?"trigger":"shoulder");i&&$.appendChild(i)}for(let a of["RB","RT"]){let i=F(a,a==="RT"?"trigger":"shoulder");i&&K.appendChild(i)}for(let a of["Y","X","B","A"]){let i=F(a,"face");i&&ee.appendChild(i)}for(let a of["DPAD_UP","DPAD_LEFT","DPAD_RIGHT","DPAD_DOWN"]){let i=F(a,"dpad");i&&J.appendChild(i)}for(let a of["VIEW","MENU"]){let i=F(a,"util");i&&v.appendChild(i)}v.childElementCount||(v.style.display="none");let _=-1,he=0,xe=0,X=46,be=()=>{var a;(a=e.onStick)==null||a.call(e,{...r})},te=()=>{_=-1,r.x=0,r.y=0,r.mag=0,r.sprint=!1,r.active=!1,D.style.transform="",A.style.transform="",w.classList.remove("pjx-active","pjx-sprint"),be()},fe=(a,i)=>{let s=a-he,o=i-xe,y=Math.hypot(s,o),M=Math.min(X,y),T=y>.001?Math.atan2(o,s):0,f=Math.cos(T)*M,B=Math.sin(T)*M;D.style.transform=`translate3d(${f.toFixed(1)}px, ${B.toFixed(1)}px, 0)`;let I=X>0?M/X:0;if(I<=x)r.x=0,r.y=0,r.mag=0,r.sprint=!1;else{let k=Math.min(1,(I-x)/(1-x));r.x=Math.cos(T)*k,r.y=-Math.sin(T)*k,r.mag=k,r.sprint=I>=m}w.classList.toggle("pjx-sprint",r.sprint),be()};w.addEventListener("pointerdown",a=>{if(_!==-1)return;a.preventDefault(),a.stopPropagation(),_=a.pointerId;try{w.setPointerCapture(a.pointerId)}catch{}let i=A.getBoundingClientRect(),s=i.left+i.width*.5,o=i.top+i.height*.5;X=Math.max(30,i.width*.42);let y=Math.max(-22,Math.min(22,a.clientX-s)),M=Math.max(-22,Math.min(22,a.clientY-o));he=s+y,xe=o+M,A.style.transform=`translate3d(${y.toFixed(1)}px, ${M.toFixed(1)}px, 0)`,r.active=!0,w.classList.add("pjx-active"),fe(a.clientX,a.clientY)}),w.addEventListener("pointermove",a=>{a.pointerId===_&&(a.preventDefault(),fe(a.clientX,a.clientY))});let ge=a=>{a.pointerId===_&&(a.preventDefault(),te())};w.addEventListener("pointerup",ge),w.addEventListener("pointercancel",ge),w.addEventListener("lostpointercapture",te),w.addEventListener("contextmenu",a=>a.preventDefault());let C=-1,ae=0,ne=0;b.addEventListener("pointerdown",a=>{if(!(!e.enableLookPad||C!==-1)&&a.pointerType==="touch"&&!(e.shouldCaptureLook&&!e.shouldCaptureLook(a))){a.preventDefault(),C=a.pointerId,ae=a.clientX,ne=a.clientY;try{b.setPointerCapture(a.pointerId)}catch{}}}),b.addEventListener("pointermove",a=>{var o;if(a.pointerId!==C)return;a.preventDefault();let i=a.clientX-ae,s=a.clientY-ne;ae=a.clientX,ne=a.clientY,(o=e.onLook)==null||o.call(e,i,s)});let ye=a=>{a.pointerId===C&&(C=-1)};b.addEventListener("pointerup",ye),b.addEventListener("pointercancel",ye),b.addEventListener("lostpointercapture",()=>{C=-1});let E=()=>{var a,i,s;(r.active||r.mag>0)&&te(),C=-1;for(let o of Ne)h[o]&&(h[o]=!1,c.delete(o),(a=S.get(o))==null||a.classList.remove("pjx-held"),(s=(i=p[o])==null?void 0:i.onUp)==null||s.call(i))},re=()=>{let a=typeof window!="undefined"&&window.innerHeight>window.innerWidth,i=g==="handheld-bottom"&&a;u.classList.toggle("pjx-handheld-dock",i),j.style.display=i?"flex":"contents"},ve=!1,ie=()=>{let a=N(),i=d&&(!!e.forceShow||a==="touch");ve=i,u.classList.toggle("pjx-hidden",!i),i||E(),re()},oe=(Le=e.mount)!=null?Le:typeof document!="undefined"?document.body:null;oe==null||oe.appendChild(u);let Ve=l.onChange(()=>ie()),V=()=>re(),we=()=>{document.hidden&&E()};return typeof window!="undefined"&&(window.addEventListener("resize",V,{passive:!0}),window.addEventListener("orientationchange",V,{passive:!0}),window.addEventListener("blur",E)),typeof document!="undefined"&&document.addEventListener("visibilitychange",we),ie(),{root:u,policy:t,setVisible(a){d=a,ie()},setLayout(a){g=a,re()},setButtonState(a,i){var o,y;let s=S.get(a);if(s){if(typeof i.label=="string"){let M=s.querySelector(".pjx-l");M&&(M.textContent=i.label),p[a]&&(p[a].label=i.label)}typeof i.active=="boolean"&&s.classList.toggle("pjx-active",i.active),typeof i.ready=="boolean"&&s.classList.toggle("pjx-ready",i.ready),typeof i.locked=="boolean"&&(s.classList.toggle("pjx-locked",i.locked),i.locked&&h[a]&&(h[a]=!1,s.classList.remove("pjx-held"),(y=(o=p[a])==null?void 0:o.onUp)==null||y.call(o))),typeof i.hidden=="boolean"&&s.classList.toggle("pjx-btn-hidden",i.hidden)}},setButtonsConfig(a){for(let[i,s]of Object.entries(a)){if(!s||!p[i])continue;Object.assign(p[i],s);let o=S.get(i);if(o&&typeof s.label=="string"){let y=o.querySelector(".pjx-l");y&&(y.textContent=s.label)}o&&s.accent&&(o.dataset.accent=s.accent),o&&typeof s.hidden=="boolean"&&o.classList.toggle("pjx-btn-hidden",s.hidden)}},clearInputs:E,getState(){return{stickX:r.x,stickY:r.y,stickMag:r.mag,sprint:r.sprint,stickActive:r.active,buttons:{...h},visible:d,rendered:ve,tier:t.effectiveTier,appliedSchemeId:t.appliedSchemeId,inputMode:N()}},dispose(){E(),Ve(),typeof window!="undefined"&&(window.removeEventListener("resize",V),window.removeEventListener("orientationchange",V),window.removeEventListener("blur",E)),typeof document!="undefined"&&document.removeEventListener("visibilitychange",we),u.remove(),n==null||n.remove()}}}window.PlajahTouchController={create:ze,canUseCustomScheme:pe,resolvePolicy:me,installInputModeDetector:z,installMobileViewportStandard:Ge,getActiveInputMode:N,computeAdaptiveFov:_e};})();
