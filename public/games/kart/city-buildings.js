// 城市建築：玻璃帷幕摩天樓、圓筒塔、石材辦公樓、飯店、住宅大樓、騎樓街屋、停車塔、工地
// 量體用 instancing 的方塊，窗格、亮燈、窗簾與室內視差由立面著色器依世界座標算出；靠近賽道的再加上真的凹凸細部
import { lerp, rand, trackDistance } from './terrain.js';
import { paint, pick, signTexture } from './parts.js';
import { ADS, LONG, UPRIGHT } from './sign-text.js';
import { STROKES } from './strokes-data.js';
import { sceneryKit } from './scenery-models.js';
import { object, place } from './kit.js';
import { HOUSE_LOOKS, installHouseMaterials } from './house-materials.js';
import { GRID, Mesher, NIGHT, dusk, surface, toWorld } from './streets.js';

const C = Math.cos(GRID.angle);
const S = Math.sin(GRID.angle);
/** 立面類型（著色器裡的編號） */
const FACE = { curtain: 0, punched: 1, homes: 2, parking: 3, solid: 4, louver: 5 };
const METAL = [0x8d959e, 0x5a544d, 0x5d6a7a, 0xb4b9bf, 0x3f4349];
const STONE = [0xb9b0a0, 0x8d8a86, 0x6a6866, 0xa89a86, 0xc9c6bf, 0x9a8f80];
const TILE = [0xc8bba4, 0xb5b3ae, 0xc4a49a, 0xd6d3cc, 0x8a7565, 0xa9b4ae, 0xd2c3a0, 0x9c9a94];
const SHEET = [0x6f8fa8, 0x8aa39a, 0xb8bcbf, 0x5f7f96, 0xa9a28f];

const VERT = `
  #include <fog_vertex>
  #ifdef USE_INSTANCING
    vec3 facScale = vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );
    mat4 facModel = modelMatrix * instanceMatrix;
  #else
    vec3 facScale = vec3( 1.0 );
    mat4 facModel = modelMatrix;
  #endif
  float facW = max( 1.0, dot( aFace.xyz, facScale ) );
  vFacS = vec2( aFace.w * facW, facW );
  vFacP = ( facModel * vec4( transformed, 1.0 ) ).xyz;
  vFacN = normalize( mat3( facModel ) * ( objectNormal / facScale ) );
  vFacA = aFacade;
  vFacB = aFacade2;`;

const FRAG_PARS = `
  varying vec2 vFacS;
  varying vec3 vFacP;
  varying vec3 vFacN;
  varying vec4 vFacA;
  varying vec4 vFacB;
  float facHash( vec3 p ) {
    p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
    p += dot( p, p.yxz + 33.33 );
    return fract( ( p.x + p.y ) * p.z );
  }
  float facBox( vec2 f, vec4 r, vec2 w ) {
    vec2 a = smoothstep( r.xz - w, r.xz + w, f ) * ( 1.0 - smoothstep( r.yw - w, r.yw + w, f ) );
    return a.x * a.y;
  }
  vec3 facEmit;
  float facGlass;`;

// 立面：vFacA = 樓高、窗距、類型、亂數；vFacB = 亮燈比例、底層店面高、地面高度、玻璃色調
const FRAG = `
  #include <color_fragment>
  facEmit = vec3( 0.0 );
  facGlass = 0.0;
  {
    vec3 N = normalize( vFacN );
    vec3 V = normalize( vFacP - cameraPosition );
    float kind = vFacA.z;
    // 夜裡的大樓越遠越接近剪影（照參考照片的深藍灰 #3E3C5D）：牆面壓暗、窗格改用平均亮度
    float silh = smoothstep( 700.0, 2600.0, distance( vFacP, cameraPosition ) );
    if ( abs( N.y ) > 0.85 ) {
      // 屋頂：碎石與防水層
      float grit = facHash( floor( vFacP * 0.35 ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.3, 0.3, 0.31 ), 0.7 ) * ( 0.8 + 0.3 * grit );
    } else {
      float floorH = vFacA.x;
      // MSAA 在大樓底邊會把位置外插到地面以下（y < 0）；沒有店面的大樓店面高 vFacB.y 是 0，
      // y < 0 會被當成店面，接著除以店面高 0 得到 Inf／NaN。遠處大樓的底邊剛好排在地平線附近，
      // 泛光把這一排壞像素放大成白塊、中間一條黑線。夾在 0 以上，外插的那一排就當成最底層
      float y = max( vFacP.y - vFacB.z, 0.0 );
      float nb = max( 1.0, floor( vFacS.y / vFacA.y + 0.5 ) );
      bool shop = y < vFacB.y;
      vec2 g = vec2( vFacS.x / vFacS.y * nb, y / floorH );
      if ( shop ) g = vec2( vFacS.x / vFacS.y * max( 1.0, floor( nb * 0.5 + 0.5 ) ), y / vFacB.y );
      vec2 cell = floor( g );
      vec2 f = fract( g );
      // 導數為 0 時 smoothstep 的兩個邊界相同，結果未定義（會出 NaN，屋頂邊緣一排黑點，濕路面倒影再拉成黑直條）
      vec2 fw = max( fwidth( g ), vec2( 1e-4 ) );
      float faceId = dot( floor( N.xz * 1.5 + 2.0 ), vec2( 1.0, 5.0 ) );
      float seed = vFacA.w * 97.0 + faceId * 13.0;
      float h1 = facHash( vec3( cell, seed ) );
      float h2 = facHash( vec3( cell.yx, seed + 7.0 ) );
      float h3 = facHash( vec3( cell * 1.7, seed + 19.0 ) );
      float row = facHash( vec3( cell.y, faceId, vFacA.w * 31.0 ) );
      vec4 win = vec4( 0.0 );
      float lit = vFacB.x;
      if ( shop ) { win = vec4( 0.05, 0.95, 0.0, 0.78 ); lit = 0.8; }
      else if ( kind < 0.5 ) win = vec4( 0.03, 0.97, 0.26, 0.99 );
      else if ( kind < 1.5 ) win = vec4( 0.2, 0.8, 0.3, 0.86 );
      else if ( kind < 2.5 ) win = vec4( 0.12, 0.88, 0.28, 0.84 );
      else if ( kind < 3.5 ) win = vec4( 0.04, 0.96, 0.4, 0.93 );
      float inWin = facBox( f, win, fw * 1.2 );
      if ( !shop && kind > 1.5 && kind < 2.5 ) inWin *= step( 0.14, h3 );
      // 辦公室整層一起亮，住宅一戶一戶
      float want = kind < 1.5 && !shop ? lit * ( 0.2 + 1.5 * row * row ) : lit * ( 0.55 + 0.9 * row );
      float on = step( h1, want );
      vec3 warm = vec3( 1.0, 0.72, 0.42 );
      vec3 cool = vec3( 0.76, 0.87, 1.0 );
      vec3 lc = mix( warm, cool, step( kind < 1.5 ? 0.42 : 0.78, h2 ) );
      if ( h2 > 0.972 ) lc = h2 > 0.986 ? vec3( 0.45, 0.85, 1.0 ) : vec3( 1.0, 0.5, 0.72 );
      float wy = clamp( ( f.y - win.z ) / max( 0.01, win.w - win.z ), 0.0, 1.0 );
      // 窗簾或百葉拉下來的部分比較暗
      float blind = 0.3 + 0.7 * h3;
      float shade = mix( 1.0, kind < 1.5 ? 0.22 + 0.14 * step( 0.5, fract( wy * 16.0 ) ) : 0.42, step( blind, wy ) );
      // 每扇窗的亮度差距要大，整面牆才不會是一格一格一樣亮的格子
      float power = ( 0.22 + 1.08 * h2 * h2 ) * shade;
      #ifdef FAC_INTERIOR
        // 室內視差：窗後假想一個房間，依視線算出看到後牆、地板、天花板或側牆
        vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), N ) );
        float cw = shop ? vFacS.y / max( 1.0, floor( nb * 0.5 + 0.5 ) ) : vFacS.y / nb;
        float ch = shop ? vFacB.y : floorH;
        vec3 d = vec3( dot( V, T ) / cw, V.y / ch, max( 0.05, -dot( V, N ) ) / ( ch * 1.4 ) );
        // 視線剛好水平（窗戶正好在眼睛高度）或正對牆面時 d.x、d.y 是 0，下一行會除以 0；
        // 遇到帶負號的 0（D3D 會把極小值壓成 ±0）step 和除法看到的正負號不同，會算出 -Inf × 0 = NaN。
        // 先把 0 推開一點，正負號跟著 step 走，結果和原本看不出差別
        d.xy = ( step( 0.0, d.xy ) * 2.0 - 1.0 ) * max( abs( d.xy ), vec2( 1e-5 ) );
        vec3 tt = ( step( 0.0, d ) - vec3( f, 0.0 ) ) / d;
        float tm = min( min( tt.x, tt.y ), tt.z );
        vec3 hit = vec3( f, 0.0 ) + d * tm;
        float room = tm == tt.z ? 1.0 : tm == tt.y ? ( d.y > 0.0 ? 1.3 : 0.45 ) : 0.7;
        room *= 1.0 - hit.z * 0.4;
        // 後牆下半部的家具剪影
        room *= tm == tt.z ? mix( 0.55, 1.0, step( 0.42 + 0.2 * h1, hit.y ) ) : 1.0;
        power *= room;
      #endif
      vec3 tint = vFacB.w < 0.5 ? vec3( 0.05, 0.1, 0.11 ) : vFacB.w < 1.5 ? vec3( 0.04, 0.06, 0.12 ) : vFacB.w < 2.5 ? vec3( 0.1, 0.075, 0.05 ) : vec3( 0.1, 0.11, 0.12 );
      vec3 R = reflect( V, N );
      float sky = clamp( R.y * 1.4 + 0.25, 0.0, 1.0 );
      vec3 refl = mix( vec3( 0.07, 0.065, 0.06 ), vec3( 0.12, 0.15, 0.24 ), sky ) * ( 0.65 + 0.7 * h3 ) + tint * 0.6;
      // 夜裡沒有日光，牆面只靠天光和街燈，壓得比白天暗很多；停車塔那種清水混凝土再暗一階，
      // 不然整棟會變成畫面裡最亮的一塊灰板
      vec3 wall = diffuseColor.rgb * ( kind > 2.5 && kind < 3.5 ? 0.3 : 0.52 );
      float panel = 0.0;
      if ( kind < 0.5 && !shop ) panel = facBox( f, vec4( 0.03, 0.97, -0.1, 0.26 ), fw * 1.2 );
      if ( kind > 4.5 ) wall *= 0.5 + 0.5 * step( 0.45, fract( y / 2.6 ) );
      vec3 emit = inWin * ( on * lc * power * ( shop ? 0.9 : 1.3 ) + ( 1.0 - on ) * refl * 0.3 ) + panel * refl * 0.25;
      if ( shop ) {
        // 店面上方的招牌帶
        float band = smoothstep( 0.8, 0.82, f.y ) * ( 1.0 - smoothstep( 0.96, 0.98, f.y ) );
        vec3 signC = h1 < 0.25 ? vec3( 1.0, 0.3, 0.25 ) : h1 < 0.5 ? vec3( 1.0, 0.85, 0.5 ) : h1 < 0.75 ? vec3( 0.35, 0.8, 1.0 ) : vec3( 0.95, 0.95, 1.0 );
        emit += band * signC * 0.7;
      }
      if ( kind > 2.5 && kind < 3.5 && !shop ) {
        // 停車塔：開口裡是暗的，天花板一排日光燈
        float tube = smoothstep( 0.84, 0.86, f.y ) * ( 1.0 - smoothstep( 0.9, 0.92, f.y ) );
        emit = inWin * ( vec3( 0.02 ) + tube * vec3( 0.75, 0.88, 1.0 ) * 0.9 );
      }
      vec3 glassC = tint * 0.35;
      vec3 col = mix( mix( wall, glassC, panel * 0.85 ), glassC, inWin );
      // 太遠時窗格比一個像素還小，改用平均亮度，才不會閃爍
      float far = max( smoothstep( 0.3, 0.85, max( fw.x, fw.y ) ), silh * 0.82 );
      float area = ( win.y - win.x ) * ( win.w - win.z );
      // 平均亮度：只有一部分窗戶亮著、亮著的也有窗簾擋掉大半，所以比單扇亮窗暗很多
      // 遠景的大樓各有各的燈光顏色（冷藍、洋紅、金黃），天際線才像參考照片那樣是一排彩色的燈，不是灰白一片
      float hueSeed = facHash( vec3( vFacA.w * 131.0, 5.0, 2.0 ) );
      vec3 cityHue = hueSeed < 0.3 ? vec3( 0.34, 0.78, 1.7 ) : hueSeed < 0.48 ? vec3( 1.7, 0.36, 1.2 ) : hueSeed < 0.62 ? vec3( 0.42, 1.5, 1.3 ) : vec3( 1.5, 1.02, 0.5 );
      vec3 avgEmit = area * ( lit * mix( warm, cool, 0.35 ) * mix( vec3( 1.0 ), cityHue, silh ) * 0.42 + ( 1.0 - lit ) * refl * 0.4 );
      if ( kind > 2.5 && kind < 3.5 ) avgEmit = area * vec3( 0.06, 0.07, 0.08 );
      diffuseColor.rgb = mix( col, mix( wall, glassC, area ), far );
      facEmit = mix( emit, avgEmit, far );
      facGlass = mix( max( inWin, panel ), area, far );
      // 高樓的燈帶：有些大樓每隔幾層打一條水平光帶，顏色依大樓而定（暖黃、青、洋紅），
      // 天際線才有層次，不會整片都是一樣的窗格
      if ( kind < 1.5 && !shop ) {
        float bandSeed = facHash( vec3( vFacA.w * 71.0, 3.0, 11.0 ) );
        if ( bandSeed > 0.52 ) {
          float every = 3.0 + floor( bandSeed * 7.0 );
          float onRow = step( fract( ( cell.y + 1.0 ) / every ), 0.5 / every );
          float strip = smoothstep( -0.04, 0.03, f.y ) * ( 1.0 - smoothstep( 0.1, 0.17, f.y ) );
          vec3 bandC = bandSeed < 0.66 ? vec3( 1.0, 0.72, 0.26 ) : bandSeed < 0.84 ? vec3( 0.26, 0.86, 0.95 ) : vec3( 0.95, 0.3, 0.76 );
          facEmit += bandC * mix( onRow * strip, 0.55 / every, far ) * 0.8;
        }
      }
    }
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.055, 0.05, 0.1 ), silh * 0.95 );
    // 遠處整面牆的窗格已經細到看不出來，只剩一層平均亮度。亮度壓一點、顏色換成各樓自己的燈色，
    // 天際線才會是參考照片那種一排彩色的燈火，而不是一排發亮的白方塊
    facEmit *= mix( 1.0, 0.75, silh );
    facGlass *= 1.0 - silh * 0.8;
    #ifdef FAC_FILL
      // 手機（Lambert）沒有電腦版那層環境光反射，牆面幾乎全黑；補一層均勻的天光，只加在牆上，窗戶不變
      facEmit += diffuseColor.rgb * ( 1.0 - facGlass ) * FAC_FILL;
    #endif
  }`;

/**
 * 手機牆面的補光（乘在牆的底色上）：shot-post.mjs 在霓虹控制點 5、15、28、33 量 700 以內的牆面（0～255），
 * 電腦版平均 118～163、手機版只有 9～24（幾乎全黑），窗戶 118～153。補完牆面是 57～88，
 * 看得出牆的夜色、和旁邊的樓一樣亮，窗戶仍然亮很多，不追到電腦版那麼亮（不然會變成一片灰白板）
 */
const PHONE_FILL = 0.3;

/** 立面材質：同一個材質畫全部的量體；high 才開室內視差，手機加牆面補光 */
function facadeMaterial(ctx) {
  const { THREE, q } = ctx;
  const mat = q.pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 }) : new THREE.MeshLambertMaterial({ vertexColors: true });
  if (q.detail > 1) mat.defines = { FAC_INTERIOR: '' };
  if (!q.pbr) mat.defines = { FAC_FILL: PHONE_FILL.toFixed(3) };
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec4 aFace;\nattribute vec4 aFacade;\nattribute vec4 aFacade2;\nvarying vec2 vFacS;\nvarying vec3 vFacP;\nvarying vec3 vFacN;\nvarying vec4 vFacA;\nvarying vec4 vFacB;\n${shader.vertexShader}`
      .replace('#include <fog_vertex>', VERT);
    shader.fragmentShader = `${FRAG_PARS}\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', FRAG)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += facEmit;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, 0.1, facGlass );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix( metalnessFactor, 0.35, facGlass );');
  };
  mat.customProgramCacheKey = () => `facade${q.detail > 1}`;
  mat.name = 'facade';
  return dusk(mat);
}

/** 量體的形狀：方塊、圓筒、斜頂、弧頂；aFace 記錄每面的寬度取哪個縮放軸，以及沿立面 0~1 的位置 */
function shapeGeometry(THREE, shape) {
  let g;
  if (shape === 'cyl') g = new THREE.CylinderGeometry(0.5, 0.5, 1, 28, 1).translate(0, 0.5, 0);
  else if (shape === 'vault') g = new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(1, 2, 1);
  else {
    g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    if (shape === 'wedge') {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.9 && p.getX(i) > 0) p.setY(i, 0.18);
      g.computeVertexNormals();
    }
  }
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  const face = new Float32Array(n.count * 4);
  for (let i = 0; i < n.count; i++) {
    const nx = n.getX(i);
    const ny = n.getY(i);
    let span = [0, 0, 0];
    if (shape === 'cyl' && Math.abs(ny) < 0.5) span = [Math.PI, 0, 0];
    else if (shape === 'vault' && Math.abs(n.getZ(i)) < 0.5) span = [0, 0, 1];
    else if (Math.abs(nx) > 0.5) span = [0, 0, 1];
    else if (Math.abs(ny) < 0.85 || shape === 'wedge') span = [1, 0, 0];
    face.set([...span, shape === 'vault' && span[2] ? uv.getY(i) : uv.getX(i)], i * 4);
  }
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n.count * 3).fill(1), 3));
  return g;
}

const SIGN_COLORS = [['#c8211b', '#fff4d6'], ['#f4f1e8', '#b01818'], ['#f2c21b', '#2a1a10'], ['#1b4fa0', '#ffffff'], ['#16794a', '#fff8e0'], ['#222222', '#ffd35a'], ['#ffffff', '#1d3f8a'], ['#e85a1b', '#ffffff']];

/** 字寬（以字高為 1）：中文 1、英數 0.62、標點與空白更窄 */
const charWidth = (ch) => (ch === ' ' || ch === '\u3000' ? 0.45 : ch === '·' || ch === '.' ? 0.4 : ch.charCodeAt(0) < 0x2e80 ? 0.62 : 1);

/** 一行字的總寬（字高 size、字距 gap） */
export function strokeWidth(text, size, gap = 1.1) {
  return [...text.toUpperCase()].reduce((w, ch) => w + charWidth(ch) * size * gap, 0);
}

/**
 * 用 strokes.py 匯出的筆畫在畫布上寫字（粗圓頭線，不用字型）：(x, y) 是整行的中心
 * @param {CanvasRenderingContext2D} c
 * @param {{vertical?:boolean, weight?:number, gap?:number, max?:number}} [o] weight 是筆寬比例，max 是最大寬度（超過就整體縮小）
 */
export function strokeText(c, text, x, y, size, { vertical = false, weight = 0.11, gap = 1.1, max = Infinity } = {}) {
  const chars = [...text.toUpperCase()];
  const total = strokeWidth(text, size, gap);
  if (!vertical && total > max) size *= max / total;
  let at = vertical ? y - (chars.length * size * gap) / 2 : x - Math.min(total, max) / 2;
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const ch of chars) {
    const k = vertical ? 1 : charWidth(ch);
    const adv = k * size * gap;
    const data = STROKES[ch];
    if (data) {
      const ox = vertical ? x - (k * size) / 2 : at + (adv - k * size) / 2;
      const oy = vertical ? at + (adv - size) / 2 : y - size / 2;
      const busy = data.split(' ').length;
      c.lineWidth = size * weight * (busy < 14 ? 1 : busy < 26 ? 0.85 : 0.72);
      c.beginPath();
      for (const line of data.split('|')) {
        line.split(' ').forEach((p, i) => {
          const [px, py] = p.split(',').map(Number);
          const X = ox + (px / 200) * k * size;
          const Y = oy + (py / 200) * size;
          if (i) c.lineTo(X, Y);
          else c.moveTo(X, Y);
        });
      }
      c.stroke();
    }
    at += adv;
  }
  c.restore();
  return size;
}

/** 招牌圖集（平面版，中畫質、遠處和手機用）：上半部 16 個直式（64×512）、下半部 32 個橫式（256×64），全部用筆畫畫 */
function signAtlas(THREE) {
  return signTexture(THREE, 1024, 1024, (c) => {
    UPRIGHT.forEach((text, i) => {
      const [back, front] = SIGN_COLORS[i % SIGN_COLORS.length];
      const x = i * 64;
      c.fillStyle = back;
      c.fillRect(x + 2, 2, 60, 508);
      c.strokeStyle = front;
      c.lineWidth = 3;
      c.strokeRect(x + 6, 6, 52, 500);
      const size = Math.min(46, 440 / [...text].length);
      strokeText(c, text, x + 32, 256, size, { vertical: true, weight: 0.12 });
    });
    LONG.forEach((text, i) => {
      const [back, front] = SIGN_COLORS[(i * 3 + 1) % SIGN_COLORS.length];
      const x = (i % 4) * 256;
      const y = 512 + Math.floor(i / 4) * 64;
      c.fillStyle = back;
      c.fillRect(x + 2, y + 2, 252, 60);
      c.strokeStyle = front;
      strokeText(c, text, x + 128, y + 32, 40, { max: 232, weight: 0.12 });
    });
  });
}

/** 圖集裡第 i 個招牌的 uv 範圍 [u0, u1, v0, v1] */
const uprightCell = (i) => [(i % 16) / 16 + 0.002, ((i % 16) + 1) / 16 - 0.002, 0.5, 1];
const longCell = (i) => {
  const k = i % 32;
  const x = (k % 4) / 4;
  const y = 1 - (0.5 + (Math.floor(k / 4) + 1) / 16);
  return [x + 0.002, x + 0.25 - 0.002, y + 0.002, y + 1 / 16 - 0.002];
};
/** 平面版的格子 → 立體招牌模型的名稱 */
const uprightModel = (i) => `sign-u${i % 16}`;
const longModel = (i) => `sign-l${i % 32}`;

/** LED 廣告的圖形主體（畫布向量畫）：中心 (x, y)、大小 r */
const ART = {
  soda(c, x, y, r, a) {
    c.fillStyle = a;
    c.beginPath();
    c.moveTo(x - r * 0.12, y - r);
    c.lineTo(x + r * 0.12, y - r);
    c.lineTo(x + r * 0.14, y - r * 0.6);
    c.bezierCurveTo(x + r * 0.42, y - r * 0.4, x + r * 0.36, y - r * 0.1, x + r * 0.36, y + r * 0.1);
    c.lineTo(x + r * 0.36, y + r * 0.9);
    c.quadraticCurveTo(x, y + r * 1.02, x - r * 0.36, y + r * 0.9);
    c.lineTo(x - r * 0.36, y + r * 0.1);
    c.bezierCurveTo(x - r * 0.36, y - r * 0.1, x - r * 0.42, y - r * 0.4, x - r * 0.14, y - r * 0.6);
    c.closePath();
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(x - r * 0.36, y + r * 0.1, r * 0.72, r * 0.28);
    c.globalAlpha = 0.7;
    for (let k = 0; k < 9; k++) {
      c.beginPath();
      c.arc(x + Math.sin(k * 2.3) * r * 0.6, y - r * 0.4 - k * r * 0.09, r * (0.03 + (k % 3) * 0.015), 0, Math.PI * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
  },
  shoe(c, x, y, r, a) {
    c.fillStyle = a;
    c.beginPath();
    c.moveTo(x - r, y + r * 0.3);
    c.quadraticCurveTo(x - r * 0.9, y - r * 0.4, x - r * 0.4, y - r * 0.45);
    c.lineTo(x - r * 0.1, y - r * 0.1);
    c.quadraticCurveTo(x + r * 0.5, y - r * 0.05, x + r, y + r * 0.2);
    c.lineTo(x + r, y + r * 0.45);
    c.lineTo(x - r, y + r * 0.45);
    c.closePath();
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(x - r, y + r * 0.32, r * 2, r * 0.13);
    c.lineWidth = r * 0.06;
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.moveTo(x - r * 1.35 + k * r * 0.1, y - r * 0.2 + k * r * 0.25);
      c.lineTo(x - r * 1.05, y - r * 0.2 + k * r * 0.25);
      c.stroke();
    }
  },
  cloud(c, x, y, r, a) {
    c.fillStyle = a;
    c.beginPath();
    for (const [dx, dy, s] of [[-0.5, 0.1, 0.42], [0, -0.15, 0.55], [0.5, 0.1, 0.4], [0.05, 0.25, 0.45]]) {
      c.moveTo(x + dx * r + s * r, y + dy * r);
      c.arc(x + dx * r, y + dy * r, s * r, 0, Math.PI * 2);
    }
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(x - r * 0.06, y - r * 0.3, r * 0.12, r * 0.6);
    c.fillRect(x - r * 0.25, y - r * 0.06, r * 0.5, r * 0.12);
  },
  note(c, x, y, r, a) {
    c.fillStyle = a;
    c.lineWidth = r * 0.1;
    c.beginPath();
    c.ellipse(x - r * 0.45, y + r * 0.6, r * 0.28, r * 0.2, -0.4, 0, Math.PI * 2);
    c.ellipse(x + r * 0.45, y + r * 0.45, r * 0.28, r * 0.2, -0.4, 0, Math.PI * 2);
    c.fill();
    c.fillRect(x - r * 0.25, y - r * 0.7, r * 0.1, r * 1.3);
    c.fillRect(x + r * 0.65, y - r * 0.85, r * 0.1, r * 1.3);
    c.beginPath();
    c.moveTo(x - r * 0.25, y - r * 0.7);
    c.lineTo(x + r * 0.75, y - r * 0.85);
    c.lineTo(x + r * 0.75, y - r * 0.6);
    c.lineTo(x - r * 0.25, y - r * 0.45);
    c.fill();
  },
  beam(c, x, y, r, a) {
    for (let k = 0; k < 5; k++) {
      const g = c.createLinearGradient(x - r * 1.4, 0, x + r, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, a);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x + r, y);
      c.lineTo(x - r * 1.4, y - r * (0.9 - k * 0.42));
      c.lineTo(x - r * 1.4, y - r * (0.75 - k * 0.42));
      c.fill();
    }
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(x + r, y, r * 0.16, 0, Math.PI * 2);
    c.fill();
  },
  tram(c, x, y, r, a) {
    c.fillStyle = a;
    c.beginPath();
    c.roundRect(x - r * 1.2, y - r * 0.5, r * 2.4, r * 0.9, r * 0.25);
    c.fill();
    c.fillStyle = '#e8fff0';
    for (let k = 0; k < 4; k++) c.fillRect(x - r * 1.05 + k * r * 0.55, y - r * 0.35, r * 0.42, r * 0.32);
    c.fillStyle = '#ffffff';
    c.fillRect(x - r * 1.2, y + r * 0.08, r * 2.4, r * 0.07);
    c.fillRect(x - r * 1.6, y + r * 0.52, r * 3.2, r * 0.05);
    c.beginPath();
    c.moveTo(x, y - r * 0.5);
    c.lineTo(x - r * 0.3, y - r * 0.85);
    c.lineTo(x + r * 0.3, y - r * 0.85);
    c.strokeStyle = '#ffffff';
    c.lineWidth = r * 0.04;
    c.stroke();
  },
  fireworks(c, x, y, r, a) {
    c.lineWidth = r * 0.05;
    for (const [dx, dy, s, col] of [[0, -0.2, 1, a], [-0.9, 0.2, 0.6, '#ffffff'], [0.9, 0.3, 0.55, '#ff6a8a']]) {
      c.strokeStyle = col;
      for (let k = 0; k < 12; k++) {
        const t = (k / 12) * Math.PI * 2;
        c.beginPath();
        c.moveTo(x + dx * r + Math.cos(t) * r * 0.25 * s, y + dy * r + Math.sin(t) * r * 0.25 * s);
        c.lineTo(x + dx * r + Math.cos(t) * r * 0.75 * s, y + dy * r + Math.sin(t) * r * 0.75 * s);
        c.stroke();
      }
    }
  },
  phone(c, x, y, r, a) {
    c.fillStyle = '#d8dce4';
    c.beginPath();
    c.roundRect(x - r * 0.45, y - r * 0.95, r * 0.9, r * 1.9, r * 0.14);
    c.fill();
    const g = c.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, a);
    g.addColorStop(1, '#2fe0b0');
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(x - r * 0.38, y - r * 0.86, r * 0.76, r * 1.72, r * 0.1);
    c.fill();
    c.fillStyle = '#111111';
    c.fillRect(x - r * 0.1, y - r * 0.82, r * 0.2, r * 0.05);
  },
};

/** LED 看板的輪播內容：8 張原創廣告（2 欄 × 4 列，每張 1024×512），左邊圖形主體、右邊筆畫字 */
/** 在畫布上畫 8 則廣告（2 欄 × 4 列，每張 W×H），檢查工具也會單獨呼叫這一支截圖 */
export function drawAds(c, W = 1024, H = 512) {
    ADS.forEach(([title, sub, back, accent, text, art], i) => {
      const x = (i % 2) * W;
      const y = Math.floor(i / 2) * H;
      c.save();
      c.beginPath();
      c.rect(x, y, W, H);
      c.clip();
      const grad = c.createLinearGradient(x, y, x + W, y + H);
      grad.addColorStop(0, back);
      grad.addColorStop(1, '#000000');
      c.fillStyle = grad;
      c.fillRect(x, y, W, H);
      // 背景的放射光
      const glow = c.createRadialGradient(x + 260, y + 256, 10, x + 260, y + 256, 300);
      glow.addColorStop(0, accent);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = 0.45;
      c.fillStyle = glow;
      c.fillRect(x, y, W, H);
      c.globalAlpha = 1;
      c.strokeStyle = accent;
      ART[art](c, x + 250, y + 256, art === 'tram' ? 120 : art === 'shoe' ? 150 : 170, accent);
      // 右邊的標題、色條、副標
      c.strokeStyle = text;
      strokeText(c, title, x + 700, y + 200, 120, { max: 560, weight: 0.13 });
      c.fillStyle = accent;
      c.fillRect(x + 470, y + 300, 460, 8);
      c.strokeStyle = accent;
      strokeText(c, sub, x + 700, y + 380, 56, { max: 560, weight: 0.12 });
      c.restore();
    });
}

function adAtlas(THREE) {
  const tex = signTexture(THREE, 2048, 2048, (c) => drawAds(c));
  if (tex) return tex;
  // 測試環境沒有 canvas：用色塊代替
  return paint(THREE, 16, 16, (x, y) => [40 + x * 12, 60 + y * 10, 200, 255]);
}

/** LED 看板材質：每 6 秒換一張、換場時橫向擦過去，近看有一顆顆的燈點 */
function ledMaterial(ctx) {
  const { THREE, clock } = ctx;
  const mat = new THREE.MeshBasicMaterial({ map: adAtlas(THREE), toneMapped: false, color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = `attribute vec2 aScreen;\nvarying vec2 vScreen;\nvarying vec2 vLed;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vScreen = aScreen;\n  vLed = uv;');
    shader.fragmentShader = `uniform float uTime;\nvarying vec2 vScreen;\nvarying vec2 vLed;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', `
        float clipT = uTime * 0.16 + vScreen.x * 8.0;
        float now = mod( floor( clipT ), 8.0 );
        float next = mod( now + 1.0, 8.0 );
        float wipe = step( vLed.x, smoothstep( 0.9, 1.0, fract( clipT ) ) );
        float slide = mix( now, next, wipe );
        vec2 at = ( vec2( mod( slide, 2.0 ), 3.0 - floor( slide / 2.0 ) ) + vLed ) / vec2( 2.0, 4.0 );
        vec4 led = texture2D( map, at );
        vec2 px = vLed * vec2( 96.0 * vScreen.y, 96.0 );
        float dots = smoothstep( 0.55, 0.2, length( fract( px ) - 0.5 ) );
        float blur = clamp( fwidth( px.x ) * 1.5 - 0.3, 0.0, 1.0 );
        led.rgb *= mix( 0.35 + 0.95 * dots, 0.85, blur ) * ( 0.92 + 0.08 * sin( uTime * 3.0 + vLed.y * 40.0 ) );
        diffuseColor *= led;`);
  };
  mat.customProgramCacheKey = () => 'led';
  return mat;
}

/** 收集所有建築的量體與細部，最後一次做成網格 */
export class Site {
  constructor(ctx) {
    const { THREE } = ctx;
    this.ctx = ctx;
    this.masses = [];
    this.concrete = new Mesher(THREE, NIGHT);
    this.metal = new Mesher(THREE, NIGHT);
    this.dark = new Mesher(THREE, NIGHT);
    this.paint = new Mesher(THREE, NIGHT);
    this.glow = new Mesher(THREE);
    this.signs = new Mesher(THREE);
    this.screens = new Mesher(THREE);
    this.screenIds = [];
    this.solidSigns = [];
    // 高、中畫質有 Blender 招牌模型時，離路近的街屋招牌用立體版：高畫質 300 以內、中畫質 260 以內
    // （店家街離賽道 250 以上，中畫質再縮就一個都選不到）
    // （霓虹高架路邊第一排都是廣場，140 以內沒有街屋、250 以內只有 6 塊地，所以範圍放寬）
    this.solid = ctx.q.crowd === 1 && sceneryKit(ctx.THREE, 'sign-u0') !== null;
    this.reach = (ctx.q.detail > 1 ? 300 : 260) + wider(ctx.track);
    this.near = false;
    this.balconies = [];
    this.ac = [];
    this.laundry = [];
    this.tanks = [];
    this.grilles = [];
    // Blender 街屋：{x, y, h, rot, sx, name, color}；有 -low 模型才換（精緻版只給離路最近的幾棟）
    this.streets = [];
    this.streetKit = sceneryKit(THREE, 'street0-low') !== null;
    // 大樓低樓層與屋頂邊緣的模組：{x, y, h, rot, sx?, sy?, name, tower, d, color}
    this.towerParts = [];
    this.towerKit = sceneryKit(THREE, 'tbay-low') !== null;
    this.beacons = [];
    this.pools = [];
    this.cars = [];
  }

  /** 加一個量體：u、v 中心，du、dv 寬深，y 底部，h 高度 */
  mass(u, v, du, dv, y, h, shape, face, { floor = 32, bay = 16, seed = 0, lit = 0.4, shop = 0, base = 0, tint = 0, color = 0xffffff } = {}) {
    this.masses.push({ u, v, du, dv, y, h, shape, style: [floor, bay, face, seed], style2: [lit, shop, base, tint], color });
  }

  /**
   * 路網座標上的直式或橫式招牌：中心 (u, v)、高度 y0~y1；out 是招牌面朝的方向 [du, dv]
   * solid 有值且這一塊地夠近時改用 Blender 的立體招牌：{ name, size: [標準寬, 標準高], back: 往牆退多少, wall?: 直式的牆在哪個方向 [du, dv] }
   */
  sign(u, v, y0, y1, width, out, cell, both = false, solid = null) {
    const [x, z] = toWorld(u, v);
    const [ox, oz] = [out[0] * C - out[1] * S, out[0] * S + out[1] * C];
    if (solid && this.solid && this.near) {
      // 等比例縮放：直式照高度、橫式照寬度，字不會被拉扁
      const [w0, h0] = solid.size;
      const s = solid.wall ? Math.min(1.15, (y1 - y0) / h0) : width / w0;
      let rot = Math.atan2(ox, oz);
      if (solid.wall) {
        const [wx, wz] = [solid.wall[0] * C - solid.wall[1] * S, solid.wall[0] * S + solid.wall[1] * C];
        rot = Math.atan2(wz, -wx);
      }
      const back = solid.back ?? 0;
      this.solidSigns.push({ name: solid.name, x: x - ox * back, y: y0, z: z - oz * back, rot, s });
      return;
    }
    // 招牌的橫向：站在正面看過去的右手邊
    const tx = oz;
    const tz = -ox;
    const hw = width / 2;
    const p = (s, y) => [x + tx * s, y, z + tz * s];
    const [a0, a1, b0, b1] = cell;
    this.signs.quad(p(-hw, y0), p(hw, y0), p(hw, y1), p(-hw, y1), 0xffffff, [a0, b0, a1, b0, a1, b1, a0, b1]);
    if (both) this.signs.quad(p(hw, y0), p(-hw, y0), p(-hw, y1), p(hw, y1), 0xffffff, [a0, b0, a1, b0, a1, b1, a0, b1]);
  }

  /** 貼在牆上的 LED 看板 */
  screen(u, v, y0, y1, width, out, seed) {
    const [x, z] = toWorld(u, v);
    const [ox, oz] = [out[0] * C - out[1] * S, out[0] * S + out[1] * C];
    const p = (s, y) => [x + oz * s, y, z - ox * s];
    const hw = width / 2;
    this.screens.quad(p(-hw, y0), p(hw, y0), p(hw, y1), p(-hw, y1), 0xffffff, [0, 0, 1, 0, 1, 1, 0, 1]);
    for (let k = 0; k < 4; k++) this.screenIds.push(seed, width / (y1 - y0) / 2);
    // 外框
    this.dark.box(x - ox * 1.2, y0 - 2, z - oz * 1.2, width + 4, y1 - y0 + 4, 2, 0x1a1c20, -oz, ox);
  }

  /** 屋頂四角的航空障礙燈 */
  beacon(u, v, y) {
    const [x, z] = toWorld(u, v);
    this.beacons.push(x, y, z);
  }
}

/** 地塊內縮後的範圍 */
const inset = (lot, m) => [lot.u0 + m, lot.u1 - m, lot.v0 + m, lot.v1 - m];
const mid = (a, b) => (a + b) / 2;

/** 每一面每隔 step 立一根直條（帷幕的鋁擠型、石材柱），對齊著色器的窗格 */
function ribs(site, [u0, u1, v0, v1], y0, y1, bay, depth, width, color, every = 1) {
  const sides = [[u1 - u0, (k, n) => [lerp(u0, u1, k / n), v0 - depth / 2, width, depth]], [u1 - u0, (k, n) => [lerp(u0, u1, k / n), v1 + depth / 2, width, depth]],
    [v1 - v0, (k, n) => [u0 - depth / 2, lerp(v0, v1, k / n), depth, width]], [v1 - v0, (k, n) => [u1 + depth / 2, lerp(v0, v1, k / n), depth, width]]];
  for (const [span, at] of sides) {
    const n = Math.max(1, Math.round(span / bay));
    for (let k = 0; k <= n; k += every) {
      const [u, v, du, dv] = at(k, n);
      site.metal.gbox(u, v, y0, du, dv, y1 - y0, color);
    }
  }
}

/** 每層樓一圈水平的樓板線或窗台 */
function bands(site, [u0, u1, v0, v1], y0, y1, step, depth, h, color, mesh = site.concrete) {
  for (let y = y0; y <= y1 + 0.1; y += step) mesh.gbox(mid(u0, u1), mid(v0, v1), y - h / 2, u1 - u0 + depth * 2, v1 - v0 + depth * 2, h, color, true);
}

/** 屋頂設備：機房、冷卻水塔、水塔 */
function rooftop(site, [u0, u1, v0, v1], y, id, big = true) {
  const du = u1 - u0;
  const dv = v1 - v0;
  site.concrete.gbox(mid(u0, u1) + (rand(id, 31) - 0.5) * du * 0.3, mid(v0, v1) + (rand(id, 32) - 0.5) * dv * 0.3, y, du * 0.4, dv * 0.35, 22, 0x8a8884);
  if (!big) return;
  for (let k = 0; k < 2 + Math.floor(rand(id, 33) * 3); k++) {
    const u = lerp(u0 + 14, u1 - 14, rand(id * 5 + k, 34));
    const v = lerp(v0 + 14, v1 - 14, rand(id * 5 + k, 35));
    const [x, z] = toWorld(u, v);
    if (rand(id * 5 + k, 36) < 0.5) site.metal.cylinder(x, y, z, 7, 7, 10, 10, 0x9aa0a6);
    else site.metal.gbox(u, v, y, 16, 12, 9, 0x7d8288);
  }
}

/** 頂部的 LED 輪廓燈 */
function crownLight(site, [u0, u1, v0, v1], y, color = 0xdde8ff) {
  const t = 1.4;
  site.glow.gbox(mid(u0, u1), v0 - t / 2, y, u1 - u0 + t * 2, t, t, color);
  site.glow.gbox(mid(u0, u1), v1 + t / 2, y, u1 - u0 + t * 2, t, t, color);
  site.glow.gbox(u0 - t / 2, mid(v0, v1), y, t, v1 - v0, t, color);
  site.glow.gbox(u1 + t / 2, mid(v0, v1), y, t, v1 - v0, t, color);
}

function corners4(site, [u0, u1, v0, v1], y) {
  for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) site.beacon(u, v, y + 2);
}

/** 直升機停機坪：深色圓台、一圈邊燈、白色 H */
function helipad(site, u, v, y, r) {
  const [x, z] = toWorld(u, v);
  site.dark.cylinder(x, y, z, r, r, 2.5, 20, 0x2c3036);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    site.glow.box(x + Math.cos(a) * (r - 2), y + 2.5, z + Math.sin(a) * (r - 2), 1.6, 1.2, 1.6, 0x9dff9a);
  }
  const s = r * 0.32;
  site.glow.gbox(u - s, v, y + 2.5, 3, s * 2.2, 0.5, 0xf2f2f2);
  site.glow.gbox(u + s, v, y + 2.5, 3, s * 2.2, 0.5, 0xf2f2f2);
  site.glow.gbox(u, v, y + 2.5, s * 2, 3, 0.5, 0xf2f2f2);
}

/** 玻璃帷幕摩天樓：裙樓、退縮的主塔、機電層、斜切頂或弧形頂、屋頂機房、停機坪 */
function glassTower(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 10 + rand(id, 1) * 14);
  const du = u1 - u0;
  const dv = v1 - v0;
  const floor = 36;
  const metal = pick(METAL, rand(id, 2));
  const style = { floor, bay: 14, seed: rand(id, 3), lit: 0.3 + rand(id, 4) * 0.3, tint: Math.floor(rand(id, 5) * 4), color: metal };
  const podium = (2 + Math.floor(rand(id, 6) * 3)) * floor;
  site.mass(mid(u0, u1), mid(v0, v1), du, dv, 0, podium, 'box', FACE.curtain, { ...style, bay: 22, shop: 40 });
  const k = 0.12 + rand(id, 7) * 0.12;
  let r = [u0 + du * k, u1 - du * k, v0 + dv * k, v1 - dv * k];
  const aspect = Math.min(r[1] - r[0], r[3] - r[2]);
  const floors = Math.round(lerp(18, 62, lot.density) * (0.7 + rand(id, 8) * 0.5));
  const total = Math.min(floors * floor, aspect * 7.5);
  const tiers = 1 + Math.floor(rand(id, 9) * 3);
  let y = podium;
  for (let t = 0; t < tiers; t++) {
    const h = Math.round(((total - podium) / tiers) / floor) * floor;
    if (h < floor) break;
    site.mass(mid(r[0], r[1]), mid(r[2], r[3]), r[1] - r[0], r[3] - r[2], y, h, 'box', FACE.curtain, style);
    if (fine) ribs(site, r, y, y + h, style.bay * 2, 1.8, 1.2, metal);
    y += h;
    if (t < tiers - 1) {
      site.mass(mid(r[0], r[1]), mid(r[2], r[3]), r[1] - r[0] - 4, r[3] - r[2] - 4, y, floor * 1.4, 'box', FACE.louver, { ...style, color: 0x6a6e74 });
      y += floor * 1.4;
      const s = (r[1] - r[0]) * 0.09;
      const sv = (r[3] - r[2]) * 0.09;
      r = [r[0] + s, r[1] - s, r[2] + sv, r[3] - sv];
    }
  }
  const crown = rand(id, 10);
  const [cu, cv] = [mid(r[0], r[1]), mid(r[2], r[3])];
  const [ru, rv] = [r[1] - r[0], r[3] - r[2]];
  if (crown < 0.3) {
    site.mass(cu, cv, ru, rv, y, Math.min(ru, rv) * 0.55, 'wedge', FACE.curtain, style);
    site.beacon(r[0], cv, y + Math.min(ru, rv) * 0.55 + 2);
  } else if (crown < 0.5) {
    site.mass(cu, cv, ru, rv, y, Math.min(ru, rv) * 0.3, 'vault', FACE.curtain, style);
    site.beacon(cu, cv, y + Math.min(ru, rv) * 0.3 + 2);
  } else {
    if (fine) crownLight(site, r, y - 2);
    corners4(site, r, y);
    if (crown < 0.75 && Math.min(ru, rv) > 100) helipad(site, cu, cv, y, Math.min(ru, rv) * 0.38);
    else {
      rooftop(site, r, y, id, fine);
      if (crown > 0.88) {
        const [x, z] = toWorld(cu, cv);
        site.metal.cylinder(x, y, z, 3, 1, 160, 8, 0xb8bcc2);
        site.beacon(cu, cv, y + 162);
      }
    }
  }
  if (fine) {
    // 大門雨遮
    site.metal.gbox(mid(u0, u1), v0 - 10, 34, du * 0.4, 22, 2, metal, true);
  }
}

/** 圓筒形玻璃塔 */
function roundTower(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 12);
  const d = Math.min(u1 - u0, v1 - v0) * (0.78 + rand(id, 1) * 0.15);
  const [u, v] = [mid(u0, u1), mid(v0, v1)];
  const style = { floor: 34, bay: 12, seed: rand(id, 3), lit: 0.3 + rand(id, 4) * 0.25, tint: Math.floor(rand(id, 5) * 4), color: pick(METAL, rand(id, 2)) };
  site.mass(u, v, u1 - u0, v1 - v0, 0, 68, 'box', FACE.curtain, { ...style, bay: 22, shop: 40 });
  const h = Math.min(d * 8, Math.round(lerp(26, 58, lot.density) * (0.8 + rand(id, 6) * 0.4)) * 34);
  site.mass(u, v, d, d, 68, h, 'cyl', FACE.curtain, style);
  site.mass(u, v, d * 0.8, d * 0.8, 68 + h, 34 * 2, 'cyl', FACE.louver, { ...style, color: 0x777b80 });
  const [x, z] = toWorld(u, v);
  site.glow.cylinder(x, 68 + h - 1, z, d / 2 + 0.6, d / 2 + 0.6, 1.6, 28, 0xdfeaff, false);
  site.metal.cylinder(x, 68 + h + 68, z, 4, 0.8, 130, 8, 0xc0c4ca);
  site.beacon(u, v, 68 + h + 200);
}

/** 石材或混凝土辦公樓：窗框凹入（柱與窗台凸出牆面），頂部簷口 */
function office(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 10 + rand(id, 1) * 12);
  const floor = 34;
  const color = pick(STONE, rand(id, 2));
  const bay = 22 + Math.floor(rand(id, 3) * 4) * 3;
  const floors = Math.max(5, Math.round(lerp(7, 28, lot.density) * (0.7 + rand(id, 4) * 0.5)));
  const h = Math.min(floors * floor, Math.min(u1 - u0, v1 - v0) * 5);
  const style = { floor, bay, seed: rand(id, 5), lit: 0.35 + rand(id, 6) * 0.3, shop: 42, tint: 1 + Math.floor(rand(id, 7) * 3), color };
  site.mass(mid(u0, u1), mid(v0, v1), u1 - u0, v1 - v0, 0, h, 'box', FACE.punched, style);
  const r = [u0, u1, v0, v1];
  if (rand(id, 8) < 0.5 && h > 8 * floor) {
    const s = 18;
    site.mass(mid(u0, u1), mid(v0, v1), u1 - u0 - s * 2, v1 - v0 - s * 2, h, floor * 2, 'box', FACE.punched, { ...style, shop: 0 });
    rooftop(site, [u0 + s, u1 - s, v0 + s, v1 - s], h + floor * 2, id, fine);
  } else rooftop(site, r, h, id, fine);
  if (h > 400) corners4(site, r, h);
  if (fine) {
    ribs(site, r, 42, h, bay, 2.6, 4, color);
    bands(site, r, 42 + floor, h - floor, floor, 1.6, 4, color);
    site.concrete.gbox(mid(u0, u1), mid(v0, v1), h - 6, u1 - u0 + 8, v1 - v0 + 8, 6, color, true);
    awnings(site, lot, r, 42, id);
  }
}

/** 一樓店面上方的遮雨棚（條紋帆布） */
function awnings(site, lot, [u0, u1, v0, v1], y, id) {
  const tones = [[0x9c2a26, 0xe8e0d0], [0x1f5a3a, 0xe8e0d0], [0x253a6a, 0xd8d4c8], [0x6a4a2a, 0xe0c890]];
  const edges = [[lot.faces?.[2], [u0, u1], v0, -1, 'u'], [lot.faces?.[3], [u0, u1], v1, 1, 'u'], [lot.faces?.[0], [v0, v1], u0, -1, 'v'], [lot.faces?.[1], [v0, v1], u1, 1, 'v']];
  edges.forEach(([street, [a0, a1], at, dir, axis], e) => {
    if (!street || rand(id + e, 41) < 0.4) return;
    const [ca, cb] = pick(tones, rand(id + e, 42));
    const n = Math.max(1, Math.round((a1 - a0) / 46));
    for (let k = 0; k < n; k++) {
      const s0 = lerp(a0, a1, k / n) + 3;
      const s1 = lerp(a0, a1, (k + 1) / n) - 3;
      const P = (s, out, yy) => {
        const [u, v] = axis === 'u' ? [s, at + dir * out] : [at + dir * out, s];
        const [x, z] = toWorld(u, v);
        return [x, yy, z];
      };
      // 從牆上斜斜伸出去，兩面都畫
      const quad = [P(s0, 0, y), P(s1, 0, y), P(s1, 16, y - 9), P(s0, 16, y - 9)];
      const L = (a, b, t) => a.map((c, i) => lerp(c, b[i], t));
      for (let t = 0; t < 6; t++) {
        const q = [L(quad[0], quad[1], t / 6), L(quad[0], quad[1], (t + 1) / 6), L(quad[3], quad[2], (t + 1) / 6), L(quad[3], quad[2], t / 6)];
        site.paint.quad(q[0], q[1], q[2], q[3], t % 2 ? cb : ca);
        site.paint.quad(q[1], q[0], q[3], q[2], t % 2 ? cb : ca);
      }
    }
  });
}

/** 住宅大樓：陽台、冷氣、曬衣、屋頂水塔，亮燈不規則 */
function residential(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 10 + rand(id, 1) * 10);
  const floor = 30;
  const color = pick(TILE, rand(id, 2));
  const bay = 30 + Math.floor(rand(id, 3) * 3) * 4;
  const floors = Math.max(6, Math.round(lerp(8, 30, lot.density) * (0.7 + rand(id, 4) * 0.55)));
  const h = Math.min(floors * floor + 6, Math.min(u1 - u0, v1 - v0) * 5.5);
  const shop = lot.faces?.some(Boolean) && rand(id, 5) < 0.75 ? 34 : 0;
  site.mass(mid(u0, u1), mid(v0, v1), u1 - u0, v1 - v0, 0, h, 'box', FACE.homes, { floor, bay, seed: rand(id, 6), lit: 0.45 + rand(id, 7) * 0.25, shop, base: shop ? shop - floor : 0, tint: 3, color });
  const r = [u0, u1, v0, v1];
  // 細部範圍內、模型檔載得到時，低樓層套上 Blender 的柱、樓板線、內縮窗，屋頂邊緣是女兒牆與轉角、屋頂放機房
  const podium = fine && site.towerKit && site.ctx.q.crowd === 1;   // 手機不加，省面數
  if (podium) {
    const [x, z] = toWorld(mid(u0, u1) + (rand(id, 31) - 0.5) * (u1 - u0) * 0.3, mid(v0, v1) + (rand(id, 32) - 0.5) * (v1 - v0) * 0.3);
    site.towerParts.push({ x, y: z, h, rot: -GRID.angle + (rand(id, 33) < 0.5 ? 0 : Math.PI), name: 'machine', tower: id, d: lot.dist, color });
  } else rooftop(site, r, h, id, false);
  for (let k = 0; k < 2 + Math.floor(rand(id, 8) * 3); k++) {
    const [x, z] = toWorld(lerp(u0 + 12, u1 - 12, rand(id * 3 + k, 9)), lerp(v0 + 12, v1 - 12, rand(id * 3 + k, 10)));
    site.tanks.push({ x, z, y: h, rot: rand(k, 11) * 3 });
  }
  if (h > 400) corners4(site, r, h);
  if (!fine) return;
  if (shop) awnings(site, lot, r, shop, id);
  // 陽台在臨路的兩個長面，其他窗外掛冷氣
  const pattern = rand(id, 12);
  const faces = [[u1 - u0, u0, (a) => [a, v0], [0, -1], lot.faces?.[2]], [u1 - u0, u0, (a) => [a, v1], [0, 1], lot.faces?.[3]], [v1 - v0, v0, (a) => [u0, a], [-1, 0], lot.faces?.[0]], [v1 - v0, v0, (a) => [u1, a], [1, 0], lot.faces?.[1]]];
  const any = faces.some((f) => f[4]);
  const lift = shop ? shop - floor : 0;
  // 低樓層（一樓加二樓）的高度：這段的陽台、冷氣、鐵窗由模組取代
  const low = podium ? (shop ? shop + floor : floor * 2) : 0;
  if (podium) {
    const levels = shop ? [['tshop', 0], ['tbay', shop]] : [['tbay', 0], ['tbay', floor]];
    faces.forEach(([span, from, at, out], fi) => {
      const n = Math.max(1, Math.round(span / bay));
      const w = span / n;
      const rot = Math.atan2(out[0] * C - out[1] * S, out[0] * S + out[1] * C);
      for (let c = 0; c < n; c++) {
        const [x, z] = toWorld(...at(from + (c + 0.5) * w));
        for (const [name, y] of levels) {
          const kind = name === 'tbay' && rand(id * 977 + fi * 131 + c, 34) < 0.3 ? 'tbalc' : name;
          site.towerParts.push({ x, y: z, h: y, rot, sx: w / TOWER_BAY, name: kind, tower: id, d: lot.dist, color });
        }
        site.towerParts.push({ x, y: z, h, rot, sx: w / TOWER_BAY, name: 'tparapet', tower: id, d: lot.dist, color });
      }
    });
    for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
      const [x, z] = toWorld(u, v);
      site.towerParts.push({ x, y: z, h: 0, rot: -GRID.angle, sy: low / 64, name: 'tcorner', tower: id, d: lot.dist, color });
      site.towerParts.push({ x, y: z, h, rot: -GRID.angle, name: 'troof', tower: id, d: lot.dist, color });
    }
  }
  faces.forEach(([span, from, at, out, street], fi) => {
    const front = any ? street : fi < 2;
    const n = Math.max(1, Math.round(span / bay));
    const w = span / n;
    const rot = Math.atan2(out[0] * C - out[1] * S, out[0] * S + out[1] * C);
    for (let f = 1; f < floors && lift + (f + 1) * floor < h; f++) {
      if (lift + f * floor < low) continue;
      for (let c = 0; c < n; c++) {
        const [x, z] = toWorld(...at(from + (c + 0.5) * w));
        const y = lift + f * floor;
        const k = rand(id * 977 + fi * 131 + f * 17 + c, 13);
        if (front && (pattern < 0.5 ? c % 2 === 0 : k < 0.6)) {
          site.balconies.push({ x, z, y, rot, w: w * 0.9 });
          if (k < 0.18) site.laundry.push({ x, z, y, rot, w: w * 0.7 });
        } else if (k < 0.42) site.ac.push({ x, z, y: y + 2, rot, w: 1 });
        else if (k < 0.62) site.grilles.push({ x, z, y: y + 2.5, rot, w: w * 0.86 });
      }
    }
  });
}

/**
 * Blender 做的台灣街屋（tools/blender/cityfront.py 的 street0～3）：名稱、總樓層數。
 * 模型原點在正面（二樓以上的外牆面）地面中央、+z 朝街，寬 STREET_W、深 STREET_D，一樓 36、樓上每層 30，
 * 和程式版街屋的尺寸一樣，招牌照舊掛。樓層數 3～7 對到最接近的一款（7 層用 6 層那款）。
 */
export const STREET_STYLES = Object.freeze([
  { name: 'street1', floors: 3 }, { name: 'street0', floors: 4 }, { name: 'street2', floors: 5 }, { name: 'street3', floors: 6 },
]);
export const STREET_W = 46;
export const STREET_D = 60;
/** 離賽道最近、用精緻版（每棟上限 24,000 面）的街屋棟數；其餘在細部範圍內的用 -low 版（500～900 面），更遠的維持程式畫的盒子 */
export const FINE_STREET = Object.freeze({ high: 48, mid: 20 });
/** 大樓模組（tools/blender/cityfront.py 的 TOWER_PARTS）的名目開間寬；離賽道最近的幾棟大樓用精緻版模組，其餘用 -low 版 */
export const TOWER_BAY = 34;
export const TOWER_PARTS = Object.freeze(['tbay', 'tbalc', 'tshop', 'tcorner', 'tparapet', 'troof', 'machine']);
export const FINE_TOWERS = Object.freeze({ high: 10, mid: 4 });
/** 每戶磁磚的顏色（乘在照片材質上）：米白、淺灰、淡粉、灰藍、奶油黃，差異不大，才像真的磁磚 */
const STREET_TINTS = [0xffffff, 0xf2e8d8, 0xe4e8e6, 0xf6e0d4, 0xdfe4ec, 0xeee2c4, 0xd8d2c8];

/** 手機（低畫質）只有離賽道這麼近的街屋換成 -low 模型（約 25 棟），其餘維持程式畫的盒子，整張圖才壓得在 80 萬面以內 */
const PHONE_STREET_REACH = 250;

/** 上面這些「多近才畫細節」的距離是從路中心線量、照舊路寬 240 定的；路加寬多少，就跟著往外推多少 */
const wider = (track) => track.width / 2 - 120;

/** 這一塊地的街屋要不要換成 Blender 模型：細部範圍內、模型檔載得到（手機只換最近那幾塊地） */
function streetModels(site, lot, fine) {
  return fine && site.streetKit && (site.ctx.q.crowd === 1 || lot.dist < PHONE_STREET_REACH + wider(site.ctx.track));
}

/** 騎樓街屋：一間間 4～7 層的透天，一樓退縮成騎樓，掛直式和橫式招牌，屋頂加蓋鐵皮 */
function shophouses(site, lot, fine) {
  const id = lot.id;
  const alongU = lot.u1 - lot.u0 >= lot.v1 - lot.v0;
  const f = lot.faces ?? [];
  // 正面朝哪一側（短軸上的哪一邊臨路）
  const frontLo = alongU ? (f[2] && f[3] ? rand(id, 1) < 0.5 : f[2] || !f[3]) : (f[0] && f[1] ? rand(id, 1) < 0.5 : f[0] || !f[1]);
  const [a0, a1] = alongU ? [lot.u0, lot.u1] : [lot.v0, lot.v1];
  const [b0, b1] = alongU ? [lot.v0, lot.v1] : [lot.u0, lot.u1];
  const front = frontLo ? b0 : b1;
  const dir = frontLo ? -1 : 1; // 朝外的方向
  const depth = Math.min(b1 - b0, 110);
  const back = front - dir * depth;
  const uv = (a, b) => (alongU ? [a, b] : [b, a]);
  const out = alongU ? [0, dir] : [dir, 0];
  const model = streetModels(site, lot, fine);
  // 換成 Blender 街屋時，開間照模型寬度切（縮放只差一點，磁磚和窗才不會被拉歪）
  const n = model ? Math.max(1, Math.round((a1 - a0) / STREET_W)) : Math.max(1, Math.round((a1 - a0) / (44 + rand(id, 2) * 14)));
  const cuts = Array.from({ length: n + 1 }, (_, k) => lerp(a0, a1, k / n));
  const arcade = 26;
  const ground = 36;
  const turn = Math.atan2(out[0] * C - out[1] * S, out[0] * S + out[1] * C);
  for (let k = 0; k < n; k++) {
    const s0 = cuts[k];
    const s1 = cuts[k + 1];
    const w = s1 - s0;
    const uid = id * 37 + k;
    let floors = 3 + Math.floor(rand(uid, 3) ** 1.3 * 5);
    const style = model ? STREET_STYLES.reduce((a, b) => (Math.abs(b.floors - floors) < Math.abs(a.floors - floors) ? b : a)) : null;
    if (style) floors = style.floors;
    const top = ground + (floors - 1) * 30;
    const color = pick(TILE, rand(uid, 4));
    const bm = mid(front, back);
    const [su, sv] = alongU ? [w, depth] : [depth, w];
    if (style) {
      // 前面 STREET_D 是 Blender 的街屋（騎樓、店面、樓上立面、頂樓），後面剩下的進深仍是程式畫的量體
      const [x, z] = toWorld(...uv(mid(s0, s1), front));
      site.streets.push({ x, y: z, h: 0, rot: turn, sx: w / STREET_W, name: style.name, color: pick(STREET_TINTS, rand(uid, 30)) });
      const rest = depth - STREET_D;
      if (rest > 1) {
        // 和程式版一樣分成一樓與樓上兩段：立面著色器從 base 往上算樓層，牆面低於 base 會算出 NaN（畫面變黑、泛光暈開）
        const [ru, rv] = uv(mid(s0, s1), back + (dir * rest) / 2);
        const [du, dv] = alongU ? [w, rest] : [rest, w];
        site.mass(ru, rv, du, dv, ground, top - ground, 'box', FACE.homes, { floor: 30, bay: w / 2, seed: rand(uid, 5), lit: 0.4 + rand(uid, 6) * 0.35, base: ground, tint: 3, color });
        site.mass(ru, rv, du, dv, 0, ground, 'box', FACE.punched, { floor: ground, bay: w / 2, seed: rand(uid, 7), lit: 0.9, shop: ground, color: 0x6a6660 });
      }
    } else {
      const [cu, cv] = uv(mid(s0, s1), bm);
      // 樓上
      site.mass(cu, cv, su, sv, ground, top - ground, 'box', FACE.homes, { floor: 30, bay: w / 2, seed: rand(uid, 5), lit: 0.4 + rand(uid, 6) * 0.35, base: ground, tint: 3, color });
      // 一樓店面往內退成騎樓
      const [gu, gv] = uv(mid(s0, s1), bm - (dir * arcade) / 2);
      const [gsu, gsv] = alongU ? [w - 1, depth - arcade] : [depth - arcade, w - 1];
      site.mass(gu, gv, gsu, gsv, 0, ground, 'box', FACE.punched, { floor: ground, bay: w / 2, seed: rand(uid, 7), lit: 0.9, shop: ground, color: 0x6a6660 });
    }
    if (!fine) continue;
    // 騎樓柱與天花板燈（Blender 街屋自己有）
    const [lu, lv] = uv(mid(s0, s1), front - (dir * arcade) / 2);
    if (!style) {
      const [pu, pv] = uv(s0, front - dir * 3);
      site.concrete.gbox(pu, pv, 0, 5, 5, ground, color);
      if (k === n - 1) {
        const [eu, ev] = uv(s1, front - dir * 3);
        site.concrete.gbox(eu, ev, 0, 5, 5, ground, color);
      }
      site.glow.gbox(lu, lv, ground - 1.2, alongU ? w * 0.5 : 2, alongU ? 2 : w * 0.5, 1, 0xfff2d8, true);
    }
    const [px, pz] = toWorld(lu, lv);
    site.pools.push({ x: px, z: pz, size: 60, color: 0xffd9a0 });
    // 橫式招牌貼在騎樓上方，直式招牌垂直伸出牆面
    const [hu, hv] = uv(mid(s0, s1), front + dir * 0.6);
    const li = Math.floor(rand(uid, 8) * 31);
    // 招牌掛的高度與寬度每一間都不一樣，整條街才不會像對齊過的一排（照參考照片的疏密變化）
    const hy = ground + 1.5 + rand(uid, 28) * 5.5;
    const hw2 = (w - 6) * (0.68 + rand(uid, 29) * 0.32);
    site.sign(hu, hv, hy, hy + (hw2 * 9) / 48, hw2, out, longCell(li), false, { name: longModel(li), size: [48, 9], back: 0.6 });
    const along = alongU ? [1, 0] : [0, 1];
    // 立體版的直式是標準的 10×56，牆在 -dir 那一側
    const wall = alongU ? [0, -dir] : [-dir, 0];
    const ui = Math.floor(rand(uid, 11) * 16);
    if (floors > 2 && rand(uid, 9) < 0.8) {
      const [vu, vv] = uv(s0 + 5, front + dir * 6);
      // 從騎樓橫招牌上緣再往上一點開始，支架才不會穿過橫招牌
      const y1 = Math.min(top - 4, ground + 15 + 48 + rand(uid, 10) * 22);
      site.sign(vu, vv, ground + 15, y1, 10, along, uprightCell(ui), true, { name: uprightModel(ui), size: [10, 56], wall });
    }
    // 立體版才加密（亞洲夜街：二三樓外牆再一塊直式、部分二樓一塊橫式大招牌），大小有變化、同一間不重複
    if (site.solid && site.near && floors > 2) {
      if (w >= 40 && rand(uid, 21) < 0.6) {
        const u2 = (ui + 1 + Math.floor(rand(uid, 22) * 14)) % 16;
        const [vu, vv] = uv(s1 - 5, front + dir * 6);
        const y0 = ground + 17 + rand(uid, 23) * 8;
        const y1 = Math.min(top - 4, y0 + 40 + rand(uid, 24) * 20);
        site.sign(vu, vv, y0, y1, 10, along, uprightCell(u2), true, { name: uprightModel(u2), size: [10, 56], wall });
      }
      if (rand(uid, 25) < 0.5) {
        const l2 = (li + 1 + Math.floor(rand(uid, 26) * 29)) % 31;
        const width = Math.min(w - 18, 30 + rand(uid, 27) * 14);
        const [bu, bv] = uv(mid(s0, s1), front + dir * 0.6);
        site.sign(bu, bv, ground + 15, ground + 15 + (width * 9) / 48, width, out, longCell(l2), false, { name: longModel(l2), size: [48, 9], back: 0.6 });
      }
    }
    // Blender 街屋的冷氣、鐵窗、雨遮、加蓋、水塔都做在模型裡
    if (style) continue;
    // 冷氣、鐵窗外推
    for (let fl = 1; fl < floors; fl++) {
      // 掛招牌的那一段（騎樓上方）不放冷氣，免得擋住招牌；手機版也一樣
      if (fl === 1) continue;
      if (rand(uid * 7 + fl, 12) < 0.55) {
        const [au, av] = uv(lerp(s0, s1, 0.25 + rand(uid + fl, 13) * 0.5), front);
        const [x, z] = toWorld(au, av);
        site.ac.push({ x, z, y: ground + (fl - 1) * 30 + 3, rot: turn, w: 1 });
      }
    }
    // 屋頂：鐵皮加蓋或水塔
    const [ru, rv] = uv(mid(s0, s1), mid(front, back) - dir * 8);
    if (rand(uid, 14) < 0.45) {
      const sheet = pick(SHEET, rand(uid, 15));
      const [du, dv] = alongU ? [w - 4, depth * 0.6] : [depth * 0.6, w - 4];
      site.metal.gbox(ru, rv, top, du, dv, 15, sheet);
      site.metal.gbox(ru, rv, top + 15, du + 3, dv + 3, 2, sheet, true);
    } else {
      const [x, z] = toWorld(ru, rv);
      site.tanks.push({ x, z, y: top, rot: rand(uid, 16) * 3 });
    }
  }
}

/** 停車塔：一層層開放樓板、矮牆、柱子，裡面停著車，頂上一個 P */
function parking(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 10);
  const floor = 26;
  const floors = 4 + Math.floor(rand(id, 1) * 5);
  const h = floors * floor;
  const du = u1 - u0;
  const dv = v1 - v0;
  const [cu, cv] = [mid(u0, u1), mid(v0, v1)];
  if (!fine) {
    site.mass(cu, cv, du, dv, 0, h, 'box', FACE.parking, { floor, bay: 40, seed: rand(id, 2), color: 0x9a9893 });
  } else {
    for (let f = 0; f <= floors; f++) {
      const y = f * floor;
      site.concrete.gbox(cu, cv, y - 3, du, dv, 3, 0x8e8c88, true);
      if (f === 0) continue;
      // 矮牆
      for (const [u, v, a, b] of [[cu, v0 + 1, du, 2], [cu, v1 - 1, du, 2], [u0 + 1, cv, 2, dv], [u1 - 1, cv, 2, dv]]) site.concrete.gbox(u, v, y, a, b, 9, 0xb3b0aa);
      if (f < floors) {
        // 天花板的燈管
        for (let k = 1; k < 4; k++) site.glow.gbox(lerp(u0, u1, k / 4), cv, y + floor - 4.2, 2, dv * 0.8, 0.8, 0xdfeeff, true);
      }
    }
    const nu = Math.max(1, Math.round(du / 55));
    const nv = Math.max(1, Math.round(dv / 55));
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) site.concrete.gbox(lerp(u0 + 3, u1 - 3, i / nu), lerp(v0 + 3, v1 - 3, j / nv), 0, 5, 5, h, 0x9e9b95);
    // 樓梯間
    site.mass(u1 - 18, v1 - 18, 30, 30, 0, h + floor, 'box', FACE.solid, { floor, color: 0xa9a59d });
    // 每層停幾台車
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < Math.floor(du / 22) - 1; c++) {
        if (rand(id * 113 + f * 17 + c, 3) < 0.35) continue;
        for (const side of [-1, 1]) {
          const [x, z] = toWorld(u0 + 14 + c * 22, cv + side * (dv / 2 - 26));
          site.cars.push({ x, z, y: f * floor, rot: -GRID.angle + Math.PI / 2 + (side > 0 ? Math.PI : 0), seed: id * 7 + f * 31 + c });
        }
      }
    }
  }
  // 停車場標誌
  site.sign(u0 - 1.5, cv, h - 22, h - 2, 20, [-1, 0], longCell(20), false, { name: 'sign-park', size: [20, 20], back: 1.5 });
}

/** 工地：蓋到一半的混凝土骨架、圍籬、塔吊 */
function construction(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 18);
  const floor = 32;
  const built = 4 + Math.floor(rand(id, 1) * 12);
  const du = u1 - u0;
  const dv = v1 - v0;
  const [cu, cv] = [mid(u0, u1), mid(v0, v1)];
  const nu = Math.max(1, Math.round(du / 45));
  const nv = Math.max(1, Math.round(dv / 45));
  for (let f = 0; f <= built; f++) {
    const y = f * floor;
    if (f > 0) site.concrete.gbox(cu, cv, y - 3, du, dv, 3, 0x9d9a94, true);
    if (f === built) break;
    const step = fine ? 1 : Math.max(nu, nv);
    for (let i = 0; i <= nu; i += step) for (let j = 0; j <= nv; j += step) site.concrete.gbox(lerp(u0 + 3, u1 - 3, i / nu), lerp(v0 + 3, v1 - 3, j / nv), y, 5, 5, f >= built - 1 && (i + j) % 2 ? floor * 0.5 : floor, 0xa8a59f);
  }
  const top = built * floor;
  // 外牆的安全網
  if (fine) for (const [u, v, a, b] of [[cu, v0 - 2, du + 6, 1], [u0 - 2, cv, 1, dv + 6]]) site.paint.gbox(u, v, top - floor * 3, a, b, floor * 3, 0x2c5a6a);
  // 工地圍籬
  const [l0, l1, m0, m1] = inset(lot, 2);
  for (const [u, v, a, b] of [[mid(l0, l1), m0, l1 - l0, 1.5], [mid(l0, l1), m1, l1 - l0, 1.5], [l0, mid(m0, m1), 1.5, m1 - m0], [l1, mid(m0, m1), 1.5, m1 - m0]]) site.paint.gbox(u, v, 0, a, b, 20, 0xd8dcd6);
  // 塔吊：格子桁架的塔身、吊臂、配重
  const yellow = rand(id, 2) < 0.6 ? 0xe0b020 : 0xd84a2a;
  const mast = top + 110 + rand(id, 3) * 80;
  const [mu, mv] = [u1 + 6, v0 + 30];
  const w = 9;
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) site.metal.gbox(mu + (a * w) / 2, mv + (b * w) / 2, 0, 1.2, 1.2, mast, yellow);
  const brace = fine ? 12 : 36;
  for (let y = brace; y < mast; y += brace) {
    site.metal.gbox(mu, mv - w / 2, y, w, 0.8, 0.8, yellow);
    site.metal.gbox(mu, mv + w / 2, y, w, 0.8, 0.8, yellow);
    site.metal.gbox(mu - w / 2, mv, y, 0.8, w, 0.8, yellow);
    site.metal.gbox(mu + w / 2, mv, y, 0.8, w, 0.8, yellow);
  }
  const jib = 200 + rand(id, 4) * 100;
  const turn = rand(id, 5) * Math.PI * 2;
  const [x, z] = toWorld(mu, mv);
  const ax = Math.cos(turn);
  const az = Math.sin(turn);
  site.metal.box(x + ax * (jib / 2 - 40), mast, z + az * (jib / 2 - 40), jib + 40, 7, 7, yellow, ax, az);
  site.metal.box(x - ax * 45, mast + 7, z - az * 45, 30, 16, 12, 0x7a7a7a, ax, az);
  site.metal.box(x, mast + 7, z, 6, 26, 6, yellow, ax, az);
  site.paint.box(x + ax * 6, mast - 10, z + az * 6, 10, 10, 10, 0xe8e8e8, ax, az);
  site.dark.box(x + ax * (jib * 0.6), mast - 140, z + az * (jib * 0.6), 0.5, 140, 0.5, 0x222222, ax, az);
  site.beacons.push(x, mast + 34, z, x + ax * (jib - 42), mast + 9, z + az * (jib - 42));
  // 夜間施工的投光燈
  site.glow.gbox(u0, v0, top + 4, 4, 4, 3, 0xffffff);
  site.pools.push({ x: toWorld(cu, cv)[0], z: toWorld(cu, cv)[1], size: Math.max(du, dv) * 1.4, color: 0xfff0d0, y: top + 0.5 });
}

/** 飯店：四層玻璃裙樓加大型 LED 看板，上面是石材客房塔，屋頂掛名字 */
function hotel(site, lot, fine) {
  const id = lot.id;
  const [u0, u1, v0, v1] = inset(lot, 8);
  const du = u1 - u0;
  const dv = v1 - v0;
  const metal = pick(METAL, rand(id, 1));
  const podium = 4 * 34;
  site.mass(mid(u0, u1), mid(v0, v1), du, dv, 0, podium, 'box', FACE.curtain, { floor: 34, bay: 24, seed: rand(id, 2), lit: 0.75, shop: 44, tint: 2, color: metal });
  const alongU = du >= dv;
  const k = 0.28;
  const r = alongU ? [u0 + du * 0.08, u1 - du * 0.08, v0 + dv * k, v1 - dv * k] : [u0 + du * k, u1 - du * k, v0 + dv * 0.08, v1 - dv * 0.08];
  const floors = Math.round(lerp(14, 34, lot.density) * (0.8 + rand(id, 3) * 0.4));
  const h = Math.min(floors * 32, Math.min(r[1] - r[0], r[3] - r[2]) * 6);
  const color = pick([0xd8d2c4, 0xc9c2b2, 0xb9b3a6, 0xe2ddd2], rand(id, 4));
  site.mass(mid(r[0], r[1]), mid(r[2], r[3]), r[1] - r[0], r[3] - r[2], podium, h, 'box', FACE.punched, { floor: 32, bay: 20, seed: rand(id, 5), lit: 0.55, base: podium, tint: 1, color });
  corners4(site, r, podium + h);
  rooftop(site, r, podium + h, id, false);
  // 屋頂的名字面向寬的那一面
  const out = alongU ? [0, -1] : [-1, 0];
  const [nu, nv] = alongU ? [mid(r[0], r[1]), r[2] - 1] : [r[0] - 1, mid(r[2], r[3])];
  site.sign(nu, nv, podium + h + 4, podium + h + 26, Math.min(r[1] - r[0], r[3] - r[2]) * 0.9, out, longCell(31), false, { name: longModel(31), size: [100, 22], back: 4 });
  // 裙樓轉角的大型 LED 看板
  const sw = Math.min(alongU ? du : dv, 130) * 0.8;
  const [su, sv] = alongU ? [mid(u0, u1), v0 - 1.5] : [u0 - 1.5, mid(v0, v1)];
  site.screen(su, sv, 50, 50 + sw * 0.5, sw, out, rand(id, 6));
  if (fine) {
    ribs(site, r, podium, podium + h, 20, 2.4, 3, color);
    site.metal.gbox(mid(u0, u1), v0 - 14, 38, du * 0.5, 28, 2, metal, true);
  }
}

/** 廣場：鋪面上的樹與花台 */
function plaza(site, lot) {
  site.plazas = site.plazas ?? [];
  site.plazas.push(lot);
}

const BUILD = { tower: glassTower, round: roundTower, office, residential, shops: shophouses, parking, construction, hotel, plaza };

/** 小東西的模型（大量複製）：陽台、冷氣、曬衣、水塔 */
function balconyGeo(THREE) {
  const m = new Mesher(THREE);
  m.box(0, 0, 6, 1, 2, 12, 0xb7b3ab, 1, 0, true);
  m.box(0, 2, 11.5, 1, 6, 1, 0xa8a49c, 1, 0);
  m.box(0, 8, 11.5, 1, 0.8, 1.2, 0x55585c, 1, 0);
  for (const s of [-0.5, 0.5]) m.box(s, 2, 6, 0.04, 6.8, 11, 0xa8a49c, 1, 0);
  return m.geometry();
}
function acGeo(THREE) {
  const m = new Mesher(THREE);
  m.box(0, 0, 3.5, 9, 6.5, 5, 0xd8d8d4, 1, 0);
  m.box(0, -1, 3.5, 10, 1, 6, 0x6a6a6a, 1, 0);
  return m.geometry();
}
function laundryGeo(THREE) {
  const m = new Mesher(THREE);
  const cloth = [0xe8e2d4, 0x4a6fa8, 0xc84a3c, 0xf0d070, 0x6aa070];
  m.box(0, 14, 8, 1, 0.4, 0.4, 0x888888, 1, 0);
  for (let k = 0; k < 5; k++) m.box(-0.4 + k * 0.2, 6 + (k % 2) * 2, 8, 0.15, 8 - (k % 2) * 2, 0.3, cloth[k], 1, 0);
  return m.geometry();
}
function tankGeo(THREE) {
  const m = new Mesher(THREE);
  for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) m.box(a, 0, b, 0.8, 6, 0.8, 0x6a6a6a, 1, 0);
  m.cylinder(0, 6, 0, 6, 6, 9, 8, 0xc8ccd0);
  m.cylinder(0, 15, 0, 6, 2, 2, 8, 0xc8ccd0);
  return m.geometry();
}

/** 照離賽道的距離由近而遠排，回傳 [最近的 cap 個, 其餘] */
function nearestFirst(track, list, cap) {
  const scored = list.map((o) => ({ o, d: trackDistance(track, o.x, o.z).d }));
  scored.sort((a, b) => a.d - b.d);
  return [scored.slice(0, cap).map((e) => e.o), scored.slice(cap).map((e) => e.o)];
}

/**
 * Blender 建的外牆細部（tools/blender/cityfront.py）：模型名稱、名目寬度（0 表示不照開間縮放）、
 * 高畫質與中畫質各取幾個（從離賽道最近的開始挑）
 */
const FRONT_DETAIL = Object.freeze({
  balconies: { model: 'balcony', nominal: 30, high: 180, mid: 70 },
  aircon: { model: 'aircon', nominal: 0, high: 160, mid: 60 },
  laundry: { model: 'laundry', nominal: 21, high: 90, mid: 40 },
  'water-tanks': { model: 'watertank', nominal: 0, high: 70, mid: 30 },
});

/**
 * 依清單放置：{x, z, y, rot, w}，w 是寬度縮放
 * @param {number} [nominal] Blender 模型的名目寬度；給了就改成「開間寬 / 名目寬」當縮放（模型本身已經是真實尺寸）
 */
function scatterMesh(THREE, geo, mat, list, name, shadow = false, nominal = 0) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const r = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach((o, i) => {
    m.compose(p.set(o.x, o.y, o.z), r.setFromAxisAngle(up, o.rot), s.set(nominal ? (o.w ?? 1) / nominal : (o.w ?? 1), o.h ?? 1, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.name = name;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 立體招牌：每塊招牌的模型照位置、朝向、縮放轉好，同一種材質全部併成一個網格（幾百塊招牌只多幾次繪製）
 * @param {any} ctx
 * @param {{name:string, x:number, y:number, z:number, rot:number, s:number}[]} list
 */
export function solidSigns(ctx, list) {
  const { THREE } = ctx;
  if (!list.length) return null;
  const bins = new Map();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const n3 = new THREE.Matrix3();
  for (const o of list) {
    const kit = sceneryKit(THREE, o.name);
    if (!kit) continue;
    m.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromAxisAngle(up, o.rot), new THREE.Vector3(o.s, o.s, o.s));
    n3.getNormalMatrix(m);
    for (const [key, g] of Object.entries(kit.geometries())) {
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push({ g, m: m.clone(), n: n3.clone() });
    }
  }
  const out = {};
  const v = new THREE.Vector3();
  for (const [key, parts] of bins) {
    let verts = 0;
    let idx = 0;
    for (const { g } of parts) {
      verts += g.attributes.position.count;
      idx += g.index.count;
    }
    const pos = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const index = new Uint32Array(idx);
    let vo = 0;
    let io = 0;
    for (const { g, m: mat, n } of parts) {
      const P = g.attributes.position;
      const N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mat).toArray(pos, (vo + i) * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(n).normalize().toArray(nor, (vo + i) * 3);
      }
      col.set(g.attributes.color.array, vo * 3);
      for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.array[i] + vo;
      vo += P.count;
      io += g.index.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    out[key] = geo;
  }
  const g = object(ctx, { geometries: () => out }, 'shop-signs-3d');
  g.userData.spots = list; // 每塊招牌的位置與朝向（看圖工具用）
  return g;
}

/**
 * 擺 Blender 街屋：離賽道最近的 FINE_STREET 棟用精緻版，其餘用 -low 版；同一款同一種材質合成一個 InstancedMesh，
 * 寬度照開間沿 x 縮放（模型的 x 是沿街方向）。材質是 house_kit 的照片材質（HOUSE_LOOKS.neon）。
 * 每棟的 userData.kit 是款式名稱（近的依離路距離排序，第 0 棟最近，截圖工具用 streets:street0 挑得到）
 * @param {any} ctx
 * @param {{x:number, y:number, h:number, rot:number, sx:number, name:string, color:number}[]} list
 */
export function placeStreets(ctx, list) {
  const { THREE, q } = ctx;
  if (!list.length) return [];
  installHouseMaterials(ctx, HOUSE_LOOKS.neon);
  const tier = q.detail > 1 ? 'high' : q.crowd === 1 ? 'mid' : null;
  const [near] = nearestFirst(ctx.track, list.map((p) => ({ ...p, z: p.y })), tier ? FINE_STREET[tier] : 0);
  const close = new Set(near.map((p) => `${p.x},${p.y}`));
  const out = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const { name } of STREET_STYLES) {
    for (const fineOne of [true, false]) {
      const kit = fineOne ? sceneryKit(THREE, name) ?? sceneryKit(THREE, `${name}-low`) : sceneryKit(THREE, `${name}-low`);
      const group = list.filter((p) => p.name === name && close.has(`${p.x},${p.y}`) === fineOne)
        .map((p) => ({ ...p, d: trackDistance(ctx.track, p.x, p.y).d })).sort((a, b) => a.d - b.d);
      if (!kit || !group.length) continue;
      for (const mesh of place(ctx, kit, group, { tint: (p) => p.color, accent: () => 0xffffff, name: 'streets' })) {
        group.forEach((p, i) => {
          m.compose(pos.set(p.x, p.h, p.y), rot.setFromAxisAngle(up, p.rot), size.set(p.sx, 1, 1));
          mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.userData.kit = fineOne ? name : `${name}-far`;
        out.push(mesh);
      }
    }
  }
  return out;
}

/** 模組吃大樓本身的牆色（照片材質已經有顏色，所以往白色拉一半，免得乘兩次變得又暗又飽和） */
function towerTint(color = 0xffffff) {
  const k = 0.5;
  return [16, 8, 0].reduce((sum, s) => sum + (Math.round(((color >> s) & 255) * (1 - k) + 255 * k) << s), 0);
}

/**
 * 擺大樓模組：離賽道最近的 FINE_TOWERS 棟大樓用精緻版，其餘用 -low 版；同名同版本合成一個 InstancedMesh，
 * 開間寬度沿 x 縮放（sx）、轉角柱照低樓層高度沿 y 縮放（sy）。
 * @param {any} ctx
 * @param {{x:number, y:number, h:number, rot:number, sx?:number, sy?:number, name:string, tower:number, d:number, color?:number}[]} list
 */
export function placeTowerParts(ctx, list) {
  const { THREE, q } = ctx;
  if (!list.length) return [];
  installHouseMaterials(ctx, HOUSE_LOOKS.neon);
  const tier = q.detail > 1 ? 'high' : q.crowd === 1 ? 'mid' : null;
  const towers = [...new Map(list.map((p) => [p.tower, p.d])).entries()].sort((a, b) => a[1] - b[1]);
  const fineIds = new Set(towers.slice(0, tier ? FINE_TOWERS[tier] : 0).map(([id]) => id));
  const out = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const name of TOWER_PARTS) {
    for (const fineOne of [true, false]) {
      const kit = fineOne ? sceneryKit(THREE, name) ?? sceneryKit(THREE, `${name}-low`) : sceneryKit(THREE, `${name}-low`);
      const group = list.filter((p) => p.name === name && fineIds.has(p.tower) === fineOne).sort((a, b) => a.d - b.d);
      if (!kit || !group.length) continue;
      for (const mesh of place(ctx, kit, group, { tint: (p) => towerTint(p.color), accent: () => 0xffffff, name: 'tower-parts' })) {
        group.forEach((p, i) => {
          m.compose(pos.set(p.x, p.h, p.y), rot.setFromAxisAngle(up, p.rot), size.set(p.sx ?? 1, p.sy ?? 1, 1));
          mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.userData.kit = fineOne ? name : `${name}-far`;
        out.push(mesh);
      }
    }
  }
  return out;
}

/**
 * 蓋整座城的建築
 * @param {any} ctx scenery 的 ctx
 * @param {ReturnType<import('./streets.js').cityPlan>} plan
 * @param {(site:Site)=>void} [more] 地標也用同一批網格（量體、混凝土、金屬、燈），少畫幾次
 * @returns {{cars:any[], pools:any[], plazas:any[]}} 停車塔裡的車、地上的光池、留給街道種樹的廣場
 */
export function buildBuildings(ctx, plan, more) {
  const { THREE, q, group, tick } = ctx;
  const site = new Site(ctx);
  const reach = (q.detail > 1 ? 720 : q.pbr ? 560 : 360) + wider(ctx.track);
  for (const lot of plan.lots) {
    site.near = lot.dist < site.reach;
    BUILD[lot.kind](site, lot, lot.dist < reach);
  }
  site.near = false;
  more?.(site);

  placeStreets(ctx, site.streets);
  placeTowerParts(ctx, site.towerParts);

  // 量體：每種形狀一個 InstancedMesh，共用立面材質
  const facade = facadeMaterial(ctx);
  const dummy = new THREE.Object3D();
  for (const shape of ['box', 'cyl', 'wedge', 'vault']) {
    const list = site.masses.filter((b) => b.shape === shape);
    if (!list.length) continue;
    const geo = shapeGeometry(THREE, shape);
    const a = new Float32Array(list.length * 4);
    const b = new Float32Array(list.length * 4);
    const mesh = new THREE.InstancedMesh(geo, facade, list.length);
    const c = new THREE.Color();
    list.forEach((o, i) => {
      const [x, z] = toWorld(o.u, o.v);
      dummy.position.set(x, o.y, z);
      dummy.rotation.set(0, -GRID.angle, 0);
      dummy.scale.set(o.du, o.h, o.dv);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, c.set(o.color));
      a.set(o.style, i * 4);
      b.set(o.style2, i * 4);
    });
    geo.setAttribute('aFacade', new THREE.InstancedBufferAttribute(a, 4));
    geo.setAttribute('aFacade2', new THREE.InstancedBufferAttribute(b, 4));
    mesh.name = shape === 'box' ? 'city' : `city-${shape}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 細部：各一個合併網格
  site.concrete.mesh(group, surface(ctx, 'concrete'), 'city-concrete');
  site.metal.mesh(group, surface(ctx, 'metal'), 'city-metal');
  site.dark.mesh(group, surface(ctx, 'smooth', { color: 0x666666 }), 'city-dark', false);
  site.paint.mesh(group, surface(ctx, 'painted', { side: THREE.DoubleSide }), 'city-paint', false);
  site.glow.mesh(group, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 'city-lights', false);
  const atlas = signAtlas(THREE);
  site.signs.mesh(group, new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, toneMapped: false, color: atlas ? 0xd8d8d8 : 0xb05a50 }), 'shop-signs', false);
  solidSigns(ctx, site.solidSigns);
  const screens = site.screens.mesh(group, ledMaterial(ctx), 'led-screens', false);
  if (screens) screens.geometry.setAttribute('aScreen', new THREE.Float32BufferAttribute(site.screenIds, 2));

  // 陽台、鐵窗、冷氣、曬衣、水塔
  const solid = surface(ctx, 'concrete');
  const detailMat = {
    concrete: solid,
    metal: surface(ctx, 'metal'),
    painted: surface(ctx, 'painted'),
    smooth: surface(ctx, 'smooth', { side: THREE.DoubleSide }),
  };
  // 離賽道近的那幾棟換成 Blender 建的構件（懸挑樓板、方管欄杆、鐵窗籠、角鋼牆架都是真的零件），
  // 其餘仍用面數只有幾十的程式版；數量上限照畫質給，地圖拉長也不會失控
  const tier = ctx.q.detail > 1 ? 'high' : ctx.q.crowd === 1 ? 'mid' : null;
  for (const [geo, list, name, mat] of [[balconyGeo(THREE), site.balconies, 'balconies', solid], [acGeo(THREE), site.ac, 'aircon', surface(ctx, 'painted')], [laundryGeo(THREE), site.laundry, 'laundry', surface(ctx, 'smooth', { side: THREE.DoubleSide })], [tankGeo(THREE), site.tanks, 'water-tanks', surface(ctx, 'metal')]]) {
    const spec = FRONT_DETAIL[name];
    const cap = tier ? spec[tier] : 0;
    const kit = cap ? sceneryKit(THREE, spec.model) : null;
    let rest = list;
    if (kit) {
      const [near, far] = nearestFirst(ctx.track, list, cap);
      rest = far;
      for (const [key, g] of Object.entries(kit.geometries())) {
        const m = scatterMesh(THREE, g, detailMat[key] ?? solid, near, `${name}-3d`, name === 'balconies', spec.nominal);
        if (m) group.add(m);
      }
    }
    const m = scatterMesh(THREE, geo, mat, rest, name, name === 'balconies');
    if (m) group.add(m);
  }
  // 鐵窗沒有程式版（本來就沒有這個東西），只有拿得到模型時才裝，一樣只裝離賽道最近的幾戶
  const grilleKit = tier && sceneryKit(THREE, 'grille');
  if (grilleKit) {
    const [near] = nearestFirst(ctx.track, site.grilles, tier === 'high' ? 150 : 60);
    for (const [key, g] of Object.entries(grilleKit.geometries())) {
      const m = scatterMesh(THREE, g, detailMat[key] ?? solid, near, 'grilles-3d', false, 30);
      if (m) group.add(m);
    }
  }

  // 航空障礙燈：一起慢慢閃
  if (site.beacons.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(site.beacons, 3));
    const mat = new THREE.PointsMaterial({ color: 0xff2a1a, size: 26, map: ctx.spot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const points = new THREE.Points(geo, mat);
    points.name = 'beacons';
    group.add(points);
    tick.push((t) => {
      mat.opacity = 0.25 + 0.75 * Math.max(0, Math.sin(t * 2.4)) ** 3;
    });
  }
  return { cars: site.cars, pools: site.pools, plazas: site.plazas ?? [] };
}
