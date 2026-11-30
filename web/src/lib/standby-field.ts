import type { StandbyScene } from './standby'

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'

/* Exact IN PIT halftone field from in-pit.template.html, tinted to Merak Cobalt. */
const IN_PIT_FS = `precision highp float;
uniform vec2 R;uniform float C,PT,BT,RP,RW,RA,CUT,CA,SE,ST,SU,SA,BR,TM,TT,BA;
float h1(float n){return fract(sin(n*127.1+31.7)*43758.5453);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);
  vec2 cc=(floor(px/C)+.5)*C;
  float d=length(px-cc)/C;
  vec2 q=cc/R; float u=mix(q.x,q.y,PT), v=mix(q.y,q.x,PT);
  float nb=mix(16.,10.,PT); float band=floor(v*nb); float bc=(band+.5)/nb;
  float hA=h1(band), hB=h1(band+19.), hC=h1(band+53.);
  float chev=1.-abs(bc-.5)*2.;
  /* intro bars shooting in from the near edge */
  float L=(BT-hA*.22)*3.4;
  float Ib=BT<0.?1.:clamp((L-u)/.2,0.,1.);
  /* the ramp: navy on the near side, cobalt on the far side, stepped while it moves */
  float ext=SE*pow(max(0.,sin(ST*(2.+hB*1.6)+hC*6.283)),3.)*(.12+.2*hA);
  float pr=RP+RA*(.65*chev+.35*hB)-ext;
  float Ir=clamp((u-(pr-RW))/RW,0.,1.);
  /* outro: the far side is eaten back, stepped */
  float cut=CUT-CA*(.7*chev+.3*hC);
  float I=min(Ib,Ir)*step(u,cut);
  I=pow(I,1.25);
  /* breathing: a slow swell of the whole field plus a pulse that rolls through the dots */
  float wave=sin(u*9.-TT*1.9+v*1.5);
  float mid=I*(1.-I)*4.;
  I=clamp(I*(1.+BA*(.22*sin(TT*1.45)))+BA*.2*wave*mid,0.,1.);
  float r=.5*sqrt(I)*1.18*(1.+BA*.12*wave);
  float aa=1.2/C;
  float dot=smoothstep(r+aa,r-aa,d);
  float solid=smoothstep(.82,.98,I);
  float vig=1.-.32*pow(abs(v-.5)*2.,2.4);
  vec3 col=vec3(.14,.37,1.)*BR*vig;
  float a=max(dot,solid)*(.55+.45*I)+I*I*.28;
  /* hairline seam, like a dropped row in the decoder */
  float sx=SU*mix(R.x,R.y,PT);
  float seam=SA*step(abs(mix(px.x,px.y,PT)-sx),.75)*step(.35,h1(floor(v*40.)+TM));
  a=clamp(max(a,seam*.9),0.,1.);
  gl_FragColor=vec4(col*a,a);
}`

/* Waving flag cloth halftone in Merak Cobalt. */
const BLUE_FLAG_FS = `precision highp float;
uniform vec2 R;uniform float C,BT,TT,CUT,CA;
float h1(float n){return fract(sin(n*127.1+31.7)*43758.5453);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);
  vec2 cc=(floor(px/C)+.5)*C;
  float d=length(px-cc)/C;
  vec2 q=cc/R;
  float aa=1.2/C;
  /* intro: bars shoot in from the left with halftone heads */
  float band=floor(q.y*14.);
  float hA=h1(band), hC=h1(band+53.);
  float chev=1.-abs((band+.5)/14.-.5)*2.;
  float L=(BT-hA*.22)*3.4;
  float Ib=BT<0.?1.:clamp((L-q.x)/.2,0.,1.);
  float cut=CUT-CA*(.7*chev+.3*hC);
  float mask=step(q.x,cut);
  float rb=.5*sqrt(Ib)*1.18;
  float cover=max(smoothstep(rb+aa,rb-aa,d),smoothstep(.82,.98,Ib))*mask;
  /* cloth: folds travel from the pole (left) to the fly (right), growing towards the fly */
  vec2 s=px/min(R.x,R.y)*vec2(1.,1.);
  float amp=.35+.65*q.x;
  float w=sin(s.x*3.4-TT*1.6+s.y*1.3)*.6+sin(s.x*1.7-TT*.95-s.y*2.4)*.3+sin(s.x*7.5-TT*2.5+s.y*.7)*.1;
  w*=amp;
  float breath=.75+.35*sin(TT*1.3);
  /* troughs are drawn as dark halftone, crests are lit */
  float shade=clamp((.05+w*.95)*breath,0.,1.);
  float rd=.5*sqrt(shade)*1.15;
  float dark=smoothstep(rd+aa,rd-aa,d)*step(.03,shade);
  float lit=clamp(-w,0.,1.)*breath;
  vec3 blue=mix(vec3(.08,.22,.68),vec3(.18,.44,1.),.35+.65*lit);
  vec3 col=mix(blue,vec3(.03,.08,.26),dark*.9);
  gl_FragColor=vec4(col*cover,cover);
}`

const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : 1 - Math.pow(1 - x, 3))
const inout = (x: number) =>
  x < 0 ? 0 : x > 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2

export interface StandbyFieldController {
  exit: () => void
  stop: () => void
}

export function startStandbyField(
  canvas: HTMLCanvasElement,
  scene: StandbyScene,
  options?: { reduce?: boolean },
): StandbyFieldController {
  const noop: StandbyFieldController = { exit() {}, stop() {} }
  const gl = canvas.getContext('webgl', {
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  })
  if (!gl) return noop

  const reduce = !!options?.reduce
  const compile = (type: number, src: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader)
      return null
    }
    return shader
  }

  const vs = compile(gl.VERTEX_SHADER, VS)
  const fs = compile(gl.FRAGMENT_SHADER, scene === 'in-pit' ? IN_PIT_FS : BLUE_FLAG_FS)
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs)
    if (fs) gl.deleteShader(fs)
    return noop
  }

  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    return noop
  }
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    return noop
  }

  const buffer = gl.createBuffer()
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const uR = uniform('R')
  const uC = uniform('C')
  const uBT = uniform('BT')
  const uTT = uniform('TT')
  const uCUT = uniform('CUT')
  const uCA = uniform('CA')

  const inPitUniforms =
    scene === 'in-pit'
      ? {
          PT: uniform('PT'),
          RP: uniform('RP'),
          RW: uniform('RW'),
          RA: uniform('RA'),
          SE: uniform('SE'),
          ST: uniform('ST'),
          SU: uniform('SU'),
          SA: uniform('SA'),
          BR: uniform('BR'),
          TM: uniform('TM'),
          BA: uniform('BA'),
        }
      : null

  canvas.dataset.ready = 'true'

  let W = 1
  let H = 1
  let dpr = 1
  let portrait = 0
  let raf = 0
  let stopped = false
  let exitAt = 0

  const T0 = performance.now()
  let seamAt = T0 + 4200
  let seamU = 0
  let seamUntil = 0

  const draw = (now: number) => {
    if (stopped) return
    const t = reduce ? (scene === 'in-pit' ? 9 : 2) : (now - T0) / 1000
    const cell = Math.round(Math.max(5, Math.min(9, W / dpr / 180)) * dpr)

    if (scene === 'in-pit' && inPitUniforms) {
      const rw0 = portrait ? 0.36 : 0.4
      const bt = reduce ? -1 : t
      const k = reduce ? 1 : ease((t - 1.25) / 1.25)
      const rp = t < 1.25 ? -2 : -0.2 + 1.2 * k
      const ba = reduce ? 0 : k * (exitAt ? 0 : 1)
      const rw = 0.75 - (0.75 - rw0) * k + 0.07 * Math.sin(t * 1.45) * ba
      const ra = 0.3 * Math.sin(Math.PI * k)

      let cut = 2
      let ca = 0
      if (exitAt) {
        const e = reduce ? 1 : inout((now - exitAt) / 820)
        cut = 1.05 - e * (rw + 0.15)
        ca = 0.22 * Math.sin(Math.PI * Math.min(1, e * 1.1))
        if (e >= 1) cut = -1
      }

      let sa = 0
      if (!reduce && !exitAt && t > 3) {
        if (now > seamAt) {
          seamU = 1 - rw * (0.25 + Math.random() * 0.5)
          seamUntil = now + 380 + Math.random() * 300
          seamAt = now + 4500 + Math.random() * 5000
        }
        if (now < seamUntil) sa = Math.random() > 0.3 ? 1 : 0
      }

      gl.uniform2f(uR, W, H)
      gl.uniform1f(uC, cell)
      gl.uniform1f(inPitUniforms.PT, portrait)
      gl.uniform1f(uBT, bt)
      gl.uniform1f(inPitUniforms.RP, rp)
      gl.uniform1f(inPitUniforms.RW, rw)
      gl.uniform1f(inPitUniforms.RA, ra)
      gl.uniform1f(uCUT, cut)
      gl.uniform1f(uCA, ca)
      gl.uniform1f(inPitUniforms.SE, 0)
      gl.uniform1f(inPitUniforms.ST, 0)
      gl.uniform1f(inPitUniforms.SU, seamU)
      gl.uniform1f(inPitUniforms.SA, sa)
      gl.uniform1f(
        inPitUniforms.BR,
        (t < 1.25 ? 1 : 1 - 0.2 * k) * (1 + 0.1 * Math.sin(t * 1.45) * ba),
      )
      gl.uniform1f(uTT, t)
      gl.uniform1f(inPitUniforms.BA, ba)
      gl.uniform1f(inPitUniforms.TM, Math.floor(now / 90) % 97)
    } else {
      let cut = 2
      let ca = 0
      if (exitAt) {
        const e = reduce ? 1 : inout((now - exitAt) / 820)
        cut = 1.15 - e * 1.38
        ca = 0.22 * Math.sin(Math.PI * Math.min(1, e * 1.1))
        if (e >= 1) cut = -1
      }
      gl.uniform2f(uR, W, H)
      gl.uniform1f(uC, cell)
      gl.uniform1f(uBT, reduce || t > 1.2 ? -1 : t)
      gl.uniform1f(uTT, t)
      gl.uniform1f(uCUT, cut)
      gl.uniform1f(uCA, ca)
    }

    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const size = () => {
    if (stopped) return
    dpr = Math.min(2, window.devicePixelRatio || 1)
    const rect = canvas.getBoundingClientRect()
    W = Math.max(1, Math.round(rect.width * dpr))
    H = Math.max(1, Math.round(rect.height * dpr))
    canvas.width = W
    canvas.height = H
    gl.viewport(0, 0, W, H)
    portrait = rect.width / Math.max(1, rect.height) < 0.9 ? 1 : 0
    if (reduce) draw(performance.now())
  }

  const loop = (now: number) => {
    if (stopped) return
    if (!document.hidden) draw(now)
    if (!reduce) raf = requestAnimationFrame(loop)
  }

  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(size) : null
  resizeObserver?.observe(canvas)
  window.addEventListener('resize', size)
  size()
  if (!reduce) raf = requestAnimationFrame(loop)

  return {
    exit() {
      if (stopped || exitAt) return
      exitAt = performance.now()
      if (reduce) draw(exitAt)
    },
    stop() {
      if (stopped) return
      stopped = true
      cancelAnimationFrame(raf)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', size)
      delete canvas.dataset.ready
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    },
  }
}
