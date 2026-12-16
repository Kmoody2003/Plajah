// WebGL 1 compatible. Analytic light ribbons, no texture reads or frame history.
// Slow phase follows the song clock. The drum envelope displaces geometry only.
export const LIVE_LIGHT = `
vec3 lightSilk(vec2 uv, float mode) {
  float t = time * 0.19 + beat * 0.019 + variant * 6.28318;
  float breath = 0.5 + 0.5*cos(beat*0.098175 + variant*4.0);
  vec2 p = uv - vec2(0.055*sin(t*0.72),0.04*cos(t*0.45));
  p *= 1.0 - 0.055*build - 0.024*bassE;
  float r = length(p);
  float a = atan(p.y, p.x+0.00001);
  vec3 ink = colDeep * 0.42 + vec3(0.006,0.009,0.028);
  vec3 tint = mix(colC,colU,0.16+0.14*leadE);
  vec3 light = vec3(0.0);
  float petals = 5.0 + floor(variant*4.0);
  float px = max(0.001,1.15/res.y);
  bool compactMode = sceneMix < 0.0;
  for (int j=0; j<9; ++j) {
    if (compactMode && j>=5) break;
    float f = float(j)*(compactMode ? 0.25 : 0.125);
    float phase = t + f*3.8;
    float d;
    float shade;
    float thread;
    if (mode < 8.5) {
      // Nested iridescent petals. Each crown precesses at a different speed.
      float q = a*petals + t + f*4.0 + 0.68*sin(3.0*a-t*0.7);
      float radius = 0.12+0.29*f + (0.06+0.05*breath)*cos(q)
                    + 0.024*sin(q*2.0+phase) + 0.018*leadE;
      d = r-radius;
      shade = 0.52+0.48*cos(q-1.3+f);
      thread = 0.5+0.5*sin(3.0*a+phase);
    } else if (mode < 9.5) {
      // A tidal horizon of folded, translucent aurora curtains.
      float x = p.x*3.4 + phase*0.56;
      float wave = 0.145*sin(x+0.7*sin(x*1.62-t)) + 0.075*cos(p.x*6.0-phase*0.74);
      d = p.y - wave - (f-0.5)*(0.32+0.11*breath) - 0.045*(leadY-0.5);
      shade = 0.52+0.48*sin(2.2*x+f*3.0);
      thread = 0.5+0.5*cos(8.0*x+sin(x*3.1)*2.0);
    } else {
      // Tilted orbits disappear behind an eclipsing dark core.
      vec2 v = rot(0.38*sin(t*0.63)+0.22+f*0.68)*p;
      v.y *= 1.8+1.25*sin(f*2.2+t*0.42);
      d = length(v) - 0.19-0.4*f - 0.026*sin(a*3.0+phase);
      shade = (0.55+0.45*cos(a+phase))*smoothstep(0.127,0.14,r);
      thread = 0.5+0.5*sin(5.0*a-phase);
    }
    float dist = abs(d);
    float hair = px/(px+dist*dist/px);
    float veil = exp(-dist*(19.0+11.0*f));
    // Fine striations run along the silk, with a soft rolloff on smaller screens.
    float weave = 0.5+0.5*cos(224.0*d+3.5*thread+phase);
    veil *= 0.68+0.62*weave*smoothstep(240.0,680.0,res.y);
    vec3 silk = mix(mix(colA,colB,f),tint,0.22*thread);
    silk = mix(silk, vec3(1.0,0.58,0.21), 0.44*pow(thread,6.0)*shade);
    vec3 pearl = mix(silk,vec3(0.94,0.95,1.0),0.42*shade);
    light += (0.18+0.82*shade)*(silk*veil*(0.29+0.16*thread)
           + pearl*(hair*0.78+0.26*exp(-dist*115.0)));
  }
  if (mode>9.5) {
    float rim = abs(r-0.135);
    light += mix(tint,vec3(1.0,0.81,0.54),0.45)*(exp(-rim*185.0)+0.2*exp(-rim*26.0));
  }
  // Diffuse backlight follows the harmony over several bars.
  float nebula = 0.5+0.5*sin(4.0*p.x-2.0*p.y+t+sin(p.y*6.0-t*0.5));
  ink += 0.09*mix(colA,colB,nebula)*nebula*exp(-2.2*r);
  return ink + 1.0-exp(-light*(1.44+0.28*density));
}
`;
