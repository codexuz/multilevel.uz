<script setup lang="ts">
/**
 * The live orb of the speaking call: a sphere of slow, soft cloud lit from within, in one family of blues.
 * Not a blob that jumps: the voice of whoever is talking brightens the cloud, quickens its flow and
 * swells the sphere a little; Mee thinking speeds the flow; connecting dims it. Drawn with a WebGL
 * shader (domain-warped value noise read through a blue-to-white gradient, a soft rim, colour and
 * alpha fading together at the edge).
 * Without WebGL a still gradient stands in; with reduced motion the cloud stops flowing.
 */
type OrbState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error'

const props = defineProps<{
  state: OrbState
  /** How loud the one talking is (0..1). */
  level: number
}>()

const canvas = ref<HTMLCanvasElement | null>(null)
const fallback = ref(false)

type RGB = [number, number, number]
const hex = (h: string): RGB => [1, 3, 5].map(i => Number.parseInt(h.slice(i, i + 2), 16) / 255) as RGB
/** The gradient the cloud is read through, dark to light. The learner's turn is a cooler blue, Mee's leans to indigo. */
const PALETTES: Record<OrbState, RGB[]> = {
  idle: ['#16308f', '#2f63f0', '#8cc4ff', '#ffffff'].map(hex),
  connecting: ['#1a2a6e', '#3150b8', '#7f9bd8', '#dfe7fb'].map(hex),
  listening: ['#0f3aa8', '#2a78ff', '#8ad3ff', '#ffffff'].map(hex),
  thinking: ['#1d2896', '#4660f2', '#a3b8ff', '#ffffff'].map(hex),
  speaking: ['#1c2a9c', '#4469ff', '#a3c0ff', '#ffffff'].map(hex),
  ended: ['#16308f', '#2f63f0', '#8cc4ff', '#ffffff'].map(hex),
  error: ['#7a1236', '#d1365f', '#f6a6bd', '#fff5f7'].map(hex)
}
/** How fast the cloud flows, per state (before the voice adds to it). */
const FLOW: Record<OrbState, number> = { idle: 0.25, connecting: 0.3, listening: 0.4, thinking: 1.1, speaking: 0.45, ended: 0.2, error: 0.2 }
/** How lit the sphere is, per state. */
const GAIN: Record<OrbState, number> = { idle: 0.9, connecting: 0.7, listening: 1, thinking: 0.95, speaking: 1, ended: 0.8, error: 0.85 }

const VERT = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`
const FRAG = `precision highp float;
uniform vec2 uRes;uniform float uFlow,uEnergy,uGain,uThink;uniform vec3 uC0,uC1,uC2,uC3;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x);vec3 f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*noise(p);p=p*2.02+vec3(1.7,9.2,3.1);a*=.5;}return s/.875;}
vec3 ramp(float v){
 v=clamp(v,0.,1.);
 vec3 c=mix(uC0,uC1,smoothstep(0.,.4,v));
 c=mix(c,uC2,smoothstep(.35,.75,v));
 return mix(c,uC3,smoothstep(.72,1.,v));
}
void main(){
 float m=min(uRes.x,uRes.y);
 vec2 p=(gl_FragCoord.xy-.5*uRes)/m;
 float R=.32*(1.+.05*uEnergy);
 vec2 q=p/R;float r=length(q);
 float feather=.018+2./(m*R);
 float inside=1.-smoothstep(1.-feather,1.,r);
 float z=sqrt(max(0.,1.-r*r));
 float t=uFlow;
 // Two soft cloud layers, warped by a slow field, bent round the sphere; a lighter third for wisps.
 vec3 sp=vec3(q*.95,z*.7);
 vec3 w=vec3(fbm(sp*.9+vec3(0.,0.,t*.12)),fbm(sp*.9+vec3(5.2,1.3,-t*.1)),0.);
 float a1=fbm(sp*1.2+1.4*w+vec3(0.,-t*.2,t*.06));
 float a2=fbm(sp*1.7-1.2*w+vec3(t*.14,t*.05,3.));
 float wisp=fbm(sp*2.6+2.2*w+vec3(0.,-t*.45,7.));
 float cloud=smoothstep(.3,.85,.6*a1+.4*a2);
 // Lit from within: brighter above, the clouds lifting it, the voice lifting it more.
 float h=clamp(q.y*.5+.5,0.,1.);
 float v=.04+.3*h+.6*cloud+.18*smoothstep(.55,.9,wisp)+.18*uEnergy+.08*uThink;
 vec3 col=ramp(v*uGain);
 // Depth: a little deeper toward the lower limb, a soft light on the rim.
 col*=mix(.78,1.,smoothstep(-1.,.4,q.y)*z+.25);
 col+=uC3*pow(1.-z,3.)*(.18+.2*uEnergy);
 // Bloom outside, fading with the colour.
 float out_=max(r-1.,0.)*R;
 float glow=exp(-out_*11.)*(1.-inside)*(.16+.3*uEnergy)*uGain*smoothstep(.5,.36,length(p));
 vec3 rgb=col*inside+uC1*glow;
 // A touch of dither, so the glow fades without bands.
 float a=clamp(inside+glow,0.,1.);
 rgb+=(hash(vec3(gl_FragCoord.xy,uFlow))-.5)/255.*a;
 gl_FragColor=vec4(rgb,a);
}`

let stop = () => {}

onMounted(() => {
  const el = canvas.value
  const found = el?.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
  if (!el || !found) {
    fallback.value = true
    return
  }
  const gl: WebGLRenderingContext = found
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return s
  }
  const prog = gl.createProgram()!
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    fallback.value = true
    return
  }
  gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'a')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const u = (name: string) => gl.getUniformLocation(prog, name)
  const uRes = u('uRes')
  const uFlow = u('uFlow')
  const uEnergy = u('uEnergy')
  const uGain = u('uGain')
  const uThink = u('uThink')
  const uC = [u('uC0'), u('uC1'), u('uC2'), u('uC3')]

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const colours = PALETTES[props.state].map(c => [...c] as RGB)
  let flow = Math.random() * 50
  let rate = FLOW[props.state]
  let gain = GAIN[props.state]
  let energy = 0
  let think = 0
  let last = performance.now()
  let raf = 0
  let visible = true

  const fit = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    el.width = Math.round(el.clientWidth * dpr)
    el.height = Math.round(el.clientHeight * dpr)
    gl.viewport(0, 0, el.width, el.height)
  }
  fit()
  const resize = new ResizeObserver(fit)
  resize.observe(el)
  const seen = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting
  })
  seen.observe(el)

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    if (!visible) return
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    const ease = (k: number) => Math.min(1, dt * k)
    // Everything eases, so a change of turn is a drift, never a jump.
    const target = PALETTES[props.state]
    for (let k = 0; k < 4; k++) {
      for (let c = 0; c < 3; c++) colours[k]![c]! += (target[k]![c]! - colours[k]![c]!) * ease(2)
    }
    const loud = props.state === 'listening' || props.state === 'speaking' ? props.level : 0
    energy += (loud - energy) * ease(loud > energy ? 10 : 4)
    think += ((props.state === 'thinking' ? 1 : 0) - think) * ease(3)
    rate += (FLOW[props.state] - rate) * ease(2)
    gain += (GAIN[props.state] - gain) * ease(3)
    if (!still) flow += dt * (rate + energy * 0.9)

    gl.uniform2f(uRes, el!.width, el!.height)
    gl.uniform1f(uFlow, flow)
    gl.uniform1f(uEnergy, energy)
    gl.uniform1f(uGain, gain)
    gl.uniform1f(uThink, think)
    uC.forEach((l, k) => gl.uniform3fv(l, colours[k]!))
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  raf = requestAnimationFrame(frame)
  stop = () => {
    cancelAnimationFrame(raf)
    resize.disconnect()
    seen.disconnect()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
})

onBeforeUnmount(() => stop())
</script>

<template>
  <div class="relative aspect-square">
    <canvas
      ref="canvas"
      class="absolute inset-0 size-full"
      aria-hidden="true"
    />
    <div
      v-if="fallback"
      class="talk-orb-still absolute inset-[20%] rounded-full"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.talk-orb-still {
  background: radial-gradient(circle at 45% 30%, #ffffff 0%, #8cc4ff 35%, #2f63f0 75%, #16308f 100%);
  box-shadow: 0 0 4rem rgb(47 99 240 / .35);
}
</style>
